import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { guard, load, type Modules, type Rig, src } from "../fixtures/cut-answer.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 342: right after a connection the owner can start a new session of main while the works come back, and
// nothing of the works is lost; maintenance still waits. The new session also wins over the answer bug 988 goes on with by itself.
// node:assert is used so a killed mutant does not fail the test.

export { load };
export type { Modules };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "async admitWorkRecovery(operation" },
	{ file: "src/hub.ts", anchor: "if (this.admissions > 0 || this.recoveries > 0)", lines: 1 },
	{ file: "src/hub.ts", anchor: "for (const conv of conversations) for (let again = true; again;) {", lines: 6 },
	{ file: "src/hub.ts", anchor: "again = rt.rotations !== rotations;", lines: 2 },
	{ file: "src/hub.ts", anchor: "rt.rotations++;", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (reason === \"manual\" && this.autoContinuing(convId)) {", lines: 4 },
	{ file: "src/hub.ts", anchor: "(hold.state === \"unfinished_turn\" || hold.state === \"opening\"", lines: 1 },
	{ file: "src/hub.ts", anchor: "const own = this.autoContinuing(convId) ||", lines: 1 },
	{ file: "src/hub.ts", anchor: "const blockers = reason === null ? await this.plainRotationBlockers(", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (this.autoContinuing(convId)) for (const kind of", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (rt.rotating) throw new Error(\"session_rotating\"); // recover()", lines: 1 },
	{ file: "src/hub.ts", anchor: "private async asContinuation<T>(" },
	{ file: "src/hub.ts", anchor: "private autoContinuing(convId: string)" },
	{ file: "src/hub.ts", anchor: "private async endContinuation(convId: string)" },
	{ file: "src/hub.ts", anchor: "rt.runEnded?.();", lines: 2 },
];

const file = (t: Rig) => t.store.getConversation("main")?.threadId;
const rotated = (t: Rig) => t.events.filter(({ type }) => type === "session.rotated").length;
const blockers = async (t: Rig) => (await t.hub.forcedRotationPreview("main")).blockers;
/** Main after its first answer, away from the engine, with the works' recovery held open once the engine is back. */
async function comingBack(t: Rig, whileAway = () => {}) {
	await t.ask("first");
	t.engine.end("answer");
	await t.ended(1);
	t.away();
	whileAway();
	const works = Promise.withResolvers<Response>();
	const main = t.ready();
	return { works, main, recovery: t.hub.admitWorkRecovery(() => works.promise) };
}

export const GUARDS: readonly Guard<Modules>[] = [
	guard("a new session starts while the works come back, and the recovery and a report that arrives then are kept", async (t) => {
		t.work();
		const { works, main, recovery } = await comingBack(t);
		await main;
		deepStrictEqual(await blockers(t), []);
		const before = file(t);
		await t.hub.rotateSession("main", "manual");
		ok(file(t) !== before, "a new session file");
		t.report();
		await t.hub.notifyWorkUpdates("main");
		works.resolve(new Response("back"));
		strictEqual(await (await recovery).text(), "back");
		const given = t.engine.asked.filter(({ type }) => type === "send_custom_message");
		deepStrictEqual(given.map(({ params }) => params.sessionId), [t.engine.id], "the report went to the new session, once");
		strictEqual(t.store.openWorks("main").length, 1, "the open work is still main's");
		strictEqual(t.errors(), 0);
	}),
	guard("maintenance waits for the recovery of the works, and a recovery waits for maintenance", async (t) => {
		const { works, main, recovery } = await comingBack(t);
		await main;
		strictEqual(t.hub.holdMaintenance("m"), "maintenance_admission_pending");
		works.resolve(new Response());
		strictEqual((await recovery).status, 200);
		strictEqual(t.hub.holdMaintenance("m"), null);
		let ran = false;
		const refused = await t.hub.admitWorkRecovery(async () => { ran = true; return new Response(); });
		deepStrictEqual([refused.status, ran], [503, false]);
		t.hub.releaseMaintenance("m");
		strictEqual((await t.hub.admitWorkRecovery(async () => new Response())).status, 200);
	}),
	guard("maintenance waits for a report whose conversation is not known yet", async (t) => {
		const body = Promise.withResolvers<Response>();
		const report = t.hub.admitWorkRequest(() => body.promise);
		strictEqual(t.hub.holdMaintenance("m"), "maintenance_admission_pending");
		body.resolve(new Response());
		await report;
		strictEqual(t.hub.holdMaintenance("m"), null);
	}),
	guard("a failed recovery of the works holds maintenance no longer", async (t) => {
		await rejects(t.hub.admitWorkRecovery(async () => { throw new Error("no engine"); }), /no engine/);
		strictEqual(t.hub.holdMaintenance("m"), null);
	}),
	guard("a new session asked for while main's session is being opened waits for that open", async (t) => {
		t.work();
		let open = () => {}, opened = 0;
		const { works, main, recovery } = await comingBack(t, () => { open = t.engine.hold("open_session"); opened = t.engine.count("open_session"); });
		await t.engine.until("open_session", opened + 1);
		const rotation = t.hub.rotateSession("main", "manual");
		open();
		await rotation;
		works.resolve(new Response());
		await recovery;
		deepStrictEqual([rotated(t), t.errors()], [1, 0]);
		strictEqual(t.hub.finishActivityRecovery(await main as number), true, "the state of main is known again");
	}),
	guard("a recovery that meets a new session looks at the conversation again after it", async (t) => {
		t.work();
		await t.ask("first");
		t.engine.end("answer");
		await t.ended(1);
		const close = t.engine.hold("close_session");
		const rotation = t.hub.rotateSession("main", "manual");
		await t.engine.until("close_session", 1);
		const recovery = t.hub.recover();
		close();
		await Promise.all([rotation, recovery]);
		deepStrictEqual([rotated(t), t.errors()], [1, 0]);
	}),
	guard("the new session wins over a cut answer that is looked at", async (t) => {
		await t.ask("long task");
		t.kill();
		const state = t.engine.hold("get_state"), looked = t.engine.count("get_state");
		const back = t.ready();
		await t.engine.until("get_state", looked + 1);
		const rotation = t.hub.rotateSession("main", "manual");
		state();
		await Promise.all([rotation, back]);
		deepStrictEqual([t.resumes(), t.prompts().length, t.notices().includes("auto-continue")], [0, 1, false]);
		deepStrictEqual([rotated(t), t.turns(), t.answering(), t.errors()], [1, ["interrupted"], false, 0]);
	}),
	guard("a recovery without an engine asks for nothing", async (t) => {
		await t.ask("long task");
		t.kill();
		const asked = t.engine.asked.length;
		await t.hub.recover();
		deepStrictEqual([t.engine.asked.length, t.errors()], [asked, 0]);
	}),
	guard("a new session keeps maintenance out from the moment it is asked for", async (t) => {
		await t.ask("first");
		t.engine.end("answer");
		await t.ended(1);
		const rotation = t.hub.rotateSession("main", "manual");
		strictEqual(t.hub.holdMaintenance("m"), "maintenance_gateway_work");
		await rotation;
		strictEqual(rotated(t), 1);
	}),
	guard("a new session that waited for the end of an answer does not pass maintenance", async (t) => {
		await t.ask("long task");
		t.kill();
		await t.ready();
		const command = t.engine.command.bind(t.engine);
		let held: string | null = "not asked";
		t.engine.command = async (type, params) => {
			const answer = await command(type, params);
			if (type !== "abort") return answer;
			await t.until("the answer ended", () => !t.answering());
			held = t.hub.holdMaintenance("m");
			return answer;
		};
		await rejects(t.hub.rotateSession("main", "manual"), /maintenance_held/);
		deepStrictEqual([held, rotated(t), t.events.filter(({ type }) => type === "session.transition").length], [null, 0, 0]);
	}),
	guard("a continuation that started no run holds no new session, and nothing is stopped for it", async (t) => {
		await t.ask("long task");
		t.kill();
		t.engine.resume = { resumed: false, reason: "not_paused" };
		await t.ready();
		deepStrictEqual([t.notices(), await blockers(t)], [["auto-continue"], []]);
		await t.hub.rotateSession("main", "manual");
		deepStrictEqual([t.engine.count("abort"), rotated(t)], [0, 1]);
	}),
	guard("a new session asked for on the way of a continuation stops nothing once the engine is gone", async (t) => {
		await t.ask("long task");
		t.kill();
		const resume = t.engine.hold("resume_session");
		const back = t.ready();
		await t.engine.until("resume_session", 1);
		const rotation = rejects(t.hub.rotateSession("main", "manual"), /session_ownership_unknown/);
		t.away();
		resume();
		await Promise.all([rotation, back]);
		deepStrictEqual([t.engine.count("abort"), rotated(t)], [0, 0]);
	}),
	guard("a report whose notice the engine kept back holds no new session, which gets it", async (t) => {
		await t.ask("first");
		t.engine.end("answer");
		await t.ended(1);
		t.engine.holds = ["elsewhere"];
		t.report();
		await t.hub.notifyWorkUpdates("main");
		await t.hub.rotateSession("main", "manual");
		await t.engine.until("send_custom_message", 2);
		deepStrictEqual([rotated(t), t.errors()], [1, 0]);
	}),
	guard("a cut answer goes on after a new session was refused", async (t) => {
		await t.ask("long task");
		t.kill();
		const state = t.engine.hold("get_state"), looked = t.engine.count("get_state");
		const back = t.ready();
		await t.engine.until("get_state", looked + 1);
		const readiness = t.engine.command.bind(t.engine);
		t.engine.command = async (type, params) => type === "extension_request" && String(params?.name).startsWith("zgw.continuity") ? { version: 1, status: "unknown", reason: "elsewhere" } : readiness(type, params);
		const rotation = rejects(t.hub.rotateSession("main", "manual"), /session_ownership_unknown/);
		state();
		await Promise.all([rotation, back]);
		deepStrictEqual([rotated(t), t.resumes(), t.notices()], [0, 1, ["auto-continue"]]);
	}),
	guard("the new session wins over a continuation that is on its way to the engine", async (t) => {
		await t.ask("long task");
		t.kill();
		const resume = t.engine.hold("resume_session");
		const back = t.ready();
		await t.engine.until("resume_session", 1);
		const rotation = t.hub.rotateSession("main", "manual");
		resume();
		await Promise.all([rotation, back]);
		deepStrictEqual([t.engine.count("abort"), rotated(t), t.answering(), t.prompts().length], [1, 1, false, 1]);
	}),
	...[false, true].map((seen) => guard(`the new session waits for the end of a run that the engine stops later${seen ? "" : ", even if the gateway has not seen it start"}`, async (t) => {
		await t.ask("long task");
		t.kill();
		const command = t.engine.command.bind(t.engine);
		const order: string[] = [];
		const stopped = Promise.withResolvers<void>();
		if (seen) await t.ready();
		const resume = seen ? () => {} : t.engine.hold("resume_session"), asked = t.engine.count("resume_session");
		t.engine.command = async (type, params) => {
			if (type === "extension_request" && String(params?.name) === "zgw.continuity_readiness") order.push("readiness");
			if (type === "abort") {
				stopped.resolve();
				return {};
			}
			if (seen || type !== "resume_session") return command(type, params);
			t.engine.asked.push({ type, params: params ?? {} });
			await t.engine.gates.get(type);
			t.engine.holds = [];
			t.engine.streaming = true;
			return { resumed: true, turnStarted: true };
		};
		const back = seen ? Promise.resolve(0) : t.ready();
		if (!seen) await t.until("the continuation is announced", () => t.notices().includes("auto-continue"));
		const rotation = t.hub.rotateSession("main", "manual");
		resume();
		await stopped.promise;
		await new Promise((resolve) => setImmediate(resolve)); // Everything that waits for nothing has run.
		if (!seen) t.engine.event("agent_start");
		order.push("ended");
		t.engine.end("", "aborted");
		await Promise.all([rotation, back]);
		deepStrictEqual([order, rotated(t), t.engine.count("resume_session") - asked], [["ended", "readiness"], 1, seen ? 0 : 1]);
	})),
	guard("the new session wins over the answer that goes on, and nothing of it goes on in the new one", async (t) => {
		await t.ask("long task");
		t.kill();
		await t.ready();
		deepStrictEqual([await blockers(t), t.answering()], [[], true]);
		const before = file(t);
		await t.hub.rotateSession("main", "manual");
		deepStrictEqual([t.engine.count("abort"), rotated(t), t.answering()], [1, 1, false]);
		ok(file(t) !== before);
		t.away();
		await t.ready();
		deepStrictEqual([t.resumes(), t.prompts().length], [1, 1]);
	}),
	guard("an answer the gateway sees holds a new session back although the engine says it is ready", async (t) => {
		await t.ask("long task");
		const command = t.engine.command.bind(t.engine);
		t.engine.command = async (type, params) => {
			const answer = await command(type, params) as Record<string, unknown>;
			return type === "extension_request" ? { ...answer, status: "ready", reason: null } : answer;
		};
		deepStrictEqual(await blockers(t), ["main_turn"]);
	}),
	guard("an answer to the owner's own message still holds a new session back", async (t) => {
		await t.ask("long task");
		deepStrictEqual(await blockers(t), ["main_turn"]);
		await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
		strictEqual(t.engine.count("abort"), 0);
	}),
	guard("an answer the owner wrote to after it went on holds a new session back again", async (t) => {
		await t.ask("long task");
		t.kill();
		await t.ready();
		await t.hub.sendText("main", "and this", src, "owner");
		deepStrictEqual(await blockers(t), ["main_turn"]);
		await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
		strictEqual(t.engine.count("abort"), 0);
	}),
	guard("a later answer holds a new session back although an earlier one had been continued", async (t) => {
		await t.ask("one");
		t.kill();
		await t.ready();
		t.engine.end("done");
		await t.ended(1);
		t.report();
		await t.hub.notifyWorkUpdates("main");
		strictEqual(t.answering(), true);
		await rejects(t.hub.rotateSession("main", "manual"), /turn_running/);
		strictEqual(t.engine.count("abort"), 0);
	}),
	guard("a rotation the owner did not ask for never stops the answer that goes on", async (t) => {
		await t.ask("long task");
		t.kill();
		await t.ready();
		await rejects(t.hub.rotateSession("main", "age"), /turn_running/);
		strictEqual(t.engine.count("abort"), 0);
	}),
];
