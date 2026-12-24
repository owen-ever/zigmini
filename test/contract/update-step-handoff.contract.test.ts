import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Entry, readEntries, resumesOf, type Scenario, scenario, until } from "./update-background.harness.ts";

// Bug 704: a zero-downtime update moves main and running works to the new engine at their next step boundary, and they go on there by
// themselves. Every step runs exactly once, main moves first, and work stays on the old engine when main does not work on the new one.

const STEPS = Array.from({ length: 100 }, (_, index) => index + 1);
const stepsRun = (text: string | undefined) => (text ?? "").trim().split("\n").filter(Boolean).map((line) => line.split(" ").map(Number) as [number, number]);
const commands = (entries: readonly Entry[]) => entries.filter((entry) => entry.message?.role === "user" && JSON.stringify(entry.message.content).includes("ZGW_WORK_COMMAND")).length;
const recorded = (entries: readonly Entry[], id: string) => entries.some((entry) => entry.message?.role === "toolResult" && entry.message.toolCallId === id);

type Moment = "while the answer is written" | "while a cell runs" | "between two steps";

/** Stops the work's turn at `moment` of a coming step; `reached` resolves there and `go` lets it run on. */
async function holdAt(s: Scenario, moment: Moment): Promise<{ readonly step: number; readonly reached: Promise<unknown>; readonly go: () => Promise<void> }> {
	const step = s.ticks("steps") + 4;
	if (moment === "while the answer is written") {
		const gate = `answer-bg_step_${step}`;
		expect((await s.control("hold", gate)).ok).toBe(true);
		return { step, reached: s.control("entered", gate), go: async () => { await s.control("release", gate); } };
	}
	if (moment === "while a cell runs") {
		const hold = join(s.probe, `hold-tool-${step}`);
		writeFileSync(hold, "");
		return { step, reached: until(`step ${step} runs`, [s.probe], () => s.ticks("steps") === step || undefined, 60_000), go: async () => {
			// The move takes the running cell out of the foreground: its step is recorded while the cell still runs.
			await until(`step ${step} is recorded`, [s.h.sessionDir], () => recorded(s.entries(), `bg_step_${step}`) || undefined, 30_000);
			rmSync(hold);
		} };
	}
	const hold = join(s.probe, "hold-between");
	rmSync(join(s.probe, "between.entered"), { force: true });
	writeFileSync(hold, "");
	return { step, reached: until("the turn waits between two steps", [s.probe], () => s.file("between.entered"), 60_000), go: async () => { rmSync(hold); } };
}

test("a running turn moves at its next step on every one of six updates in a row, and every step runs exactly once", () => scenario({
	instructions: (probe) => `fixture:steps:${probe}`, foregroundSeconds: 600,
}, async (s) => {
	await until("the work is inside its turn", [s.probe], () => s.ticks("steps") >= 2 || undefined, 60_000);
	const rounds: Record<string, unknown>[] = [];
	for (const moment of ["while the answer is written", "while a cell runs", "between two steps", "while the answer is written", "while a cell runs", "between two steps"] as const) {
		const resumes = s.resumes();
		const hold = await holdAt(s, moment);
		await hold.reached;
		const at = s.ticks("steps");
		const update = s.update();
		await update.draining;
		const asked = Date.now();
		await hold.go();
		const moved = await s.outcome(until("the work opened on the new engine", [s.h.sessionDir], () => s.resumes() === resumes + 1 || undefined, 60_000));
		const movedMs = Date.now() - asked;
		const went = await s.outcome(until("the work went on", [s.probe], () => s.ticks("steps") > at + 1 || undefined, 60_000));
		const result = await update.done;
		rounds.push({ moment, step: hold.step, at, moved, movedMs, went, wentMs: Date.now() - asked, result });
		s.mark(JSON.stringify(rounds.at(-1)));
	}
	const done = await s.outcome(until("the work finished all its steps", [s.h.sessionDir], () => s.said("ZGW_BG_STEPS_DONE") || undefined, 120_000));
	const run = stepsRun(s.file("steps"));
	console.log(`BG704_STEPS ${JSON.stringify({ rounds, done, count: run.length, commands: commands(s.entries()) })}`);
	expect(rounds.map(({ moment, moved, went, result }) => ({ moment, moved, went, result }))).toEqual(rounds.map(({ moment }) => ({ moment, moved: "yes", went: "yes", result: "promoted" })));
	expect({ done, order: run.map(([index]) => index), commands: commands(s.entries()) }).toEqual({ done: "yes", order: STEPS, commands: 1 });
}), 900_000);

