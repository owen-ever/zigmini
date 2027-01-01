import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { guard, load, type Modules, type Params, type Rig, src } from "../fixtures/cut-answer.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 1001: an update takes main to the next engine while main uses a tool. The turn stays open until main has
// answered there, a Stop ends the tool and the answer, and a message sent meanwhile is read after the older answer.
// node:assert is used so a killed mutant does not fail the test.

export { load };
export type { Modules };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "private startHandover(convId: string)" },
	{ file: "src/hub.ts", anchor: "private endHandover(rt: ConvRuntime)" },
	{ file: "src/hub.ts", anchor: "private waitsForNextEngine(convId: string)" },
	{ file: "src/hub.ts", anchor: "private async turnGoesOn(convId: string" },
	{ file: "src/hub.ts", anchor: "private movedRun(convId: string" },
	{ file: "src/hub.ts", anchor: "private watchHandover(convId: string)" },
	{ file: "src/hub.ts", anchor: "private moveFailed(convId: string)" },
	{ file: "src/hub.ts", anchor: "private async stopMovedCells(convId: string" },
	{ file: "src/hub.ts", anchor: "const moves = runtime.handedOver !== null;", lines: 2 },
	{ file: "src/hub.ts", anchor: "(this.hasUnfinishedTurn(conv) && runtime.sessionId === null && !moves)", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (rt.running) this.endHandover(rt);", lines: 1 },
	{ file: "src/hub.ts", anchor: "private holdForNextEngine(convId: string)" },
	{ file: "src/hub.ts", anchor: "private async readMovedCells(sessionId: string" },
	{ file: "src/hub.ts", anchor: "if (this.waitsForNextEngine(conv.id)) await this.recoverConversation(current);", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (generation !== this.generation) return; // Only the engine's connection was lost.", lines: 3 },
	{ file: "src/hub.ts", anchor: "if (rt.handedOver !== null && !rt.handedOver.working && !this.options.moving?.(sessionId)) {", lines: 4 },
	{ file: "src/hub.ts", anchor: "if (this.waitsForNextEngine(convId)) return Promise.resolve();", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (goesOn) return this.watchHandover(conv);", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (this.waitsForNextEngine(convId)) return this.holdForNextEngine(convId);", lines: 1 },
	{ file: "src/hub.ts", anchor: "...(line && rt.responseInterrupt && !options.waited", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (rt.handedOver !== null) rt.handedOver.stopped = true;", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (this.options.moving?.(sessionId)) await this.stopMovedCells(convId, sessionId);", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (message?.role === \"custom\" && message.customType === EVAL_CELL_NOTICE) {", lines: 5 },
	{ file: "src/hub.ts", anchor: "if (this.options.moving?.(sessionId) && result?.details?.cells?.[0]?.status === \"detached\")", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (this.options.moving?.(sessionId)) this.startHandover(conv);", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (moved) this.startHandover(conv);", lines: 2 },
	{ file: "src/hub.ts", anchor: "const rt = this.rt(conv.id), moved = rt.handedOver !== null;", lines: 4 },
	{ file: "src/hub.ts", anchor: "if (rt.handedOver !== null && data.state?.isStreaming === true) rt.running = true;", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (rt.running) this.movedRun(conv.id, data.sessionId);", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (!rt.running) this.watchHandover(conv.id);", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (data.state?.isStreaming !== true && this.options.moving?.(data.sessionId)) this.startHandover(conv.id);", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (!marked && await this.leftToNextEngine(rt, sessionId, finished)) return true;", lines: 1 },
	{ file: "src/hub.ts", anchor: "private async leftToNextEngine(rt: ConvRuntime" },
	{ file: "src/hub.ts", anchor: "if (rt.handedOver === null) return;", lines: 4 },
];

/** Main's tool runs, and an update has taken the session's run from the old engine. `cell`: the tool goes on in the background there. */
async function leaving(t: Rig, cell: string | null = "cell-1"): Promise<void> {
	await t.ask("run it");
	t.engine.leave(cell);
	await t.settled();
}
/** The kinds of main's turn and answer events, in order. */
const story = (t: Rig): string[] => t.events.filter(({ type, conv }) => conv === "main" && ["turn.started", "message.final", "turn.completed"].includes(type))
	.map(({ type, data }) => type === "message.final" ? String((data as Params).text) : type);
const busy = (t: Rig): unknown[] => t.events.filter(({ type, conv }) => conv === "main" && type === "activity.updated").map(({ data }) => (data as Params).state);
const asked = (t: Rig, type: string): Params[] => t.engine.asked.filter((one) => one.type === type).map(({ params }) => params);

export const GUARDS: readonly Guard<Modules>[] = [
	guard("the turn stays open until main has answered on the next engine, and the answer is inside it", async (t) => {
		await leaving(t, null);
		deepStrictEqual([t.turns(), t.answering(), t.activity()], [[], true, true]);
		await t.park();
		deepStrictEqual([t.turns(), t.activity(), t.prompts().length], [[], true, 1]);
		t.engine.goOn();
		t.engine.end("the answer");
		await t.ended(1);
		deepStrictEqual(story(t), ["turn.started", "the answer", "turn.completed"]);
		deepStrictEqual([t.turns(), t.activity(), t.notices(), t.looks()], [["completed"], false, [], []]);
	}),
	guard("the turn stays open until main has read how the tool ended that the move put in the background", async (t) => {
		await leaving(t);
		await t.park();
		t.engine.goOn();
		t.engine.end("I wait for the tool");
		await t.settled();
		deepStrictEqual([t.turns(), t.activity()], [[], true]);
		t.engine.tell("cell-1");
		t.engine.end("the tool said 42");
		await t.ended(1);
		deepStrictEqual(story(t), ["turn.started", "I wait for the tool", "the tool said 42", "turn.completed"]);
		deepStrictEqual([t.activity(), t.shown(), t.logged], [false, false, []]);
	}),
	guard("the notice of another tool does not end the wait", async (t) => {
		await leaving(t);
		await t.park();
		t.engine.goOn();
		t.engine.tell("cell-9");
		t.engine.goOn("rules", "cell-1");
		t.engine.end("not yet");
		await t.settled();
		deepStrictEqual(t.turns(), []);
	}),
	guard("main never looks idle on the way", async (t) => {
		strictEqual(t.hub.finishActivityRecovery(await t.ready() as number), true);
		const before = busy(t).length;
		await t.ask("run it");
		strictEqual(t.activity(), true);
		t.engine.leave();
		await t.settled();
		await t.park();
		t.engine.goOn();
		t.engine.tell("cell-1");
		t.engine.end("done");
		await t.ended(1);
		deepStrictEqual(busy(t).slice(before), ["busy", "idle"]);
	}),
	guard("the start of the next run is known from the open alone", async (t) => {
		await leaving(t, null);
		t.engine.goOn("zgw:engine-handoff", "go on", false);
		await t.park();
		await t.hub.sendText("main", "two", src, "owner");
		await t.engine.until("prompt", 2);
		t.engine.end("both");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.activity()], [["completed"], false]);
	}),
	guard("a run that ended before the open was through leaves main idle", async (t) => {
		await leaving(t, null);
		t.engine.goOn("zgw:engine-handoff", "go on", false);
		const command = t.engine.command.bind(t.engine);
		const known = (t.hub as unknown as { sessionToConv: ReadonlyMap<string, string> }).sessionToConv;
		t.engine.command = async (type, params) => {
			const answer = await command(type, params);
			if (type === "open_session") void (async () => {
				while (!known.has(t.engine.id)) await null;
				t.engine.end("quick");
			})();
			return answer;
		};
		await t.park();
		await t.ended(1);
		await t.settled();
		deepStrictEqual([t.finals(), t.turns(), t.activity()], [["quick"], ["completed"], false]);
	}),
	...[["a whole answer", "stop", 0], ["an answer the model failed at", "error", 1]].map(([what, stop, errors]) => guard(`${what} on the old engine ends the turn at once`, async (t) => {
		await t.ask("short");
		t.engine.leaving = t.engine.id;
		t.engine.say("done", stop as string);
		t.engine.note("rules");
		t.engine.settle();
		await t.ended(1);
		deepStrictEqual([t.turns(), t.activity(), t.errors(), t.looks()], [["completed"], false, errors, []]);
	})),
	guard("a run on the next engine that ends without an answer ends the turn, as any run does", async (t) => {
		await leaving(t, null);
		await t.park();
		t.engine.goOn();
		t.engine.end("cut", "aborted");
		await t.settled();
		deepStrictEqual([t.turns(), t.looks()], [["completed"], []]);
	}),
	guard("a turn whose last message cannot be read when the old engine ends its run stays open", async (t) => {
		await t.ask("run it");
		const command = t.engine.command.bind(t.engine);
		t.engine.command = async (type, params) => {
			if (type === "get_entries") throw new Error("busy");
			return command(type, params);
		};
		t.engine.leave(null);
		await t.settled();
		deepStrictEqual([t.turns(), t.activity(), t.looks()], [[], true, [10_000]]);
		match(t.logged.join("\n"), /moved turn not read \(main\): busy/);
	}),
	guard("a run the engine started by itself moves without a turn, and nothing waits for its tool", async (t) => {
		await t.ask("one");
		t.engine.end("done");
		await t.ended(1);
		t.engine.streaming = true;
		t.engine.event("agent_start");
		t.engine.say("", "toolUse");
		t.engine.leave();
		await t.settled();
		const opened = t.engine.count("open_session");
		await t.park();
		await t.hub.sendText("main", "two", src, "owner");
		deepStrictEqual([t.looks(), t.turns().length, t.prompts().length, t.engine.count("open_session")], [[], 1, 2, opened + 1]);
	}),
	guard("without an update a tool in the background keeps no turn open, and a Stop leaves it running", async (t) => {
		await t.ask("run it");
		t.engine.say("", "toolUse");
		t.engine.cells.push("cell-1");
		t.engine.event("tool_execution_end", { toolCallId: "cell-1", toolName: "eval", result: { content: [], details: { cells: [{ status: "detached" }] } } });
		await t.hub.interrupt("main");
		await t.ended(1);
		deepStrictEqual([t.engine.cells, t.activity(), t.looks()], [["cell-1"], false, []]);
	}),
	guard("an idle main that an update moves is idle and takes a message at once", async (t) => {
		await t.ask("one");
		t.engine.end("done");
		await t.ended(1);
		t.engine.leaving = t.engine.id;
		await t.park();
		deepStrictEqual([t.activity(), t.looks()], [false, []]);
		await t.hub.sendText("main", "two", src, "owner");
		strictEqual(t.prompts().length, 2);
	}),
	guard("a Stop ends the tool on the old engine and the answer on the next one", async (t) => {
		await leaving(t);
		await t.hub.interrupt("main");
		deepStrictEqual(asked(t, "extension_request").filter(({ name }) => name === "eval_cells.stop_all"), [{ sessionId: t.engine.leaving, name: "eval_cells.stop_all" }]);
		deepStrictEqual(t.engine.cells, []);
		await t.park();
		const aborts = t.engine.count("abort");
		t.engine.goOn();
		await t.ended(1);
		deepStrictEqual([t.engine.count("abort") - aborts, t.engine.streaming, t.activity(), t.prompts().length], [1, false, false, 1]);
		ok(t.said().some((text) => /Stopped/.test(text)), "the owner sees that it stopped");
	}),
	guard("a Stop between the two engines stops the run that goes on", async (t) => {
		await leaving(t, null);
		t.engine.event("session_closed", { reason: "handoff_parked" });
		t.engine.leaving = null;
		await t.hub.interrupt("main");
		await t.hub.recover();
		t.engine.goOn();
		await t.ended(1);
		deepStrictEqual([t.engine.count("abort"), t.engine.streaming], [1, false]);
	}),
	guard("a Stop reaches a run whose start only the open told", async (t) => {
		await leaving(t, null);
		await t.hub.interrupt("main");
		t.engine.goOn("zgw:engine-handoff", "go on", false);
		await t.park();
		await t.ended(1);
		deepStrictEqual([t.engine.streaming, t.activity()], [false, false]);
	}),
	guard("a Stop after the tool ended closes the turn with the stopped run, and nothing waits for how the tool ended", async (t) => {
		await leaving(t);
		t.engine.cells = [];
		await t.hub.interrupt("main");
		await t.settled();
		deepStrictEqual(t.turns(), []);
		await t.park();
		t.engine.goOn();
		await t.settled();
		deepStrictEqual([t.engine.streaming, t.turns().length, t.activity(), t.looks()], [false, 1, false, []]);
	}),
	guard("a Stop while main works on with another tool on the next engine closes the turn at once", async (t) => {
		await leaving(t);
		await t.park();
		t.engine.goOn();
		t.engine.use();
		await t.hub.interrupt("main");
		await t.settled();
		deepStrictEqual([t.engine.count("abort"), t.turns().length, t.activity(), t.looks()], [1, 1, false, []]);
	}),
	guard("a Stop while the tool of a moving session still holds the run ends the turn once the next engine shows nothing", async (t) => {
		await t.ask("run it");
		t.engine.leaving = t.engine.id;
		t.engine.say("", "toolUse");
		t.engine.command = ((command) => async (type: string, params?: Params) => {
			if (type !== "abort") return command(type, params);
			t.engine.leave(null);
			return {};
		})(t.engine.command.bind(t.engine));
		await t.hub.interrupt("main");
		await t.settled();
		await t.park();
		deepStrictEqual(t.turns(), []);
		t.look();
		await t.ended(1);
		deepStrictEqual([t.turns(), t.activity(), t.prompts().length, t.notices().includes("auto-continue")], [["interrupted"], false, 1, false]);
	}),
	guard("a Stop while main writes on the old engine ends the turn at once", async (t) => {
		await t.ask("write");
		t.engine.leaving = t.engine.id;
		await t.hub.interrupt("main");
		await t.ended(1);
		deepStrictEqual([t.activity(), t.looks()], [false, []]);
	}),
	guard("an old engine that cannot end the tool is told in the log, and the Stop still reaches the next one", async (t) => {
		await leaving(t);
		const command = t.engine.command.bind(t.engine);
		t.engine.command = async (type, params) => {
			if (params?.name === "eval_cells.stop_all") throw new Error("no such request");
			return command(type, params);
		};
		await t.hub.interrupt("main");
		match(t.logged.join("\n"), /moved cells not stopped \(main\): no such request/);
		await t.park();
		t.engine.goOn();
		await t.settled();
		strictEqual(t.engine.streaming, false);
	}),
	guard("a message sent on the way waits for the next engine and is read after what that engine writes", async (t) => {
		t.engine.interrupts = true;
		await leaving(t, null);
		await t.hub.sendText("main", "two", src, "owner");
		deepStrictEqual(t.prompts(), ["run it"]);
		await t.park();
		deepStrictEqual(t.prompts(), ["run it"]);
		t.engine.goOn();
		await t.engine.until("prompt", 2);
		deepStrictEqual([t.prompts(), asked(t, "prompt").map(({ interruptResponse }) => interruptResponse)], [["run it", "two"], [true, undefined]]);
		await t.hub.sendText("main", "three", src, "owner");
		strictEqual(asked(t, "prompt")[2]!.interruptResponse, true, "a later message is as usual");
		t.engine.end("all three");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.answering()], [["completed"], false]);
	}),
	guard("a message the engine took after a Stop takes the Stop back, so the move does not stop it", async (t) => {
		await t.ask("run it");
		const command = t.engine.command.bind(t.engine);
		t.engine.command = async (type, params) => type === "abort" ? {} : command(type, params);
		await t.hub.interrupt("main");
		await t.hub.sendText("main", "two", src, "owner");
		t.engine.command = command;
		t.engine.say("", "toolUse");
		t.engine.leave(null);
		await t.settled();
		await t.park();
		t.engine.goOn();
		await t.settled();
		deepStrictEqual([t.engine.count("abort"), t.engine.streaming, t.turns()], [0, true, []]);
	}),
	guard("a message sent after a Stop goes to a turn of its own", async (t) => {
		await leaving(t, null);
		await t.hub.interrupt("main");
		await t.hub.sendText("main", "two", src, "owner");
		await t.park();
		t.engine.goOn();
		await t.engine.until("prompt", 2);
		strictEqual(t.turns().length, 1);
		await t.until("the second turn", () => t.answering());
		t.engine.end("answer to two");
		await t.ended(2);
		deepStrictEqual(story(t).slice(-3), ["turn.started", "answer to two", "turn.completed"]);
	}),
	guard("the owner is told once why a message waits, and the message stays in the chat without an error", async (t) => {
		await leaving(t);
		deepStrictEqual(t.notices(), []);
		await t.hub.sendText("main", "two", src, "owner");
		await t.hub.sendText("main", "three", src, "owner");
		deepStrictEqual([t.notices(), t.errors()], [["message-waits-for-update"], 0]);
		match(t.said()[0]!, /two minutes/);
		deepStrictEqual(t.events.filter(({ type }) => type === "message.user").map(({ data }) => (data as Params).text), ["run it", "two", "three"]);
		await t.park();
		t.engine.goOn();
		t.engine.tell("cell-1");
		await t.engine.until("prompt", 3);
		deepStrictEqual([t.prompts(), t.notices().length], [["run it", "two", "three"], 1]);
	}),
	guard("a message waits until main reads how the tool ended, because a run of its own before that would lose it", async (t) => {
		await leaving(t);
		await t.park();
		t.engine.goOn();
		await t.hub.sendText("main", "two", src, "owner");
		deepStrictEqual([t.prompts().length, t.notices()], [1, ["message-waits-for-update"]]);
		t.engine.end("I wait for the tool");
		await t.settled();
		strictEqual(t.prompts().length, 1);
		t.engine.streaming = true;
		t.engine.event("agent_start");
		await t.settled();
		strictEqual(t.prompts().length, 1);
		t.engine.event("message_end", { message: { role: "custom", customType: "senpi-codemode:notification", content: "cell-1 completed" } });
		await t.engine.until("prompt", 2);
		await t.settled();
		t.engine.end("the tool said 42, and two");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.activity(), t.looks()], [["completed"], false, []]);
	}),
	guard("a message is read between two steps when main works on with a tool on the next engine", async (t) => {
		await leaving(t);
		await t.hub.sendText("main", "two", src, "owner");
		t.engine.use();
		await t.settled();
		strictEqual(t.prompts().length, 1, "a tool of the old engine changes nothing");
		await t.park();
		t.engine.goOn();
		await t.settled();
		strictEqual(t.prompts().length, 1);
		t.engine.use();
		await t.engine.until("prompt", 2);
		await t.settled();
		t.engine.end("both");
		await t.settled();
		deepStrictEqual([t.prompts(), t.turns()], [["run it", "two"], []]);
	}),
	guard("an engine that is lost while it opens the moved session shows no error, and the next one goes on", async (t) => {
		await leaving(t, null);
		const open = t.engine.hold("open_session"), opened = t.engine.count("open_session");
		const parked = t.park();
		await t.engine.until("open_session", opened + 1);
		t.away();
		open();
		await parked;
		deepStrictEqual([t.errors(), t.turns()], [0, []]);
		await t.ready();
		t.engine.goOn();
		t.engine.end("done");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.prompts().length, t.errors(), t.notices()], [["completed"], 1, 0, []]);
	}),
	guard("a restart of the gateway on the way keeps the message, its place and the wait for the tool", async (t) => {
		t.engine.interrupts = true;
		await leaving(t);
		await t.hub.sendText("main", "two", src, "owner");
		await t.restartGateway();
		deepStrictEqual([t.prompts(), t.notices(), t.errors(), t.activity(), t.turns()], [["run it"], ["message-waits-for-update"], 0, true, []]);
		await t.park();
		t.engine.goOn();
		t.engine.end("I wait for the tool");
		await t.settled();
		deepStrictEqual([t.turns(), t.prompts().length], [[], 1]);
		t.engine.tell("cell-1");
		await t.engine.until("prompt", 2);
		strictEqual(asked(t, "prompt")[1]!.interruptResponse, undefined);
		await t.settled();
		t.engine.end("both");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.prompts(), t.finals()], [["completed"], ["run it", "two"], ["I wait for the tool", "both"]]);
	}),
	guard("a restart of the gateway after the old engine's whole answer ends the turn, and the message goes to its own", async (t) => {
		await t.ask("short");
		t.engine.leaving = t.engine.id;
		t.away();
		t.engine.add({ role: "assistant", content: [{ type: "text", text: "done" }], stopReason: "stop" });
		t.engine.streaming = false;
		await t.hub.sendText("main", "two", src, "owner");
		await t.restartGateway();
		await t.engine.until("prompt", 2);
		deepStrictEqual([t.turns(), t.finals(), t.prompts()], [["completed"], ["done"], ["short", "two"]]);
	}),
	guard("an old engine that cannot list its tools is told in the log and the turn still goes on", async (t) => {
		await leaving(t);
		const command = t.engine.command.bind(t.engine);
		t.engine.command = async (type, params) => {
			if (params?.name === "eval_cells.list") throw new Error("no such request");
			return command(type, params);
		};
		await t.restartGateway();
		match(t.logged.join("\n"), /moved cells not read \(.+\): no such request/);
		deepStrictEqual([t.turns(), t.notices(), t.prompts().length], [[], [], 1]);
	}),
	...[false, true].map((restart) => guard(`a Stop ends only the older work; the message that waited gets an answer of its own${restart ? ", also over a restart of the gateway" : ""}`, async (t) => {
		await leaving(t);
		if (!restart) await t.hub.sendText("main", "two", src, "owner");
		await t.hub.interrupt("main");
		if (restart) {
			await t.hub.sendText("main", "two", src, "owner");
			await t.restartGateway();
		}
		deepStrictEqual([t.engine.cells, t.prompts()], [[], ["run it"]]);
		await t.park();
		t.engine.goOn();
		await t.engine.until("prompt", 2);
		strictEqual(t.turns().length, 1);
		await t.until("the second turn", () => t.answering());
		t.engine.end("answer to two");
		await t.ended(2);
		deepStrictEqual([t.prompts(), t.turns()[1], t.finals().at(-1), t.activity()], [["run it", "two"], "completed", "answer to two", false]);
	})),
	guard("a report that arrives on the way waits for the next engine", async (t) => {
		await leaving(t, null);
		t.report();
		await t.hub.notifyWorkUpdates("main");
		await t.park();
		strictEqual(t.engine.count("send_custom_message"), 0);
		t.engine.goOn();
		await t.engine.until("send_custom_message", 1);
	}),
	guard("a summary asked for on the way is refused like during an answer", async (t) => {
		await leaving(t, null);
		await t.hub.sendText("main", "/compact", src, "owner");
		strictEqual(t.engine.count("compact"), 0);
	}),
	guard("an answer to a work report stays open too, and the report is not given twice", async (t) => {
		t.report();
		await t.hub.notifyWorkUpdates("main");
		t.engine.say("", "toolUse");
		t.engine.leave(null);
		await t.settled();
		await t.park();
		deepStrictEqual([t.turns(), t.engine.count("send_custom_message")], [[], 1]);
		t.engine.goOn();
		t.engine.end("read it");
		await t.ended(1);
		strictEqual(t.turns()[0], "completed");
	}),
	guard("a next engine that does not go on is asked once, after the wait", async (t) => {
		await leaving(t, null);
		await t.park();
		deepStrictEqual([t.prompts().length, t.looks()], [1, [10_000]]);
		t.look();
		await t.engine.until("prompt", 2);
		await t.settled();
		deepStrictEqual([t.notices(), t.turns()], [["auto-continue"], []]);
		t.engine.end("done");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.activity(), t.prompts().length], [["completed"], false, 2]);
	}),
	guard("a tool whose end is never told keeps the turn open no longer than the wait", async (t) => {
		await leaving(t);
		await t.park();
		t.engine.goOn();
		t.engine.end("I wait for the tool");
		await t.settled();
		deepStrictEqual(t.looks(), [10_000]);
		t.look();
		await t.ended(1);
		deepStrictEqual([t.turns(), t.notices(), t.prompts().length, t.activity(), t.shown()], [["completed"], [], 1, false, false]);
	}),
	guard("a connection lost between two runs of the next engine still waits for how the tool ended", async (t) => {
		await leaving(t);
		await t.park();
		t.engine.goOn();
		t.engine.end("I wait for the tool");
		await t.settled();
		t.away();
		t.engine.kept = true;
		await t.ready();
		deepStrictEqual([t.turns(), t.activity()], [[], true]);
		t.engine.tell("cell-1");
		t.engine.end("the tool said 42");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.prompts().length], [["completed"], 1]);
	}),
	guard("a look during the run, or while the old engine still has the session, ends nothing", async (t) => {
		await leaving(t);
		t.look();
		deepStrictEqual([t.looks(), t.prompts().length], [[10_000], 1]);
		await t.park();
		t.engine.goOn();
		t.look();
		await t.settled();
		deepStrictEqual([t.prompts().length, t.turns(), t.notices()], [1, [], []]);
	}),
	guard("a look while the session is being opened waits for that open", async (t) => {
		await leaving(t, null);
		const open = t.engine.hold("open_session"), opened = t.engine.count("open_session");
		const parked = t.park();
		await t.engine.until("open_session", opened + 1);
		t.look();
		deepStrictEqual(t.looks(), [10_000]);
		open();
		await parked;
		deepStrictEqual([t.prompts().length, t.turns()], [1, []]);
	}),
	guard("a session that cannot be opened is tried three times; then the turn ends and the owner is told", async (t) => {
		await leaving(t, null);
		t.engine.refuse = "engine_down";
		await t.park();
		for (let errors = 1; errors < 3; errors++) {
			deepStrictEqual([t.errors(), t.turns()], [errors, []]);
			t.look();
			await t.until("the next error", () => t.errors() > errors);
			await t.settled();
		}
		await t.ended(1);
		deepStrictEqual([t.turns(), t.notices(), t.activity(), t.looks()], [["interrupted"], ["interrupted"], false, []]);
	}),
	guard("a session that opens at the second try goes on there", async (t) => {
		await leaving(t, null);
		t.engine.refuse = "engine_down";
		await t.park();
		t.engine.refuse = null;
		const opened = t.engine.count("open_session");
		t.look();
		await t.engine.until("open_session", opened + 1);
		await t.settled();
		t.engine.goOn();
		t.engine.end("done");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.prompts().length], [["completed"], 1]);
	}),
	guard("a lost connection on the way starts nothing twice", async (t) => {
		await leaving(t);
		t.away();
		t.engine.kept = true;
		await t.ready();
		deepStrictEqual([t.prompts().length, t.resumes(), t.notices(), t.turns()], [1, 0, [], []]);
		await t.park();
		t.engine.goOn();
		t.engine.tell("cell-1");
		t.engine.end("done");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.prompts().length], [["completed"], 1]);
	}),
	guard("a connection lost before the old engine ended the run finds the turn on its way", async (t) => {
		await t.ask("run it");
		t.away();
		t.engine.leaving = t.engine.id;
		t.engine.say("", "toolUse");
		t.engine.add({ role: "toolResult", content: [{ type: "text", text: "detached" }] });
		t.engine.streaming = false;
		t.engine.kept = true;
		await t.ready();
		deepStrictEqual([t.prompts().length, t.notices(), t.turns(), t.activity(), t.looks()], [1, [], [], true, [10_000]]);
	}),
	guard("the next engine that dies in its run leaves the cut answer to the recovery, once", async (t) => {
		await leaving(t);
		await t.park();
		t.engine.goOn();
		t.kill();
		await t.ready();
		deepStrictEqual([t.notices(), t.resumes(), t.prompts().length], [["auto-continue"], 1, 1]);
		t.engine.end("done");
		await t.ended(1);
		deepStrictEqual([t.turns(), t.activity()], [["completed"], false]);
	}),
	guard("an old engine that ends without handing over leaves the turn to the recovery", async (t) => {
		await leaving(t);
		t.engine.event("session_closed", { reason: "generation_ended" });
		t.engine.leaving = null;
		await t.hub.recover();
		deepStrictEqual([t.notices(), t.prompts().length, t.looks()], [["auto-continue"], 2, []]);
	}),
	guard("a new session on the way ends the turn, and the new session takes messages at once", async (t) => {
		await leaving(t, null);
		await t.hub.rotateSession("main", "manual");
		t.engine.leaving = null;
		deepStrictEqual([t.turns(), t.activity(), t.looks()], [["interrupted"], false, []]);
		await t.hub.sendText("main", "two", src, "owner");
		await t.hub.sendText("main", "three", src, "owner");
		strictEqual(t.prompts().length, 3);
	}),
];
