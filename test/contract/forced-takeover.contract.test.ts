import { expect, test } from "bun:test";
import { appendFileSync, existsSync, readFileSync, statSync } from "node:fs";
import type { Envelope } from "../../src/protocol.ts";
import { cleanupInbox, type InboxSocket, startInboxServer } from "../fixtures/inbox-server.ts";
import { processesNaming, runId } from "../fixtures/process-markers.ts";

// Work 6f7ef2d9, end to end: a test gateway, its bridge and the contract engine with a scripted model (forced-takeover-model.ts),
// full-access main like an installed gateway. One gateway run goes through the forced new session cases in order:
// (1) asked during a main turn, it switches only after that turn ended with its own answer;
// (2) a category child that runs during the switch is reconnected, and its completion notice reaches the new main session;
// (3) a background terminal and a detached eval cell are waited for up to ZGW_SESSION_TAKEOVER_WAIT_MS, then stopped and named in the memo;
// (4) an open question of main holds the switch until the question closes;
// (5) the 20 MB session file limit rotates main with the default settings.

const MODEL = new URL("../fixtures/forced-takeover-model.ts", import.meta.url).pathname;
const WAIT_MS = 20_000;

type Data = Record<string, unknown>;
const data = (event: Envelope) => (event.data ?? {}) as Data;
const finalText = (event: Envelope) => event.type === "message.final" ? String(data(event).text ?? "") : "";

// Bug 684: the background terminal's command names a marker with this run's id ("FT_BG <marker>", forced-takeover-model.ts), so the
// count over the whole Mac sees this run's terminal and never the one of another run of this file on the same Mac (OTHER_LATE).
const lateMarker = (run: string) => `FT_BG_LATE_${run}`;
const LATE = lateMarker(runId());
const OTHER_LATE = lateMarker(runId());

