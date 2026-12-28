import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { cell, mainSessions, mainTurns, modelControl, monitorCell, until, workRequest, type Turn } from "../fixtures/main-watch-rig.ts";

// Work 0f5a41be on the real gateway process, the real bridge and the real engine; only the model is scripted. Main has an active goal. It
// rests while its works run, and it is woken when a work stops, when a booked check is due, and by a monitor that ends by itself. The cases
// run in order on one gateway. A plain wait of a set time appears only where that time is what is judged, and each one says so.

const MODEL = new URL("../fixtures/main-watch-model.ts", import.meta.url).pathname;
const SHORT_GATEWAY = new URL("../fixtures/watch-short-gateway.ts", import.meta.url).pathname;
/** Time itself is judged: nothing announces that main stays asleep. The engine's first wake by time comes after 10 seconds. */
const WINDOW_MS = 45_000;
const STALL_MS = 15_000;
setDefaultTimeout(240_000);

let server: InboxServer;
let socket: InboxSocket;
let model: ReturnType<typeof modelControl>;
let mainPath: string;

const connect = async () => { socket = await connectInboxSocket(`${server.webUrl.replace("http:", "ws:")}/ws`); };
const frameText = (frame: unknown) => JSON.stringify(frame);

beforeAll(async () => {
	server = await startInboxServer({
		modelFixture: MODEL, gatewayEntry: () => SHORT_GATEWAY,
		env: { ZGW_OMO_PERMISSION_PRESET: "full-access", ZGW_TEST_WATCH_STALL_MS: String(STALL_MS) },
	});
	mainPath = server.mainPath;
	model = modelControl(server);
	await connect();
}, 180_000);

afterAll(async () => {
	const root = dirname(server.harness.home);
	await cleanupInbox(server, [socket], async () => { await model.releaseAll(); });
	console.log(`MAIN_WATCH cleanup root_left=${existsSync(root)}`);
}, 120_000);

/** The first frame from `from` on that main's engine session sent and that `match` accepts; resolves with the index after it. */
const mainFrame = (label: string, match: (frame: Record<string, unknown>) => boolean, from: number, timeoutMs = 60_000) => until(server, label, () => {
	const sessions = mainSessions(server);
	const index = server.rpcWire.findIndex(({ direction, frame }, at) => at >= from && direction === "native-to-gateway" && sessions.has(String(frame.sessionId)) && match(frame));
	return index === -1 ? null : index + 1;
}, timeoutMs);

/** The owner writes `mark`, main does `steps`; resolves with the wire index after that turn. */
async function owner(mark: string, steps: readonly unknown[], works: Readonly<Record<string, readonly unknown[]>> = {}): Promise<number> {
	await model.rules({ [`main|${mark}`]: [...steps, { text: `${mark} done` }], ...Object.fromEntries(Object.entries(works).map(([name, work]) => [`work|${name}`, work])) });
	const from = server.rpcWire.length;
	socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: mark } }));
	const said = await mainFrame(`${mark} done`, (frame) => frame.type === "message_end" && frameText(frame.message).includes(`${mark} done`), from, 120_000);
	return mainFrame(`end of the turn of ${mark}`, (frame) => frame.type === "agent_end", said);
}

/** A custom message to main that holds `text`; resolves with the wire index after the turn that read it. */
async function wokenBy(text: string, from: number, timeoutMs = 60_000): Promise<{ readonly start: number; readonly end: number }> {
	const start = await mainFrame(`main hears ${text}`, (frame) => frame.type === "message_start" && typeof (frame.message as { customType?: unknown }).customType === "string" && frameText(frame.message).includes(text), from, timeoutMs);
	return { start, end: await mainFrame(`end of the turn of ${text}`, (frame) => frame.type === "agent_end", start) };
}

/** How often main was handed a message of the gateway that holds `text`, and the sessions that got it. */
const heard = (text: string, from = 0) => {
	const sessions = mainSessions(server);
	return server.rpcWire.slice(from).filter(({ direction, frame }) => direction === "native-to-gateway" && frame.type === "message_start" && sessions.has(String(frame.sessionId)) &&
		(frame.message as { customType?: unknown }).customType === "zgw.work_update" && frameText(frame.message).includes(text)).map(({ frame }) => String(frame.sessionId));
};

const types = (turns: readonly Turn[]) => turns.map((turn) => turn.inputs[0]?.type ?? "?");
const goalTurns = (turns: readonly Turn[]) => types(turns).filter((type) => type === "goal-continuation").length;
const startWork = (name: string) => ({ tool: "zgw_work_start", args: { title: name, goal: name, cwd: server.harness.workDir, instructions: name } });
const report = (kind: string, summary: string) => ({ tool: "zgw_work_report", args: { kind, ...(kind === "completed" ? { scope: "work" } : {}), command_seq: 1, summary, details: {} } });
const book = (work: string, seconds: number, reason: string, label: string) =>
	({ tool: "zgw_work_check", label, args: { work_id: `{{id:${work}}}`, at: `{{at:${seconds}}}`, reason } });

