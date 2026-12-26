import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { LaunchdDeps } from "../../src/cli/launchd.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import * as text from "../../src/server-text.ts";
import * as store from "../../src/update/engine-store.ts";
import { GUARDS } from "./engine-store.guards.ts";
import { inLanguage } from "./update-text.guards.ts";

const onMac = process.platform === "win32" ? test.skip : test;
/** Windows keeps no Unix file modes, and the text of ps and lsof with its Mac paths is read on a Mac only. */
const MAC_HOST = new Set([
	"the-copy-is-private-and-the-settings-come-back-with-their-own-file-mode",
	"the-process-and-open-file-lists-name-only-what-they-prove",
]);
// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) (MAC_HOST.has(guard.name) ? onMac : test)(`engine store copy guard: ${guard.name}`, () => guard.run({ store, text }));

onMac("bug 829: putting the store back stops the engine and leaves the programs that only name a file of it", async () => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-engine-store-")));
	const file = (path: string, content: string) => {
		mkdirSync(dirname(join(home, path)), { recursive: true });
		writeFileSync(join(home, path), content);
		return join(home, path);
	};
	const started: Bun.Subprocess[] = [];
	const start = (...command: string[]) => {
		const child = Bun.spawn(command, { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
		started.push(child);
		return child;
	};
	try {
		const env = { HOME: home, ZIGMINI_HOME: join(home, ".zigmini"), ZGW_OMO_AGENT_DIR: join(home, "agent") };
		file(".zigmini/omo/old/engine.json", '{"threadSchema":14}');
		file(".zigmini/omo/new/engine.json", '{"threadSchema":22}');
		const script = file(".zigmini/omo/old/node_modules/@code-yeongyu/senpi/dist/bundle/cli.js", "setInterval(() => {}, 1000);");
		const schema = (raise?: number) => {
			const db = new Database(join(home, "agent/gateway/gateway.sqlite"), { create: true });
			try {
				if (raise !== undefined) db.exec(`PRAGMA user_version = ${raise}`);
				return db.query("PRAGMA user_version").get();
			} finally {
				db.close();
			}
		};
		mkdirSync(join(home, "agent/gateway"), { recursive: true });
		schema(14);
		file("agent/runtime/copy/runtime-snapshot.json", JSON.stringify({ installPackageDir: join(home, ".zigmini/omo/old/node_modules/@code-yeongyu/senpi") }));
		const engines = [
			start(process.execPath, script, "--mode", "rpc"),
			start(process.execPath, file("agent/runtime/copy/dist/bundle/host-supervisor.js", "setInterval(() => {}, 1000);"), "--socket", join(home, "p.sock")),
		];
		const ended = () => Promise.all(engines.map((engine) => engine.exited));
		start("grep", "interval", script, "-");
		start("tail", "-f", script);
		start(process.execPath, file("command-keeper.ts", "setInterval(() => {}, 1000);"), join(home, "keeper.sock"), script);
		const signals: unknown[] = [];
		const launchd: Pick<LaunchdDeps, "launchctl" | "command" | "signal" | "sleep" | "now"> = {
			launchctl: () => ({ code: 113, stdout: "", stderr: "" }),
			command: () => null,
			signal: (pid, signal) => {
				if (!started.some((child) => child.pid === pid)) throw new Error("a process this test did not start");
				signals.push([pid, signal]);
				process.kill(pid, signal);
			},
			sleep: async () => { await ended(); },
			now: Date.now,
		};
		const real = store.systemEngineStore(launchd as LaunchdDeps, { packageRoot: home, bunPath: process.execPath, paths: runtimePaths(env), env, userHome: home, uid: 0 }, () => ({}), () => {});
		const old = { slot: "a", state: "active", port: 1, version: "1", snapshot: null, engine: "old", since: "" } as const;
		expect(await real.copy(old, "new")).toBeNull();
		schema(22);
		expect(await real.putBack(old, "new", false)).toMatchObject({ full: false, bridgeStopped: true });
		expect(signals).toHaveLength(engines.length);
		expect(signals).toEqual(expect.arrayContaining(engines.map((engine) => [engine.pid, "SIGTERM"])));
		await ended();
		expect(started.map((child) => child.signalCode)).toEqual(["SIGTERM", "SIGTERM", null, null, null]);
		expect(schema()).toEqual({ user_version: 14 });
	} finally {
		for (const child of started) child.kill("SIGKILL");
		await Promise.all(started.map((child) => child.exited));
		rmSync(home, { recursive: true, force: true });
	}
});

test("a refused copy tells the reason in Korean, too", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-engine-store-"));
	try {
		const failing = store.engineStore({ folder: join(dir, "copies"), shownPath: (path) => path, settings: () => null, store: () => { throw Object.assign(new Error("x"), { code: "ENOSPC" }); },
			support: (engine) => engine === "old" ? 14 : 22, previousEngine: () => "old", holders: () => [], stop: async () => true, start: async () => null,
			log: () => {}, now: () => 0, sleep: async () => {} });
		await inLanguage({ text }, "ko", async () => {
			const old = { slot: "a", state: "active", port: 1, version: "1", snapshot: null, engine: "old", since: "" } as const;
			expect(await failing.copy(old, "new")).toBe("엔진의 공유 저장소를 복사하지 못해 새 엔진을 시작하지 않았습니다: 디스크 여유 공간이 부족합니다");
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
