import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { bootWorkChat, until, type WorkChatRig } from "../fixtures/work-chat-rig.ts";

// Work 5417268e on the real engine, with the feature opened for tests (test/parked.json): in every state of a work a message of the user
// arrives once, leaves the state as it has to be, and wakes main never.
let rig: WorkChatRig;
beforeAll(async () => { rig = await bootWorkChat({ modelInput: ["text", "image"] }); }, 120_000);
afterAll(async () => { await rig?.close(); }, 60_000);

const SILENT = "ZGW_WORK_SILENT";
const report = (args: Record<string, unknown>) => `ZGW_TEST_TOOL ${JSON.stringify({ name: "zgw_work_report", id: `r${crypto.randomUUID().slice(0, 8)}`, args: { details: {}, ...args } })}`;
/** main's requests from here on; everything that woke it before is over. */
const quietMain = async () => {
	await rig.mainAfter(rig.mainAsked().length);
	return rig.mainAsked().length;
};
const notes = (text: string) => {
	const line = text.split("\n").find((one) => one.startsWith("ZGW_WORK_USER_NOTES "));
	return line ? (JSON.parse(line.slice("ZGW_WORK_USER_NOTES ".length)).notes as { kind: string; text?: string; work_id: string }[]) : [];
};
/** What a tool of main asks the gateway. */
const asMain = (operation: string, payload: Record<string, unknown>) => {
	const main = join(rig.h.sessionDir, "zgw-main.jsonl");
	return fetch(`${rig.base}/internal/work`, { method: "POST", headers: { authorization: `Bearer ${rig.h.token}`, "content-type": "application/json" },
		body: JSON.stringify({ operation, sourceSessionPath: main, requestKey: JSON.stringify([main, crypto.randomUUID()]), payload }) });
};
/** A gateway that starts again takes back main's session first and the works after it. Until then it refuses a new work, also when the engine is ready. */
const restart = async (between?: () => Promise<void>) => {
	await rig.restart(between);
	await until("the works are back", async () => (await asMain("list", { filter: "all" })).ok);
};
/** What the user writes so that the fake model answers and goes on working, as a work that is asked something in the middle does. */
const goOn = (name: string) => rig.steps(name, 3);
async function ended(how: "completed" | "cancelled") {
	if (how === "completed") {
		const id = await rig.start("plain");
		await until("the work is completed", async () => await rig.state(id) === "completed");
		await until("main heard of it", () => rig.mainAsked().some((r) => r.userMessages.some((m) => m.includes(id) && m.includes("\"completed\""))));
		return id;
	}
	const s = rig.steps(`cancel-${crypto.randomUUID().slice(0, 8)}`, 2);
	const id = await rig.start(s.instructions);
	await until("step 2 runs", () => s.count() === 2);
	expect((await rig.stop(id, "work")).status).toBe(200);
	await until("the work is cancelled", async () => await rig.state(id) === "cancelled");
	return id;
}

// First of all: a restart tells main again of every report it has not published, and the fake model publishes none.
test("a gateway restart loses neither the message, nor the note for main, nor sends anything twice", async () => {
	const s = rig.steps("restart", 2);
	const id = await rig.start(s.instructions);
	await until("step 2 runs", () => s.count() === 2);
	const main = await quietMain(), message = goOn("restart-message");
	await rig.write(id, message.instructions);
	await restart();
	s.release();
	await until("the work acts on it", () => message.count() === 3);
	expect(rig.envelopes(id, 2)).toBe(1);
	const next = await rig.mainAfter(main);
	expect([next.turns, notes(next.text).map(({ text }) => text)]).toEqual([1, [message.instructions]]);
	const screen = await rig.look(id);
	expect(screen.message(2)).toMatchObject({ text: message.instructions, delivery: "sent" });
	expect((await rig.stop(id, "work")).status).toBe(200);
	message.release();
	await screen.close();
}, 120_000);

