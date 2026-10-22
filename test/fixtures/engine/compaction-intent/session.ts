import type { Entry, Message, Model, Result } from "./transcript.ts";
import { CORE, K } from "./sources.ts";
import type { evaluator } from "./evaluator.ts";

type Engine = ReturnType<typeof evaluator>;
type Preparation = { readonly messagesToSummarize: readonly Message[]; readonly turnPrefixMessages: readonly Message[]; readonly previousSummary?: string; readonly isSplitTurn?: boolean; readonly firstKeptEntryId: string; readonly tokensBefore: number; readonly settings: object };
export type Event = { readonly type: string; readonly accepted?: boolean; readonly failure?: { readonly kind: string }; readonly result?: Result };
export async function execute(engine: Engine, entries: Entry[], options: {
	readonly model: Model; readonly keep: number; readonly pending?: Message;
	readonly produce: (preparation: Preparation, branch: readonly Entry[]) => Promise<Result | undefined>;
}) {
	const session = engine.module<{ buildSessionContext(entries: readonly Entry[]): { messages: Message[] } }>(CORE + "session-manager.js");
	const compaction = engine.module<{ prepareCompaction: unknown; estimateTokens(message: Message): number }>(CORE + "compaction/compaction.js");
	const lifecycle = engine.module<{ CompactionLifecycleCoordinator: new () => object }>(CORE + "compaction/lifecycle.js");
	const speculative = engine.module<Record<string, unknown>>(K + "speculative.js");
	const recovery = engine.module<Record<string, unknown>>(K + "rejected-recovery.js");
	const methods = engine.methods<{
		_executeCompaction(this: object, request: object): Promise<{ readonly accepted: boolean; readonly failure?: { readonly kind: string }; readonly result?: Result }>;
	}>(["_executeCompaction", "_rejectCompaction", "_wouldCompactionOverflow"], {
		...speculative, ...recovery, prepareCompaction: compaction.prepareCompaction, randomUUID: () => "public-request",
		cursorOverflowCompactionSettings: <T>(value: T) => value,
		supportsConfigurationUpdate: () => false, isCompactionOwnedPreCompactDiagnostic: () => false,
		estimateMessagesTokens: (messages: readonly Message[]) => messages.reduce((sum, message) => sum + compaction.estimateTokens(message), 0),
	});
	const events: Event[] = [];
	const producerFailures: string[] = [];
	const counts = { invalidate: 0, success: 0 };
	const settings = { enabled: true, reserveTokens: 16384, keepRecentTokens: options.keep };
	const controller = new AbortController();
	const holder = {
		...methods, model: options.model, agent: { state: { messages: session.buildSessionContext(entries).messages } },
		_messageRevision: 0, _messageEndsAwaitingPersistence: new Set<Message>(), _assistantsPendingAtCompaction: new Set<Message>(),
		_compactionLifecycle: new lifecycle.CompactionLifecycleCoordinator(), _sessionWorkBarrier: { begin: () => () => {} },
		_ownsCompactionController: () => true, _getCompactionSettings: () => settings, _limitsModel: () => options.model,
		_compactionAbortController: controller, _incrementMessageRevision: () => { holder._messageRevision++; },
		_onCompactionContextChanged: async () => { counts.invalidate++; },
		_emit: (event: Event) => events.push(event),
		sessionManager: {
			getBranch: () => entries.slice(), getEntry: (id: string) => entries.find((entry) => entry.id === id),
			buildSessionContext: () => session.buildSessionContext(entries),
			appendCompaction: (summary: string, firstKeptEntryId: string, tokensBefore: number, details: Result["details"]) => {
				const id = `public-compaction-${entries.length}`;
				entries.push({ type: "compaction", id, parentId: entries.at(-1)?.id ?? null, timestamp: new Date(20).toISOString(), summary, firstKeptEntryId, tokensBefore, details });
				return id;
			},
		},
		_extensionRunner: {
			hasHandlers: () => true,
			emit: async (event: { readonly type: string; readonly preparation: Preparation; readonly branchEntries: readonly Entry[] }) => {
				if (event.type === "session_compact") { counts.success += events.at(-1)?.accepted ? 1 : 0; return; }
				let compaction: Result | undefined;
				try { compaction = await options.produce(event.preparation, event.branchEntries); }
				catch (error) {
					if (error instanceof Error) producerFailures.push(error.message);
					throw error;
				}
				if (options.pending) { holder.agent.state.messages.push(options.pending); holder._messageEndsAwaitingPersistence.add(options.pending); }
				if (!compaction) throw new Error("public-compaction-no-result");
				return { compaction };
			},
		},
	};
	const before = structuredClone(holder.agent.state.messages);
	const sourceBefore = structuredClone(entries);
	const outcome = await holder._executeCompaction({ owner: "compaction", controller, reason: "manual", requestId: "public-request" });
	engine.check();
	return { ...outcome, before, after: holder.agent.state.messages, sourceBefore, sourceAfter: structuredClone(entries), events, counts, producerFailures };
}
