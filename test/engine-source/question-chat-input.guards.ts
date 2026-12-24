import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { call, connected, type Connection, fn, loadConnection, type Loose, type Modules, within } from "../fixtures/engine-source-connection.ts";
import type { Guard } from "../fixtures/mutation.ts";

// The question-chat-input patch (operator decisions 2026-12-23 and 2026-12-24): since senpi#3774 and senpi#3786 any message
// that arrives while a required question waits becomes its answer, a chat message as well as one of another session. The
// gateway shows the question as a card, and only the card's answer may end it. The patch leaves the handler out instead of
// naming the senders it skips, so a sender that a later engine adds cannot answer either. A message is queued or starts a turn,
// as on 5.1.79. The guards drive a real session through the engine's RPC connection on the scripted model. The patch only
// removes code, so it has no line a mutation could change.
export type { Modules };
const NAME = "question-chat-input";
const ASK = "core/extensions/builtin/ask-user";
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> =>
	loadConnection(src, root, NAME, [], options);

const CALL = "call-1";
const CHAT = "How is the build going?";
/** The gateway marks its input with its own id; any other client sends none. */
const CLIENTS: readonly (readonly [string, Loose])[] = [["the gateway", { clientInputId: "chat-1" }], ["any other client", {}]];
const ANSWERED = { selected: ["SQLite"] };
/** The three ways a chat message arrives during a run, and the same three when they may start a turn. */
const RUNNING: readonly Loose[] = [{ type: "prompt", streamingBehavior: "steer" }, { type: "steer" }, { type: "follow_up" }];
const IDLE: readonly Loose[] = [{ type: "prompt" }, { type: "steer", whenIdle: "start" }, { type: "follow_up", whenIdle: "start" }];
const asking = (run: (c: Connection, m: Modules) => Promise<void>) => connected({ capabilities: ["question"], extensions: [`${ASK}/index.ts`] }, run);

const openQuestions = async (c: Connection): Promise<unknown[]> =>
	((await c.data({ type: "get_state" })).pendingQuestions as Loose[] | undefined ?? []).map(({ toolCallId }) => toolCallId);
const resolutions = (c: Connection): Loose[] => c.records.filter((record) => record.type === "question_resolved");
const idle = (c: Connection): Promise<void> => within("the idle session", c.session.waitForIdle());
const questionId = (question: Loose): string => (question.questions as { id: string }[])[0]!.id;
const lastRequest = (c: Connection): Loose[] => c.faux.getCallLog().at(-1)!.context.messages as Loose[];
const text = (value: unknown): string => JSON.stringify(value);

/** Starts a run that waits in a required question. */
async function waiting(c: Connection): Promise<Loose> {
	c.faux.setResponses([c.ask(CALL, true), c.say("one"), c.say("two")]);
	await c.data({ type: "prompt", message: "ask me", clientInputId: "start" });
	const question = await c.question();
	strictEqual(question.waitForAnswer, true);
	return question;
}

interface Pending { readonly pending: { readonly state: string }; readonly completion: Promise<Loose> }
/** Asks a required question again in the idle session, as the open of a session does after a restart. */
function askedAgain(c: Connection, m: Modules) {
	const answers: ((response: object) => void)[] = [];
	const delivered: unknown[] = [];
	const { sessionId } = c.session;
	fn(m.at(`${ASK}/resume.ts`), "resumeDanglingQuestion")(
		{ appendEntry() {}, events: { emit() {} }, sendUserMessage: (content: unknown) => { delivered.push(content); } },
		{
			sessionManager: { getSessionId: () => sessionId }, getAskUserSettings: () => ({ timeoutMinutes: 30 }), isIdle: () => true,
			ui: { notify() {}, question: () => new Promise<object>((resolve) => { answers.push(resolve); }) },
		},
		[{ type: "message", message: c.ask(CALL, true) }],
	);
	const [entry] = fn(m.at(`${ASK}/registry.ts`), "getPendingQuestions")(sessionId) as Pending[];
	ok(entry !== undefined && answers.length === 1, "the question was not asked again");
	return { entry, delivered, answer: answers[0]! };
}

interface Admission { readonly turnEpoch: unknown; admit(delivery: object): { readonly kind: string } }
/** Delivers a message of another session, and waits until the engine has offered it to its input handlers. */
async function deliver(c: Connection, deliverAs: "steer" | "followUp"): Promise<string> {
	const session = c.session as unknown as Loose & { readonly externalAdmission: Admission };
	const offer = session._offerDeliveryAsInput as (...args: unknown[]) => Promise<void>;
	const offered = Promise.withResolvers<void>();
	session._offerDeliveryAsInput = (...args: unknown[]) => {
		const done = offer.apply(session, args);
		done.then(offered.resolve, offered.reject);
		return done;
	};
	const { kind } = session.externalAdmission.admit({
		delivery_id: "delivery-1", text: CHAT, deliverAs, expected_turn_id: session.externalAdmission.turnEpoch,
		sender: { kind: "external", platform: "probe", author: "another session" },
	});
	await within("the offer of the delivery", offered.promise);
	return kind;
}