test("a running work reads the message while its tool runs, once, and main hears of it on its next turn", async () => {
	const s = rig.steps("running", 2);
	const id = await rig.start(s.instructions);
	const screen = await rig.look(id);
	await until("step 2 runs", () => s.count() === 2);
	const main = await quietMain(), message = goOn("running-message");
	expect(await rig.write(id, message.instructions)).toMatchObject({ status: 200, body: { commandSeq: 2 } });
	await until("the work took it", () => screen.message(2)?.delivery === "sent");
	expect(await rig.state(id)).toBe("running");
	s.release();
	await until("the work acts on it", () => message.count() === 3);
	await until("what it does on the screen", () => screen.rows().slice(screen.rows().findIndex((row) => row.type === "user")).some((row) => row.type === "tool"));
	expect(rig.envelopes(id, 2)).toBe(1);
	const next = await rig.mainAfter(main);
	expect(next.turns).toBe(1);
	expect(notes(next.text).map(({ kind, text, work_id }) => [kind, text, work_id])).toEqual([["message", message.instructions, id]]);
	expect(notes((await rig.mainAfter(main + 1)).text)).toEqual([]);
	expect(await rig.state(id)).toBe("running");
	expect((await rig.stop(id, "work")).status).toBe(200);
	message.release();
	await screen.close();
}, 90_000);

test("a waiting work answers and waits again", async () => {
	const id = await rig.start("fixture:silent");
	await until("the first turn", () => rig.answers(id, SILENT) === 1);
	await rig.raw(id, report({ kind: "completed", scope: "instruction", command_seq: 1, summary: "step done" }));
	await until("the work waits", async () => await rig.state(id) === "waiting");
	await until("main heard of it", () => rig.mainAsked().some((r) => r.userMessages.some((m) => m.includes("step done"))));
	const main = await quietMain();
	const screen = await rig.look(id);
	await rig.write(id, "fixture:silent");
	await until("the answer", () => rig.answers(id, SILENT) === 2);
	await until("the turn is over", () => !screen.work().answering);
	expect(screen.work()).toMatchObject({ state: "waiting", ended: false });
	expect(rig.envelopes(id, 2)).toBe(1);
	expect((await rig.mainAfter(main)).turns).toBe(1);
	await screen.close();
}, 90_000);

test("a work that waits for an answer reads the message at once, and its question can still be answered", async () => {
	const id = await rig.start("fixture:ask-wait:chat");
	const open = async () => ((await rig.request("/api/decisions")).body!.decisions as Record<string, any>[]).find((d) => d.workId === id && d.status === "pending");
	const question = await until("the question", open);
	const main = await quietMain();
	const screen = await rig.look(id);
	await rig.write(id, "fixture:silent");
	await until("the answer", () => rig.answers(id, SILENT) === 1);
	await until("the turn is over", () => !screen.work().answering);
	expect(rig.envelopes(id, 2)).toBe(1);
	expect(screen.work().state).toBe("waiting_input");
	// Counted before the answer: with it the work goes on, and its report of the end is one that main has to wake for.
	const next = await rig.mainAfter(main);
	expect([next.turns, notes(next.text).map(({ kind }) => kind)]).toEqual([1, ["message"]]);
	const now = (await rig.request(`/api/decisions/${question.id}`)).body!;
	const answer = await rig.request(`/api/decisions/${question.id}/answer`, { expectedRevision: now.revision, submissionId: crypto.randomUUID(), mode: now.allowedActions.includes("answer") ? "answer" : "resume",
		response: { answers: { [now.payload.questions[0].id]: { selected: ["Yes"] } } } });
	expect(answer.status).toBe(200);
	await until("the work goes on with the answer", async () => await rig.state(id) === "completed");
	await screen.close();
}, 90_000);

for (const how of ["completed", "cancelled"] as const) test(`a ${how} work answers and stays ${how} since the same time`, async () => {
	const id = await ended(how);
	const main = await quietMain();
	const screen = await rig.look(id);
	const before = screen.work();
	expect(before).toMatchObject({ state: how, ended: true, canWrite: true });
	const answers = rig.answers(id, SILENT);
	const { status, body } = await rig.write(id, "fixture:silent");
	expect(status).toBe(200);
	await until("the answer", () => rig.answers(id, SILENT) === answers + 1);
	await until("the turn is over", () => screen.message(body!.commandSeq)?.delivery === "sent" && !screen.work().answering);
	expect(rig.envelopes(id, body!.commandSeq)).toBe(1);
	expect(screen.work()).toMatchObject({ state: how, updatedAt: before.updatedAt });
	// Held again: the next message still goes in, so the hold was lifted and set in turn.
	await rig.write(id, "fixture:silent");
	await until("the second answer", () => rig.answers(id, SILENT) === answers + 2);
	expect((await rig.mainAfter(main)).turns).toBe(1);
	expect(await rig.state(id)).toBe(how);
	await screen.close();
}, 90_000);

