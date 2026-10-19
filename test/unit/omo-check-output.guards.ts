import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type * as SuiteResultModule from "../../host/omo-check/suite-result.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for bug 58 (check.ts keeps the output of a failing suite, bounded, and passing suites stay
// one summary line). They take the module as a parameter so the mutation run can execute them against a mutated
// copy. node:assert is used so a killed mutant does not fail the test.

export type Modules = typeof SuiteResultModule;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-check/suite-result.ts", anchor: "export function tailBytes(" },
	{ file: "host/omo-check/suite-result.ts", anchor: "export function suiteResult(" },
	{ file: "host/omo-check/suite-result.ts", anchor: "export function resultLines(" },
];

const FAILING = [
	"test/contract/senpi-rpc.contract.test.ts:",
	"(pass) opens a session [12.00ms]",
	"error: expect(received).toBe(expected)",
	"Expected: \"refused\"",
	"Received: \"accepted\"",
	"(fail) a second prompt during a running turn is refused unless it asks to steer [512.00ms]",
	"",
	" 1 pass",
	" 1 fail",
	"",
].join("\n");

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "failing-suite-keeps-full-output-with-names-and-assertions", run: (m) => {
		const r = m.suiteResult("연동 테스트", 1, FAILING);
		strictEqual(r.output, FAILING);
		strictEqual(r.outputBytes, Buffer.byteLength(FAILING));
		deepStrictEqual([r.pass, r.fail], [1, 1]);
		deepStrictEqual(r.failures, ["(fail) a second prompt during a running turn is refused unless it asks to steer"]);
	} },
	{ name: "cap-keeps-the-last-bytes-without-a-split-character", run: (m) => {
		strictEqual(m.tailBytes("0123456789", 10), "0123456789");
		strictEqual(m.tailBytes("\uFFFDuncut", 64), "\uFFFDuncut");
		strictEqual(m.tailBytes("\uFFFDab", 5), "\uFFFDab");
		strictEqual(m.tailBytes("0123456789", 4), "6789");
		const korean = "가나다라마";
		const tail = m.tailBytes(korean, 7);
		strictEqual(tail, "라마");
		const r = m.suiteResult("단위 테스트", 1, `${"x".repeat(100)}\n(fail) last one\n 3 fail\n`, 40);
		ok(Buffer.byteLength(r.output ?? "") <= 40 && r.output?.endsWith("(fail) last one\n 3 fail\n"), String(r.output));
		strictEqual(r.outputBytes, 125);
		strictEqual(m.SUITE_OUTPUT_MAX_BYTES, 65_536);
	} },
	{ name: "passing-suite-stays-one-summary-line", run: (m) => {
		const r = m.suiteResult("단위 테스트", 0, "(pass) a\n(pass) b\n\n 2 pass\n 0 fail\n");
		deepStrictEqual(r, { name: "단위 테스트", pass: 2, fail: 0, failures: [] });
		deepStrictEqual(m.resultLines([r]), ["  단위 테스트: 통과 2, 실패 0"]);
	} },
	{ name: "nonzero-exit-without-fail-lines-is-a-failure-with-output", run: (m) => {
		const out = "line 1\nline 2\nline 3\nline 4\nline 5\nerror: Cannot find module \"./missing.ts\"\nBun exited\n";
		const r = m.suiteResult("연동 테스트", 1, out);
		deepStrictEqual([r.pass, r.fail], [0, 1]);
		strictEqual(r.output, out);
		deepStrictEqual(r.failures, ["line 3 / line 4 / line 5 / error: Cannot find module \"./missing.ts\" / Bun exited"]);
		strictEqual(m.suiteResult("연동 테스트", 1, "(fail) a\n(fail) b\n").fail, 2);
		const counted = m.suiteResult("연동 테스트", 0, "(fail) a\n 0 pass\n 1 fail\n");
		strictEqual(counted.output, "(fail) a\n 0 pass\n 1 fail\n");
	} },
	{ name: "log-lines-add-one-output-block-per-failing-suite", run: (m) => {
		const failed = m.suiteResult("연동 테스트", 1, FAILING);
		const capped = m.suiteResult("단위 테스트", 1, `${"y".repeat(50)}\n 1 fail\n`, 20);
		const lines = m.resultLines([failed, m.suiteResult("통과", 0, " 1 pass\n 0 fail\n"), capped]);
		strictEqual(lines.length, 5);
		strictEqual(lines[0], `  연동 테스트: 통과 1, 실패 1 — ${failed.failures[0]}`);
		strictEqual(lines[1], `  연동 테스트 실패 출력 (전체 ${Buffer.byteLength(FAILING)}바이트):\n${FAILING.trimEnd()}\n  연동 테스트 실패 출력 끝`);
		strictEqual(lines[2], "  통과: 통과 1, 실패 0");
		ok(lines[4]?.startsWith("  단위 테스트 실패 출력 (마지막 20바이트 / 전체 59바이트):\n"), String(lines[4]));
	} },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "suite-result.ts")) as Modules;