test("main moves first in the middle of its own turn and goes on by itself; the work follows only after main answered", () => scenario({
	instructions: (probe) => `fixture:steps:${probe}`,
}, async (s) => {
	mkdirSync(join(s.probe, "main"));
	s.post(`ZGW_TEST_STEPS ${join(s.probe, "main")}`);
	await until("main is inside its turn", [join(s.probe, "main")], () => s.ticks("main/steps") >= 3 || undefined, 60_000);
	const prompts = s.mainEntries().filter((entry) => entry.message?.role === "user").length;
	const update = s.update();
	await update.draining;
	const atDrain = { main: resumesOf(s.mainEntries()), work: s.resumes() };
	const result = await update.done;
	const done = await s.outcome(until("both finished their steps", [s.h.sessionDir], () => (s.said("ZGW_BG_STEPS_DONE") &&
		s.mainEntries().some((entry) => entry.message?.role === "assistant" && JSON.stringify(entry.message.content).includes("ZGW_BG_STEPS_DONE"))) || undefined, 120_000));
	const order = [stepsRun(s.file("main/steps")), stepsRun(s.file("steps"))].map((run) => run.map(([index]) => index));
	const added = s.mainEntries().filter((entry) => entry.message?.role === "user").length - prompts;
	expect({ atDrain, result, done, resumes: { main: resumesOf(s.mainEntries()), work: s.resumes() }, order, added, commands: commands(s.entries()) })
		.toEqual({ atDrain: { main: 1, work: 0 }, result: "promoted", done: "yes", resumes: { main: 1, work: 1 }, order: [STEPS, STEPS], added: 0, commands: 1 });
}), 600_000);

test("when main does not work on the new engine, the running work stays on the old one and main comes back", () => scenario({
	instructions: (probe) => `fixture:steps:${probe}`,
}, async (s) => {
	await until("the work is inside its turn", [s.probe], () => s.ticks("steps") >= 2 || undefined, 60_000);
	const update = s.update({ refuseMain: true });
	const drained = await s.outcome(update.draining);
	const result = await update.done;
	const at = s.ticks("steps");
	await s.say("ZGW_TEST_MAIN_PING answered on the old engine");
	const done = await s.outcome(until("the work finished all its steps", [s.h.sessionDir], () => s.said("ZGW_BG_STEPS_DONE") || undefined, 120_000));
	console.log(`BG704_REFUSED ${JSON.stringify({ drained, result, signals: update.signals, at, resumes: s.resumes(), mainResumes: resumesOf(s.mainEntries()) })}`);
	expect(update.signals.map((line) => line.includes('"engineKept":true'))).toEqual([true]);
	expect({ result, done, resumes: s.resumes(), commands: commands(s.entries()), order: stepsRun(s.file("steps")).map(([index]) => index) })
		.toEqual({ result: "failure", done: "yes", resumes: 0, commands: 1, order: STEPS });
	expect(s.mainEntries().some((entry) => entry.message?.role === "assistant" && JSON.stringify(entry.message.content).includes("answered on the old engine"))).toBe(true);
}), 600_000);

const inOrder = (s: Scenario) => stepsRun(s.file("steps")).every(([index], at) => index === at + 1);
const told = (entries: readonly Entry[], text: string) => entries.filter((entry) => entry.customType === "zgw:engine-handoff" && JSON.stringify(entry).includes(text)).length;