test("a message right behind the end of a work is answered", async () => {
	const id = await rig.start("plain");
	await until("the work is completed", async () => await rig.state(id) === "completed");
	const { body } = await rig.write(id, "fixture:silent");
	await until("the answer", () => rig.answers(id, SILENT) === 1);
	expect(rig.envelopes(id, body!.commandSeq)).toBe(1);
	expect(await rig.state(id)).toBe("completed");
}, 90_000);

test("reopening gives an ended work a task that it reports on", async () => {
	const id = await ended("completed");
	await rig.write(id, "plain", { reopen: true });
	// The kind too: the note of the user's reopening has the same number, and any report of another work can bring it to main earlier.
	await until("the second report", () => rig.mainAsked().some((r) => r.userMessages.some((m) => m.includes(id) && m.includes("\"kind\":\"completed\",\"command_seq\":2"))));
	expect(await rig.state(id)).toBe("completed");
}, 90_000);

test("the user's stop of an answer keeps the work waiting without waking main, and the next message goes on", async () => {
	const s = rig.steps("stop-answer", 2);
	const id = await rig.start(s.instructions);
	const screen = await rig.look(id);
	await until("step 2 runs", () => s.count() === 2);
	const main = await quietMain();
	expect((await rig.stop(id, "answer")).status).toBe(200);
	await until("the answer is stopped", () => !screen.work().answering && screen.work().state === "waiting");
	expect((await rig.stop(id, "answer"))).toMatchObject({ status: 409, body: { error: "not_running" } });
	await rig.write(id, "fixture:silent");
	await until("the answer", () => rig.answers(id, SILENT) === 1);
	const next = await rig.mainAfter(main);
	expect([next.turns, notes(next.text).map(({ kind }) => kind)]).toEqual([1, ["stop_answer", "message"]]);
	// The work waits for the user, so main's own card doesn't say unknown for it.
	expect([await rig.state(id), await rig.state("main")]).toEqual(["waiting", "idle"]);
	expect((await rig.stop(id, "work")).status).toBe(200);
	s.release();
	await screen.close();
}, 90_000);

test("a screen gets the conversation of the work it shows and nothing of any other", async () => {
	const [shown, other] = [await rig.start("fixture:silent"), await rig.start("fixture:silent")];
	const [screen, watcher, idle] = [await rig.look(shown), await rig.look(shown), await rig.connect()];
	const answers = (of: typeof screen) => of.rows().filter((row) => row.type === "answer").length;
	await rig.write(other, "fixture:silent");
	await rig.write(shown, "fixture:silent");
	await until("both answers on the screen", () => answers(screen) >= 2 && rig.answers(other, SILENT) >= 2);
	const works = (events: readonly { conv?: string }[]) => new Set(events.map((e) => e.conv).filter((conv) => conv?.startsWith("work:")));
	expect([[...works(screen.events)], [...works(idle.events)]]).toEqual([[`work:${shown}`], []]);
	const tell = (type: string, workId: string) => screen.socket.send(JSON.stringify({ type, data: { workId } }));
	const pages = () => screen.events.filter((e) => e.conv === `work:${other}` && e.type === "work.chat.page").length;
	/** A socket keeps its order: with the page of the other work here, the gateway has handled what was told before it, and all it sent until then has arrived. */
	const caughtUp = async () => {
		const had = pages();
		tell("work.chat.open", other);
		await until("the page of the other work", () => pages() > had);
	};
	tell("work.chat.close", shown);
	await caughtUp();
	const before = screen.mine().length;
	await rig.write(shown, "fixture:silent");
	await until("the next answer on the screen that still shows the work", () => answers(watcher) >= 3);
	await caughtUp();
	expect(screen.mine().length).toBe(before);
	// What the page draws holds no envelope and no text of the gateway's own.
	expect(JSON.stringify(screen.rows())).not.toMatch(/ZGW_WORK_COMMAND|report_rule/);
	await Promise.all([screen.close(), watcher.close(), idle.close()]);
}, 90_000);

