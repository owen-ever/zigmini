import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The original-input patch: prompt, steer and follow_up accept the gateway's receipt of a deliberate input
// (src/engine/original-input.ts) as originalInput, the RPC boundary checks it, and it reaches the options of
// AgentSession.prompt, steer and followUp. The protection of the text in compaction is a later patch.
export const PATCH = patchFile("senpi", "original-input");
const RPC = "packages/coding-agent/src/modes/rpc";

type Command = Readonly<Record<string, unknown>>;
type Handle = (session: object, command: Command, io: { output(record: object): void; promptCalls: Set<Promise<unknown>> }) => Promise<void>;
interface Receipt { readonly inputId: string; readonly [key: string]: unknown }
export interface Modules {
	readonly payloadError: (command: unknown) => string | undefined;
	readonly handle: Handle;
	/** The engine's own in-memory session store, which the admission ledger writes to. */
	readonly sessionManager: () => object;
	/** The gateway's own builder of the receipt. */
	readonly receipt: (fields: { inputId: string; origin: string; receiptId: string; text: string }) => Receipt | null;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", "original-input", options);
	const files = [`${RPC}/rpc-input-validation.ts`, `${RPC}/client-input-handler.ts`];
	const placed = await importPlaced(source, files);
	const gateway = await import(join(src, "engine/original-input.ts")) as { originalInput: Modules["receipt"] };
	const { SessionManager } = await import(join(source.tree, "packages/coding-agent/src/core/session-manager.ts")) as { SessionManager: { inMemory(): object } };
	return {
		sessionManager: () => SessionManager.inMemory(),
		payloadError: placed[files[0]!]!.rpcCommandPayloadError as Modules["payloadError"],
		handle: placed[files[1]!]!.handleClientInput as Handle,
		receipt: gateway.originalInput,
	};
}

const TYPES = ["prompt", "steer", "follow_up"] as const;
const ID = "input-1";
function receiptOf(modules: Modules): Receipt {
	const receipt = modules.receipt({ inputId: ID, origin: "delegated", receiptId: "zgw:work-command:c1", text: "continue" });
	if (receipt === null) throw new Error("engine_source_original_input_receipt");
	return JSON.parse(JSON.stringify(receipt)) as Receipt;
}

