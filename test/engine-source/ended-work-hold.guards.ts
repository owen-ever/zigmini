import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { call, connect, connected, type Connection, fn, loadConnection, type Loose, type Modules } from "../fixtures/engine-source-connection.ts";
import { patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 768, the ended-work-hold patch. A work that reported its end kept working: its goal, watches and sub tasks started further turns
// that nobody asked for. The gateway holds such a session with `interrupt { background: "hold" }`: the engine's own stop() without a
// person's connection, and without the clearing of the queue and the background work that "session" (agent-isolation-t18) does.
// The guards run a real session on the scripted model behind the engine's RPC handler.
export type { Modules };
const NAME = "ended-work-hold";
const GOAL = "core/extensions/builtin/goal/index.ts";
const JOBS = "core/run-background-jobs.ts";
const SCHEMA = "modes/rpc/method-classes-schema.ts";
const VALIDATION = "modes/rpc/pause-command-validation.ts";
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> => loadConnection(src, root, NAME, [GOAL, JOBS, SCHEMA, VALIDATION], options);

const HOLD = { type: "interrupt", background: "hold" };
const RELEASE = { type: "resume_session", mode: "release" };
const requests = (c: Connection): readonly unknown[] => c.faux.getCallLog().map(({ context }) => context.messages);
const has = (messages: unknown, text: string): boolean => JSON.stringify(messages).includes(text);
const lifecycle = async (c: Connection): Promise<unknown> => ((await c.data({ type: "get_state" })).lifecycle as Loose | undefined)?.state;
const count = (c: Connection, type: string): number => c.records.filter((record) => record.type === type).length;

/** A model answer that waits until `release`; `asked` settles when its request arrives. */
function parked(c: Connection, text: string) {
	const asked = Promise.withResolvers<void>(), released = Promise.withResolvers<void>();
	return { asked: asked.promise, release: () => released.resolve(), answer: async () => { asked.resolve(); await released.promise; return c.say(text); } };
}
/** Sends an interrupt that ends the turn waiting in `turn`: the scripted model sees the abort only when its answer comes. */
async function interrupt(c: Connection, turn: ReturnType<typeof parked>, command: Loose): Promise<Loose> {
	const answer = c.send(command);
	try { await Promise.race([c.next("the hold", (record) => record.type === "session_paused"), answer]); } finally { turn.release(); }
	return await answer;
}

/** A turn that waits at the model, an input queued behind it and a background job of each kind; `stopped` names the jobs asked to stop. */
async function busy(c: Connection, m: Modules) {
	const turn = parked(c, "first done");
	c.faux.setResponses([turn.answer, c.say("later")]);
	await c.data({ type: "prompt", message: "first" });
	await turn.asked;
	await c.data({ type: "prompt", message: "QUEUED", streamingBehavior: "followUp", clientInputId: "queued-1" });
	const stopped: string[] = [];
	call(c.session, "registerRunBackgroundJob", { kind: "bash", id: "bash_1", stop: async () => { stopped.push("bash_1"); } });
	const drop = call(m.at(JOBS).ownedExecution, "register", c.session.sessionId, "terminal",
		async () => { stopped.push("watch_1"); return { stopped: [{ id: "watch_1" }], failed: [] }; }) as () => void;
	const queued = () => (call(c.session, "getQueuedInputs") as { readonly clientMessageId?: string }[]).map((input) => input.clientMessageId);
	return { turn, stopped, queued, drop };
}
const onBusy = (command: Loose, check: (c: Connection, answer: Loose, running: Awaited<ReturnType<typeof busy>>) => Promise<void>) =>
	connected({}, async (c, m) => {
		const running = await busy(c, m);
		try { await check(c, await interrupt(c, running.turn, command), running); } finally { running.drop(); }
	});

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a hold ends the turn an active goal started by itself, no other one starts, and after the release the next instruction runs",
		run: connected({ extensions: [GOAL] }, async (c, m) => {
			const self = parked(c, "self-started turn done");
			c.faux.setResponses([fn(m.ai, "fauxAssistantMessage")([fn(m.ai, "fauxToolCall")("create_goal", { objective: "Keep going" }, { id: "goal-1" })], { stopReason: "toolUse" }),
				c.say("reported"), self.answer, c.say("another self-started turn")]);
			await c.data({ type: "prompt", message: "work" });
			await self.asked;
			const reported = c.records.findIndex((record) => record.type === "agent_end");
			strictEqual((await interrupt(c, self, HOLD)).success, true);
			await c.session.waitForIdle();
			await (c.session as unknown as { waitForSettledSessionWork(): Promise<void> }).waitForSettledSessionWork();
			deepStrictEqual(c.records.slice(reported + 1).filter((record) => record.type === "agent_end").map((record) => record.aborted), [true]);
			deepStrictEqual([requests(c).length, c.session.isIdle, await lifecycle(c)], [3, true, "paused"]);

			const next = parked(c, "next done");
			c.faux.setResponses([next.answer]);
			strictEqual((await c.data(RELEASE)).turnStarted, false);
			strictEqual(requests(c).length, 3);
			strictEqual((await c.data({ type: "prompt", message: "NEXT INSTRUCTION" })).heldAsNotice, undefined);
			await next.asked;
			ok(has(requests(c)[3], "NEXT INSTRUCTION"));
			// The goal is active again and would go on after this turn, so the session is held before it ends.
			await interrupt(c, next, HOLD);
		}),
	},
	{
		name: "a hold keeps the queued input, the background job and the watch, and the queued input runs after the release",
		run: onBusy(HOLD, async (c, answer, { stopped, queued }) => {
			strictEqual(answer.success, true, String(answer.error));
			deepStrictEqual([(answer.data as Loose).interrupted, (answer.data as Loose).background], [true, undefined]);
			deepStrictEqual([queued(), stopped, requests(c).length, await lifecycle(c)], [["queued-1"], [], 1, "paused"]);
			await c.data(RELEASE);
			await c.data({ type: "prompt", message: "NEXT INSTRUCTION" });
			await c.session.waitForIdle();
			deepStrictEqual([has(requests(c).at(-1), "QUEUED"), has(requests(c).at(-1), "NEXT INSTRUCTION"), queued()], [true, true, []]);
		}),
	},
	{
		name: "an idle session is held, too: what is sent into it starts no turn until the release",
		run: connected({}, async (c) => {
			c.faux.setResponses([c.say("one"), c.say("two")]);
			deepStrictEqual(await c.data(HOLD), { interrupted: false });
			strictEqual((await c.data({ type: "prompt", message: "lost" })).heldAsNotice, true);
			await c.session.waitForIdle();
			strictEqual(requests(c).length, 0);
			await c.data(RELEASE);
			await c.data({ type: "prompt", message: "NEXT INSTRUCTION" });
			await c.session.waitForIdle();
			strictEqual(has(requests(c)[0], "NEXT INSTRUCTION"), true);
		}),
	},
	{
		name: "a held session that is closed and opened again stays held, and a release lets the next instruction run",
		async run(m) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-ended-hold-"));
			const file = join(dir, "session.jsonl");
			try {
				await connected({}, async (c) => {
					c.faux.setResponses([c.say("reported")]);
					await c.data({ type: "prompt", message: "work" });
					await c.session.waitForIdle();
					strictEqual((await c.send(HOLD)).success, true);
					cpSync(String(call(c.session.sessionManager, "getSessionFile")), file);
				})(m);
				const c = await connect(m, { sessionFile: file });
				try {
					c.faux.setResponses([c.say("again")]);
					strictEqual(await lifecycle(c), "paused");
					strictEqual((await c.data({ type: "prompt", message: "lost" })).heldAsNotice, true);
					await c.session.waitForIdle();
					strictEqual(requests(c).length, 0);
					await c.data(RELEASE);
					await c.data({ type: "prompt", message: "NEXT INSTRUCTION" });
					await c.session.waitForIdle();
					strictEqual(has(requests(c)[0], "NEXT INSTRUCTION"), true);
				} finally { await c.close(); }
			} finally { rmSync(dir, { recursive: true, force: true }); }
		},
	},
	{
		name: "a record of a remote connection may name the hold",
		run(m) { deepStrictEqual(fn(m.at(SCHEMA), "validateRpcInboundRecord")({ ...HOLD, sessionId: "s" }), { ok: true }); },
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a user Stop of the whole session still clears the queue and stops the background job and the watch",
		run: onBusy({ type: "interrupt", background: "session" }, async (c, answer, { stopped, queued }) => {
			deepStrictEqual(answer.data, { interrupted: true, turnId: (answer.data as Loose).turnId, cancelledInputs: ["queued-1"],
				background: { stopped: [{ kind: "bash", id: "bash_1" }, { kind: "terminal", id: "watch_1" }], failed: [] } });
			deepStrictEqual([queued(), stopped, await lifecycle(c)], [[], ["bash_1", "watch_1"], "paused"]);
		}),
	},
	{
		name: "an interrupt with background \"stop\" or without background ends the turn and holds nothing",
		async run(m) {
			for (const [command, stops] of [[{ type: "interrupt" }, []], [{ type: "interrupt", background: "stop" }, ["bash_1"]]] as const) {
				await onBusy(command, async (c, answer, { stopped }) => {
					strictEqual((answer.data as Loose).interrupted, true);
					deepStrictEqual([stopped, count(c, "session_paused")], [stops, 0]);
				})(m);
			}
		},
	},
	{
		name: "a person's Stop still needs a person's connection",
		run: connected({}, async (c) => {
			const answer = await c.send({ type: "interrupt", intent: "stop" });
			deepStrictEqual([answer.success, String(answer.error).startsWith("stop_requires_interactive_client"), count(c, "session_paused")], [false, true, 0]);
		}),
	},
	{
		name: "another background value is refused with the prefix the gateway reads, and the terminal endpoint takes no hold",
		run(m) {
			for (const refused of [fn(m.at(VALIDATION), "validatePauseCommand")({ type: "interrupt", background: "all" }), fn(m.at(VALIDATION), "interruptBackgroundError")("hold")])
				ok(String(refused).startsWith("background must be "), String(refused));
		},
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS = BEHAVIOR_GUARDS;

const PATCH = patchFile("senpi", NAME);
// Every added line with code but the TypeScript type, which the engine's own type check holds against the schema.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\t\t\t\tif (command.intent === \"stop\" || command.background === \"hold\") {", lines: 1 },
	{ file: PATCH, anchor: "+\t\tbackground: Opt(literals(\"stop\", \"session\", \"hold\")),", lines: 1 },
	{ file: PATCH, anchor: "+\tif (value.type === \"interrupt\" && value.background !== \"hold\") {", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "other-background", pattern: /"hold"/g, replace: () => '"session"' },
	{ name: "hold-not-checked", pattern: / && value\.background !== "hold"/g, replace: () => "" },
	{ name: "hold-not-taken", pattern: / \|\| command\.background === "hold"/g, replace: () => "" },
	{ name: "every-interrupt-holds", pattern: /command\.intent === "stop" \|\| command\.background === "hold"/g, replace: () => "true" },
];
