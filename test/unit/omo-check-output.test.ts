import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suite } from "../../host/omo-check/check.ts";
import * as suiteResultModule from "../../host/omo-check/suite-result.ts";
import { GUARDS } from "./omo-check-output.guards.ts";

for (const guard of GUARDS) test(`bug 58 guard: ${guard.name}`, () => guard.run(suiteResultModule));

function withTestFile(body: string, check: (file: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-check-output-"));
	try {
		const file = join(dir, "fixture.test.ts");
		writeFileSync(file, body);
		check(file);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("a real failing bun test run keeps the failing test name and assertion message in the check JSON", () => {
	withTestFile(
		`import { expect, test } from "bun:test";\ntest("stays green", () => expect(1).toBe(1));\ntest("second prompt is refused", () => expect("accepted").toBe("refused"));\n`,
		(file) => {
			const result = suite("연동 테스트", [file], {});
			expect([result.pass, result.fail]).toEqual([1, 1]);
			const json = JSON.parse(JSON.stringify(result)) as typeof result;
			expect(json.output).toContain("(fail) second prompt is refused");
			expect(json.output).toContain('Expected: "refused"');
			expect(json.output).toContain('Received: "accepted"');
			expect(json.outputBytes).toBeGreaterThanOrEqual(Buffer.byteLength(json.output ?? ""));
		},
	);
}, 30_000);

test("a bun test run killed by a signal keeps its output and names the signal", () => {
	withTestFile(
		`import { test } from "bun:test";\ntest("dies", () => { console.error("before the kill"); process.kill(process.pid, "SIGKILL"); });\n`,
		(file) => {
			const result = suite("연동 테스트", [file], {});
			expect([result.pass, result.fail]).toEqual([0, 1]);
			expect(result.output).toContain("before the kill");
			expect(result.output).toContain("(bun test가 신호 SIGKILL로 끝났습니다)");
		},
	);
}, 30_000);

test("a real passing bun test run keeps no output", () => {
	withTestFile(`import { expect, test } from "bun:test";\ntest("ok", () => expect(1).toBe(1));\n`, (file) => {
		const result = suite("단위 테스트", [file], {});
		expect(result).toEqual({ name: "단위 테스트", pass: 1, fail: 0, failures: [] });
	});
}, 30_000);
