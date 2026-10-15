import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureFailureContext, SUITES, suite, suiteEnv } from "../../host/omo-check/check.ts";
import * as failureContextModule from "../../host/omo-check/failure-context.ts";
import { omoAi } from "../../src/engine/omo-ai.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { GUARDS } from "./omo-check-failure.guards.ts";

for (const guard of GUARDS) test(`bug 58 guard: ${guard.name}`, () => guard.run(failureContextModule));

function withHome(check: (home: string) => void): void {
	const home = mkdtempSync(join(tmpdir(), "zgw-check-failure-"));
	try {
		check(home);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

const PS = "  PID  PPID RSS ELAPSED COMMAND\n 11 1 3000 00:05 bun test test/unit\n 12 1 100 00:05 /usr/bin/ssh-agent\n";

test("the failure context lists held slots of the runtime home and the bun processes from ps", () => {
	withHome((home) => {
		const dir = join(home, "heavy-slots");
		mkdirSync(join(dir, "omo-check-1"), { recursive: true });
		writeFileSync(join(dir, "omo-check-1", "pid"), "4242\n");
		mkdirSync(join(dir, "total-1"), { recursive: true });
		writeFileSync(join(dir, "total-1", "pid"), "4242\n");
		mkdirSync(join(dir, ".claim-total-2-9"), { recursive: true });
		mkdirSync(join(dir, "total-2"), { recursive: true });
		writeFileSync(join(dir, "total-2", "pid"), "not-a-pid\n");
		const context = captureFailureContext({ ZGW_HOME: home, ZIGMINI_HOME: home }, () => PS);
		expect(context.slots).toEqual({ dir, bypassed: false, held: [{ name: "omo-check-1", pid: 4242 }, { name: "total-1", pid: 4242 }] });
		expect(context.processes).toEqual([{ pid: 11, ppid: 1, rssKb: 3000, etime: "00:05", command: "bun test test/unit" }]);
		expect(Number.isNaN(Date.parse(context.capturedAt))).toBe(false);
	});
});

test("the failure context reports a bypassed slot folder as bypassed with nothing held", () => {
	withHome((home) => {
		const context = captureFailureContext({ ZGW_HOME: home, ZIGMINI_HOME: home, ZGW_HEAVY_SLOTS: "off" }, () => "");
		expect(context.slots).toEqual({ dir: join(home, "heavy-slots"), bypassed: true, held: [] });
		expect(context.processes).toEqual([]);
	});
});

test("the real ps output of this machine parses to bun processes that include this test run", () => {
	const context = captureFailureContext();
	expect(context.processes.some((p) => p.pid === process.pid)).toBe(true);
	expect(context.processes.every((p) => p.rssKb >= 0 && p.command.length <= 200)).toBe(true);
});

test("check.ts reads engine installs through the engine adapter at the runtime OMO folder", () => {
	expect(omoAi.installDir(runtimePaths().home, "5.1.30")).toBe(join(runtimePaths().omo, "5.1.30"));
});

test("suites run without the inherited ZIGMINI_HOME and keep the other variables", () => {
	withHome((dir) => {
		const file = join(dir, "env.test.ts");
		writeFileSync(file, `import { expect, test } from "bun:test";\ntest("env", () => { expect(process.env.ZIGMINI_HOME).toBeUndefined(); expect(process.env.ZGW_QA_KEEP).toBe("kept"); });\n`);
		const before = process.env.ZIGMINI_HOME;
		process.env.ZIGMINI_HOME = dir;
		try {
			const result = suite("env", [file], { ZGW_QA_KEEP: "kept" });
			expect([result.pass, result.fail]).toEqual([1, 0]);
		} finally {
			if (before === undefined) delete process.env.ZIGMINI_HOME;
			else process.env.ZIGMINI_HOME = before;
		}
	});
});

test("check.ts runs the contract and unit suites against the resolved home", () => {
	expect(SUITES.map((s) => s.name)).toEqual(["연동 테스트", "단위 테스트"]);
	expect(SUITES[1]?.files).toEqual(["test/unit"]);
	expect(suiteEnv("/x/omo", "/h")).toEqual({ ZGW_OMO_BIN: "/x/omo", ZGW_HOME: "/h" });
	expect(suiteEnv("/x/omo").ZGW_HOME).toBe(runtimePaths().home);
});

test("with only ZIGMINI_HOME set in the parent, the suites see the resolved ZGW_HOME and no ZIGMINI_HOME", () => {
	withHome((dir) => {
		const file = join(dir, "home.test.ts");
		writeFileSync(file, `import { expect, test } from "bun:test";\ntest("home", () => { expect(process.env.ZGW_HOME).toBe(process.env.ZGW_QA_EXPECT); expect(process.env.ZIGMINI_HOME).toBeUndefined(); });\n`);
		const before = process.env.ZIGMINI_HOME;
		process.env.ZIGMINI_HOME = "/tmp/zgw-other-home";
		try {
			const result = suite("home", [file], { ...suiteEnv("/x/omo", dir), ZGW_QA_EXPECT: dir });
			expect([result.pass, result.fail]).toEqual([1, 0]);
		} finally {
			if (before === undefined) delete process.env.ZIGMINI_HOME;
			else process.env.ZIGMINI_HOME = before;
		}
	});
});
