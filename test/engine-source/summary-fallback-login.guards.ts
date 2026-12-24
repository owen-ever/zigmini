import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { patchedSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";
import { checkpointOf, failureOf, settle } from "./compaction-recovery.guards.ts";
import { API_KEY, FIRST, LIMITED, LOGIN, type LoginOptions, type LoginSession, loginSessions, type Modules, NOBODY_LEFT, OVERLOADED, PRIMARY, type Refusal, SECOND } from "./upstream-fallback-login.guards.ts";

// Operator decision (2026-12-23): another model may write a summary the first one failed at (senpi#9320), but never one of a
// provider that has neither a login nor an API key. compaction-port, compaction-recovery and compaction-long-context rewrote
// that choice (agent-session.ts `_resolveCompactionModel` and the candidate loop of `_executeCompaction`), so these guards run
// on the engine with the patches up to fallback-restore, the last one of the group. The sessions are those of
// upstream-fallback-login.guards.ts: the engine's own catalog, login check and chain. The choice behind the builtin compaction
// extension, which asks another model only after a limit, is held in compaction-recovery.guards.ts, with its mutants.
const LAST = "fallback-restore";
const GROUP = "the model that writes a failed summary";

export const load = async (src: string, root: string): Promise<Modules> => loginSessions(await patchedSource(src, root, "senpi", LAST));

const messagesOf = (branch: readonly Fields[]): Fields[] => branch.filter((entry) => entry.type === "message");
type Fields = Record<string, unknown>;
interface Outcome { readonly asked: readonly string[]; readonly settled: Awaited<ReturnType<typeof settle>>; readonly checkpoint: Fields | undefined }

/** Two turns, then a compaction whose chosen model refuses the summary. */
const compactAfter = (m: Modules, logins: LoginOptions["logins"], refusal: Refusal, check: (outcome: Outcome) => void): Promise<void> =>
	m.withLogins({
		logins: { anthropic: API_KEY, ...logins },
		// The chosen summary model is the session's own, so the chain under test is the one that follows it.
		compaction: { model: PRIMARY, keepRecentTokens: 1, reserveTokens: 4096 },
	}, async ({ session, asked, refuse }: LoginSession) => {
		await session.prompt("a longer question about the build");
		await session.prompt("the same question again");
		await session.waitForIdle();
		deepStrictEqual(asked, [PRIMARY, PRIMARY]);
		const before = messagesOf(await session.sessionManager.getBranch());
		refuse(PRIMARY, refusal);
		const settled = await settle(() => session.compact());
		const branch = await session.sessionManager.getBranch();
		deepStrictEqual(messagesOf(branch), before, "the conversation's own records changed");
		// One model may be asked twice: the history and the start of the last turn are two requests.
		check({ asked: [...new Set(asked.slice(2))], settled, checkpoint: checkpointOf(branch) });
	});

function assertWrittenBy(outcome: Outcome, model: string): void {
	strictEqual(outcome.settled.error, undefined);
	deepStrictEqual(outcome.asked, [PRIMARY, model]);
	ok(String(outcome.checkpoint?.summary).includes(`written by ${model}`));
	strictEqual((outcome.checkpoint?.details as Fields | undefined)?.requestedProvider, model.slice(0, model.indexOf("/")));
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: `${GROUP}: a provider with neither a login nor a key is passed over for the next one that has a login`,
		async run(m) {
			for (const refusal of [OVERLOADED, LIMITED])
				await compactAfter(m, { "chatgpt-subscription": LOGIN }, refusal, (outcome) => assertWrittenBy(outcome, SECOND));
		},
	},
	{
		name: `${GROUP}: a provider with only a saved API key counts as signed in`,
		async run(m) {
			for (const refusal of [OVERLOADED, LIMITED])
				await compactAfter(m, { moonshotai: API_KEY, "chatgpt-subscription": LOGIN }, refusal, (outcome) => assertWrittenBy(outcome, FIRST));
		},
	},
	{
		// Only the outage: after a limit the engine looks through its whole catalog, where a cloud login of this Mac could
		// serve. compaction-recovery.guards.ts holds that case on a catalog of its own.
		name: `${GROUP}: with no signed-in provider left nobody else is asked, the first error stays and no summary is stored`,
		async run(m) {
			for (const logins of NOBODY_LEFT)
				await compactAfter(m, logins, OVERLOADED, ({ asked, settled, checkpoint }) => {
					deepStrictEqual(asked, [PRIMARY]);
					const failure = failureOf(settled);
					deepStrictEqual([failure.kind, failure.provider, failure.error], ["provider", "anthropic", OVERLOADED.errorMessage]);
					strictEqual(checkpoint, undefined);
				});
		},
	},
];
