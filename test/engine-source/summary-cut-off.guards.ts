import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import type { Guard } from "../fixtures/mutation.ts";
import {
	assistant, checkpointOf, compactRemotely, CUT_OFF, failed, failureOf, load as loadCompaction, type Modules, NO_RETRY, type OpenSession, PROVIDER,
	remoteEndpointReply, remoteStreamReply, settle, SMALL_KEEP, SUMMARY, talk, user, withExtension, withSession,
} from "./compaction-recovery.guards.ts";

// Operator decision (2026-12-23): a summary that was cut off in the middle never becomes the conversation's summary, on any
// path. compaction-port.guards.ts holds the check itself and the provider-side streams, compaction-recovery.guards.ts the
// step to another model after a limit. These guards run the paths around them on the engine with the patches up to
// fallback-restore, the last one that changes a summary: the engine's own summary (both parts of a split turn), the next
// model of the chain, the background summary, the three provider-side routes and the summary of a left branch. A summary a
// turn waits for has one more rule there (compaction-original): the cut-off text is dropped and a checkpoint without any
// model text takes its place, so the turn can go on; the conversation's records stay in the session file.
const LAST = "fallback-restore";
const CUT = assistant(CUT_OFF, "length");
const WHOLE = assistant(SUMMARY);
const DETERMINISTIC = "senpi.compaction.deterministic-fallback.v1";
const ONE_MODEL = [{ id: "m1" }];
const CHAIN = { ...NO_RETRY, fallbackChains: { [`${PROVIDER}/m1`]: [`${PROVIDER}/m2`] } };

type Fields = Record<string, unknown>;
/** What the branch summary guard uses of a real session besides the shared part. */
interface Tree {
	readonly sessionManager: { getLeafId(): string | null; getEntries(): Promise<Fields[]> };
	navigateTree(targetId: string, options: { readonly summarize: boolean }): Promise<{ readonly summaryEntry?: { readonly summary: string } }>;
}

export const load = (src: string, root: string): Promise<Modules> => loadCompaction(src, root, { name: LAST });

const noCutOffText = (value: unknown): void => strictEqual(JSON.stringify(value).includes("CUT OFF"), false, "the cut-off text was stored");
const branchOf = ({ session }: OpenSession): Promise<Fields[]> => session.sessionManager.getBranch();
const messagesOf = (branch: readonly Fields[]): Fields[] => branch.filter((entry) => entry.type === "message");

/** A compaction that must fail on a cut-off answer and leave the conversation as it was. */
async function assertRefused(open: OpenSession, answers: readonly Fields[], asked: readonly string[]): Promise<void> {
	const before = messagesOf(await branchOf(open));
	const earlier = open.asked().length;
	open.answer(...answers);
	strictEqual(failureOf(await settle(() => open.session.compact())).kind, "incomplete");
	deepStrictEqual(open.asked().slice(earlier), asked);
	const branch = await branchOf(open);
	strictEqual(checkpointOf(branch), undefined);
	deepStrictEqual(messagesOf(branch), before);
}
/** A compaction whose stored summary is the complete one. */
async function assertStored(open: OpenSession, answers: readonly Fields[], asked: readonly string[]): Promise<void> {
	const earlier = open.asked().length;
	open.answer(...answers);
	await open.session.compact();
	deepStrictEqual(open.asked().slice(earlier), asked);
	const checkpoint = checkpointOf(await branchOf(open));
	ok(String(checkpoint?.summary).includes("WHOLE SUMMARY"));
	noCutOffText(checkpoint);
}