/** Sends `command` through the RPC input handler and answers the call the session got. */
async function sessionCall(modules: Modules, command: Command): Promise<{ readonly method: string; readonly options: Command }> {
	const calls: { method: string; options: Command }[] = [];
	const accept = (method: string) => async (_text: string, _images: unknown, options: Command) => {
		calls.push({ method, options });
		(options.onQueuedInput as (input: object) => void)({ text: "continue", mode: method === "steer" ? "steer" : "followUp", enqueueOrder: 1 });
		return "queued";
	};
	const session = {
		agent: { subscribe: () => () => {}, state: {} },
		subscribe: () => () => {},
		settingsManager: { getThreadChainCountLimit: () => 8 },
		sessionManager: modules.sessionManager(),
		queuedInputRestored() {}, currentTurnId: "turn-1", isStreaming: false,
		prompt: async (_text: string, options: Command) => {
			calls.push({ method: "prompt", options });
			(options.onTurnAdmitted as () => void)();
		},
		steer: accept("steer"), followUp: accept("followUp"),
	};
	const output: { success?: boolean; error?: unknown }[] = [];
	await modules.handle(session, { message: "continue", clientInputId: ID, ...command }, { output: (record) => { output.push(record); }, promptCalls: new Set() });
	ok(output.length === 1 && output[0]!.success === true, `input refused: ${JSON.stringify(output)}`);
	strictEqual(calls.length, 1);
	return calls[0]!;
}

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a malformed original input is refused before the session sees it, naming the field",
		run(modules) {
			const valid = receiptOf(modules);
			const { receiptId: _receiptId, ...short } = valid;
			const cases: readonly (readonly [unknown, RegExp])[] = [
				["text", /must be \{ version/], [null, /must be \{ version/], [[valid], /must be \{ version/], [short, /must be \{ version/],
				[{ ...valid, extra: 1 }, /must be \{ version/], [{ ...short, other: "x" }, /must be \{ version/],
				[{ ...valid, version: 2 }, /version must be 1/],
				[{ ...valid, inputId: "" }, /inputId must be a non-empty/], [{ ...valid, inputId: "x".repeat(129) }, /inputId must be a non-empty/],
				[{ ...valid, inputId: "input-2" }, /must equal clientInputId/],
				[{ ...valid, origin: "agent" }, /origin must be/],
				[{ ...valid, receiptId: "" }, /receiptId must be/], [{ ...valid, receiptId: "x".repeat(257) }, /receiptId must be/],
				[{ ...valid, textBlocks: "continue" }, /non-empty array of strings/], [{ ...valid, textBlocks: ["continue", 1] }, /non-empty array of strings/],
				[{ ...valid, textBlocks: [] }, /must contain text/], [{ ...valid, textBlocks: ["", ""] }, /must contain text/],
				[{ ...valid, textBlocks: ["x".repeat(500_000), "x".repeat(500_001)] }, /exceed 1000000 characters/],
			];
			for (const type of TYPES) {
				for (const [originalInput, reason] of cases)
					match(modules.payloadError({ type, message: "continue", clientInputId: ID, originalInput }) ?? "accepted", reason);
				match(modules.payloadError({ type, message: "continue", originalInput: valid }) ?? "accepted", /must equal clientInputId/);
			}
		},
	},
	{
		name: "the original input of a prompt, a steer and a follow-up reaches the session's options",
		async run(modules) {
			const originalInput = receiptOf(modules);
			const seen: unknown[] = [];
			for (const command of [{ type: "prompt" }, { type: "prompt", streamingBehavior: "steer" }, { type: "steer" }, { type: "follow_up" },
				{ type: "steer", whenIdle: "start" }, { type: "follow_up", whenIdle: "start" }]) {
				const call = await sessionCall(modules, { ...command, originalInput });
				seen.push([call.method, call.options.originalInput]);
			}
			deepStrictEqual(seen, ["prompt", "prompt", "steer", "followUp", "prompt", "prompt"].map((method) => [method, originalInput]));
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	...CHANGE_GUARDS,
	{
		name: "a receipt the gateway builds is accepted for a prompt, a steer and a follow-up, up to the limits",
		run(modules) {
			const valid = receiptOf(modules);
			const longest = { ...valid, inputId: "x".repeat(128), origin: "human", receiptId: "x".repeat(256), textBlocks: ["", "x".repeat(1_000_000)] };
			for (const type of TYPES) {
				strictEqual(modules.payloadError({ type, message: "continue", clientInputId: ID, originalInput: valid }), undefined);
				strictEqual(modules.payloadError({ type, message: "continue", clientInputId: longest.inputId, originalInput: longest }), undefined);
			}
		},
	},
	{
		name: "input without an original input is checked and sent as before",
		async run(modules) {
			for (const type of TYPES) {
				strictEqual(modules.payloadError({ type, message: "continue" }), undefined);
				strictEqual("originalInput" in (await sessionCall(modules, { type })).options, false);
			}
			strictEqual(modules.payloadError({ type: "abort", originalInput: "ignored" }), undefined);
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function boundedId(value: unknown, max: number): value is string {", lines: 3 },
	{ file: PATCH, anchor: "+export function originalInputError(value: unknown, clientInputId: unknown): string | undefined {", lines: 29 },
	{ file: PATCH, anchor: "+							...(command.originalInput === undefined ? {} : { originalInput: command.originalInput }),", lines: 1 },
	{ file: PATCH, anchor: "+		value.originalInput !== undefined", lines: 5 },
];
/** The second place that passes the option on has the same text as the first, so it is found by the line before it. */
export const QUEUE_REGION: MutationRegion = { file: PATCH, anchor: " 							...clientMessageIdentity(hooks.identity),", lines: 2 };
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "limit-shift", pattern: /value\.length <= max/g, replace: () => "value.length < max" },
	{ name: "limit-over", pattern: /characters > ORIGINAL_INPUT_MAX_CHARACTERS/g, replace: () => "characters >= ORIGINAL_INPUT_MAX_CHARACTERS" },
	{ name: "every-to-some", pattern: /\.every\(/g, replace: () => ".some(" },
];
