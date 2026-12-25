import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { type Gateway, startGateway } from "./setup-page-route.guards.ts";

// Bug 717 on a real gateway process and real web sockets, for the page and for the app: a numbered text is answered on the socket it
// came from and stored once, also when the client sends it again after a break. No engine runs; a text is stored without one.

interface Frame { readonly type: string; readonly conv?: string; readonly seq?: number; readonly data: Record<string, unknown> }

let gateway: Gateway;
beforeAll(async () => { gateway = await startGateway(join(import.meta.dir, "../../src/main.ts")); }, 120_000);
afterAll(async () => { await gateway?.stop(); }, 60_000);

const APP = "zigmini-android/text-receipts-test";

async function connect(client: "web" | "app", capabilities: Record<string, unknown> = { textReceipts: 1 }) {
	const frames: Frame[] = [];
	const waiters = new Set<() => void>();
	const socket = client === "web" ? new WebSocket(`ws://127.0.0.1:${gateway.webPort}/ws`)
		: new WebSocket(`ws://127.0.0.1:${gateway.appPort}/ws`, { headers: { authorization: `Bearer ${gateway.phone}`, "user-agent": APP } } as unknown as string[]);
	socket.addEventListener("message", (message) => { frames.push(JSON.parse(String(message.data))); for (const check of waiters) check(); });
	await new Promise<void>((resolve, reject) => {
		socket.addEventListener("open", () => resolve());
		socket.addEventListener("error", () => reject(new Error(`${client} socket failed`)));
	});
	const send = (frame: unknown) => socket.send(JSON.stringify(frame));
	/** Resolves with the frames that match once there are `count` of them. */
	const until = (match: (frame: Frame) => boolean, count = 1) => new Promise<Frame[]>((resolve, reject) => {
		const timer = setTimeout(() => { waiters.delete(check); reject(new Error(`only ${frames.filter(match).length} of ${count} frames; got ${frames.map((frame) => frame.type).join(", ")}`)); }, 10_000);
		const check = () => {
			const found = frames.filter(match);
			if (found.length < count) return;
			clearTimeout(timer);
			waiters.delete(check);
			resolve(found);
		};
		waiters.add(check);
		check();
	});
	send({ type: "hello", data: { client: client === "web" ? "web-dev" : "android", version: "test", capabilities } });
	const [snapshot] = await until((frame) => frame.type === "state.snapshot");
	const text = (words: string, submissionId?: string, extra: Record<string, unknown> = {}) =>
		send({ type: "input.text", conv: "main", data: { text: words, ...(submissionId ? { submissionId } : {}), ...extra } });
	const stored = async () => {
		const before = frames.filter((frame) => frame.type === "history").length;
		send({ type: "history.get", conv: "main", limit: 200 });
		const page = (await until((frame) => frame.type === "history", before + 1)).at(-1)!;
		return (page.data.events as Frame[]).filter((event) => event.type === "message.user").map((event) => [event.seq, event.data.text]);
	};
	return { socket, frames, until, text, stored, snapshot: snapshot!, close: () => new Promise<void>((resolve) => { socket.addEventListener("close", () => resolve()); socket.close(); }) };
}
const receipts = (frame: Frame) => frame.type === "input.receipt";

test.each(["web", "app"] as const)("a numbered text of the %s client is answered and stored once, also after a break", async (client) => {
	const [one, two] = [crypto.randomUUID(), crypto.randomUUID()];
	const first = await connect(client);
	expect(first.snapshot.data.capabilities).toEqual({ textReceipts: 1 });
	const before = (await first.stored()).length;
	first.text(`${client} one`, one);
	first.text(`${client} two`, two);
	const answers = await first.until(receipts, 2);
	expect(answers.map((frame) => [frame.conv, frame.data.submissionId, frame.data.state])).toEqual([["main", one, "stored"], ["main", two, "stored"]]);
	const live = await first.until((frame) => frame.type === "message.user" && String(frame.data.text).startsWith(client), 2);
	expect(live.map((frame) => [frame.seq, frame.data.submissionId])).toEqual(answers.map((frame) => [frame.data.messageSeq as number, frame.data.submissionId]));
	await first.close();

	const second = await connect(client);
	second.text(`${client} one`, one);
	expect((await second.until(receipts)).map((frame) => frame.data)).toEqual([{ submissionId: one, state: "stored", messageSeq: answers[0]!.data.messageSeq }]);
	expect((await second.stored()).slice(before)).toEqual([[answers[0]!.data.messageSeq, `${client} one`], [answers[1]!.data.messageSeq, `${client} two`]]);
	await second.close();
}, 40_000);

test("a command is done, a refused text is refused under its number, and only its sender hears of it", async () => {
	const [client, other] = [await connect("web"), await connect("web")];
	const before = await client.stored();
	const [command, refused] = [crypto.randomUUID(), crypto.randomUUID()];
	client.text("/version", command);
	expect((await client.until(receipts))[0]?.data).toEqual({ submissionId: command, state: "done" });
	client.text("go", refused, { mode: "no such mode" });
	const [error] = await client.until((frame) => frame.type === "error");
	expect(error?.conv).toBe("main");
	expect(error?.data.submissionId).toBe(refused);
	expect(await client.stored()).toEqual(before);
	await other.stored();
	expect(other.frames.filter((frame) => receipts(frame) || frame.type === "error")).toEqual([]);
	await Promise.all([client.close(), other.close()]);
}, 40_000);

test("a client that does not number its texts is served as before", async () => {
	const client = await connect("web", {});
	expect(client.snapshot.data.capabilities).toBeUndefined();
	client.text("plain");
	const [live] = await client.until((frame) => frame.type === "message.user" && frame.data.text === "plain");
	expect(live?.data).not.toHaveProperty("submissionId");
	await client.stored();
	expect(client.frames.filter(receipts)).toEqual([]);
	await client.close();
}, 40_000);