/** When main's session answered the gateway's first number of works above 0 since wire frame `from`; null when it never came. */
function toldAt(from: number): number | null {
	const wire = server.rpcWire.slice(from);
	const sent = wire.find(({ direction, frame }) => direction === "gateway-to-native" && frame.type === "extension_request" && frame.name === "zgw.main_waits" &&
		Number((frame.data as { works?: unknown } | undefined)?.works) > 0);
	return wire.find(({ direction, frame }) => sent && direction === "native-to-gateway" && frame.type === "response" && frame.id === sent.frame.id)?.at ?? null;
}

/** Main sets a goal and starts a work that runs on, in one turn. The window starts at the very frame that ends that turn. */
async function restsWhile(label: string, mark: string, name: string, thinkMs: number, windowMs: number): Promise<void> {
	const asked = server.rpcWire.length;
	const from = await owner(mark, [{ tool: "create_goal", args: { objective: `Finish what the owner asked for in ${mark}` } }, startWork(name), { wait: thinkMs }],
		{ [name]: [{ park: name }, report("completed", `${name} finished`), { text: `${name} over` }] });
	const ended = server.rpcWire[from - 1]!.at;
	await model.entered(name);
	// The time is judged: nothing announces that main stays asleep.
	await Bun.sleep(windowMs);
	const turns = mainTurns(server, from);
	const told = toldAt(asked);
	const goals = turns.filter((turn) => turn.inputs[0]?.type === "goal-continuation");
	const times = (list: readonly Turn[]) => list.map((turn) => ((turn.at - ended) / 1000).toFixed(3)).join(",") || "none";
	console.log(`MAIN_WATCH ${label} think_ms=${thinkMs} window_s=${windowMs / 1000} number_reached_main_s=${told === null ? "never" : ((told - ended) / 1000).toFixed(3)} ` +
		`goal_turns_before_it_s=${times(goals.filter((turn) => told === null || turn.at < told))} after_it_s=${times(goals.filter((turn) => told !== null && turn.at >= told))} main_turns=${turns.length} by=${types(turns).join(",")}`);
	expect(types(turns)).toEqual([]);
}

test("a1: main sets a goal and hands over a work in one turn, and ends it at once: the goal starts no turn while the work runs", () => restsWhile("a1", "Q1A", "FAST", 0, WINDOW_MS));

test("a2: the same when the model thinks for two seconds before it ends that turn", async () => {
	await model.release("FAST");
	await owner("Q1Z", [{ tool: "update_goal", args: { status: "complete" } }]);
	await until(server, "FAST finished", () => heard("FAST finished").length > 0);
	// Long enough for both ways the goal goes on: at once, and by the engine's 10 second timer.
	await restsWhile("a2", "Q2A", "RUNS", 2_000, 15_000);
});

test("b: a work that stops without a word wakes main once, and then the goal goes on", async () => {
	const from = await owner("Q2B", [startWork("STALLS")], { STALLS: [{ park: "stalls" }, report("progress", "STALLS half done"), { text: "STALLS says no more" }] });
	await model.entered("stalls");
	await model.release("RUNS");
	await wokenBy("RUNS finished", from);
	await model.release("stalls");
	const reported = await wokenBy("STALLS half done", from);
	const { STALLS } = (await model.state()).works;
	const alertText = `\\"work_id\\":\\"${STALLS!.id}\\",\\"title\\":\\"STALLS\\",\\"kind\\":\\"failed\\"`;
	const alert = await wokenBy(alertText, reported.end, STALL_MS + 60_000);
	const before = mainTurns(server, reported.end).filter((turn) => turn.at < server.rpcWire[alert.start - 1]!.at);
	const goal = await mainFrame("the goal goes on", (frame) => frame.type === "message_start" && frameText(frame.message).includes('"customType":"goal-continuation"'), alert.end, 60_000)
		.then(() => true, () => false);
	console.log(`MAIN_WATCH b goal_turns_before_alert=${goalTurns(before)} alerts=${heard(alertText).length} goal_after_alert=${goal} ` +
		`quiet_s=${((server.rpcWire[alert.start - 1]!.at - server.rpcWire[reported.end - 1]!.at) / 1000).toFixed(1)}`);
	expect({ before: goalTurns(before), alerts: heard(alertText).length, goal }).toEqual({ before: 0, alerts: 1, goal: true });
});

