import { deepStrictEqual, match, notStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { COMPACTING, load, LONG, type Modules, NEVER, type Rig, Turns, turns, withRig } from "../fixtures/message-line.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 718 (the owner's messages reach the engine in the order they were stored, one at a time) and bug 720
// (a message the engine refuses while it summarizes the conversation goes again, in its place). node:assert is used so a killed
// mutant does not fail the test.

export { load };
export type { Modules };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "private drainLine(convId: string)" },
	{ file: "src/hub.ts", anchor: "private async walkLine(convId: string)" },
	{ file: "src/hub.ts", anchor: "private async awaitAnswer(convId: string" },
	{ file: "src/hub.ts", anchor: "private async writtenPlace(convId: string" },
	{ file: "src/hub.ts", anchor: "private async within<T>(" },
	{ file: "src/hub.ts", anchor: "private noteSummary(convId: string" },
	{ file: "src/hub.ts", anchor: "private watchSummary(convId: string" },
	{ file: "src/hub.ts", anchor: "private endSummary(convId: string" },
	{ file: "src/hub.ts", anchor: "if (line && input && messageSeq !== undefined && this.omoStatus", lines: 7 },
	{ file: "src/hub.ts", anchor: "const queued = state && data.input_id && state.ordered?.some(", lines: 13 },
	{ file: "src/hub.ts", anchor: "if (!rt.running && receipt?.disposition === \"queued\") void this.reconcileMainUsers(", lines: 1 },
	{ file: "src/omo/client.ts", anchor: "function goesAgain(error: unknown)" },
	{ file: "src/hub.ts", anchor: "if (line && messageSeq !== undefined && !retired", lines: 9 },
	{ file: "src/hub.ts", anchor: "if (messageSeq !== undefined && rt.stopMessages.delete(messageSeq))", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (blockingCompaction(event) && !rt.running) this.noteSummary", lines: 1 },
	{ file: "src/store.ts", anchor: "mainUserDispatched(conv: string, messageSeq: number): boolean" },
	{ file: "src/store.ts", anchor: "reopenMainUser(conv: string, messageSeq: number, reason: string): void" },
	{ file: "src/hub.ts", anchor: "if (input && !command) rt.unanswered.add(input);", lines: 2 },
	{ file: "src/hub.ts", anchor: "...(line && rt.responseInterrupt && !options.waited ?", lines: 1 },
	{ file: "src/hub.ts", anchor: "rt.responseInterrupt = data.state?.responseInterrupt", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (resumable && [...rt.unanswered].some(", lines: 3 },
	{ file: "src/hub.ts", anchor: "const sending = new Set(", lines: 1 },
	{ file: "src/hub.ts", anchor: "const onItsWay = !queued && sending.has(input.seq);", lines: 2 },
	{ file: "src/hub.ts", anchor: "if (input) this.inputAnswered(convId, input); // Before", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (!queued && !onItsWay && state?.isStreaming === false", lines: 2 },
	{ file: "src/hub.ts", anchor: "private inputAnswered(convId: string" },
	{ file: "src/hub.ts", anchor: "private endAnswerWaits(convId: string)" },
	{ file: "src/hub.ts", anchor: "private endWakeStart(convId: string" },
	{ file: "src/hub.ts", anchor: "private restartLine(convId: string)" },
	{ file: "src/hub.ts", anchor: "if (this.lines.has(convId)) return Promise.resolve();", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (!rt.running) rt.wakeStarting = input;", lines: 1 },
	{ file: "src/hub.ts", anchor: "this.endWakeStart(convId, input);", lines: 1 },
	{ file: "src/hub.ts", anchor: "this.endWakeStart(conv, rt.wakeStarting);", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (this.lines.has(convId) || rt.wakeStarting !== null) for", lines: 1 },
];

/** Tools bound for a message: the first bind takes longest, so sends that run side by side reach the engine in reverse. */
function slowFirstBind(t: Rig): void {
	let calls = 0;
	t.hub.attachCollaboration({ bind: async () => { await turns(Math.max(0, 9 - 3 * calls++)); }, retire() {}, gate: () => { throw new Error("unused"); } } as never);
}

/** A finished work wakes main: the gateway writes a context message that asks for a turn. */
function notify(t: Rig): void {
	const { work, command } = t.store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: "/sessions/w.jsonl",
		requestKey: "start", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } });
	t.store.recordWorkUpdate(work.id, { sourceKey: "done", kind: "completed", commandSeq: command.seq, summary: "done", details: {} });
	void t.hub.notifyWorkUpdates("main");
}

/** An idle conversation whose engine is starting the turn of a work notice until `started` settles. */
async function noticeStarts(t: Rig): Promise<{ model: Turns; started: ReturnType<typeof Promise.withResolvers<void>> }> {
	const started = Promise.withResolvers<void>();
	const model = t.engine.turns = new Turns(t.event, (text) => text === "notice" ? started.promise : Promise.resolve());
	await t.ready();
	await t.send("warm");
	await model.idle();
	notify(t);
	await turns();
	strictEqual(model.phase, "starting");
	return { model, started };
}

const kinds = (t: Rig, kind: string) => t.frames.filter((frame) => frame.data?.kind === kind);
const asks = (t: Rig, type: string) => t.asked.filter((asked) => asked === type).length;
/** A turn of the engine from its start to its end. */
const wholeTurn = async (t: Rig) => { for (const type of ["agent_start", "agent_end", "agent_settled"]) await t.event(type, { messages: [] }); await turns(); };
/** A message that is sent, read by the engine and answered in a turn of its own. */
async function ownTurn(t: Rig, text: string): Promise<void> {
	const count = t.wires.length + 1;
	void t.send(text);
	await t.written(count);
	await t.event("message_end", { message: { role: "user", content: [{ type: "text", text }], clientInputId: t.wires.at(-1)!.id } });
	await wholeTurn(t);
}
/** Sends `text`, which the engine does not answer, and lets two turns of later messages end. */
async function twoTurnsPast(t: Rig, text: string): Promise<void> {
	void t.send(text);
	await t.written(1);
	for (const later of ["two", "three"]) await ownTurn(t, later);
}
const released = (t: Rig) => t.frames.filter((frame) => frame.type === "main.input.handled").map((frame) => frame.data.reason);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "messages-written-together-reach-the-engine-in-the-order-they-were-stored", run: (m) => withRig(m, async (t) => {
		slowFirstBind(t);
		await t.ready();
		await Promise.all(["one", "two", "three"].map((text) => t.send(text)));
		deepStrictEqual(await t.written(3), ["one", "two", "three"]);
		deepStrictEqual(t.placed, ["one", "two", "three"], "the engine gave them their places in that order");
		deepStrictEqual(t.pending(), []);
		deepStrictEqual(t.errors(), []);
	}) },
	{ name: "a-message-from-before-the-connection-goes-ahead-of-a-newer-one", run: (m) => withRig(m, async (t) => {
		slowFirstBind(t);
		const opening = Promise.withResolvers<void>();
		t.engine.opening = opening.promise;
		await t.send("old one");
		await t.send("old two");
		await turns(3);
		strictEqual(t.wires.length, 0, "no engine yet");
		await t.ready();
		const newer = t.send("new");
		opening.resolve();
		await newer;
		deepStrictEqual(await t.written(3), ["old one", "old two", "new"]);
		await turns();
		deepStrictEqual(t.placed, ["old one", "old two", "new"], "each message once, in order");
	}) },
	{ name: "the-next-message-waits-for-the-engines-answer-and-not-for-its-queued-frame", run: (m) => withRig(m, async (t) => {
		const answer = Promise.withResolvers<void>();
		t.engine.reply = (text) => text === "one" ? { answer: answer.promise } : {};
		await t.ready();
		void t.send("one");
		await t.written(1);
		void t.send("two");
		await turns();
		strictEqual(t.wires.length, 1, "read, but not answered");
		deepStrictEqual(t.pending(), ["two"]);
		answer.resolve();
		await t.written(2);
		await turns();
		deepStrictEqual(t.placed, ["one", "two"]);
		deepStrictEqual(kinds(t, "user-input-receipt-unknown"), []);
	}) },
	...(["queued", "read into the transcript"] as const).map((shown): Guard<Modules> => ({
		name: `an-unanswered-message-the-engine-shows-${shown.replaceAll(" ", "-")}-lets-the-next-one-go`, run: (m) => withRig(m, async (t) => {
			t.engine.reply = (text) => text === "three" ? {} : { answer: NEVER };
			const hidden = new Set(["two"]);
			const ids = () => ["another", ...t.wires.filter((wire) => !hidden.has(wire.text)).map((wire) => wire.id)];
			if (shown === "queued") t.engine.state = () => ({ isStreaming: true, ordered: ids().map((id) => ({ text: "x", mode: "steer", clientInputId: id })) });
			else t.engine.entries = () => ids().map((id, index) => ({ type: "message", id: `e${index}`, parentId: index ? `e${index - 1}` : null, timestamp: new Date().toISOString(),
				message: { role: "user", content: [{ type: "text", text: "x" }], clientInputId: id } }));
			await t.ready();
			for (const text of ["one", "two", "three"]) void t.send(text);
			deepStrictEqual(await t.written(2), ["one", "two"]);
			deepStrictEqual(kinds(t, "user-input-receipt-unknown"), [], "the engine shows the first one");
			const asked = () => t.asked.filter((type) => type === "get_state").length;
			for (const from = asked(), end = performance.now() + 1500; asked() < from + 3 && performance.now() < end;) await turns(1);
			strictEqual(t.wires.length, 2, "the second one is nowhere yet, so the third could overtake it");
			strictEqual(kinds(t, "user-input-receipt-unknown").length, 1, "and the owner is told, once");
			hidden.clear();
			deepStrictEqual(await t.written(3), ["one", "two", "three"]);
			strictEqual(kinds(t, "user-input-receipt-unknown").length, 1);
		}, { messageLine: { ...LONG, answerMs: 10 } }),
	})),
	{ name: "a-message-left-in-the-queue-of-a-resting-engine-is-told-once-and-then-resumed", run: (m) => withRig(m, async (t) => {
		t.engine.reply = () => ({ disposition: "queued" });
		t.engine.state = () => ({ isStreaming: false, queueEpoch: "epoch-1", ordered: t.wires.map((wire) => ({ text: wire.text, mode: "steer", clientInputId: wire.id })) });
		await t.ready();
		void t.send("late");
		await t.shown("user-input-queued");
		await turns();
		const seq = t.frames.find((frame) => frame.type === "main.input")!.seq;
		deepStrictEqual(t.frames.filter((frame) => frame.type === "main.input.resume" || String(frame.data?.kind).startsWith("user-input-"))
			.map((frame) => [frame.type, frame.data.input_seq]), [["notice", seq], ["main.input.resume", seq]], "told before it is resumed");
		strictEqual(asks(t, "resume_queued_input"), 1);
		await t.event("agent_settled", { messages: [] });
		await turns();
		strictEqual(kinds(t, "user-input-queued").length, 1, "and not told again");
	}) },
	...(["before the answer", "after the answer"] as const).map((taken): Guard<Modules> => ({
		name: `a-queued-message-the-engine-took-by-itself-${taken.replaceAll(" ", "-")}-is-neither-told-nor-resumed`, run: (m) => withRig(m, async (t) => {
			const answer = Promise.withResolvers<void>();
			t.engine.reply = () => ({ disposition: "queued", answer: answer.promise });
			t.engine.state = () => ({ isStreaming: false, queueEpoch: "epoch-1", ordered: [] });
			t.engine.entries = () => t.wires.map((wire, index) => ({ type: "message", id: `e${index}`, parentId: null, timestamp: new Date().toISOString(),
				message: { role: "user", content: [{ type: "text", text: wire.text }], clientInputId: wire.id } }));
			await t.ready();
			void t.send("late");
			await t.written(1);
			if (taken === "after the answer") answer.resolve();
			else { await t.event("agent_start"); answer.resolve(); }
			await turns();
			if (taken === "after the answer") await t.event("agent_start");
			for (const type of ["agent_end", "agent_settled"]) await t.event(type, { messages: [] });
			await turns();
			deepStrictEqual(t.frames.filter((frame) => String(frame.data?.kind).startsWith("user-input-")), []);
			strictEqual(asks(t, "resume_queued_input"), 0);
			strictEqual(t.frames.filter((frame) => frame.type === "main.input.consumed").length, 1);
		}) })),
	{ name: "a-summary-that-runs-before-the-answer-is-not-counted", run: (m) => {
		let compacting = true, asked = 0;
		return withRig(m, async (t) => {
			const answer = Promise.withResolvers<void>();
			t.engine.reply = (text) => text === "one" ? { answer: answer.promise } : {};
			t.engine.state = () => { asked += 1; return { isCompacting: compacting }; };
			await t.ready();
			void t.send("one");
			void t.send("two");
			await t.written(1);
			const started = performance.now();
			for (const end = started + 1500; (asked < 6 || performance.now() < started + 90) && performance.now() < end;) await turns(1);
			strictEqual(t.wires.length, 1);
			deepStrictEqual(kinds(t, "user-input-receipt-unknown"), [], "three times the missing limit passed");
			compacting = false;
			answer.resolve();
			deepStrictEqual(await t.written(2), ["one", "two"]);
		}, { messageLine: { ...LONG, answerMs: 10, missingMs: 30 } });
	} },
	{ name: "a-summary-the-message-itself-started-stops-the-clock-until-it-ended", run: (m) => withRig(m, async (t) => {
		const answer = Promise.withResolvers<void>();
		t.engine.reply = (text) => text === "one" ? { answer: answer.promise } : {};
		await t.ready();
		void t.send("one");
		await t.written(1);
		void t.send("two");
		await t.event("compaction_start", { reason: "threshold", requestId: "a" });
		await Bun.sleep(100);
		deepStrictEqual(kinds(t, "user-input-receipt-unknown"), [], "twice the limit passed during the summary");
		const ended = performance.now();
		await t.event("compaction_end", { reason: "threshold", requestId: "a", accepted: true, result: {} });
		await t.shown("user-input-receipt-unknown");
		ok(performance.now() - ended >= 49, "the whole limit counts from its end");
		strictEqual(t.wires.length, 1);
		answer.resolve();
		deepStrictEqual(await t.written(2), ["one", "two"]);
	}, { messageLine: { ...LONG, answerMs: 50 } }) },
	{ name: "a-message-shown-nowhere-is-given-up-after-the-missing-limit-and-never-sent-twice", run: (m) => withRig(m, async (t) => {
		t.engine.reply = (text) => text === "one" ? { answer: NEVER } : {};
		await t.ready();
		const started = performance.now();
		void t.send("one");
		void t.send("two");
		const notice = await t.shown("user-input-receipt-unknown");
		strictEqual(t.wires.length, 1, "the owner is told at once, and the next message still waits");
		deepStrictEqual(await t.written(2), ["one", "two"]);
		ok(performance.now() - started >= 50, "not before the missing limit");
		const input = t.store.eventsAfter("main", 0, -1).find((event) => event.type === "main.input");
		strictEqual(notice.data.input_seq, input?.seq);
		strictEqual(notice.data.message_seq, (input?.data as { input_ref: { message_seq: number } }).input_ref.message_seq);
		await turns();
		strictEqual(kinds(t, "user-input-receipt-unknown").length, 1, "the second message was answered");
		await t.hub.recover();
		strictEqual(t.wires.length, 2, "what may have arrived is not sent again");
	}, { messageLine: { ...LONG, answerMs: 10, missingMs: 50 } }) },
	{ name: "an-engine-command-that-runs-long-holds-nobody-and-is-not-reported", run: (m) => withRig(m, async (t) => {
		t.engine.listCommands = () => Promise.resolve([{ name: "ask", source: "extension" }]);
		t.engine.reply = (text) => text === "/ask" ? { answer: NEVER } : {};
		await t.ready();
		void t.send("/ask");
		void t.send("two");
		deepStrictEqual(await t.written(2), ["/ask", "two"]);
		await turns();
		deepStrictEqual(kinds(t, "user-input-receipt-unknown"), []);
	}, { messageLine: { ...LONG, answerMs: 10 } }) },
	...(["the command list", "the tool binding", "the document input", "the lift of a Stop"] as const).map((step): Guard<Modules> => ({
		name: `an-engine-that-never-answers-${step.replaceAll(" ", "-")}-holds-only-that-message`, run: (m) => {
			const documents = { bindings: { bind: () => ({ identity: { sessionIncarnation: "i" }, secret: "s" }), setInput() {}, retire() {} }, lifecycleEpoch: () => 1 };
			return withRig(m, async (t) => {
				await t.ready();
				await t.send("warm");
				const first = step === "the command list" ? "/one" : "one";
				const late = Promise.withResolvers<unknown>();
				let held = 0;
				const once = <T>(value: T): Promise<T> => held++ === 0 ? late.promise as Promise<T> : Promise.resolve(value);
				switch (step) {
					case "the command list": t.engine.listCommands = () => once([]); break;
					case "the tool binding": t.hub.attachCollaboration({ bind: () => once(undefined), retire() {}, gate: () => { throw new Error("unused"); } } as never); break;
					case "the document input": t.engine.extension = (name) => name === "zgw.attachment_input" ? once({}) : Promise.resolve({}); break;
					case "the lift of a Stop": {
						// An agent's conversation, without the agent files its own rigs need: only prompt() reads this field here.
						const read = t.store.getConversation.bind(t.store);
						t.store.getConversation = (id) => { const conv = read(id); return conv && { ...conv, agentId: "agent" }; };
						Reflect.set(t.hub, "requireVisibleAgent", () => {});
						Reflect.set(t.hub, "liftOwnerStop", () => once(undefined));
						break;
					}
				}
				void t.send(first);
				void t.send("two");
				deepStrictEqual(await t.written(2), ["warm", "two"]);
				const notice = await t.shown("user-message-undelivered");
				match(String(notice.data.message), new RegExp(`"${first}"`));
				strictEqual(notice.data.level, "warning");
				deepStrictEqual(t.pending(), [], "closed, so recovery does not send it next to the copy the owner sends again");
				late.resolve([]);
				await turns();
				await t.hub.recover();
				deepStrictEqual(t.wires.map((wire) => wire.text), ["warm", "two"], "a late answer sends nothing either");
				deepStrictEqual(t.errors(), []);
			}, { ...(step === "the document input" ? { documents } : {}), messageLine: { ...LONG, prepareMs: 25 } });
		},
	})),
	{ name: "a-message-refused-during-a-summary-goes-again-in-its-place-when-the-summary-ends", run: (m) => withRig(m, async (t) => {
		t.engine.reply = (text, attempt) => text === "one" && attempt === 0 ? { refuse: COMPACTING } : {};
		await t.ready();
		await t.send("one");
		void t.send("two");
		await turns();
		deepStrictEqual(t.wires.map((wire) => wire.text), ["one"], "nothing goes while the summary runs");
		deepStrictEqual(t.pending(), ["one", "two"]);
		deepStrictEqual(t.errors(), [], "the engine's refusal is not the owner's concern");
		strictEqual(t.store.mainTurn("main"), null, "the refused input holds no turn");
		await t.event("compaction_end", { reason: "threshold", accepted: true, result: {} });
		deepStrictEqual(await t.written(3), ["one", "one", "two"]);
		await turns();
		strictEqual(t.wires.length, 3);
		deepStrictEqual(t.pending(), []);
		const inputs = t.store.eventsAfter("main", 0, -1).filter((event) => event.type === "main.input").map((event) => event.data as { input_ref: { message_seq: number } });
		strictEqual(inputs[0]?.input_ref.message_seq, inputs[1]?.input_ref.message_seq, "the same message, not a copy");
		notStrictEqual(inputs[0]?.input_ref.message_seq, inputs[2]?.input_ref.message_seq);
		strictEqual(t.wires[0]?.id, t.wires[1]?.id, "and under the same input number, so the engine can tell them for one");
	}) },
	{ name: "a-late-refusal-keeps-the-message-behind-it-behind-it", run: (m) => withRig(m, async (t) => {
		const refusal = Promise.withResolvers<void>();
		t.engine.reply = (text, attempt) => text === "one" && attempt === 0 ? { answer: refusal.promise, refuse: COMPACTING } : {};
		await t.ready();
		void t.send("one");
		void t.send("two");
		await t.written(1);
		await turns();
		strictEqual(t.wires.length, 1);
		refusal.resolve();
		await turns();
		deepStrictEqual(t.pending(), ["one", "two"]);
		await t.event("compaction_end", { reason: "manual", accepted: true, result: {} });
		await t.written(3);
		await turns();
		deepStrictEqual(t.placed, ["one", "two"]);
	}) },
	{ name: "a-missed-end-event-is-made-up-for-by-the-engines-own-state", run: (m) => {
		let compacting = true, asked = 0;
		return withRig(m, async (t) => {
			t.engine.reply = (_text, attempt) => attempt === 0 ? { refuse: COMPACTING } : {};
			t.engine.state = () => { asked += 1; return { isCompacting: compacting }; };
			await t.ready();
			await t.send("one");
			for (const end = performance.now() + 1500; asked < 3 && performance.now() < end;) await turns(1);
			ok(asked >= 3, "the engine is asked again and again");
			strictEqual(t.wires.length, 1, "the summary still runs");
			compacting = false;
			deepStrictEqual(await t.written(2), ["one", "one"]);
			const last = asked;
			await turns(60);
			strictEqual(asked, last, "nobody asks once the summary ended");
		}, { messageLine: { ...LONG, summaryCheckMs: 5 } });
	} },
	{ name: "a-summary-the-gateway-saw-start-holds-an-idle-conversation-and-not-a-running-one", run: (m) => withRig(m, async (t) => {
		await t.ready();
		await t.send("warm");
		await t.event("compaction_start", { reason: "speculative", requestId: "s" });
		await t.send("beside it");
		strictEqual(t.wires.length, 2, "a summary beside the conversation refuses nothing");
		await t.event("compaction_start", { reason: "manual", requestId: "a" });
		await t.send("one");
		await turns();
		strictEqual(t.wires.length, 2);
		await t.event("compaction_end", { reason: "speculative", requestId: "s", accepted: true, result: {} });
		await turns();
		strictEqual(t.wires.length, 2, "another summary's end does not count");
		await t.event("compaction_end", { reason: "manual", requestId: "a", accepted: true, result: {} });
		await t.written(3);
		await t.event("agent_start");
		await t.event("compaction_start", { reason: "threshold", requestId: "b" });
		await t.send("two");
		deepStrictEqual(t.wires.map((wire) => wire.text), ["warm", "beside it", "one", "two"], "during a run the engine queues it itself");
	}) },
	{ name: "a-refused-message-goes-to-the-session-that-took-over", run: (m) => withRig(m, async (t) => {
		const refusal = Promise.withResolvers<void>();
		t.engine.reply = (_text, attempt) => attempt === 0 ? { answer: refusal.promise, refuse: COMPACTING } : {};
		await t.ready();
		const sent = t.send("one");
		await t.written(1);
		await t.event("session_closed");
		t.engine.session = "rpc-2";
		refusal.resolve();
		await sent;
		await t.written(2);
		deepStrictEqual(t.wires.map((wire) => [wire.text, wire.session]), [["one", "rpc-1"], ["one", "rpc-2"]]);
	}) },
	{ name: "a-message-refused-while-an-update-hands-the-session-over-goes-to-the-next-engine-and-the-owner-hears-nothing", run: (m) => withRig(m, async (t) => {
		t.engine.reply = (text, attempt) => text === "one" && attempt === 0
			? { refuse: "The host handed this session off before the prompt's preflight finished. Nothing was recorded; send it again.", code: "handoff_preflight_expired" } : {};
		await t.ready();
		await t.send("one");
		void t.send("two");
		await turns();
		deepStrictEqual([t.wires.map((wire) => wire.text), t.pending(), t.errors()], [["one"], ["one", "two"], []], "the old engine is not asked again at once");
		strictEqual(t.store.mainTurn("main"), null, "the refused input holds no turn");
		t.engine.session = "rpc-2";
		await t.event("session_closed", { sessionId: "rpc-1" });
		await t.written(3);
		deepStrictEqual(t.wires.map((wire) => [wire.text, wire.session]), [["one", "rpc-1"], ["one", "rpc-2"], ["two", "rpc-2"]]);
		strictEqual(t.wires[0]?.id, t.wires[1]?.id, "the same input number, so it cannot run twice");
	}) },
	{ name: "a-session-that-is-gone-holds-no-message", run: (m) => withRig(m, async (t) => {
		t.engine.reply = (text) => text === "one" ? { answer: NEVER } : {};
		await t.ready();
		void t.send("one");
		await t.written(1);
		void t.send("two");
		await turns();
		strictEqual(t.wires.length, 1);
		await t.event("session_closed");
		t.engine.session = "rpc-2";
		await t.written(2);
		deepStrictEqual(t.wires.map((wire) => [wire.text, wire.session]), [["one", "rpc-1"], ["two", "rpc-2"]]);
		deepStrictEqual(kinds(t, "user-input-receipt-unknown"), [], "the limit had not passed");
	}) },
	{ name: "a-message-being-prepared-for-a-session-that-is-gone-goes-once-to-the-next-one", run: (m) => withRig(m, async (t) => {
		const binds: ReturnType<typeof Promise.withResolvers<void>>[] = [];
		t.hub.attachCollaboration({ bind: () => { const bind = Promise.withResolvers<void>(); binds.push(bind); return bind.promise; }, retire() {}, gate: () => { throw new Error("unused"); } } as never);
		await t.ready();
		void t.send("one");
		await turns();
		strictEqual(binds.length, 1);
		await t.event("session_closed");
		t.engine.session = "rpc-2";
		await turns();
		strictEqual(binds.length, 2, "prepared again for the next session");
		binds[0]!.resolve();
		await turns();
		strictEqual(t.wires.length, 0, "what was prepared for the old session is not sent");
		binds[1]!.resolve();
		await t.written(1);
		await turns();
		deepStrictEqual(t.wires.map((wire) => [wire.text, wire.session]), [["one", "rpc-2"]]);
	}) },
	{ name: "any-other-refusal-stays-final-and-does-not-hold-the-next-message", run: (m) => withRig(m, async (t) => {
		t.engine.reply = (text) => text === "one" ? { refuse: "Cannot submit a prompt now" } : {};
		await t.ready();
		await Promise.all([t.send("one"), t.send("two")]);
		deepStrictEqual(t.wires.map((wire) => wire.text), ["one", "two"]);
		strictEqual(t.errors().length, 1);
		deepStrictEqual(t.pending(), []);
		await t.hub.recover();
		strictEqual(t.wires.length, 2);
	}) },
	{ name: "a-stop-still-sends-the-waiting-messages-and-stops-each-of-their-turns", run: (m) => withRig(m, async (t) => {
		await t.ready();
		await t.send("warm");
		await t.event("agent_start");
		const sends = ["one", "two", "three"].map((text) => t.send(text));
		await t.hub.interrupt("main");
		await Promise.all(sends);
		deepStrictEqual(t.wires.map((wire) => wire.text), ["warm", "one", "two", "three"]);
		strictEqual(t.asked.filter((type) => type === "abort").length, 4, "the running turn and one for each message");
		await t.send("after");
		strictEqual(t.asked.filter((type) => type === "abort").length, 4, "a message written after the Stop is not stopped");
	}) },
	{ name: "messages-written-while-the-engine-starts-the-turn-of-a-work-notice-are-read-in-that-turn-and-in-order", run: (m) => withRig(m, async (t) => {
		const { model, started } = await noticeStarts(t);
		const ends = Promise.withResolvers<void>();
		model.step = () => ends.promise;
		const sends = [t.send("one"), t.send("two")];
		await turns();
		strictEqual(t.wires.length, 1, "the engine would hold the first one until the turn ended, and the second one would overtake it");
		Reflect.apply(Reflect.get(t.hub, "endWakeStart"), t.hub, ["main", { seq: 0 }]);
		await turns();
		strictEqual(t.wires.length, 1, "the late end of an earlier notice is not the start of this one");
		started.resolve();
		deepStrictEqual(await t.written(3), ["warm", "one", "two"]);
		strictEqual(model.phase, "running", "written as soon as the turn runs");
		await Promise.all(sends);
		ends.resolve();
		await model.idle();
		deepStrictEqual(model.order, ["warm", "notice", "one", "two"]);
		deepStrictEqual(kinds(t, "user-input-receipt-unknown"), []);
	}) },
	{ name: "a-work-notice-waits-until-the-message-being-sent-is-answered", run: (m) => withRig(m, async (t) => {
		const started = Promise.withResolvers<void>(), ends = Promise.withResolvers<void>();
		const model = t.engine.turns = new Turns(t.event, (text) => text === "one" ? started.promise : Promise.resolve());
		model.step = () => ends.promise;
		await t.ready();
		void t.send("one");
		await t.written(1);
		notify(t);
		await turns();
		const noticed = () => t.asked.includes("send_custom_message");
		strictEqual(noticed(), false);
		started.resolve();
		for (const end = performance.now() + 1500; !noticed() && performance.now() < end;) await turns(1);
		strictEqual(noticed(), true, "sent as soon as the line ended, in the turn of the message");
		ends.resolve();
		await model.idle();
		deepStrictEqual(model.order, ["one", "notice"]);
	}) },
	{ name: "a-message-held-by-a-work-notice-stays-unsent-while-an-update-holds-the-gateway", run: (m) => withRig(m, async (t) => {
		const { started } = await noticeStarts(t);
		void t.send("one");
		await turns();
		Reflect.set(t.hub, "maintenanceId", "update");
		started.resolve();
		await turns();
		strictEqual(t.wires.length, 1);
		deepStrictEqual([t.pending(), t.errors()], [["one"], []]);
	}) },
	{ name: "a-message-held-by-a-work-notice-stays-unsent-while-the-session-is-replaced", run: (m) => withRig(m, async (t) => {
		const { started } = await noticeStarts(t);
		void t.send("one");
		await turns();
		const runtime = (Reflect.get(t.hub, "runtime") as Map<string, { rotating: boolean }>).get("main")!;
		runtime.rotating = true;
		started.resolve();
		await turns();
		strictEqual(t.wires.length, 1);
		runtime.rotating = false;
	}) },
	{ name: "a-session-that-does-not-open-is-asked-for-once-and-keeps-the-message", run: (m) => withRig(m, async (t) => {
		const command = t.engine.command.bind(t.engine);
		let opens = 0;
		t.engine.command = (type, params, onQueued) => type === "open_session" ? (opens += 1, Promise.reject(new Error("no session"))) : command(type, params, onQueued);
		await t.ready();
		opens = 0;
		await t.send("one").catch(() => {});
		await turns();
		strictEqual(opens, 1, "what opens the session next sends it");
		deepStrictEqual(t.pending(), ["one"]);
	}) },
	{ name: "a-work-notice-the-engine-refuses-holds-no-message", run: (m) => withRig(m, async (t) => {
		const { model, started } = await noticeStarts(t);
		void t.send("one");
		await turns();
		strictEqual(t.wires.length, 1);
		started.reject(new Error("no turn"));
		await t.written(2);
		await turns();
		await model.idle();
		deepStrictEqual(model.order, ["warm", "one"]);
	}) },
	{ name: "a-work-notice-whose-turn-is-never-seen-holds-messages-no-longer-than-its-receipt-limit", run: (m) => withRig(m, async (t) => {
		await noticeStarts(t);
		const started = performance.now();
		void t.send("one");
		deepStrictEqual(await t.written(2), ["warm", "one"]);
		ok(performance.now() - started >= 30, "not before the limit");
	}, { workNotificationAckMs: 60 }) },
	{ name: "a-message-held-by-a-work-notice-goes-to-the-session-that-took-over", run: (m) => withRig(m, async (t) => {
		await noticeStarts(t);
		void t.send("one");
		await turns();
		strictEqual(t.wires.length, 1);
		t.engine.session = "rpc-2";
		t.engine.turns = new Turns((type, data) => t.event(type, data), () => Promise.resolve());
		await t.hub.onEvent({ type: "session_closed", sessionId: "rpc-1" } as never);
		await t.written(2);
		deepStrictEqual(t.wires.map((wire) => [wire.text, wire.session]), [["warm", "rpc-1"], ["one", "rpc-2"]]);
	}) },
	{ name: "a-stop-while-a-work-notice-starts-its-turn-still-sends-the-held-message-and-stops-its-turn", run: (m) => withRig(m, async (t) => {
		const { started } = await noticeStarts(t);
		const sent = t.send("one");
		await turns();
		await t.hub.interrupt("main");
		const aborts = () => t.asked.filter((type) => type === "abort").length;
		strictEqual(aborts(), 1, "the notice's turn");
		started.resolve();
		await t.written(2);
		await sent;
		for (const end = performance.now() + 1500; aborts() < 2 && performance.now() < end;) await turns(1);
		strictEqual(aborts(), 2, "and the turn of the message that waited when Stop was pressed");
	}) },
	{ name: "the-owner-s-message-asks-to-be-read-at-once-only-of-an-engine-that-can", run: (m) => withRig(m, async (t) => {
		await t.ready();
		await t.send("one");
		t.engine.interruptible = true;
		t.engine.session = "rpc-2";
		await t.hub.onEvent({ type: "session_closed", sessionId: "rpc-1" } as never);
		await t.send("two");
		// A prompt that is not in the line of the owner's messages: the gateway's own recovery, another agent's request.
		await (t.hub as unknown as { prompt(conv: string, body: string): Promise<void> }).prompt("main", "recovered");
		deepStrictEqual(t.wires.map((wire) => [wire.text, wire.interrupts]), [["one", false], ["two", true], ["recovered", false]]);
	}) },
	{ name: "a-message-held-behind-one-the-engine-then-refuses-is-resumed", run: (m) => withRig(m, async (t) => {
		const started = Promise.withResolvers<void>();
		const model = t.engine.turns = new Turns(t.event, (text) => text === "one" ? started.promise : Promise.resolve());
		await t.ready();
		void t.send("one");
		void t.send("two");
		await t.written(2);
		await turns();
		deepStrictEqual([model.queue.map((item) => item.text), model.resumes], [["two"], 0]);
		started.reject(new Error("no turn"));
		await turns();
		strictEqual(model.resumes, 1, "nothing else would ever run it");
		await model.idle();
		deepStrictEqual(model.order, ["two"]);
		await turns();
		const states = asks(t, "get_state"), ends = Promise.withResolvers<void>();
		model.step = () => ends.promise;
		model.prompt = async (item) => { model.queue.push(item); return { disposition: "queued" }; };
		await t.send("three");
		await turns();
		strictEqual(asks(t, "get_state") - states, 1, "the hold is over, so this answer is checked once");
		ends.resolve();
	}, { messageLine: { ...LONG, answerMs: 10, missingMs: 20 } }) },
	{ name: "a-message-sent-past-an-unanswered-one-does-not-overtake-it-in-the-engine", run: (m) => withRig(m, async (t) => {
		const started = Promise.withResolvers<void>();
		const model = t.engine.turns = new Turns(t.event, (text) => text === "one" ? started.promise : Promise.resolve());
		await t.ready();
		void t.send("one");
		void t.send("two");
		await t.written(2);
		await turns();
		deepStrictEqual([model.queue.map((item) => item.text), model.resumes], [["two"], 0]);
		const states = asks(t, "get_state"), ends = Promise.withResolvers<void>();
		model.step = () => ends.promise;
		started.resolve();
		await turns();
		strictEqual(asks(t, "get_state"), states, "the turn that runs takes the queue along, so there is nothing to check");
		ends.resolve();
		await model.idle();
		deepStrictEqual(model.order, ["one", "two"]);
	}, { messageLine: { ...LONG, answerMs: 10, missingMs: 20 } }) },
	{ name: "a-turn-that-ends-while-the-next-message-is-on-its-way-says-nothing-about-that-message", run: (m) => withRig(m, async (t) => {
		const answer = Promise.withResolvers<void>();
		t.engine.reply = (text) => text === "two" ? { answer: answer.promise } : {};
		t.engine.entries = () => t.wires.slice(0, 1).map((wire) => ({ type: "message", id: "e0", parentId: null, timestamp: new Date().toISOString(),
			message: { role: "user", content: [{ type: "text", text: wire.text }], clientInputId: wire.id } }));
		await t.ready();
		await t.send("one");
		const sent = t.send("two");
		await t.written(2);
		await wholeTurn(t);
		const told = () => t.frames.filter((frame) => frame.type === "notice").map((frame) => frame.data.kind);
		deepStrictEqual(told(), [], "the first message is in the transcript, and the second one has no answer yet");
		answer.resolve();
		await sent;
		await wholeTurn(t);
		deepStrictEqual(told(), ["user-input-consumption-unknown"], "answered, its turn ended, and it is nowhere");
	}) },
	{ name: "a-message-the-engine-answers-only-after-two-more-turns-is-still-run", run: (m) => withRig(m, async (t) => {
		const answer = Promise.withResolvers<void>();
		const ordered: Record<string, unknown>[] = [];
		t.engine.reply = (text) => text === "one" ? { answer: answer.promise, disposition: "queued" } : {};
		t.engine.state = () => ({ pendingMessageCount: ordered.length, queueEpoch: "epoch", ordered });
		await t.ready();
		await twoTurnsPast(t, "one");
		deepStrictEqual(released(t), [], "the engine still holds it, in front of its queue");
		ordered.push({ text: "one", mode: "steer", clientInputId: t.wires[0]!.id });
		answer.resolve();
		for (const end = performance.now() + 1500; !t.asked.includes("resume_queued_input") && performance.now() < end;) await turns(1);
		strictEqual(t.asked.filter((type) => type === "resume_queued_input").length, 1, "bug 750: it lies in the engine's queue, and nothing else would run it");
		strictEqual(t.wires.length, 3, "and it is not sent again");
	}, { messageLine: { ...LONG, answerMs: 10, missingMs: 20 } }) },
	...(["session", "connection"] as const).map((gone): Guard<Modules> => ({
		name: `a-message-the-engine-never-answers-leaves-the-turn-once-the-${gone}-is-gone`, run: (m) => withRig(m, async (t) => {
			t.engine.reply = (text) => text === "one" ? { answer: NEVER } : {};
			t.engine.state = () => ({ pendingMessageCount: 0 });
			await t.ready();
			await twoTurnsPast(t, "one");
			deepStrictEqual(released(t), []);
			strictEqual(kinds(t, "user-input-receipt-unknown").length, 1, "told by the line, once");
			if (gone === "session") await t.event("session_closed");
			else {
				await t.hub.onOmoStatus("disconnected");
				await t.hub.onOmoStatus("ready");
			}
			t.engine.session = "rpc-2";
			await ownTurn(t, "four");
			deepStrictEqual(released(t), ["unconsumed_released"], "bug 72: it would hold the conversation's turn for good");
		}, { messageLine: { ...LONG, answerMs: 10, missingMs: 20 } }),
	})),
	{ name: "a-message-the-engine-read-is-known-without-its-answer", run: (m) => withRig(m, async (t) => {
		t.engine.reply = (text) => text === "one" ? { answer: NEVER } : {};
		await t.ready();
		void t.send("one");
		await t.written(1);
		await t.event("message_end", { message: { role: "user", content: [{ type: "text", text: "one" }], clientInputId: t.wires[0]!.id } });
		void t.send("two");
		deepStrictEqual(await t.written(2), ["one", "two"]);
		deepStrictEqual(kinds(t, "user-input-receipt-unknown"), []);
	}, { messageLine: { ...LONG, answerMs: 10 } }) },
	{ name: "an-engine-without-input-numbers-shows-a-message-by-its-whole-text", run: (m) => withRig(m, async (t) => {
		let shown = "something else";
		t.engine.identity = false;
		t.engine.reply = (text) => text.endsWith("one") ? { answer: NEVER } : {};
		t.engine.state = () => ({ isStreaming: true, ordered: [{ text: shown, mode: "steer" }] });
		await t.ready();
		void t.send("one");
		void t.send("two");
		await t.shown("user-input-receipt-unknown");
		strictEqual(t.wires.length, 1, "what the engine shows is another message");
		shown = t.wires[0]!.text;
		await t.written(2);
	}, { messageLine: { ...LONG, answerMs: 10 } }) },
	{ name: "an-engine-without-input-numbers-has-a-message-in-its-queue-only-by-its-whole-text", run: (m) => withRig(m, async (t) => {
		let shown = (): string | undefined => t.wires[0]?.text;
		t.engine.identity = false;
		t.engine.reply = () => ({ disposition: "queued" });
		t.engine.state = () => ({ isStreaming: false, ordered: [{ text: shown(), mode: "steer" }] });
		await t.ready();
		void t.send("late");
		await t.shown("user-input-queued");
		deepStrictEqual(kinds(t, "user-input-consumption-unknown"), []);
		shown = () => "something else";
		await wholeTurn(t);
		strictEqual(kinds(t, "user-input-consumption-unknown").length, 1, "what the engine shows is another message");
	}) },
	{ name: "an-older-message-the-engine-already-read-holds-no-queued-message", run: (m) => withRig(m, async (t) => {
		t.engine.reply = (text) => text === "one" ? { answer: NEVER } : { disposition: "queued" };
		t.engine.state = () => ({ queueEpoch: "epoch", ordered: t.wires.slice(1).map((wire) => ({ text: wire.text, mode: "steer", clientInputId: wire.id })) });
		await t.ready();
		void t.send("one");
		await t.written(1);
		await t.event("message_end", { message: { role: "user", content: [{ type: "text", text: "one" }], clientInputId: t.wires[0]!.id } });
		void t.send("two");
		await t.written(2);
		await turns();
		strictEqual(asks(t, "resume_queued_input"), 1);
	}, { messageLine: { ...LONG, answerMs: 10 } }) },
	{ name: "a-queued-message-is-resumed-although-its-own-answer-is-late", run: (m) => withRig(m, async (t) => {
		t.engine.reply = () => ({ answer: NEVER });
		t.engine.state = () => ({ queueEpoch: "epoch", ordered: t.wires.map((wire) => ({ text: wire.text, mode: "steer", clientInputId: wire.id })) });
		await t.ready();
		void t.send("one");
		await t.written(1);
		await wholeTurn(t);
		strictEqual(asks(t, "resume_queued_input"), 1);
	}) },
	{ name: "the-end-of-a-summary-is-not-asked-of-a-session-that-is-gone", run: (m) => withRig(m, async (t) => {
		t.engine.reply = () => ({ refuse: COMPACTING });
		t.engine.state = () => ({ isCompacting: true });
		await t.ready();
		await t.send("one");
		const summary = () => (Reflect.get(t.hub, "runtime") as Map<string, { summary: unknown }>).get("main")!.summary;
		notStrictEqual(summary(), null);
		t.engine.session = "rpc-2";
		t.engine.reply = () => ({});
		await t.event("session_parked");
		(Reflect.get(t.hub, "runtime") as Map<string, { sessionId: string }>).get("main")!.sessionId = "rpc-2";
		for (const end = performance.now() + 1500; summary() !== null && performance.now() < end;) await turns(1);
		strictEqual(summary(), null, "that session says for good that it summarizes");
	}, { messageLine: { ...LONG, summaryCheckMs: 5 } }) },
	{ name: "a-command-that-waits-for-its-answer-holds-no-queued-message", run: (m) => withRig(m, async (t) => {
		t.engine.listCommands = () => Promise.resolve([{ name: "ask", source: "extension" }]);
		t.engine.reply = (text) => text === "/ask" ? { answer: NEVER } : { disposition: "queued" };
		t.engine.state = () => ({ queueEpoch: "epoch", ordered: t.wires.slice(1).map((wire) => ({ text: wire.text, mode: "steer", clientInputId: wire.id })) });
		await t.ready();
		void t.send("/ask");
		void t.send("two");
		await t.written(2);
		await turns();
		strictEqual(asks(t, "resume_queued_input"), 1);
	}, { messageLine: { ...LONG, answerMs: 10 } }) },
	{ name: "a-stop-pressed-while-a-message-was-refused-for-a-summary-is-for-its-turn", run: (m) => withRig(m, async (t) => {
		const refusal = Promise.withResolvers<void>();
		t.engine.reply = (_text, attempt) => attempt === 0 ? { answer: refusal.promise, refuse: COMPACTING } : {};
		await t.ready();
		void t.send("one");
		await t.written(1);
		await t.hub.interrupt("main");
		refusal.resolve();
		await turns();
		const aborts = asks(t, "abort");
		await t.event("compaction_end", { reason: "threshold", accepted: true, result: {} });
		await t.written(2);
		await turns();
		strictEqual(asks(t, "abort") - aborts, 1);
		strictEqual((Reflect.get(t.hub, "lineMessages") as Map<number, unknown>).size, 0, "nothing of a message stays in memory after its send");
	}) },
	{ name: "a-checked-message-that-was-not-sent-tells-the-one-who-released-it", run: (m) => {
		let release = (_receipt: () => void): Promise<void> => Promise.reject(new Error("not held"));
		const guard = { existing: () => false, check: () => [{}], hold: (_conv: string, _kind: string, _found: unknown, send: typeof release) => { release = send; } };
		return withRig(m, async (t) => {
			t.hub.attachCollaboration({ bind: () => NEVER, retire() {}, gate: () => { throw new Error("unused"); } } as never);
			await t.ready();
			const words = "one ".padEnd(90, "x");
			await t.hub.sendText("main", words, { channel: "web", adapter: "test" } as never, "owner", [], undefined, false, undefined, null, "ultra");
			await rejects(release(() => {}), /dispatch_failed/);
			match(String((await t.shown("user-message-undelivered")).data.message), new RegExp(`"${words.slice(0, 80)}"`), "the owner's first words, without what the gateway adds");
		}, { guard, messageLine: { ...LONG, prepareMs: 25 } });
	} },
	{ name: "a-step-without-a-limit-is-waited-for", run: (m) => withRig(m, async (t) => {
		strictEqual(await Reflect.apply(Reflect.get(t.hub, "within"), t.hub, [new Promise((resolve) => setTimeout(resolve, 5, "answer")), null]), "answer");
	}) },
	{ name: "a-message-answered-as-queued-that-is-in-no-queue-is-reported", run: (m) => withRig(m, async (t) => {
		t.engine.reply = () => ({ disposition: "queued" });
		await t.ready();
		await t.send("one");
		await t.shown("user-input-consumption-unknown");
	}) },
	{ name: "an-unanswered-input-of-a-session-that-is-gone-holds-no-resume", run: (m) => withRig(m, async (t) => {
		t.engine.turns = new Turns(t.event, () => NEVER);
		await t.ready();
		void t.send("one");
		await t.written(1);
		await t.event("session_closed");
		t.engine.session = "rpc-2";
		// The next session's turn ended just before the message reached its queue, so only the gateway can start it.
		const model = t.engine.turns = new Turns(t.event, () => Promise.resolve());
		model.prompt = async (item) => { model.queue.push(item); return { disposition: "queued" }; };
		const states = asks(t, "get_state"), ends = Promise.withResolvers<void>();
		model.step = () => ends.promise;
		await t.send("two");
		await turns();
		strictEqual(model.resumes, 1);
		strictEqual(asks(t, "get_state") - states, 1);
		ends.resolve();
		await model.idle();
		deepStrictEqual(model.order, ["two"]);
	}) },
	{ name: "the-newer-record-says-whether-a-message-is-sent", run: (m) => withRig(m, async (t) => {
		const accept = (text: string) => t.store.acceptMainUser("main", { text, src: {}, trust: "owner" }).seq;
		const one = accept("one"), two = accept("two");
		strictEqual(t.store.mainUserDispatched("main", one), false);
		strictEqual(t.store.mainUserDispatched("main", 10_000), false, "nothing is recorded about it");
		for (const seq of [one, two]) t.store.appendEvent("main", "main.user.dispatched", { message_seq: seq });
		strictEqual(t.store.mainUserDispatched("main", one), true);
		deepStrictEqual(t.pending(), []);
		t.store.reopenMainUser("main", one, "compaction_in_progress");
		strictEqual(t.store.mainUserDispatched("main", one), false);
		strictEqual(t.store.mainUserDispatched("main", two), true);
		deepStrictEqual(t.pending(), ["one"]);
		t.store.appendEvent("main", "main.user.dispatched", { message_seq: one });
		strictEqual(t.store.mainUserDispatched("main", one), true);
		deepStrictEqual(t.pending(), []);
	}) },
];

/**
 * Bug 718 as the owner sees it: messages sent one after another, in each state of the conversation the real engine was measured in and
 * with the gaps used there. The gaps are what is tested, so these runs take their time; they are not part of the mutation run.
 */
export const ORDERS: readonly Guard<Modules>[] = (["idle", "answering", "a new session", "a connection that came back"] as const).flatMap((state) =>
	[0, 50, 300].map((gap): Guard<Modules> => ({ name: `${state}, ${gap} ms apart`, run: (m) => withRig(m, async (t) => {
		const model = t.engine.turns = new Turns(t.event);
		slowFirstBind(t);
		const sent = ["one", "two", "three"], sends: Promise<void>[] = [];
		switch (state) {
			case "idle":
			case "answering":
				await t.ready();
				await t.send("warm");
				if (state === "idle") await model.idle();
				sent.unshift("warm");
				break;
			case "a new session":
				t.engine.opening = Bun.sleep(60);
				await t.ready();
				break;
			case "a connection that came back":
				await t.send("old one");
				await t.send("old two");
				t.engine.opening = Bun.sleep(60);
				await t.ready();
				sent.unshift("old one", "old two");
		}
		for (const text of ["one", "two", "three"]) {
			sends.push(t.send(text));
			await Bun.sleep(gap);
		}
		await Promise.all(sends);
		await t.written(sent.length);
		await model.idle();
		deepStrictEqual(model.order, sent);
	}) })));