test("a step longer than the limit is cut, and the work is told what was cut and goes on without repeating a step", () => scenario({
	instructions: (probe) => `fixture:steps:${probe}`, foregroundSeconds: 600, env: { SENPI_STEP_HANDOFF_WAIT_MS: "3000", SENPI_STEP_HANDOFF_CELL_WAIT_MS: "3000" },
}, async (s) => {
	const cut = async (reached: Promise<unknown>, release: () => Promise<unknown>, what: string) => {
		const resumes = s.resumes(), before = s.ticks("steps");
		await reached;
		const update = s.update();
		await update.draining;
		const moved = await s.outcome(until("the work opened on the new engine", [s.h.sessionDir], () => s.resumes() === resumes + 1 || undefined, 60_000));
		await release();
		const went = await s.outcome(until("the work went on", [s.probe], () => s.ticks("steps") > before + 6 || undefined, 60_000));
		return { moved, went, told: told(s.entries(), what), result: await update.done, inOrder: inOrder(s) };
	};
	await until("the work is inside its turn", [s.probe], () => s.ticks("steps") >= 2 || undefined, 60_000);
	const answer = await holdAt(s, "while the answer is written");
	const expected = { moved: "yes", went: "yes", told: 1, result: "promoted" as const, inOrder: true };
	expect(await cut(answer.reached, answer.go, "the answer you were writing was cut")).toEqual(expected);
	// Engine 5.1.188 puts a cell in the background as soon as the move asks, also one that may not time out (senpi#9412), so its step ends there.
	// The move waits for the cell until its own limit and then goes on without it (test/engine-source/update-background.guards.ts cuts a tool call).
	writeFileSync(join(s.probe, "no-detach"), "");
	const step = s.ticks("steps") + 4;
	writeFileSync(join(s.probe, `hold-tool-${step}`), "");
	const tool = await cut(until(`step ${step} runs`, [s.probe], () => s.ticks("steps") === step || undefined, 60_000),
		async () => { rmSync(join(s.probe, "no-detach")); rmSync(join(s.probe, `hold-tool-${step}`)); }, "The engine was updated between two steps of your turn");
	expect(tool).toEqual(expected);
	expect(commands(s.entries())).toBe(1);
}), 600_000);

test("a work that waits for a tool permission moves only after the answer, and the tool runs once", () => scenario({
	instructions: (probe) => `fixture:steps:${probe}`, foregroundSeconds: 600, permissionPreset: "read-only",
}, async (s) => {
	const card = await s.nextCard();
	const update = s.update();
	await update.draining;
	const waiting = { moved: s.resumes(), ran: s.ticks("steps"), cards: (await s.cards()).map((item) => item.id) };
	expect(await s.allow((await s.cards())[0]!)).toBe(200);
	const moved = await s.outcome(until("the work opened on the new engine", [s.h.sessionDir], () => s.resumes() === 1 || undefined, 60_000));
	const result = await update.done;
	const next = await s.nextCard([card.id]);
	const before = s.ticks("steps");
	expect(await s.allow(next)).toBe(200);
	await until("the next step runs on the new engine", [s.probe], () => s.ticks("steps") === 2 || undefined, 30_000);
	expect({ waiting, moved, result, before, work: next.workId !== null }).toEqual({ waiting: { moved: 0, ran: 0, cards: [card.id] }, moved: "yes", result: "promoted", before: 1, work: true });
}), 600_000);

test("a permission card still open at the limit is replaced by one answerable card, and the tool runs once after the answer", () => scenario({
	instructions: (probe) => `fixture:steps:${probe}`, foregroundSeconds: 600, permissionPreset: "read-only", env: { SENPI_STEP_HANDOFF_WAIT_MS: "3000" },
}, async (s) => {
	const first = (await s.nextCard()).id;
	const result = await s.update().done;
	const second = await s.nextCard([first]);
	// Every card that still needs something; a closed one is not listed.
	const open = ((await (await s.api("/api/decisions")).json()) as { decisions: { id: string }[] }).decisions.map((card) => card.id);
	const before = s.ticks("steps");
	const late = await s.allow({ ...second, id: first });
	const answered = await s.allow(second);
	// The next step asks for its own card only after this one ended.
	await s.nextCard([first, second.id]);
	expect({ result, open, before, late, answered, after: s.ticks("steps") }).toEqual({ result: "promoted", open: [second.id], before: 0, late: 409, answered: 200, after: 1 });
}), 600_000);

