import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { mainSessions, modelControl, until } from "../fixtures/main-watch-rig.ts";

// Bug 931 on the real gateway process, the real bridge and the real engine; only the model is scripted. Main's own tools say why a work
// stands still, and the work status that the page and the app read shows it.

const MODEL = new URL("../fixtures/main-watch-model.ts", import.meta.url).pathname;
setDefaultTimeout(180_000);

interface Card { readonly id: string; readonly title: string; readonly state: string; readonly waitingFor?: string; readonly note?: string }
let server: InboxServer;
let socket: InboxSocket;
let model: ReturnType<typeof modelControl>;

beforeAll(async () => {
	server = await startInboxServer({ modelFixture: MODEL, env: { ZGW_OMO_PERMISSION_PRESET: "full-access" } });
	model = modelControl(server);
	socket = await connectInboxSocket(`${server.webUrl.replace("http:", "ws:")}/ws`);
}, 180_000);

afterAll(async () => {
	const root = dirname(server.harness.home);
	await cleanupInbox(server, [socket], async () => { await model.releaseAll(); });
	console.log(`WORK_HOLD cleanup root_left=${existsSync(root)}`);
}, 120_000);

/** The owner writes `mark`, main does `steps` and says that it is done. */
async function owner(mark: string, steps: readonly unknown[], works: Readonly<Record<string, readonly unknown[]>> = {}): Promise<void> {
	await model.rules({ [`main|${mark}`]: [...steps, { text: `${mark} done` }], ...Object.fromEntries(Object.entries(works).map(([name, work]) => [`work|${name}`, work])) });
	const from = server.rpcWire.length;
	socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: mark } }));
	await until(server, `${mark} done`, () => server.rpcWire.slice(from).some(({ direction, frame }) => direction === "native-to-gateway" && frame.type === "message_end" &&
		mainSessions(server).has(String(frame.sessionId)) && JSON.stringify(frame.message).includes(`${mark} done`)), 120_000);
}

/** The card of a work, once it is as `match` wants it: as the newest list shows it, or a later one. The gateway sends the whole list at every change. */
async function card(title: string, match: (card: Card) => boolean): Promise<Card> {
	const shown = ({ type, data }: { readonly type: string; readonly data?: unknown }) =>
		type === "work.status" ? (data as { items: Card[] }).items.find((item) => item.title === title && match(item)) : undefined;
	const newest = socket.events.filter(({ type }) => type === "work.status").at(-1);
	return (newest && shown(newest)) ?? shown(await socket.wait((frame) => shown(frame) !== undefined, socket.events.length, 60_000))!;
}

const startWork = (name: string) => ({ tool: "zgw_work_start", args: { title: name, goal: name, cwd: server.harness.workDir, instructions: name } });
const report = (kind: string, summary: string) => ({ tool: "zgw_work_report", args: { kind, ...(kind === "completed" ? { scope: "work" } : {}), command_seq: 1, summary, details: {} } });

test("main tells one work to wait and hands the rest of another one over, with its own tools; the second is completed with the work that has its rest", async () => {
	await owner("Q-START", [startWork("HELD"), startWork("GIVEN"), startWork("TAKER")], {
		HELD: [report("progress", "HELD half done"), { text: "HELD stops here" }],
		GIVEN: [report("progress", "GIVEN half done"), { text: "GIVEN stops here" }],
		TAKER: [{ park: "taker" }, report("completed", "TAKER did all of it"), { text: "TAKER over" }],
	});
	await model.entered("taker");
	await owner("Q-HOLD", [
		{ tool: "zgw_work_send", label: "send", args: { work_id: "{{id:HELD}}", instructions: "HOLD-ON until I write again", wait: true } },
		{ tool: "zgw_work_hold", label: "hold", args: { work_id: "{{id:GIVEN}}", handed_to: "{{id:TAKER}}" } },
		{ tool: "zgw_work_hold", label: "circle", args: { work_id: "{{id:TAKER}}", handed_to: "{{id:GIVEN}}" } },
	], { "HOLD-ON": [{ park: "held" }, { text: "HELD waits" }] });
	// The work takes the instruction in a turn of its own. It runs until that is over, and then it waits.
	await model.entered("held");
	await card("HELD", ({ state }) => state === "running");
	await model.release("held");

	const { results, tools, works } = await model.state();
	const offered = tools.find((tool) => tool.function.name === "zgw_work_hold")?.function.parameters as { properties: object };
	expect(Object.keys(offered.properties)).toEqual(expect.arrayContaining(["work_id", "wait", "handed_to", "cancel"]));
	expect(JSON.parse(results.hold!)).toMatchObject({ work_id: works.GIVEN!.id, hold: { handed_to: works.TAKER!.id, title: "TAKER" } });
	expect(results.circle).toContain("handed_to_loop");

	const held = await card("HELD", ({ state, waitingFor }) => state === "waiting" && waitingFor === "instruction");
	const given = await card("GIVEN", ({ waitingFor }) => waitingFor === "work");
	expect([held.note?.includes("HELD half done"), given.state, given.note?.includes("TAKER")]).toEqual([true, "waiting", true]);

	await model.release("taker");
	await card("GIVEN", ({ state }) => state === "completed");
	const after = await card("HELD", () => true);
	expect([after.state, after.waitingFor]).toEqual(["waiting", "instruction"]);
	console.log(`WORK_HOLD held=${JSON.stringify(after)} given=${JSON.stringify(given)} circle=${results.circle?.slice(0, 200)}`);
});
