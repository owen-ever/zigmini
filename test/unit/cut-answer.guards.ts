import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { guard, load, type Modules, type Rig, src } from "../fixtures/cut-answer.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 988: the engine or its bridge ends in the middle of main's answer. The owner is told and main goes on,
// twice at most; the owner's Stop, a newer message and an update win over it, and no message is sent twice.
// node:assert is used so a killed mutant does not fail the test.

export { load };
export type { Modules };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "private async continueCutTurn(convId: string" },
	{ file: "src/hub.ts", anchor: "private keepCutText(convId: string" },
	{ file: "src/hub.ts", anchor: "if (!streaming) this.keepCutText(conv.id);", lines: 1 },
	{ file: "src/hub.ts", anchor: "private announceContinue(convId: string" },
	{ file: "src/hub.ts", anchor: "private closeRecoveredTurn(convId: string" },
	{ file: "src/hub.ts", anchor: "private turnStopped(convId: string)" },
	{ file: "src/hub.ts", anchor: "function turnFailed(entries: readonly LedgerEntry[])" },
	{ file: "src/hub.ts", anchor: "this.store.appendEvent(convId, TURN_STOP, {});", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (this.turnStopped(conv.id)) await this.stopSession(", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (!rt.running && afterInput && await this.continueCutTurn(", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (currentEntries.length > 0) {", lines: 6 },
	{ file: "src/hub.ts", anchor: "private async liftCutMark(sessionId: string)" },
	{ file: "src/hub.ts", anchor: "private async recoverOwnRun(conv: ConversationInfo)" },
	{ file: "src/hub.ts", anchor: "else if (this.rt(conv.id).cutRun !== null)", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (rt.running && this.store.mainTurn(conv) === null) rt.cutRun =", lines: 1 },
	{ file: "src/hub.ts", anchor: "function ranOn(entries: readonly LedgerEntry[])" },
	{ file: "src/hub.ts", anchor: "const moved = event.type === \"session_parked\"", lines: 1 },
];

/** Runs `act` between the engine's look at the cut session, after its entries were read, and the gateway's next step. */
function whileLooked(t: Rig, act: () => Promise<unknown>): void {
	const command = t.engine.command.bind(t.engine);
	let read = false, looks = 0;
	t.engine.command = async (type, params) => {
		const answer = await command(type, params);
		if (type === "get_entries") read = true;
		// The first state after the entries is asked for a provider's retry, the second one for the cut.
		if (type === "get_state" && read && ++looks === 2) await act();
		return answer;
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	guard("a cut answer is announced and goes on from the session, and the message is not sent again", async (t) => {
		await t.ask("long task");
		t.kill();
		await t.ready();
		deepStrictEqual(t.notices(), ["auto-continue"]);
		match(t.said()[0]!, /\(1\/2\)/);
		deepStrictEqual(t.engine.asked.filter(({ type }) => type === "resume_session").map(({ params }) => params),
			[{ sessionId: t.engine.id, mode: "interrupted", unlessStopped: true, expectedSeq: 1 }]);
		strictEqual(t.prompts().length, 1, "only the owner's own message was ever sent");
		strictEqual(t.answering(), true, "main answers again");
		t.engine.end("done");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.answering()], [["completed"], false]);
	}),
	guard("what was written before the cut stays in its place, once, and the answer comes after it", async (t) => {
		await t.ask("long task");
		t.engine.write("half of it");
		const draft = t.events.filter(({ type }) => type === "message.delta").at(-1)!.data as { itemId: string };
		t.kill();
		await t.ready();
		const kept = t.events.filter(({ type }) => type === "message.final" || type === "notice");
		deepStrictEqual(kept.map(({ type }) => type), ["message.final", "notice"]);
		deepStrictEqual(kept[0]!.data, { itemId: draft.itemId, text: "half of it" });
		t.engine.end("the whole answer");
		await t.ended(1);
		deepStrictEqual(t.finals(), ["half of it", "the whole answer"]);
	}),
	guard("a cut answer the engine stored itself is shown once", async (t) => {
		await t.ask("long task");
		t.engine.write("half");
		t.restartBridge("half of it");
		await t.ready();
		deepStrictEqual(t.finals(), ["half of it"]);
	}),
	guard("what was written stays when a newer message takes the place of the continuation", async (t) => {
		await t.ask("one");
		t.engine.write("half of it");
		t.kill();
		await t.hub.sendText("main", "two", src, "owner");
		await t.ready();
		await t.engine.until("prompt", 2);
		deepStrictEqual(t.finals(), ["half of it"]);
	}),
	guard("an answer that went on without the gateway keeps its own end", async (t) => {
		await t.ask("one");
		t.engine.write("half of it");
		t.away();
		await t.hub.sendText("main", "two", src, "owner");
		await t.ready();
		deepStrictEqual(t.finals(), []);
	}),
	guard("an answer cut in a tool goes on the same way", async (t) => {
		await t.ask("run it");
		t.engine.say("", "toolUse");
		t.engine.add({ role: "toolResult", content: [{ type: "text", text: "INTERRUPTED" }] });
		t.kill();
		await t.ready();
		deepStrictEqual([t.notices(), t.resumes(), t.prompts().length], [["auto-continue"], 1, 1]);
	}),
	guard("the third cut stops it, closes the turn and tells what to do; a later connection starts nothing", async (t) => {
		await t.ask("long task");
		for (let n = 0; n < 3; n++) {
			t.kill();
			await t.ready();
		}
		deepStrictEqual(t.notices(), ["auto-continue", "auto-continue", "interrupted"]);
		match(t.said()[1]!, /\(2\/2\)/);
		deepStrictEqual([t.resumes(), t.turns(), t.answering()], [2, ["interrupted"], false]);
		t.kill();
		await t.ready();
		deepStrictEqual([t.resumes(), t.notices().length, t.turns().length], [2, 3, 1]);
	}),
	guard("the tries start again after a finished answer", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		for (let n = 0; n < 2; n++) {
			t.kill();
			await t.ready();
		}
		t.engine.end("read the report");
		await t.ended(1);
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.kill();
		await t.ready();
		match(t.said().at(-1)!, /\(1\/2\)/);
		strictEqual(t.resumes(), 3);
	}),
	guard("an answer cut by a bridge restart goes on with the continue note and without a doubt about the message", async (t) => {
		await t.ask("long task");
		t.restartBridge("half");
		await t.ready();
		deepStrictEqual(t.notices(), ["auto-continue"]);
		strictEqual(t.resumes(), 0, "nothing holds the session");
		strictEqual(t.prompts().length, 2);
		match(t.prompts()[1]!, /^\[게이트웨이 알림\]/);
		strictEqual(t.prompts()[1]!.includes("long task"), false);
		t.engine.end("done");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.notices()], [["completed"], ["auto-continue"]]);
	}),
	guard("a Stop pressed while the engine is away ends the answer", async (t) => {
		await t.ask("long task");
		t.kill();
		await t.hub.interrupt("main");
		await t.ready();
		strictEqual(t.resumes(), 0);
		strictEqual(t.prompts().length, 1);
		deepStrictEqual([t.turns(), t.answering(), t.engine.holds], [["interrupted"], false, []]);
		strictEqual(t.notices().length, 1, "the owner sees that it stopped");
		ok(!t.notices().includes("auto-continue"));
	}),
	guard("a Stop pressed while only the connection was gone reaches the run that went on", async (t) => {
		await t.ask("long task");
		t.away();
		await t.hub.interrupt("main");
		await t.ready();
		strictEqual(t.engine.count("abort"), 1);
		await t.ended(1);
		strictEqual(t.answering(), false);
	}),
	guard("a run that went on without the gateway is not stopped and not started again", async (t) => {
		await t.ask("long task");
		t.away();
		await t.ready();
		deepStrictEqual([t.engine.count("abort"), t.resumes(), t.prompts().length, t.notices()], [0, 0, 1, []]);
	}),
	guard("a Stop belongs to its own turn", async (t) => {
		await t.ask("one");
		await t.hub.interrupt("main");
		await t.ended(1);
		await t.ask("two");
		t.kill();
		await t.ready();
		deepStrictEqual([t.notices().at(-1), t.resumes()], ["auto-continue", 1]);
	}),
	guard("a message written while the engine is away takes the place of the continuation", async (t) => {
		await t.ask("one");
		t.kill();
		await t.hub.sendText("main", "two", src, "owner");
		await t.ready();
		await t.engine.until("prompt", 2);
		deepStrictEqual([t.prompts(), t.resumes(), t.notices()], [["one", "two"], 0, []]);
		t.engine.end("both");
		await t.ended(1);
		strictEqual(t.answering(), false);
	}),
	guard("a message sent while the cut session is looked at takes the place of the continuation", async (t) => {
		await t.ask("one");
		t.kill();
		whileLooked(t, () => t.hub.sendText("main", "two", src, "owner"));
		await t.ready();
		deepStrictEqual([t.prompts(), t.resumes(), t.notices()], [["one", "two"], 0, []]);
	}),
	guard("a message that is still on its way while the cut session is looked at takes the place of the continuation", async (t) => {
		await t.ask("one");
		t.kill();
		const commands = t.engine.hold("get_commands"), asked = t.engine.count("get_commands");
		let sent: Promise<unknown> | undefined;
		whileLooked(t, async () => {
			sent = t.hub.sendText("main", "/two", src, "owner");
			await t.engine.until("get_commands", asked + 1);
		});
		await t.ready();
		deepStrictEqual([t.prompts().length, t.resumes(), t.notices()], [1, 0, []]);
		commands();
		await sent;
		deepStrictEqual(t.prompts(), ["one", "/two"]);
	}),
	...[true, false].map((waitForAnswer) => guard(`a turn cut while the session asks a question that ${waitForAnswer ? "holds it waits for the owner" : "does not hold it goes on"}`, async (t) => {
		await t.ask("long task");
		t.kill();
		t.engine.questions = [{ id: "q", waitForAnswer }];
		await t.ready();
		deepStrictEqual([t.resumes(), t.notices(), t.turns()], waitForAnswer ? [0, [], []] : [1, ["auto-continue"], []]);
	})),
	guard("a goal that is cut after a whole answer goes on, and the answer does not end the turn", async (t) => {
		await t.ask("set a goal");
		t.engine.say("the goal is set", "stop");
		t.engine.note("goal-continuation");
		t.kill();
		await t.ready();
		deepStrictEqual([t.notices(), t.resumes(), t.turns(), t.answering()], [["auto-continue"], 1, [], true]);
	}),
	guard("a mark on a finished answer is lifted, so a waiting report reaches main, and nothing is continued", async (t) => {
		await t.ask("short task");
		t.engine.note("rules");
		t.engine.say("done", "stop");
		t.kill();
		t.report();
		await t.ready();
		await t.engine.until("send_custom_message", 1);
		deepStrictEqual([t.turns()[0], t.notices(), t.resumes(), t.engine.holds], ["completed", [], 0, []]);
	}),
	guard("a run the engine started by itself goes on after a cut, twice at most", async (t) => {
		await t.ask("one");
		t.engine.end("done");
		await t.ended(1);
		for (let n = 0; n < 3; n++) {
			if (n === 0) {
				t.engine.streaming = true;
				t.engine.event("agent_start");
			}
			t.kill();
			await t.ready();
		}
		deepStrictEqual([t.notices(), t.resumes(), t.turns().length], [["auto-continue", "auto-continue", "interrupted"], 2, 1]);
		match(t.said()[0]!, /\(1\/2\)\.$/, "no answer was missed");
	}),
	guard("a run the engine started by itself and went on with is left alone", async (t) => {
		await t.ask("one");
		t.engine.end("done");
		await t.ended(1);
		t.engine.streaming = true;
		t.engine.event("agent_start");
		t.away();
		await t.ready();
		deepStrictEqual([t.notices(), t.resumes(), t.prompts().length], [[], 0, 1]);
	}),
	guard("a keep-alive that went on without the gateway is left alone", async (t) => {
		await t.ask("one");
		t.engine.end("done");
		await t.ended(1);
		t.engine.streaming = true;
		t.engine.event("agent_start");
		t.engine.event("message_start", { message: { role: "custom", customType: "zigmini.cache-warm" } });
		t.away();
		await t.ready();
		strictEqual(t.engine.count("resume_session"), 0);
	}),
	guard("a cut keep-alive is not continued, and its mark holds no report", async (t) => {
		await t.ask("one");
		t.engine.end("done");
		await t.ended(1);
		t.engine.streaming = true;
		t.engine.event("agent_start");
		t.engine.event("message_start", { message: { role: "custom", customType: "zigmini.cache-warm" } });
		t.kill();
		t.report();
		await t.ready();
		await t.engine.until("send_custom_message", 1);
		deepStrictEqual([t.notices(), t.resumes(), t.engine.holds], [[], 0, []]);
	}),
	guard("a published report whose rest was cut is not given again", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.hub.publishStored(t.store.appendEvent("main", "message.final", { text: "the work is done", work_update_ids: ["u"] }));
		t.restartBridge("and now");
		await t.ready();
		deepStrictEqual([t.turns(), t.notices()], [["completed"], []]);
	}),
	guard("a run that began while the cut was looked at is left alone", async (t) => {
		await t.ask("long task");
		t.kill();
		whileLooked(t, async () => t.engine.event("agent_start"));
		await t.ready();
		deepStrictEqual([t.notices(), t.resumes(), t.prompts().length, t.answering()], [[], 0, 1, true]);
	}),
	...["the owner's message", "a work report"].map((what) => guard(`an answer to ${what} whose session an update takes while the cut is looked at is left to the next engine`, async (t) => {
		if (what === "a work report") {
			t.report();
			await t.hub.notifyWorkUpdates("main");
		} else await t.ask("long task");
		t.kill();
		whileLooked(t, async () => t.engine.event("session_parked"));
		await t.ready();
		deepStrictEqual([t.notices(), t.resumes(), t.turns()], [[], 0, []]);
	})),
	guard("a refusal that comes after an update took the session closes nothing", async (t) => {
		await t.ask("long task");
		t.kill();
		t.engine.resume = { resumed: false, reason: "elsewhere" };
		const resume = t.engine.hold("resume_session");
		const back = t.ready();
		await t.engine.until("resume_session", 1);
		t.engine.event("session_parked");
		resume();
		await back;
		deepStrictEqual([t.notices(), t.turns()], [["auto-continue"], []]);
	}),
	guard("a session that was closed for another reason than an update goes on", async (t) => {
		await t.ask("long task");
		t.engine.add({ role: "assistant", content: [{ type: "text", text: "half" }], stopReason: "aborted" });
		t.engine.streaming = false;
		t.engine.event("session_closed", { reason: "idle" });
		await t.hub.recover();
		deepStrictEqual([t.notices(), t.prompts().length], [["auto-continue"], 2]);
	}),
	guard("an answer that had written nothing yet leaves no empty message", async (t) => {
		await t.ask("long task");
		t.engine.event("message_start", { message: { role: "assistant", content: [] } });
		t.kill();
		await t.ready();
		deepStrictEqual([t.finals(), t.notices()], [[], ["auto-continue"]]);
	}),
	guard("an answer that began and ended while the gateway was away is a whole turn", async (t) => {
		const command = t.engine.command.bind(t.engine);
		t.engine.command = async (type, params = {}) => {
			if (type !== "prompt") return command(type, params);
			t.engine.add({ role: "user", content: [{ type: "text", text: params.message }], clientInputId: params.clientInputId });
			t.engine.add({ role: "assistant", content: [{ type: "text", text: "done" }], stopReason: "stop" });
			t.away();
			return {};
		};
		await t.hub.sendText("main", "one", src, "owner");
		await t.ready();
		deepStrictEqual(t.events.filter(({ type }) => type.startsWith("turn.")).map(({ type }) => type), ["turn.started", "turn.completed"]);
	}),
	guard("a work report whose answer waits for a required question is not given twice", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.kill();
		t.engine.questions = [{ id: "q", waitForAnswer: true }];
		await t.ready();
		deepStrictEqual([t.notices(), t.turns(), t.engine.count("send_custom_message")], [[], [], 1]);
	}),
	guard("a work report that main read but did not publish is given again", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.engine.say("read it", "stop");
		t.kill();
		await t.ready();
		await t.engine.until("send_custom_message", 2);
		deepStrictEqual([t.notices(), t.turns()], [[], ["interrupted"]]);
	}),
	...[true, false].map((sent) => guard(`a message ${sent ? "sent" : "still on its way"} while the cut answer to a work report is looked at takes that turn over`, async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.kill();
		const release = sent ? () => {} : t.engine.hold("prompt");
		let message = Promise.resolve<unknown>(null);
		whileLooked(t, async () => {
			message = t.hub.sendText("main", "two", src, "owner");
			await (sent ? message : t.until("the message is stored", () => t.store.lastSeq("main", "message.user") > 0));
		});
		await t.ready();
		release();
		await message;
		await t.engine.until("prompt", 1);
		deepStrictEqual([t.notices(), t.resumes(), t.turns()], [[], 0, []]);
		t.engine.end("answer to two");
		await t.ended(1);
		deepStrictEqual(t.turns(), ["completed"]);
	})),
	guard("a work report whose continuation a newer input overtook is left to that input", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.kill();
		t.engine.resume = { resumed: false, reason: "not_paused" };
		await t.ready();
		deepStrictEqual([t.notices(), t.turns()], [["auto-continue"], []]);
	}),
	...["not_paused", "no mark"].map((how) => guard(`a message the lost engine still queued is not doubted while the answer goes on (${how})`, async (t) => {
		await t.ask("one");
		const command = t.engine.command.bind(t.engine);
		t.engine.command = async (type, params) => type === "prompt" && params?.message === "two" ? { disposition: "queued" } : command(type, params);
		await t.hub.sendText("main", "two", src, "owner");
		if (how === "no mark") t.restartBridge("half");
		else {
			t.kill();
			t.engine.resume = { resumed: false, reason: how };
		}
		await t.ready();
		deepStrictEqual(t.notices(), ["auto-continue"]);
	})),
	guard("a Stop while the engine is away ends an answer to a work report", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.kill();
		await t.hub.interrupt("main");
		await t.ready();
		deepStrictEqual([t.turns(), t.notices().includes("auto-continue"), t.resumes()], [["interrupted"], false, 0]);
	}),
	guard("the third cut of an answer to a work report stops it, and tells it once", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		for (let n = 0; n < 3; n++) {
			t.kill();
			await t.ready();
		}
		deepStrictEqual([t.notices(), t.turns()], [["auto-continue", "auto-continue", "interrupted"], ["interrupted"]]);
	}),
	guard("a refused continuation of an answer to a work report closes it, and tells it once", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.kill();
		t.engine.resume = { resumed: false, reason: "elsewhere" };
		await t.ready();
		deepStrictEqual([t.notices(), t.turns()], [["auto-continue", "interrupted"], ["interrupted"]]);
	}),
	guard("a Stop of an earlier answer does not keep a later one from going on", async (t) => {
		await t.ask("one");
		await t.hub.interrupt("main");
		await t.ended(1);
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.kill();
		await t.ready();
		deepStrictEqual([t.notices().at(-1), t.resumes(), t.answering()], ["auto-continue", 1, true]);
	}),
	guard("an answer that was finished is closed and not continued", async (t) => {
		await t.ask("short task");
		t.away();
		t.engine.add({ role: "assistant", content: [{ type: "text", text: "done" }], stopReason: "stop" });
		t.engine.streaming = false;
		await t.ready();
		deepStrictEqual([t.turns(), t.notices(), t.prompts().length], [["completed"], [], 1]);
	}),
	guard("an answer that failed at the model is closed with the error and not continued", async (t) => {
		await t.ask("short task");
		t.away();
		t.engine.add({ role: "assistant", content: [], stopReason: "error" });
		t.engine.streaming = false;
		await t.ready();
		deepStrictEqual([t.turns(), t.notices(), t.errors(), t.prompts().length], [["completed"], [], 1, 1]);
	}),
	guard("a session an update moved is left to the new engine", async (t) => {
		await t.ask("long task");
		t.engine.streaming = false;
		t.engine.say("half", "toolUse");
		t.engine.event("session_parked");
		await t.hub.recover();
		deepStrictEqual([t.resumes(), t.prompts().length, t.notices(), t.turns()], [0, 1, [], []]);
	}),
	guard("a session an update moved while main answers a work report is left to the new engine, and the report is not given twice", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.engine.streaming = false;
		t.engine.say("half", "toolUse");
		t.engine.event("session_parked");
		await t.hub.recover();
		deepStrictEqual([t.resumes(), t.engine.count("send_custom_message"), t.notices(), t.turns()], [0, 1, [], []]);
	}),
	guard("a cut after an update moved the session and its run went on is continued", async (t) => {
		await t.ask("long task");
		t.engine.event("session_parked");
		await t.hub.recover();
		t.engine.event("agent_start");
		t.restartBridge("half");
		await t.ready();
		deepStrictEqual(t.notices().filter((kind) => kind === "auto-continue").length, 1);
	}),
	guard("a refused continuation closes the turn and says so", async (t) => {
		await t.ask("long task");
		t.kill();
		t.engine.resume = { resumed: false, reason: "stopped" };
		await t.ready();
		deepStrictEqual([t.notices(), t.turns(), t.answering()], [["auto-continue", "interrupted"], ["interrupted"], false]);
	}),
	...["not_paused", "stale"].map((reason) => guard(`a continuation a newer input overtook (${reason}) leaves the turn to that input`, async (t) => {
		await t.ask("long task");
		t.kill();
		t.engine.resume = { resumed: false, reason };
		await t.ready();
		deepStrictEqual([t.notices(), t.turns()], [["auto-continue"], []]);
	})),
	guard("an answer to a work report that is cut goes on, and the report is not given twice", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		strictEqual(t.answering(), true);
		t.kill();
		await t.ready();
		deepStrictEqual([t.notices(), t.resumes(), t.engine.count("send_custom_message")], [["auto-continue"], 1, 1]);
		t.engine.end("read the report");
		await t.ended(1);
		deepStrictEqual(t.turns(), ["completed"]);
	}),
	guard("a report whose answer a bridge restart cut is given again, and the owner is told", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.restartBridge("half");
		await t.ready();
		await t.engine.until("send_custom_message", 2);
		deepStrictEqual([t.notices(), t.resumes(), t.prompts().length], [["auto-continue"], 0, 0]);
	}),
	guard("a report that waited for the cut answer is given to main again", async (t) => {
		await t.ask("long task");
		t.kill();
		t.report();
		await t.ready();
		await t.engine.until("send_custom_message", 1);
		deepStrictEqual([t.notices(), t.engine.holds], [["auto-continue"], []]);
	}),
];