test("a message to main during its move is answered exactly once, and a stopped work stays stopped", () => scenario({
	instructions: (probe) => `fixture:steps:${probe}`, foregroundSeconds: 600,
}, async (s) => {
	await until("the work is inside its turn", [s.probe], () => s.ticks("steps") >= 2 || undefined, 60_000);
	const id = (await s.workItem())!.id;
	await s.say(`ZGW_TEST_TOOL ${JSON.stringify({ name: "zgw_work_cancel", id: "call_bg_cancel", args: { work_id: id, reason: "contract", mode: "interrupt" } })}`);
	const main = join(s.probe, "main");
	mkdirSync(main);
	const step = 4;
	expect((await s.control("hold", `answer-main_step_${step}`)).ok).toBe(true);
	s.post(`ZGW_TEST_STEPS ${main}`);
	expect((await s.control("entered", `answer-main_step_${step}`)).ok).toBe(true);
	const stoppedAt = s.ticks("steps");
	const update = s.update();
	await update.mainAsked;
	s.post("ZGW_TEST_MAIN_PING answered during the move");
	await until("the message reached the old engine", [s.h.sessionDir], () => s.mainEntries().some((entry) => JSON.stringify(entry).includes("answered during the move")) || undefined, 30_000);
	// Bug 719: the message ends the answer that is half written (it has not asked for step 4 yet) and is answered at once, before the gate opens.
	const count = (role: string) => s.mainEntries().filter((entry) => entry.message?.role === role && JSON.stringify(entry.message.content).includes("answered during the move")).length;
	await until("the message was answered", [s.h.sessionDir], () => count("assistant") > 0 || undefined, 60_000);
	await s.control("release", `answer-main_step_${step}`);
	const result = await update.done;
	console.log(`BG704_MESSAGE ${JSON.stringify({ result, asked: count("user"), answered: count("assistant"), mainResumes: resumesOf(s.mainEntries()), work: await s.workItem(), workResumes: s.resumes(), stoppedAt, steps: s.ticks("steps") })}`);
	// The step's cell left the foreground for the move; its result is one more notice, which the fake model answers with the same words.
	const cellNotices = s.mainEntries().filter((entry) => entry.customType === "senpi-codemode:notification" && entry.type === "custom_message").length;
	expect({ result, asked: count("user"), answered: count("assistant") - cellNotices, mainSteps: stepsRun(s.file("main/steps")).map(([index]) => index), work: { resumes: s.resumes(), steps: s.ticks("steps") } })
		.toEqual({ result: "promoted", asked: 1, answered: 1, mainSteps: [1, 2, 3], work: { resumes: 0, steps: stoppedAt } });
}), 600_000);

test("messages to main before, at and after its release are each taken exactly once", () => scenario({
	instructions: (probe) => `fixture:steps:${probe}`, foregroundSeconds: 600,
}, async (s) => {
	// Held inside the call of step 4: a message doesn't end that answer (bug 719), so main still runs the step and is let go after it.
	const main = join(s.probe, "main"), gate = "call-main_step_4";
	mkdirSync(main);
	expect((await s.control("hold", gate)).ok).toBe(true);
	s.post(`ZGW_TEST_STEPS ${main}`);
	expect((await s.control("entered", gate)).ok).toBe(true);
	const texts = ["before", "at", "after"].map((moment) => `sent ${moment} the release of main`);
	const taken = (role: string) => s.mainEntries().filter((entry) => entry.message?.role === role).flatMap((entry) => texts.filter((text) => JSON.stringify(entry.message!.content).includes(text)));
	const update = s.update();
	await update.mainAsked;
	s.post(`ZGW_TEST_MAIN_PING ${texts[0]}`);
	await until("the first message reached the old engine", [s.h.sessionDir], () => JSON.stringify(s.mainEntries()).includes(texts[0]!) || undefined, 30_000);
	await s.control("release", gate);
	// The step is on record: the old engine lets the session go next.
	await until("the step is recorded", [s.h.sessionDir], () => recorded(s.mainEntries(), "main_step_4") || undefined, 30_000);
	s.post(`ZGW_TEST_MAIN_PING ${texts[1]}`);
	await update.draining;
	s.post(`ZGW_TEST_MAIN_PING ${texts[2]}`);
	expect(await update.done).toBe("promoted");
	await until("every message is in the conversation", [s.h.sessionDir], () => texts.every((text) => taken("user").includes(text)) || undefined, 60_000);
	await until("the last message was answered", [s.h.sessionDir], () => taken("assistant").includes(texts[2]!) || undefined, 60_000);
	expect({ asked: taken("user").sort(), steps: stepsRun(s.file("main/steps")).map(([index]) => index) }).toEqual({ asked: [...texts].sort(), steps: [1, 2, 3, 4] });
}), 600_000);