test("c: a booked check wakes main once with its reason and the state; a second booking replaces the first; a work that ends drops it", async () => {
	const from = await owner("Q3C", [startWork("CHECKED"), book("CHECKED", 5, "REASON-ONE read the log", "book1")],
		{ CHECKED: [{ park: "checked" }, report("completed", "CHECKED finished"), { text: "CHECKED over" }] });
	const first = await wokenBy("REASON-ONE", from, 60_000);
	const woken = frameText(server.rpcWire[first.start - 1]!.frame.message);
	// The time is judged: a check that would come a second time says nothing before it does.
	await Bun.sleep(12_000);
	const after = mainTurns(server, first.end);
	console.log(`MAIN_WATCH c1 wakes=${heard("REASON-ONE").length} turns_in_12s_after=${types(after).join(",") || "none"} text=${/(?:Booked check|예약한 확인)[^"]*/.exec(woken)?.[0].slice(0, 260)}`);
	expect(heard("REASON-ONE").length).toBe(1);
	expect(woken).toMatch(/State: running|상태: 실행 중/);
	expect(types(after)).toEqual([]);

	const twice = await owner("Q4C", [book("CHECKED", 5, "REASON-OLD", "book2"), book("CHECKED", 9, "REASON-NEW", "book3")]);
	await wokenBy("REASON-NEW", twice, 60_000);
	console.log(`MAIN_WATCH c2 old=${heard("REASON-OLD").length} new=${heard("REASON-NEW").length} answer=${(await model.state()).results.book3?.slice(0, 300)}`);
	expect({ old: heard("REASON-OLD").length, new: heard("REASON-NEW").length }).toEqual({ old: 0, new: 1 });

	const ends = await owner("Q5C", [book("CHECKED", 8, "REASON-NEVER", "book4")]);
	await model.release("checked");
	await wokenBy("CHECKED finished", ends);
	// The time is judged: the booking would have come due in it.
	await Bun.sleep(11_000);
	console.log(`MAIN_WATCH c3 never=${heard("REASON-NEVER").length} booked=${(await model.state()).results.book4?.includes('"booked":true')}`);
	expect((await model.state()).results.book4).toContain('"booked":true');
	expect(heard("REASON-NEVER")).toEqual([]);
});

test("d: a booking survives a new main session and a gateway restart, and wakes the main session of that time once", async () => {
	const from = await owner("Q6D", [startWork("LONG"), book("LONG", 40, "REASON-SURVIVE", "book5")], { LONG: [{ park: "long" }, report("completed", "LONG finished"), { text: "LONG over" }] });
	await model.entered("long");
	const mark = socket.events.length;
	// The New session button of the web for main: a goal that is not finished refuses the plain rotation.
	socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main", force: true }));
	const rotated = await socket.wait((event) => (event.type === "session.rotated" || event.type === "error") && event.conv === "main", mark, 60_000);
	expect(rotated).toMatchObject({ type: "session.rotated" });
	const { to } = rotated.data as { to: string };
	expect(to).not.toBe(mainPath);
	mainPath = to;
	await socket.close();
	await server.restart();
	await connect();
	const early = heard("REASON-SURVIVE", from).length;
	await wokenBy("REASON-SURVIVE", from, 120_000);
	// The time is judged: a second delivery would come right after the first.
	await Bun.sleep(10_000);
	const sessions = heard("REASON-SURVIVE", from);
	console.log(`MAIN_WATCH d before_restart=${early} wakes=${sessions.length} in_current_session=${sessions.every((id) => id === server.rpcSessionId(to))}`);
	expect(early).toBe(0);
	expect(sessions).toEqual([server.rpcSessionId(to)!]);
});

test("e: a monitor that main stops itself starts no turn of main, and one that ends by itself starts one", async () => {
	const stop = `const started = await tool.monitor({ description: "WATCH-STOPPED", command: "sleep 600", persistent: true });
const id = /mon_\\w+/.exec(started.text)[0];
await tool.kill_bash({ bash_id: id });
print("STOPPED " + id);`;
	const own = await owner("Q7E", [{ ...cell(stop), label: "own_stop" }]);
	// The time is judged: nothing announces that main stays asleep. The engine sends the end of a monitor two seconds after it at the latest.
	await Bun.sleep(10_000);
	const woken = mainTurns(server, own).filter((turn) => turn.inputs[0]?.type === "senpi-monitor:notification" && turn.inputs[0].text.includes("WATCH-STOPPED"));

	const from = await owner("Q8E", [{ ...monitorCell({ description: "WATCH-ENDS", command: "sleep 6" }), label: "by_itself" }]);
	const ended = await wokenBy("WATCH-ENDS", from).then(({ start }) => frameText(server.rpcWire[start - 1]!.frame.message), () => "never");
	const { results } = await model.state();
	console.log(`MAIN_WATCH e own_stop=${results.own_stop?.slice(0, 60)} turns_by_own_stop=${woken.length} by_itself=${results.by_itself?.slice(0, 60)} woke_by=${ended.slice(0, 300)}`);
	expect(results.own_stop).toContain("STOPPED");
	expect(woken).toEqual([]);
	expect(results.by_itself).toContain("STARTED");
	expect(ended).toContain("watcher completed");
});

test("f: the tools main's model is offered include zgw_work_check", async () => {
	const { tools } = await model.state();
	const tool = tools.find((one) => one.function.name === "zgw_work_check")?.function;
	console.log(`MAIN_WATCH_TOOL ${JSON.stringify(tool ?? null)}`);
	console.log(`MAIN_WATCH f offered=${tools.map((one) => one.function.name).join(",")}`);
	const listed = await workRequest<{ works: { title: string; watch?: { verdict: string } | null }[] }>(server, "list", { filter: "active" }, mainPath);
	console.log(`MAIN_WATCH f rows=${JSON.stringify(listed.works.map(({ title, watch }) => ({ title, watch })))}`);
	expect(tool?.description).toContain("in 30 minutes");
});
