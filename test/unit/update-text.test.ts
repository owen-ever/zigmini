import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as launchd from "../../src/cli/launchd.ts";
import { serverLanguage, setServerLanguage } from "../../src/server-text.ts";
import * as text from "../../src/server-text.ts";
import * as check from "../../src/update/check.ts";
import * as handoff from "../../src/update/handoff.ts";
import * as handoffSystem from "../../src/update/handoff-system.ts";
import * as helper from "../../src/update/helper.ts";
import * as request from "../../src/update/request.ts";
import * as state from "../../src/update/state.ts";
import * as strategy from "../../src/update/strategy.ts";
import * as target from "../../src/update/target.ts";
import { context } from "./cli-launchd.guards.ts";
import { GUARDS } from "./update-text.guards.ts";

afterEach(() => setServerLanguage(() => "en"));

for (const guard of GUARDS) test(`update text guard: ${guard.name}`, () => guard.run({ text, request, state, target, check, strategy, helper }));

function temp(): string {
	return mkdtempSync(join(tmpdir(), "zgw-update-text-test-"));
}

function remote(home: string, id: string): helper.HelperDeps {
	return { home, packageRoot: join(home, "pkg"), bunPath: "bun", bunInstall: join(home, "bun"), registry: null, dataDir: join(home, "data"), omoCurrent: join(home, "omo", "current"),
		run: async (args) => args[1] === "pm" ? { code: 1, stdout: "", stderr: id } : { code: 1, stdout: "", stderr: "x" },
		prepare: async () => {}, restart: async () => null, stop: async () => {}, start: async () => null, renewSupervisor: async () => null, probe: async () => null,
		strategy: { name: "test", run: async () => null }, sleep: async () => {}, now: () => 0, readyWaitMs: 0 };
}

const REQUEST = { id: "u1", from: "1.0.0", to: "1.0.1", source: "zigmini@1.0.1", noticeChanged: false, engineChanged: false, backup: "b", origin: "cli", requestedAt: "x" } as const;

test("the update helper writes its result text in the language saved in its install home", async () => {
	const home = temp();
	try {
		const english = await helper.runHelper(REQUEST, remote(home, "pack broke"));
		expect(english.message).toBe("Could not start the update (nothing changed): Saving the current version failed: pack broke");
		expect(serverLanguage()).toBe("en");
		writeFileSync(join(home, "language"), "ko\n");
		const korean = await helper.runHelper(REQUEST, remote(home, "pack broke"));
		expect(korean.message).toBe("업데이트를 시작하지 못했습니다(바뀐 것 없음): 지금 버전 저장 실패: pack broke");
		expect(serverLanguage()).toBe("ko");
		expect(state.readState(home)!.result!.message).toBe(korean.message);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("the update helper reports a failed restart, a rollback and the lost records in both languages", async () => {
	for (const [lang, expected] of [
		["en", ["Update failed: restart broke.", "Rolled back to 1.0.0. Records made after the pre-update backup (conversations and so on) may be lost."]],
		["ko", ["업데이트에 실패했습니다: restart broke.", "1.0.0 버전으로 되돌렸습니다. 업데이트 전 백업 뒤에 생긴 기록(대화 등)은 없어졌을 수 있습니다."]],
	] as const) {
		const home = temp();
		try {
			mkdirSync(join(home, "pkg"), { recursive: true });
			mkdirSync(join(home, "data"), { recursive: true });
			writeFileSync(join(home, "language"), `${lang}\n`);
			writeFileSync(join(home, "b"), "backup");
			const deps = remote(home, "ok");
			let clock = 0;
			const result = await helper.runHelper({ ...REQUEST, backup: join(home, "b") }, {
				...deps, probe: async () => ({ status: 200, omo: "ready", version: "1.0.0" }), now: () => (clock += 1000),
				strategy: { name: "test", run: async () => "restart broke" },
				run: async (args) => {
					if (args[1] === "pm") {
						writeFileSync(args[args.indexOf("--filename") + 1]!, "tgz");
						return { code: 0, stdout: "", stderr: "" };
					}
					writeFileSync(join(home, "pkg", "package.json"), JSON.stringify({ version: args.includes("zigmini@1.0.1") ? "1.0.1" : "1.0.0" }));
					return { code: 0, stdout: "", stderr: "" };
				},
			});
			for (const part of expected) expect(result.message).toContain(part);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	}
});

test("the handoff command follows the language saved in the install home before it reads anything else", async () => {
	const home = temp();
	try {
		const ctx = context({ HOME: "/u", ZIGMINI_HOME: home });
		writeFileSync(join(home, "language"), "ko\n");
		setServerLanguage(() => "en");
		await expect(handoffSystem.handoffCommand({} as launchd.LaunchdDeps, ctx, ["u1"])).rejects.toThrow();
		expect(serverLanguage()).toBe("ko");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("a handoff generation that cannot be reached reports the slot in both languages", async () => {
	const record = { slot: "b", state: "starting", port: 1, version: "1.0.1", snapshot: null, engine: null, since: "" } as const;
	const home = temp();
	try {
		expect(await handoffSystem.generationHealth(record, "t", home, "/", 50)).toBe("Could not connect to slot b");
		setServerLanguage(() => "ko");
		expect(await handoffSystem.generationHealth(record, "t", home, "/", 50)).toBe("슬롯 b에 연결하지 못했습니다");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("the handoff failure and wrap-up texts are English or Korean", async () => {
	const signals: string[] = [];
	const notices: string[] = [];
	const base = {
		version: "0.8.1", legacyPort: 1, readRegistry: () => null, writeRegistry: () => {}, snapshot: () => ({ name: "s", dir: "/s" }), engineFolder: () => null,
		preflight: () => null, startRefusal: () => null, startBridge: async () => null, stopBridge: async () => {}, generation: async () => null,
		healthCheck: async () => null, restartGateway: async () => null, gatewayReady: async () => true, reload: async () => null,
		overlap: { start: async () => ({ refuse: "no memory" }), check: async () => ({ deadline: 0, reason: null }) },
		cleanup: async () => {}, notify: async (message: string) => { notices.push(message); }, signal: (line: string) => signals.push(line), log: () => {}, now: () => 0, sleep: async () => {},
	} as unknown as handoff.HandoffDeps;
	const failure = async () => {
		signals.length = 0;
		await handoff.runHandoff(base);
		return (JSON.parse(signals[0]!.slice(strategy.HANDOFF_FAILED.length)) as { message: string }).message;
	};
	expect(await failure()).toBe("Not enough resources, so the new generation was not started: no memory");
	setServerLanguage(() => "ko");
	expect(await failure()).toBe("자원이 부족해 새 세대를 띄우지 않았습니다: no memory");
	expect(notices).toEqual([]);
});
