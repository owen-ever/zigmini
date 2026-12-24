import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as guard from "../../src/engine/schema-guard.ts";
import * as launchd from "../../src/cli/launchd.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { GUARDS, globalOmo, unknownMessage } from "./schema-guard.guards.ts";
import { makeOmo, makeStore, workerText } from "./thread-gateway-schema.guards.ts";

const ROOT = join(import.meta.dir, "../..");

for (const item of GUARDS) test(`schema guard: ${item.name}`, () => item.run({ guard, launchd }));

async function withTempAsync(body: (dir: string) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-schema-guard-"));
	try {
		await body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

async function runBridgeWithEngineSchema7(dir: string, store: number, extra: Record<string, string>, worker = workerText(7)) {
	const home = join(dir, "home");
	mkdirSync(join(home, "omo"), { recursive: true });
	symlinkSync(makeOmo(join(home, "omo"), "5.1.30", worker), join(home, "omo", "current"));
	makeStore(join(dir, "agent"), store);
	const proc = Bun.spawn(["bun", "host/omo-bridge/bridge.ts"], {
		cwd: ROOT,
		env: { PATH: process.env.PATH, HOME: dir, ZIGMINI_HOME: home, ZGW_OMO_AGENT_DIR: join(dir, "agent"), ZGW_OMO_PORT: "18242",
			BUN_INSTALL: globalOmo(dir, "5.2.0"), ZGW_HEAVY_SLOTS: "off", ...extra },
		stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(20_000),
	});
	const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	return { code, out: stdout + stderr, home };
}

test("the bridge refuses a too-new shared store before it creates a pid file, socket or token", async () => {
	await withTempAsync(async (dir) => {
		const run = await runBridgeWithEngineSchema7(dir, 8, {});
		expect(run.code).toBe(0);
		expect(run.out).toContain("schema guard: 저장소 스키마 8 > 엔진 지원 7, 브리지를 띄우지 않습니다.");
		expect(run.out).not.toContain("omo bridge: using");
		expect(guard.readGuardState(join(run.home, "run"))?.state).toBe("too_new");
		expect(existsSync(join(run.home, "run", "omo-bridge.pid"))).toBe(false);
		expect(existsSync(join(run.home, "secrets"))).toBe(false);
	});
});

test("bug 724: the bridge refuses a pinned engine that does not state its schema support, and a ZGW_OMO_BIN override goes on", async () => {
	await withTempAsync(async (dir) => {
		const run = await runBridgeWithEngineSchema7(dir, 7, {}, "var Le=[1,2];");
		expect(run.code).toBe(0);
		expect(run.out).toContain("schema guard: 엔진이 지원하는 스키마를 읽지 못해 브리지를 띄우지 않습니다.");
		expect(guard.readGuardState(join(run.home, "run"))?.message).toBe(unknownMessage("schema_check_not_found:node_modules/omo-ai/plugin/extensions/gateway-store-worker.mjs"));
		expect(existsSync(join(run.home, "run", "omo-bridge.pid"))).toBe(false);
	});
	await withTempAsync(async (dir) => {
		const run = await runBridgeWithEngineSchema7(dir, 7, { ZGW_OMO_BIN: join(dir, "candidate-omo") }, "var Le=[1,2];");
		expect(run.out).toContain("스키마를 확인하지 못해 검사 없이 시작합니다(schema_check_not_found:");
		expect(existsSync(join(run.home, "run", "schema-guard.json"))).toBe(false);
		expect(readFileSync(join(run.home, "run", "omo-bridge.pid"), "utf8").trim()).toMatch(/^\d+$/);
	});
});

test("bug 724: zigmini start judges an engine that does not state its schema support like the bridge it starts", async () => {
	await withTempAsync(async (dir) => {
		mkdirSync(join(dir, "omo"));
		symlinkSync(makeOmo(join(dir, "omo"), "5.1.30", "var Le=[1,2];"), join(dir, "omo", "current"));
		makeStore(join(dir, "agent"), 7);
		const env = { HOME: dir, ZIGMINI_HOME: dir, ZGW_OMO_AGENT_DIR: join(dir, "agent"), BUN_INSTALL: dir };
		const refused = (extra: Record<string, string>) => launchd.systemDeps().schemaGuard!({ ...env, ...extra }, runtimePaths(env)).refuse;
		expect(refused({})).toBe(true);
		expect(refused({ ZGW_OMO_BIN: join(dir, "candidate-omo") })).toBe(false);
	});
});

test("ZGW_SCHEMA_GUARD=warn lets the bridge go on past the guard with only a warning", async () => {
	await withTempAsync(async (dir) => {
		const run = await runBridgeWithEngineSchema7(dir, 8, { ZGW_SCHEMA_GUARD: "warn" });
		expect(run.out).toContain("경고만 합니다(ZGW_SCHEMA_GUARD=warn)");
		expect(existsSync(join(run.home, "run", "schema-guard.json"))).toBe(false);
		expect(readFileSync(join(run.home, "run", "omo-bridge.pid"), "utf8").trim()).toMatch(/^\d+$/);
	});
});

test("the old shell scripts that start this Mac's bridge set warn mode", () => {
	expect(readFileSync(join(ROOT, "start.sh"), "utf8")).toContain("\nexport ZGW_SCHEMA_GUARD=warn\n");
	expect(readFileSync(join(ROOT, "host/omo-bridge/restart.sh"), "utf8")).toMatch(/env -i [^\n]*ZGW_SCHEMA_GUARD=warn \\\n\tnohup "\$BUN" host\/omo-bridge\/bridge\.ts/);
});
