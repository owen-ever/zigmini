import { expect, test } from "bun:test";
import { connectInboxSocket } from "../../inbox-server.ts";
import { RuntimeWorld } from "../runtime/world.ts";

type Frame = { type: string; conv?: string; seq?: number; data: Record<string, unknown> };
const entry = process.env.ECHO_GATEWAY_ENTRY;
const SCRIPT = "T11_SCRIPT {\"reads\":[]}";

async function accepted(world: RuntimeWorld) {
	world.files.file("echo.txt", "echo sentinel\n");
	const selected = await world.pick("main", world.draft(), "echo.txt");
	expect((await world.settled(selected.attachmentId, ["ready"])).state).toBe("ready");
	const socket = world.web.socket!;
	const start = socket.events.length;
	const message = socket.wait(event => event.type === "message.user" && event.conv === "main", start, 60_000);
	const submissionId = world.send("main", SCRIPT, [selected.attachmentId]);
	const frame = await message as unknown as Frame;
	await socket.wait(event => event.type === "turn.completed", start, 60_000);
	return { socket, start, submissionId, frame, attachmentId: selected.attachmentId };
}

async function withWorld(run: (world: RuntimeWorld) => Promise<void>) {
	const world = await RuntimeWorld.start("ocr", entry ? { gatewayEntry: () => entry } : {});
	(world as unknown as { saveModelLog(): void }).saveModelLog = () => undefined;
	try {
		await world.open("main", world.draft());
		await world.web.connect();
		await run(world);
	} finally {
		await world.stop();
	}
}

const stored = async (world: RuntimeWorld) => (await world.history("main")).filter(event => event.type === "message.user") as unknown as Frame[];

test("the real WebSocket path echoes the submission and refuses a changed one", () => withWorld(async world => {
	const { socket, submissionId, frame, attachmentId } = await accepted(world);
	expect(frame.data.origin).toBe("owner-attachment");
	expect(frame.data.submissionId).toBe(submissionId);
	const before = socket.events.length;
	const refused = socket.wait(event => event.type === "error", before, 60_000);
	world.send("main", "changed body", [attachmentId], submissionId);
	expect(((await refused) as unknown as Frame).data.submissionId).toBe(submissionId);
	const rows = await stored(world);
	expect(rows).toHaveLength(1);
	expect(rows[0]?.data.submissionId).toBeUndefined();
}), 180_000);

test("a held then approved submission returns its receipt on exact retry and refuses a changed one", () => withWorld(async world => {
	world.files.file("held.txt", "held sentinel\n");
	const selected = await world.pick("main", world.draft(), "held.txt");
	expect((await world.settled(selected.attachmentId, ["ready"])).state).toBe("ready");
	const socket = world.web.socket!;
	const start = socket.events.length;
	const text = `held retry ${["10", "39", "0", "47"].join(".")}`;
	const heldFrame = socket.wait(event => event.type === "security-check.held", start, 60_000);
	const submissionId = world.send("main", text, [selected.attachmentId]);
	const held = await heldFrame as unknown as Frame;
	const delivered = socket.wait(event => event.type === "message.user" && event.conv === "main", start, 60_000);
	expect((await world.web.post(`/api/security-check/held/${String(held.data.id)}`, { send: true })).status).toBeLessThan(300);
	const first = await delivered as unknown as Frame;
	await socket.wait(event => event.type === "turn.completed", start, 60_000);
	const requests = world.requests().length;

	const exactFrom = socket.events.length;
	const receipt = socket.wait(event => event.type === "message.user" && (event.data as { submissionId?: string }).submissionId === submissionId, exactFrom, 30_000);
	world.send("main", text, [selected.attachmentId], submissionId);
	expect(((await receipt) as unknown as Frame).seq).toBe(first.seq);

	const changedFrom = socket.events.length;
	const refused = socket.wait(event => event.type === "error", changedFrom, 30_000);
	world.send("main", "changed body after approval", [selected.attachmentId], submissionId);
	const conflict = await refused as unknown as Frame;
	expect(conflict.data.submissionId).toBe(submissionId);
	expect(conflict.data.message).toBe("submission_conflict");
	expect(await stored(world)).toHaveLength(1);
	expect(world.requests().length).toBe(requests);
}), 180_000);

test("an exact retry gets the original receipt on that connection only, with nothing new", () => withWorld(async world => {
	const { socket, submissionId, frame, attachmentId } = await accepted(world);
	const other = await connectInboxSocket(world.server.webUrl.replace("http:", "ws:") + "/ws", { origin: world.server.webUrl, cookie: world.web.cookie ?? "" });
	try {
		const ready = other.wait(event => event.type === "state.snapshot");
		other.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "1" } }));
		await ready;
		const requests = world.requests().length;
		const before = socket.events.length, otherBefore = other.events.length;
		const receipt = socket.wait(event => event.type === "message.user" && (event.data as { submissionId?: string }).submissionId === submissionId, before, 30_000);
		world.send("main", SCRIPT, [attachmentId], submissionId);
		const echoed = await receipt as unknown as Frame;
		expect(echoed.seq).toBe(frame.seq);
		expect(echoed.data.attachments).toEqual(frame.data.attachments);
		const fence = other.wait(event => event.type === "history" && event.conv === "main", otherBefore, 30_000);
		other.socket.send(JSON.stringify({ type: "history.get", conv: "main", limit: 5 }));
		await fence;
		expect(other.events.slice(otherBefore).filter(event => event.type === "message.user")).toHaveLength(0);
		expect(await stored(world)).toHaveLength(1);
		expect(world.requests().length).toBe(requests);
	} finally {
		await other.close();
	}
}), 180_000);