/** The question is still open after the message; the card's answer ends it, and the model reads the message on its own. */
async function onlyItsCardAnswers(c: Connection, question: Loose): Promise<void> {
	deepStrictEqual(await openQuestions(c), [CALL]);
	deepStrictEqual(resolutions(c), []);
	await c.answer(question.id, { answers: { [questionId(question)]: ANSWERED } });
	await idle(c);
	deepStrictEqual(resolutions(c).map(({ id, outcome }) => ({ id, outcome })), [{ id: question.id, outcome: "answered" }]);
	const messages = lastRequest(c);
	const result = messages.find(({ role, toolCallId }) => role === "toolResult" && toolCallId === CALL);
	match(text(result), /SQLite/);
	strictEqual(text(result).includes(CHAT), false);
	strictEqual(messages.filter((message) => message.role === "user" && text(message.content).includes(CHAT)).length, 1);
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	...CLIENTS.flatMap(([client, mark]) => RUNNING.map((command): Guard<Modules> => ({
		name: `a ${String(command.type)} of ${client} during a required question is queued, and only the card's answer ends the question`,
		run: asking(async (c) => {
			const question = await waiting(c);
			strictEqual((await c.data({ ...command, ...mark, message: CHAT })).disposition, "queued");
			await onlyItsCardAnswers(c, question);
		}),
	}))),
	...(["steer", "followUp"] as const).map((lane): Guard<Modules> => ({
		name: `a message of another session (${lane}) during a required question waits, and only the card's answer ends the question`,
		run: asking(async (c) => {
			const question = await waiting(c);
			strictEqual(await deliver(c, lane), lane === "steer" ? "steered" : "queued");
			await onlyItsCardAnswers(c, question);
		}),
	})),
	...CLIENTS.flatMap(([client, mark]) => IDLE.map((command): Guard<Modules> => ({
		name: `a ${String(command.type)} of ${client} to an idle session with a required question open starts a turn, and the question stays open for its own answer`,
		run: asking(async (c, m) => {
			const { entry, delivered, answer } = askedAgain(c, m);
			c.faux.setResponses([c.say("one")]);
			strictEqual((await c.data({ ...command, ...mark, message: CHAT })).disposition, "started");
			await idle(c);
			ok(text(lastRequest(c)).includes(CHAT), "the model did not read the message");
			strictEqual(entry.pending.state, "pending");
			deepStrictEqual(delivered, []);
			answer({ status: "answered", answers: { q1: ANSWERED }, unanswered: [] });
			strictEqual((await within("the answer", entry.completion)).status, "answered");
			strictEqual(delivered.length, 1);
			ok(text(delivered).includes("SQLite") && !text(delivered).includes(CHAT));
		}),
	}))),
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a message an extension puts in (a child task's result, a monitor, a goal) during a required question is queued, and only the card's answer ends the question",
		run: asking(async (c) => {
			const question = await waiting(c);
			await call(c.session, "sendUserMessage", CHAT, { deliverAs: "steer" });
			await onlyItsCardAnswers(c, question);
		}),
	},
	{
		name: "an optional question is answered by no message, whoever sends it, in a run and in an idle session",
		run: asking(async (c) => {
			const entered = Promise.withResolvers<void>();
			const go = Promise.withResolvers<void>();
			const held = async () => { entered.resolve(); await go.promise; return c.say("asked"); };
			c.faux.setResponses([c.ask(CALL, false), held, ...Array.from({ length: 12 }, () => c.say("next"))]);
			await c.data({ type: "prompt", message: "ask me", clientInputId: "start" });
			strictEqual((await c.question()).waitForAnswer, false);
			await within("the model's next step", entered.promise);
			let sent = 0;
			const send = async (commands: readonly Loose[], disposition: string, after: () => Promise<void>) => {
				for (const sender of ["gateway", "other"]) for (const command of commands) {
					const id = sender === "gateway" ? { clientInputId: `chat-${++sent}` } : {};
					strictEqual((await c.data({ ...command, ...id, message: CHAT })).disposition, disposition, `${sender} ${String(command.type)}`);
					await after();
					deepStrictEqual(await openQuestions(c), [CALL]);
				}
			};
			await send(RUNNING, "queued", async () => {});
			go.resolve();
			await idle(c);
			await send(IDLE, "started", () => idle(c));
			deepStrictEqual(resolutions(c), []);
		}),
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...PATCH_GUARDS,
	...KEPT_GUARDS,
	{
		name: "the patch changes the question's extension only",
		run: ({ targets }) => deepStrictEqual(targets, [`packages/coding-agent/src/${ASK}/extension.ts`]),
	},
];