/** A signal the engine gives; `came` waits for it at most 20 seconds. */
function signal(what: string): { readonly give: () => void; readonly came: () => Promise<void> } {
	let give = (): void => {};
	const given = new Promise<void>((resolve) => { give = resolve; });
	return {
		give: () => give(),
		async came() {
			let bound: ReturnType<typeof setTimeout> | undefined;
			const late = new Promise<never>((_, reject) => { bound = setTimeout(() => reject(new Error(`no signal: ${what}`)), 20_000); });
			try {
				await Promise.race([given, late]);
			} finally {
				clearTimeout(bound);
			}
		},
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the engine's own summary: a cut-off answer for the history or for the start of the last turn is refused and nothing changes",
		run: (m) => withSession(m, ONE_MODEL, { compaction: SMALL_KEEP, retry: NO_RETRY }, async (open) => {
			await talk(open);
			await assertRefused(open, [CUT], ["m1"]);
			await assertRefused(open, [WHOLE, CUT], ["m1", "m1"]);
			await assertStored(open, [WHOLE, WHOLE], ["m1", "m1"]);
		}),
	},
	{
		name: "the next model of the chain: its cut-off summary is refused and nothing changes",
		run: (m) => withSession(m, [...ONE_MODEL, { id: "m2" }], { compaction: SMALL_KEEP, retry: CHAIN }, async (open) => {
			await talk(open);
			await assertRefused(open, [failed("HTTP 503 service unavailable"), CUT], ["m1", "m2"]);
		}),
	},
	{
		name: "the next model of the chain: its complete summary replaces the cut-off one of the first model",
		run: (m) => withSession(m, [...ONE_MODEL, { id: "m2" }], { compaction: SMALL_KEEP, retry: CHAIN }, async (open) => {
			await talk(open);
			await assertStored(open, [CUT, WHOLE, WHOLE], ["m1", "m2", "m2"]);
		}),
	},
	{
		name: "a background summary that was cut off changes nothing, and the turn that takes it over stores a checkpoint without its text",
		async run(m) {
			const ended = signal("the background summary ended");
			await withExtension(m, { enabled: true, tokens: 99_000, turns: 8, reply: CUT, onBackgroundEnd: ended.give }, async (extension) => {
				const before = structuredClone(extension.entries);
				await extension.fire("agent_end", { messages: [], willRetry: false, aborted: false });
				await ended.came();
				strictEqual(extension.requests(), 1);
				deepStrictEqual(extension.entries, before);
				await extension.fire("before_agent_start", { prompt: "next" });
				strictEqual(extension.requests(), 1, "the failed background summary was not taken over");
				deepStrictEqual(extension.entries.slice(0, before.length), before);
				strictEqual((checkpointOf(extension.entries)?.details as Fields | undefined)?.schema, DETERMINISTIC);
				noCutOffText(extension.entries);
			});
		},
	},
	{
		name: "a background summary that is complete becomes the conversation's summary",
		async run(m) {
			const applied = signal("the background summary was applied");
			await withExtension(m, { enabled: true, tokens: 99_000, turns: 8, reply: WHOLE, onApplied: applied.give }, async (extension) => {
				await extension.fire("agent_end", { messages: [], willRetry: false, aborted: false });
				await applied.came();
				strictEqual(extension.requests(), 1);
				ok(String(checkpointOf(extension.entries)?.summary).includes("WHOLE SUMMARY"));
			});
		},
	},
	{
		name: "a summary that a turn waits for: a cut-off answer is dropped for a checkpoint without its text, a complete one is used",
		async run(m) {
			for (const reply of [CUT, assistant(CUT_OFF, "aborted"), WHOLE]) {
				await withExtension(m, { enabled: true, tokens: 99_000, turns: 8, reply }, async (extension) => {
					const before = structuredClone(extension.entries);
					await extension.fire("before_agent_start", { prompt: "next" });
					strictEqual(extension.requests(), 1);
					deepStrictEqual(extension.entries.slice(0, before.length), before);
					const checkpoint = checkpointOf(extension.entries);
					ok(checkpoint, "no checkpoint");
					strictEqual((checkpoint.details as Fields).schema === DETERMINISTIC, reply !== WHOLE);
					strictEqual(String(checkpoint.summary).includes("WHOLE SUMMARY"), reply === WHOLE);
					noCutOffText(checkpoint);
				});
			}
		},
	},
	{
		// compactRemotely also checks that the session's records stay as they were.
		name: "a provider-side summary, on each of its three routes: a cut-off answer is refused after one request, a complete one is used",
		async run(m) {
			const cases = [
				["v2", remoteStreamReply("v2", "length"), remoteStreamReply("v2")],
				["websocket", remoteStreamReply("websocket", "length"), remoteStreamReply("websocket")],
				["endpoint", remoteEndpointReply({ status: "incomplete" }), remoteEndpointReply()],
			] as const;
			for (const [route, cut, whole] of cases) {
				const refused = await compactRemotely(m, route, user("Only words."), [cut]);
				deepStrictEqual([refused.status.status, refused.status.failure?.kind, refused.requests.length], ["failed", "incomplete", 1], route);
				strictEqual((await compactRemotely(m, route, user("Only words."), [whole])).status.status, "accepted", route);
			}
		},
	},
	{
		// Upstream's own check (branch-summarization.ts, getSummarizationFailure): no gateway patch has a line in it.
		name: "the summary of a branch that is left: a cut-off answer leaves the session where it was, a complete one is stored",
		run: (m) => withSession(m, ONE_MODEL, { compaction: SMALL_KEEP, retry: NO_RETRY }, async (open) => {
			await talk(open);
			const tree = open.session as unknown as Tree;
			const target = messagesOf(await branchOf(open)).find((entry) => (entry.message as Fields).role === "assistant");
			ok(target, "no answer to go back to");
			const leaf = tree.sessionManager.getLeafId();
			const before = structuredClone(await tree.sessionManager.getEntries());
			open.answer(CUT);
			await rejects(tree.navigateTree(String(target.id), { summarize: true }), /incomplete/);
			strictEqual(tree.sessionManager.getLeafId(), leaf);
			deepStrictEqual(await tree.sessionManager.getEntries(), before);
			open.answer(WHOLE);
			const { summaryEntry } = await tree.navigateTree(String(target.id), { summarize: true });
			ok(summaryEntry?.summary.includes("WHOLE SUMMARY"));
		}),
	},
];
