import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Bug 627: a parent that comes back to a category child which finished while the parent was closed reads the child's
// transcript tail backwards for its last answer. A custom line whose type is not in the skip set stops that read, and senpi
// writes custom session-lifecycle, work-custody and child-lifecycle lines after a turn, so the answer was lost. The
// detached-child-answer patch added those three kinds to the bundle's skip set. OMO 5.1.188 has them in
// BOOKKEEPING_CUSTOM_TYPES (senpi-task/src/manager/interrupted-turn.ts:19-21, #11856), and reads a session-lifecycle line
// as its own kind before the skip set (interrupted-turn.ts:201-202) to report the child's pending work (#10487). These
// guards take over the old engine-5179-detached-child-answer guards on the unmodified source.
const TAIL = "packages/senpi-task/src/manager/interrupted-turn.ts";
export const LIFECYCLE_KINDS = ["session-lifecycle", "work-custody", "child-lifecycle"] as const;

type Line = Record<string, unknown>;
interface Reconciled {
	readonly lastMessage: { readonly role?: unknown };
	readonly finishedText?: string;
	readonly workEvidence: unknown;
}
export interface Modules {
	readonly readTail: (lines: readonly Line[]) => Promise<Reconciled | undefined>;
}

export async function load(): Promise<Modules> {
	const placed = await importPlaced(upstreamSource("omo"), [TAIL]);
	const { sessionTailReconciliation } = placed[TAIL] as { sessionTailReconciliation: (path: string) => Promise<Reconciled | undefined> };
	return {
		async readTail(lines) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-d627-upstream-"));
			try {
				const file = join(dir, "child.jsonl");
				writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
				return await sessionTailReconciliation(file);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	};
}

const ANSWER = "CHILD_DONE:d627-guard";
const turn: readonly Line[] = [
	{ type: "message", id: "u1", message: { role: "user", content: [{ type: "text", text: "CALL read {}" }] } },
	{ type: "message", id: "a1", message: { role: "assistant", stopReason: "toolUse", content: [{ type: "toolCall", id: "call_1", name: "read", arguments: {} }] } },
	{ type: "message", id: "t1", message: { role: "toolResult", content: [{ type: "text", text: "d627-guard" }] } },
	{ type: "message", id: "a2", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: ANSWER }] } },
	{ type: "custom", customType: "senpi.hooks.stop-state", data: { count: 0 } },
	{ type: "custom", customType: "rpc_client_message_admission", data: { state: "completed", outcome: { kind: "completed" } } },
];
const lifecycle = (kind: string, data: Record<string, unknown> = { state: "running", seq: 4, role: "child" }): Line => ({ type: "custom", customType: kind, data });

// Each fails if its kind leaves BOOKKEEPING_CUSTOM_TYPES (interrupted-turn.ts:19-21); session-lifecycle also fails if
// classifyRecord (interrupted-turn.ts:201-202) stops reading it before the skip set and makes it a stop.
const answerAfter = (kind: (typeof LIFECYCLE_KINDS)[number]): Guard<Modules> => ({
	name: `upstream detached-child-answer: a child answer followed by senpi's ${kind} line is still the last answer`,
	async run({ readTail }) {
		const tail = await readTail([...turn, lifecycle(kind)]);
		strictEqual(tail?.lastMessage.role, "assistant", kind);
		strictEqual(tail?.finishedText, ANSWER, kind);
	},
});

export const GUARDS: readonly Guard<Modules>[] = [
	...LIFECYCLE_KINDS.map(answerAfter),
	{
		name: "upstream detached-child-answer: all three lifecycle kinds after one answer are read past together",
		async run({ readTail }) {
			const tail = await readTail([...turn, ...LIFECYCLE_KINDS.map((kind) => lifecycle(kind))]);
			strictEqual(tail?.finishedText, ANSWER);
			strictEqual(tail?.workEvidence, "none-pending");
		},
	},
	{
		// Fails if classifyRecord's final `stop` (interrupted-turn.ts:204) or the undecided return (interrupted-turn.ts:177) goes.
		name: "upstream detached-child-answer: any other custom line after the answer still stops the read before it",
		async run({ readTail }) {
			for (const stop of [{ type: "custom", customType: "zgw-d627-unknown", data: {} }, { type: "custom_message", customType: "environment-context" }]) {
				strictEqual(await readTail([...turn, lifecycle("session-lifecycle"), stop]), undefined, String(stop.customType));
			}
		},
	},
	{
		// New in 5.1.188 (#10487), not in the old patch: a session-lifecycle line that names pending background work marks the
		// answer before it as held on that work (interrupted-turn.ts:162-163, pending-async-work.ts:60-72).
		name: "upstream detached-child-answer: a session-lifecycle line that names pending work reports that work with the answer",
		async run({ readTail }) {
			const waiting = lifecycle("session-lifecycle", { state: "idle", waitingOn: { background: [{ source: "eval", activeCount: 1, items: [{ label: "cell" }] }], children: 0 } });
			const tail = await readTail([...turn, waiting]);
			strictEqual(tail?.finishedText, ANSWER);
			deepStrictEqual(tail?.workEvidence, { sources: [{ source: "eval", activeCount: 1, labels: ["cell"] }], children: 0 });
		},
	},
];
