import { deepStrictEqual } from "node:assert/strict";
import { type Engine, type FauxModel, type Opened, type Session, sessionEngine } from "../fixtures/engine-source-session.ts";
import { patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// senpi#6868, the held-queued-input patch. A message sent while a turn runs waits in the queue. When that turn ends in a usage
// limit that names its reset, the engine took every waiting RPC input out of the queue and refused it: the operator saw the
// message in the chat, but it never reached the conversation, and the model did not know of it. An input with originalInput
// (the operator's message, a work's instruction) stays queued now, as in 5.1.79, and the gateway resumes it.
export const PATCH = patchFile("senpi", "held-queued-input");

type Options = Readonly<Record<string, unknown>>;
interface QueueEvent { readonly type: string; readonly disposition?: string }
interface Queue extends Omit<Session, "subscribe"> {
	readonly queueEpoch: string;
	getQueuedInputs(): readonly { readonly clientMessageId?: string }[];
	resumeQueuedInput(id: string, epoch: string): { readonly disposition: string };
	subscribe(listener: (event: QueueEvent) => void): () => void;
}
export interface Modules { readonly engine: Engine }

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	return { engine: await sessionEngine(await patchedSource(src, root, "senpi", "held-queued-input", options)) };
}

const STATED = `usage_limit_reached: the usage limit has been reached (retry-after-ms: ${3 * 60 * 60_000})`;
const MODELS: readonly [FauxModel] = [{ id: "fake-1" }];
const automated = (id: string): Options => ({ source: "rpc", interactiveUser: false, clientInputId: id, clientMessageId: id });
const original = (id: string): Options => ({ ...automated(id),
	originalInput: { version: 1, inputId: id, origin: "human", receiptId: `zgw:main-input:${id}`, textBlocks: [id] } });

/** What the user wrote in each message of the last request the provider got; the engine puts its own block before the first. */
const lastRequest = ({ faux }: Opened): (string | undefined)[] => (faux.getCallLog().at(-1)?.context.messages ?? []).filter((message) => message.role === "user")
	.map((message) => typeof message.content === "string" ? message.content : (message.content as readonly { readonly text?: string }[]).at(-1)?.text);

/** Queues `inputs` behind a running turn that then meets the limit, and hands over the settled session. */
async function limited(m: Modules, mode: "steer" | "followUp", inputs: readonly Options[], check: (opened: Opened, session: Queue) => Promise<void>): Promise<void> {
	const opened = await m.engine.open({ models: MODELS, modelId: "fake-1" });
	try {
		const { session, faux } = opened;
		const requested = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
		faux.setResponses([async () => {
			requested.resolve();
			await release.promise;
			return m.engine.say("", { stopReason: "error", errorMessage: STATED });
		}, m.engine.say("served")]);
		const first = session.prompt("first", automated("in-0"));
		try {
			await Promise.race([requested.promise, first.then(() => { throw new Error("engine_source_first_turn_ended"); })]);
			for (const options of inputs) await session.prompt(String(options.clientInputId), { streamingBehavior: mode, ...options });
		} finally { release.resolve(); }
		await first;
		await session.waitForIdle();
		await session.waitForSettledSessionWork();
		await check(opened, session as unknown as Queue);
	} finally { await opened.close(); }
}
const waiting = (session: Queue) => session.getQueuedInputs().map((input) => input.clientMessageId);

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an original input behind a turn that meets a stated limit stays queued and reaches the conversation when it is resumed",
		async run(m) {
			for (const mode of ["steer", "followUp"] as const) await limited(m, mode, [original("in-1")], async (opened, session) => {
				deepStrictEqual([mode, waiting(session)], [mode, ["in-1"]]);
				const resumed = Promise.withResolvers<string | undefined>();
				const stop = session.subscribe((event) => { if (event.type === "queued_input_resume") resumed.resolve(event.disposition); });
				const limit = setTimeout(() => resumed.reject(new Error("engine_source_queued_input_not_resumed")), 10_000);
				try {
					deepStrictEqual(session.resumeQueuedInput("in-1", session.queueEpoch), { disposition: "scheduled" });
					deepStrictEqual(await resumed.promise, "resumed");
				} finally { clearTimeout(limit); stop(); }
				deepStrictEqual([lastRequest(opened), waiting(session)], [["first", "in-1"], []]);
			});
		},
	},
	{
		name: "only the original inputs stay, in both queues: an automated input beside them is refused",
		run: (m) => limited(m, "steer", [automated("in-1"), original("in-2"), automated("in-3"), { ...original("in-4"), streamingBehavior: "followUp" }],
			async (_opened, session) => deepStrictEqual(waiting(session), ["in-2", "in-4"])),
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an automated input behind a turn that meets a stated limit is refused (senpi#6868)",
		run: (m) => limited(m, "steer", [automated("in-1")], async (_opened, session) => deepStrictEqual(waiting(session), [])),
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+				.peekQueuedMessages({ all: true })", lines: 3 },
	{ file: PATCH, anchor: "+				!input.clientMessageId.startsWith(TUI_INPUT_ID_PREFIX) &&", lines: 2 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "first-queued-only", pattern: /\{ all: true \}/g, replace: () => "" },
	{ name: "receipt-negated", pattern: /=> this\._originalInputs/g, replace: () => "=> !this._originalInputs" },
	{ name: "receipt-ignored", pattern: /this\._originalInputs\.has\(queued\)/g, replace: () => "true" },
	{ name: "id-lost", pattern: /\.clientMessageId\),/g, replace: () => ".clientMessageId?.concat(\"-\"))," },
	{ name: "kept-refused", pattern: /!kept\.has\(input\.clientMessageId\)/g, replace: () => "true" },
	{ name: "others-kept", pattern: /!kept\.has/g, replace: () => "kept.has" },
	{ name: "and-to-or", pattern: / &&$/g, replace: () => " ||" },
];
