import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type * as FailureContextModule from "../../host/omo-check/failure-context.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for bug 58 (a failing check keeps the bun/omo process summary and the heavy-slot state).
// They take the module as a parameter so the mutation run can execute them against a mutated copy.
// node:assert is used so a killed mutant does not fail the test.

export type Modules = typeof FailureContextModule;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-check/failure-context.ts", anchor: "export function redact(" },
	{ file: "host/omo-check/failure-context.ts", anchor: "export function parseProcesses(" },
	{ file: "host/omo-check/failure-context.ts", anchor: "export function buildFailureContext(" },
	{ file: "host/omo-check/failure-context.ts", anchor: "export function runSuites<" },
	{ file: "host/omo-check/failure-context.ts", anchor: "export function failureFields(" },
];

const PS = [
	"  PID  PPID    RSS     ELAPSED COMMAND",
	"  101     1  20480       01:02 /opt/homebrew/bin/bun test test/unit",
	"  102   101 512000    03:04:05 /Users/x/.zigmini/omo/5.1.30/node_modules/.bin/omo --mode rpc",
	"  103     1   9000       00:10 /usr/bin/ssh-agent",
	"  104     1  70000       02:00 node /a/node_modules/omo-ai/bin/omo.js --version",
	"  105     1   1000       00:01 /bin/zsh -lc bunny-hop",
	"",
].join("\n");

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "keeps-only-bun-and-omo-processes-largest-memory-first", run: (m) => {
		const rows = m.parseProcesses(PS);
		deepStrictEqual(rows.map((r) => r.pid), [102, 104, 101]);
		deepStrictEqual(rows[2], { pid: 101, ppid: 1, rssKb: 20480, etime: "01:02", command: "/opt/homebrew/bin/bun test test/unit" });
		strictEqual(rows[0]?.ppid, 101);
		strictEqual(rows[0]?.etime, "03:04:05");
	} },
	{ name: "caps-the-process-list-and-each-command", run: (m) => {
		const many = Array.from({ length: 80 }, (_, i) => `${1000 + i} 1 ${i + 1} 00:01 bun ${"x".repeat(300)}`).join("\n");
		const rows = m.parseProcesses(many);
		strictEqual(rows.length, 50);
		strictEqual(rows[0]?.rssKb, 80);
		strictEqual(rows[0]?.command.length, 200);
		strictEqual(m.MAX_PROCESSES, 50);
		strictEqual(m.COMMAND_MAX_CHARS, 200);
	} },
	{ name: "redacts-secret-arguments-in-command-lines", run: (m) => {
		strictEqual(m.redact("bun serve --token abc123 --port 1"), "bun serve --token [redacted] --port 1");
		strictEqual(m.redact("OPENAI_API_KEY=sk-live-1 bun run x"), "OPENAI_API_KEY=[redacted] bun run x");
		strictEqual(m.redact("bun --password=hunter2"), "bun --password=[redacted]");
		strictEqual(m.redact("bun test --bail"), "bun test --bail");
		const [row] = m.parseProcesses("77 1 10 00:01 bun serve --secret topsecret");
		strictEqual(row?.command, "bun serve --secret [redacted]");
	} },
	{ name: "failure-context-carries-slot-state-sorted-and-the-capture-time", run: (m) => {
		const held = [{ name: "total-2", pid: 9 }, { name: "omo-check-1", pid: 8 }, { name: "total-1", pid: 8 }];
		const context = m.buildFailureContext({ psOutput: PS, slotDir: "/tmp/h/heavy-slots", bypassed: false, held, capturedAt: "2026-10-15T00:00:00.000Z" });
		strictEqual(context.capturedAt, "2026-10-15T00:00:00.000Z");
		strictEqual(context.slots.dir, "/tmp/h/heavy-slots");
		strictEqual(context.slots.bypassed, false);
		deepStrictEqual(context.slots.held.map((s) => s.name), ["omo-check-1", "total-1", "total-2"]);
		strictEqual(held[0]?.name, "total-2");
		strictEqual(context.processes.length, 3);
		strictEqual(m.buildFailureContext({ psOutput: "", slotDir: "d", bypassed: true, held: [], capturedAt: "t" }).slots.bypassed, true);
	} },
	{ name: "ps-arguments-ask-for-pid-ppid-rss-etime-command", run: (m) => {
		deepStrictEqual([...m.PS_ARGS], ["ps", "-axo", "pid,ppid,rss,etime,command"]);
	} },
	{ name: "failure-context-is-taken-right-after-the-first-failing-suite", run: (m) => {
		const log: string[] = [];
		const specs = [{ name: "a", files: [] }, { name: "b", files: [] }, { name: "c", files: [] }];
		const outcome: Record<string, { pass: number; fail: number }> = { a: { pass: 3, fail: 0 }, b: { pass: 0, fail: 2 }, c: { pass: 0, fail: 0 } };
		const context = { capturedAt: "t", processes: [], slots: { dir: "d", bypassed: false, held: [] } };
		const r = m.runSuites(specs, (s) => { log.push(`run:${s.name}`); return outcome[s.name] as { pass: number; fail: number }; }, () => { log.push("capture"); return context; });
		deepStrictEqual(log, ["run:a", "run:b", "capture", "run:c"]);
		strictEqual(r.results.length, 3);
		strictEqual(r.failureContext, context);
	} },
	{ name: "no-capture-when-every-suite-passes-and-an-empty-suite-counts-as-failure", run: (m) => {
		let captures = 0;
		const context = { capturedAt: "t", processes: [], slots: { dir: "d", bypassed: false, held: [] } };
		const capture = () => { captures += 1; return context; };
		const ok = m.runSuites([{ name: "a", files: [] }], () => ({ pass: 1, fail: 0 }), capture);
		strictEqual(ok.failureContext, null);
		strictEqual(captures, 0);
		const empty = m.runSuites([{ name: "a", files: [] }], () => ({ pass: 0, fail: 0 }), capture);
		strictEqual(empty.failureContext, context);
		const twice = m.runSuites([{ name: "a", files: [] }, { name: "b", files: [] }], () => ({ pass: 0, fail: 1 }), capture);
		strictEqual(captures, 2);
		strictEqual(twice.failureContext, context);
	} },
	{ name: "failure-fields-are-added-only-for-a-failure", run: (m) => {
		deepStrictEqual(m.failureFields(null), {});
		const context = { capturedAt: "t", processes: [{ pid: 1, ppid: 0, rssKb: 2, etime: "00:01", command: "bun" }], slots: { dir: "d", bypassed: true, held: [] } };
		deepStrictEqual(m.failureFields(context), { processes: context.processes, slots: context.slots, failureCapturedAt: "t" });
	} },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "failure-context.ts")) as Modules;