test("a screen gets the todo list of the work it shows, as the session keeps it, and every change of it", async () => {
	const todo = (args: Record<string, unknown>) => `ZGW_TEST_TOOL ${JSON.stringify({ name: "todo", id: `t${crypto.randomUUID().slice(0, 8)}`, args })}`;
	const [id, other] = [await rig.start("fixture:silent"), await rig.start("fixture:silent")];
	await until("the first turns", () => rig.answers(id, SILENT) === 1 && rig.answers(other, SILENT) === 1);
	const [screen, idle] = [await rig.connect(), await rig.connect()];
	const lists = (from = screen) => from.events.filter((e) => e.type === "work.todo").map((e) => [e.conv, (e.data as { list: unknown }).list]);
	const list = (...read: [string, string, string]) => ({ phases: [{ name: "Read", tasks: [{ text: "Open the file", status: read[0] }, { text: "Find the gap", status: read[1] }] }, { name: "Write", tasks: [{ text: "Fill it", status: read[2] }] }] });
	const open = { type: "work.todo.open", data: { workId: id } }, conv = `work:${id}`;
	screen.socket.send(JSON.stringify(open));
	await until("the answer that there is none", () => lists().length === 1);
	await rig.raw(other, todo({ op: "init", list: [{ phase: "Other", items: ["Not shown"] }] }));
	await rig.raw(id, todo({ op: "init", list: [{ phase: "Read", items: ["Open the file", "Find the gap"] }, { phase: "Write", items: ["Fill it"] }] }));
	await until("the list", () => lists().length === 2);
	await rig.raw(id, todo({ op: "done", task: "Open the file" }));
	await until("a task is done", () => lists().length === 3);
	await rig.raw(id, todo({ op: "drop", task: "Fill it" }));
	await until("a task is dropped", () => lists().length === 4);
	expect(lists()).toEqual([[conv, null], [conv, list("in_progress", "pending", "pending")], [conv, list("completed", "in_progress", "pending")], [conv, list("completed", "in_progress", "abandoned")]]);
	expect(lists(idle)).toEqual([]);
	await screen.close();
	await restart();
	const again = await rig.connect();
	again.socket.send(JSON.stringify(open));
	await until("the list after a restart", () => lists(again).length === 1);
	expect(lists(again)).toEqual([[conv, list("completed", "in_progress", "abandoned")]]);
	await again.close();
	await idle.close();
}, 90_000);

test("a work whose folder is gone can be read and not be written to", async () => {
	const folder = `${rig.root}/gone`;
	mkdirSync(folder);
	const id = await rig.start("plain", folder);
	await until("the work is completed", async () => await rig.state(id) === "completed");
	// The gateway holds the session of an ended work and notes it. A gateway that finds no note takes the session back, and then the work still takes messages.
	await until("the ended session is held", async () => ((await (await asMain("get", { work_id: id, include_observations: true })).json()) as { updates: { summary: string }[] }).updates.some(({ summary }) => summary === "ended_session_held"));
	await restart(async () => {
		await rig.closeSession(id, folder);
		rmSync(folder, { recursive: true });
	});
	const screen = await rig.look(id);
	expect(screen.work()).toMatchObject({ canWrite: false, refusal: "folder_missing", state: "completed" });
	expect(screen.rows().length).toBeGreaterThan(0);
	const rows = screen.rows().length;
	expect(await rig.write(id, "Still there?")).toMatchObject({ status: 409, body: { error: "folder_missing" } });
	expect((await rig.request(`/api/works/${id}/chat`)).body!.rows.length).toBe(rows);
	await screen.close();
}, 120_000);

test("a page of another site can neither read, watch, write to nor stop a work", async () => {
	const id = await rig.start("fixture:silent"), address = `${rig.base}/api/works/${id}/chat`, origin = "https://www.example.com";
	await until("the first turn", () => rig.answers(id, SILENT) === 1);
	// The answer is in the session before the gateway hears that the turn is over. Only then the state stands: a work that stopped without a report is unknown.
	await until("the state after the turn", async () => await rig.state(id) === "unknown");
	const before = await rig.state(id);
	const answers = await Promise.all([
		fetch(address, { headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors" } }),
		...[["messages", { text: "From another site" }], ["stop", { what: "work" }]].map(([path, body]) => fetch(`${address}/${path}`, { method: "POST", headers: { origin, "content-type": "application/json" },
			body: JSON.stringify({ id: crypto.randomUUID(), ...body as object }) })),
	]);
	expect(await Promise.all(answers.map(async (answer) => [answer.status, await answer.json()]))).toEqual(Array(3).fill([403, { error: "forbidden_origin" }]));
	const socket = new WebSocket(`${rig.base.replace("http", "ws")}/ws`, { headers: { origin } } as unknown as string[]);
	expect(await new Promise<string>((done) => { socket.onopen = () => done("open"); socket.onerror = () => done("refused"); })).toBe("refused");
	expect([await rig.state(id), rig.envelopes(id, 2)]).toEqual([before, 0]);
}, 60_000);