test("a forced new session waits for the turn and open questions, reconnects children, stops background work after the cap", async () => {
	const server = await startInboxServer({
		modelFixture: MODEL,
		omoConfig: { categories: { quick: { model: "fake/fake-1" } } },
		env: { ZGW_OMO_PERMISSION_PRESET: "full-access", ZGW_SESSION_TAKEOVER_WAIT_MS: String(WAIT_MS), ZGW_SESSION_SWEEP_MS: "2000" },
	});
	const sockets: InboxSocket[] = [];
	const evidence: Record<string, unknown> = {};
	let otherRun: ReturnType<typeof Bun.spawn> | undefined;
	try {
		const h = server.harness;
		const control = (operation: "hold" | "entered" | "release", id: string) =>
			fetch(`${h.fakeModelUrl}/__control/${operation}/${id}`, { method: operation === "entered" ? "GET" : "POST", signal: AbortSignal.timeout(120_000) });
		const modelLog = () => (existsSync(h.fakeModelLog) ? readFileSync(h.fakeModelLog, "utf8") : "").split("\n").filter(Boolean)
			.map((line) => JSON.parse(line) as { role: string; lastUser: string; users: string[] });
		const device = await server.pair();
		const socket = await device.connect();
		sockets.push(socket);
		const send = (frame: unknown) => socket.socket.send(JSON.stringify(frame));
		const say = (text: string) => send({ type: "input.text", conv: "main", data: { text } });
		const mark = () => socket.events.length;
		const preview = async () => {
			const after = mark();
			send({ type: "conversation.force.preview", conv: "main" });
			return data(await socket.wait((event) => event.type === "conversation.force.preview" && event.conv === "main", after, 60_000));
		};
		// A plain New session (no force) that the gateway holds answers an error with a stable code; the web then shows the card.
		const plainRefused = async () => {
			const after = mark();
			send({ type: "conversation.rotate", conv: "main" });
			return data(await socket.wait((event) => event.type === "error" && event.conv === "main", after, 60_000));
		};
		const force = (after: number) => {
			send({ type: "conversation.rotate", conv: "main", force: true });
			return socket.wait((event) => event.type === "session.force" && event.conv === "main" && data(event).state === "scheduled", after, 30_000);
		};
		const rotated = (after: number, reason = "manual_force", ms = 120_000) =>
			socket.wait((event) => event.type === "session.rotated" && event.conv === "main" && data(event).reason === reason, after, ms);
		const answered = (after: number, text: string, ms = 120_000) => socket.wait((event) => finalText(event).includes(text), after, ms);

		// (1) The turn runs while its model request is held; the forced switch waits for its answer.
		await control("hold", "main-t1");
		let from = mark();
		say("FT_HOLD t1");
		await control("entered", "main-t1");
		const during = await preview();
		expect(during).toMatchObject({ available: true, turnRunning: true, waitMs: WAIT_MS });
		expect(during.blockers).toContain("main_turn");
		expect((await plainRefused()).code).toBe("turn_running");
		await force(from);
		const first = rotated(from);
		await control("release", "main-t1");
		const held = await answered(from, "FT_HOLD_DONE t1");
		const one = await first;
		expect(one.seq! > held.seq!).toBe(true);
		const completed = socket.events.slice(from).find((event) => event.type === "turn.completed");
		expect(completed && completed.seq! < one.seq!).toBe(true);
		evidence.case1 = { answerSeq: held.seq, turnCompletedSeq: completed?.seq, rotatedSeq: one.seq, preview: during };

		// (2) A category child runs (its first model request is held) while main switches.
		await control("hold", "child-c1");
		from = mark();
		say("FT_SPAWN c1");
		await answered(from, "FT_SPAWNED c1");
		await control("entered", "child-c1");
		const spawned = await preview();
		const children = (spawned.carry as { children: { id: string }[] }).children;
		expect(children.length).toBe(1);
		const childId = children[0]!.id;
		expect(spawned.blockers).toContain("children");
		expect((spawned.cut as Record<string, unknown[]>).inProcess).toEqual([]);
		from = mark();
		await force(from);
		const two = await rotated(from);
		await answered(from, "FT_TAKEOVER_SEEN");
		const takeover = modelLog().find((request) => request.role === "main" && request.lastUser.includes("\"reattached\"") && request.lastUser.includes(childId));
		expect(takeover?.lastUser).toContain("task_send(all_scope: true)");
		expect(takeover?.lastUser).toContain("\"outcome\"");
		await control("release", "child-c1");
		const notice = await answered(from, `FT_COMPLETION_SEEN`, 180_000);
		expect(finalText(notice)).toContain(childId);
		expect(notice.seq! > two.seq!).toBe(true);
		evidence.case2 = { childId, rotatedSeq: two.seq, completionAnswer: finalText(notice), reattached: takeover?.lastUser.slice(0, 1500) };

		// (3) Background work that ends with the session: waited for up to the cap, then stopped and listed.
		// Another run's background terminal runs on this Mac from before this run's terminal starts until after the check that it stopped.
		otherRun = Bun.spawn(["/bin/sh", "-c", "read line", OTHER_LATE], { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
		expect(processesNaming(OTHER_LATE)).toEqual([otherRun.pid]);
		from = mark();
		say(`FT_BG ${LATE}`);
		await answered(from, "FT_BG_STARTED", 180_000);
		expect(processesNaming(LATE).length).toBeGreaterThan(0);
		const busy = await preview();
		const cut = busy.cut as Record<string, { id: string }[]>;
		expect(cut.cells!.length).toBeGreaterThan(0);
		expect(cut.terminals!.length).toBeGreaterThan(0);
		expect(busy.blockers).toEqual(expect.arrayContaining(["eval_cells", "terminals"]));
		from = mark();
		await force(from);
		const waiting = await socket.wait((event) => event.type === "session.force" && data(event).state === "waiting", from, 30_000);
		const waitUntil = Date.parse(String(data(waiting).waitUntil));
		const three = await rotated(from, "manual_force", WAIT_MS + 60_000);
		expect(Date.parse(three.ts)).toBeGreaterThanOrEqual(waitUntil);
		await answered(from, "FT_TAKEOVER_SEEN");
		const memo = modelLog().filter((request) => request.role === "main" && request.lastUser.includes("\"reattached\"")).at(-1)?.lastUser ?? "";
		for (const id of [...cut.cells!, ...cut.terminals!].map((item) => item.id)) expect(memo).toContain(id);
		expect(memo).toContain("eval \uc140");
		expect(memo).toContain("\ubc31\uadf8\ub77c\uc6b4\ub4dc \ud130\ubbf8\ub110");
		expect(processesNaming(LATE)).toEqual([]);
		evidence.case3 = { waiting: data(waiting), rotatedAt: three.ts, cut: { cells: cut.cells, terminals: cut.terminals, monitors: cut.monitors } };

		// (4) An open question of main holds the switch; a settled turn in between does not release it.
		from = mark();
		say("FT_ASK");
		const card = await socket.wait((event) => event.type === "action.request" && event.conv === "main", from, 120_000);
		await answered(from, "FT_ASKED");
		expect((await preview()).questions).toBe(1);
		from = mark();
		await force(from);
		say("FT_PING");
		await answered(from, "FT_OK");
		await socket.wait((event) => event.type === "turn.completed", from, 60_000);
		expect(socket.events.slice(from).some((event) => event.type === "session.rotated")).toBe(false);
		const health = await (await fetch(`${server.webUrl}/api/health`)).json() as { rotation?: Record<string, { takeover?: unknown; blockers?: { kind: string }[] }> };
		expect(health.rotation?.main?.takeover).toBeTruthy();
		expect(health.rotation?.main?.blockers?.map((blocker) => blocker.kind)).toContain("question");
		const four = rotated(from);
		send({ type: "input.action", conv: "main", data: { actionId: String(data(card).actionId), cancel: true } });
		await four;
		evidence.case4 = { actionId: data(card).actionId, health: health.rotation?.main };

		// (3b) An unfinished todo list holds a plain New session but not the forced one; the memo carries it.
		from = mark();
		say("FT_TODO");
		await answered(from, "FT_TODO_SET");
		const todo = await preview();
		expect(todo.blockers).toContain("todo");
		// The engine's todo continuation may run a turn at once (held as turn_running); either held code opens the card.
		expect(["turn_running", "rotation_held"]).toContain(String((await plainRefused()).code));
		from = mark();
		await force(from);
		await rotated(from);
		await answered(from, "FT_TAKEOVER_SEEN");
		const todoMemo = modelLog().filter((request) => request.role === "main" && request.lastUser.includes("\"reattached\"")).at(-1)?.lastUser ?? "";
		expect(todoMemo).toContain("FT todo item");
		evidence.case3b = { blockers: todo.blockers };

		// (5) The default size limit: the session file at 20 MB rotates main at the next sweep.
		from = mark();
		say("FT_PING");
		await answered(from, "FT_OK");
		const path = socket.events.filter((event) => event.type === "session.rotated" && event.conv === "main").map((event) => String(data(event).to)).at(-1)!;
		const pad = 20 * 1024 * 1024 - statSync(path).size;
		appendFileSync(path, `${JSON.stringify({ type: "custom", customType: "ft-padding", data: "x".repeat(Math.max(0, pad)) })}\n`);
		const five = await rotated(from, "size", 60_000);
		const sized = await socket.wait((event) => event.type === "notice" && data(event).kind === "session-rotated" && event.seq! > five.seq!, from, 30_000);
		expect(String(data(sized).message)).toContain("20 MB");
		evidence.case5 = { from: data(five).from === path, reason: data(five).reason };
	} finally {
		otherRun?.kill("SIGKILL");
		await otherRun?.exited;
		const dir = process.env.ZGW_TEST_EVIDENCE_DIR;
		if (dir) await Bun.write(`${dir}/forced-takeover-contract.json`, `${JSON.stringify(evidence, null, 2)}\n`);
		await cleanupInbox(server, sockets);
	}
}, 600_000);