test("a main that is compacting before the update finishes the compaction, moves and answers", () => scenario({
	instructions: (probe) => `fixture:steps:${probe}`, compacts: true,
}, async (s) => {
	expect((await s.control("hold", "compaction")).ok).toBe(true);
	s.post("/compact");
	expect((await s.control("entered", "compaction")).ok).toBe(true);
	const update = s.update();
	await update.mainAsked;
	const atAsk = { compactions: s.mainEntries().filter((entry) => entry.type === "compaction").length, moved: resumesOf(s.mainEntries()) };
	await s.control("release", "compaction");
	const result = await update.done;
	await s.say("ZGW_TEST_MAIN_PING answered after the compaction");
	const compactions = s.mainEntries().filter((entry) => entry.type === "compaction").length;
	expect({ atAsk, result, compactions, answered: s.mainEntries().some((entry) => entry.message?.role === "assistant" && JSON.stringify(entry.message.content).includes("answered after the compaction")) })
		.toEqual({ atAsk: { compactions: 0, moved: 0 }, result: "promoted", compactions: 1, answered: true });
}), 600_000);

test("a work whose turn is compacting when the update asks finishes the compaction and goes on without repeating a step", () => scenario({
	instructions: (probe) => `fixture:steps:${probe}`, foregroundSeconds: 600, compacts: true,
}, async (s) => {
	const compactions = () => s.entries().filter((entry) => entry.type === "compaction").length;
	await until("the work is inside its turn", [s.probe], () => s.ticks("steps") >= 4 || undefined, 60_000);
	expect((await s.control("hold", "compaction")).ok).toBe(true);
	writeFileSync(join(s.probe, "fill"), "");
	expect((await s.control("entered", "compaction")).ok).toBe(true);
	const at = s.ticks("steps");
	const update = s.update();
	await update.draining;
	const before = { compactions: compactions(), moved: s.resumes() };
	await s.control("release", "compaction");
	const moved = await s.outcome(until("the work opened on the new engine", [s.h.sessionDir], () => s.resumes() === 1 || undefined, 60_000));
	const went = await s.outcome(until("the work went on", [s.probe], () => s.ticks("steps") > at + 4 || undefined, 60_000));
	const all = s.entries();
	const again = all.slice(all.findIndex((entry) => resumesOf([entry]) === 1)).filter((entry) => entry.type === "compaction").length;
	expect({ before, moved, went, result: await update.done, compacted: compactions() > 0, again, inOrder: inOrder(s), commands: commands(all) })
		.toEqual({ before: { compactions: 0, moved: 0 }, moved: "yes", went: "yes", result: "promoted", compacted: true, again: 0, inOrder: true, commands: 1 });
}), 600_000);

// The restarted gateway opens the works one by one, and a draining engine opens no session any more. On 2026-12-23 the old engine drained
// before all works were open again: the ones left over worked on there, but the gateway refused each of their reports until the end.
test("every work that still answers on the old engine can report there while it drains", () => scenario({
	instructions: () => "fixture:hold:bg-cut", foregroundSeconds: 600,
}, async (s) => {
	const gates = ["bg-cut", "report-2", "report-3", "report-4"];
	expect((await s.control("entered", gates[0]!)).ok).toBe(true);
	for (const gate of gates.slice(1)) {
		expect((await s.control("hold", gate)).ok).toBe(true);
		await s.say(`ZGW_TEST_TOOL ${JSON.stringify({ name: "zgw_work_start", id: `call_${gate}`, args: { title: gate, goal: "bug 704", cwd: s.h.workDir, instructions: `fixture:hold:${gate}` } })}`);
		expect((await s.control("entered", gate)).ok).toBe(true);
	}
	const update = s.update();
	await update.draining;
	for (const gate of gates) expect((await s.control("release", gate)).ok).toBe(true);
	const works = () => readdirSync(s.h.sessionDir).filter((name) => name.startsWith("zgw-work-") && name.endsWith(".jsonl")).map((name) => readEntries(join(s.h.sessionDir, name)));
	const reports = () => works().map((entries) => entries.filter((entry) => entry.message?.role === "toolResult" && entry.message.toolCallId?.startsWith("call_work_report_"))
		.map((entry) => ({ refused: entry.message!.isError === true, onOldEngine: resumesOf(entries.slice(0, entries.indexOf(entry))) === 0 })));
	await until("every work reported", [s.h.sessionDir], () => reports().every((list) => list.length > 0) || undefined, 60_000);
	expect({ reports: reports(), result: await update.done }).toEqual({ reports: gates.map(() => [{ refused: false, onOldEngine: true }]), result: "promoted" });
}), 600_000);
