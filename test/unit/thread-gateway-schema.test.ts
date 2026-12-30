import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as schema from "../../host/omo-check/thread-gateway-schema.ts";
import { GUARDS, ROOT, makeOmo, makeStore, withTemp, workerText } from "./thread-gateway-schema.guards.ts";
import { globalOmo } from "./schema-guard.guards.ts";

for (const guard of GUARDS) test(`bug 73 guard: ${guard.name}`, () => guard.run(schema));

function doctorHome(dir: string, store: number, production: number) {
	const home = join(dir, "zgw");
	const bin = join(dir, "bin");
	const agentDir = join(dir, "agent");
	mkdirSync(join(home, "omo"), { recursive: true });
	mkdirSync(join(home, "logs"), { recursive: true });
	mkdirSync(join(home, "gateway-data"), { recursive: true });
	mkdirSync(bin);
	writeFileSync(join(home, "gateway-data", "voice-setting"), "off\n");
	symlinkSync(makeOmo(join(home, "omo"), "5.1.30-zgw", workerText(production)), join(home, "omo", "current"));
	writeFileSync(join(home, "logs", "bridge.log"), "omo bridge: using x\n");
	makeStore(agentDir, store);
	const stub = (name: string, body: string) => {
		writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
		chmodSync(join(bin, name), 0o755);
	};
	stub("docker", "exit 0");
	stub("lsof", "exit 0");
	stub("curl", `echo '{"ok":true,"omo":"ready"}'`);
	stub("npm", "echo 5.1.30-zgw");
	stub("omo", "echo 'omo 5.1.30-zgw (engine: senpi 0)'");
	return { home, bin, agentDir };
}

function runDoctor(dir: string, store: number, production: number) {
	const { home, bin, agentDir } = doctorHome(dir, store, production);
	const result = Bun.spawnSync(["bash", join(ROOT, "doctor.sh")], {
		cwd: ROOT,
		env: {
			...process.env, PATH: `${bin}:${process.env.PATH}`, ZGW_HOME: home, ZIGMINI_HOME: home, ZGW_OMO_AGENT_DIR: agentDir, BUN: process.execPath,
			BUN_INSTALL: join(dir, "bun"),
			ZGW_LAUNCHD_NO_LOAD: "1", ZGW_LAUNCHD_DIR: join(dir, "launchd"),
		},
	});
	return { exit: result.exitCode, out: result.stdout.toString() };
}

test("doctor.sh shows a newer agent-dir schema as a warning without failing the server check", () => withTemp((dir) => {
	const { exit, out } = runDoctor(dir, 8, 7);
	expect(out).toContain("thread gateway 스키마 (버그 73)");
	expect(out).toContain("  [경고] thread gateway 스키마  저장소 스키마 8 > 운영 OMO 5.1.30-zgw 지원 7.");
	expect(out).toContain("경고: thread gateway 스키마 (위 내용 참고, --fix 로는 고쳐지지 않습니다)");
	expect(out).toContain("서버는 모두 정상입니다. 위 경고를 확인하세요.");
	expect(exit).toBe(0);
}), 30_000);

test("doctor.sh reports an equal schema as normal", () => withTemp((dir) => {
	const { exit, out } = runDoctor(dir, 7, 7);
	expect(out).toContain("  [정상] thread gateway 스키마  저장소 스키마 7 <= 운영 OMO 지원 7");
	expect(out).not.toContain("경고:");
	expect(out).toContain("모두 정상입니다.");
	expect(exit).toBe(0);
}), 30_000);

test("the doctor command exits 3 on a warning and 0 otherwise", () => withTemp((dir) => {
	for (const [store, code] of [[8, 3], [7, 0]] as const) {
		const { home, agentDir } = doctorHome(join(dir, String(store)), store, 7);
		const result = Bun.spawnSync([process.execPath, join(ROOT, "host/omo-check/thread-gateway-schema.ts"), "doctor"], {
			env: { ...process.env, ZGW_HOME: home, ZIGMINI_HOME: home, ZGW_OMO_AGENT_DIR: agentDir, BUN_INSTALL: join(dir, "no-bun") },
		});
		expect(result.exitCode).toBe(code);
		expect(result.stdout.toString()).toContain(`(정보) 저장소 ${join(agentDir, "gateway", "gateway.sqlite")}: 스키마 ${store}`);
	}
	expect(Bun.spawnSync([process.execPath, join(ROOT, "host/omo-check/thread-gateway-schema.ts")]).exitCode).toBe(2);
}), 30_000);

test("the doctor command warns when the user's global OMO is newer than the pinned engine", () => withTemp((dir) => {
	const { home, agentDir } = doctorHome(dir, 7, 7);
	const result = Bun.spawnSync([process.execPath, join(ROOT, "host/omo-check/thread-gateway-schema.ts"), "doctor"], {
		env: { ...process.env, ZGW_HOME: home, ZIGMINI_HOME: home, ZGW_OMO_AGENT_DIR: agentDir, BUN_INSTALL: globalOmo(dir, "99.0.0") },
	});
	expect(result.exitCode).toBe(3);
	expect(result.stdout.toString()).toContain("[경고] 전역 OMO 99.0.0 버전이 게이트웨이 엔진 고정 버전 ");
}), 30_000);
