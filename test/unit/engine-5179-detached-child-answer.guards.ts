import { strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { MANIFEST, patchedEngine, PIN } from "./engine-5179-patched.ts";

// Bug 627: when a parent comes back to a category child that finished while the parent was closed, omo-task.js reads the child's
// transcript tail backwards for its last answer (RJ, classifying each line with MJ). A custom line whose type is not in the skip set
// (TJ) stops the read before any message is found, so the answer was lost: senpi writes custom session-lifecycle lines after every
// turn (its lifecycle kinds are session-lifecycle, work-custody, child-lifecycle). The patch adds those three kinds to the skip set,
// as upstream omo-ai 5.1.91 does. The guards run the patched bundle's own reader functions on transcripts shaped like the engine's.
// The reconnect paths that call the reader run end to end in test/contract/detached-child-answer.contract.test.ts.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-detached-child-answer.patch`;
const OMO_TASK = "omo-ai/plugin/extensions/omo-task.js";
const READER_START = "var TJ=new Set(";
const READER_LAST = "function CJ(";
export const LIFECYCLE_KINDS = ["session-lifecycle", "work-custody", "child-lifecycle"] as const;

type Line = Record<string, unknown>;
interface Tail { readonly lastMessage?: { readonly role?: unknown; readonly stopReason?: unknown } }
export interface Modules {
	readonly readTail: (lines: readonly Line[]) => Promise<Tail | undefined>;
	readonly finishedText: (tail: Tail | undefined) => string | undefined;
	readonly integrity: () => void;
}

const isRecord = (value: unknown) => typeof value === "object" && value !== null && !Array.isArray(value);

/** The bundle's reader, from its skip set through its last helper, evaluated with the two bindings it takes from the bundle. */
function reader(bundle: string) {
	const start = bundle.indexOf(READER_START);
	const last = bundle.indexOf(READER_LAST, start);
	const end = bundle.indexOf("function ", last + READER_LAST.length);
	if (start < 0 || last < 0 || end < 0 || bundle.includes(READER_START, start + 1)) throw new Error("engine_5179_tail_reader_not_found");
	const make = new Function("NJ", "$J", `${bundle.slice(start, end)};return { RJ, OJ };`) as
		(isRecord: (value: unknown) => boolean, openFile: typeof open) => { RJ(path: string): Promise<Tail | undefined>; OJ(tail: Tail | undefined): string | undefined };
	return make(isRecord, open);
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const bundle = patched.texts.get(OMO_TASK);
	if (bundle === undefined) throw new Error(`engine_5179_patched_missing:${OMO_TASK}`);
	const { RJ, OJ } = reader(bundle);
	return {
		async readTail(lines) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-d627-guard-"));
			try {
				const file = join(dir, "child.jsonl");
				writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
				return await RJ(file);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
		finishedText: OJ,
		integrity: () => patched.integrity([OMO_TASK]),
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
const lifecycle = (kind: string): Line => ({ type: "custom", customType: kind, data: { state: "running", seq: 4, role: "child" } });

const answerAfter = (kind: (typeof LIFECYCLE_KINDS)[number]): Guard<Modules> => ({
	name: `5179 detached-child-answer: a child answer followed by senpi's ${kind} line is still the last answer`,
	async run({ readTail, finishedText }) {
		const tail = await readTail([...turn, lifecycle(kind)]);
		strictEqual(tail?.lastMessage?.role, "assistant", kind);
		strictEqual(finishedText(tail), ANSWER, kind);
	},
});

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	...LIFECYCLE_KINDS.map(answerAfter),
	{
		name: "5179 detached-child-answer: any other custom line after the answer still stops the read before it",
		async run({ readTail, finishedText }) {
			for (const stop of [{ type: "custom", customType: "zgw-d627-unknown", data: {} }, { type: "custom_message", customType: "environment-context" }]) {
				const tail = await readTail([...turn, lifecycle("session-lifecycle"), stop]);
				strictEqual(tail, undefined, String(stop.customType));
				strictEqual(finishedText(tail), undefined);
			}
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 detached-child-answer patch binds omo-task.js to the manifest", run: ({ integrity }) => integrity() },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: PATCH, anchor: `+${READER_START}`, lines: 1 }];
// apply-patch replaces the exact old text, so each mutant rewrites the added line in place: one lifecycle kind left out.
export const MUTATION_OPERATORS: readonly MutationOperator[] = LIFECYCLE_KINDS.map((kind) => ({
	name: `${kind}-not-skipped`, pattern: new RegExp(`,"${kind}"`, "g"), replace: () => "",
}));
