import { expect, test } from "bun:test";
import { cleanupInbox, type InboxSocket, startInboxServer } from "../fixtures/inbox-server.ts";

// senpi#6868 through the gateway and the native engine: the operator sends a second message while a turn runs, and that turn
// ends in a usage limit that names its reset. Engine 5.1.188 took the message out of its queue and refused it, so the chat
// showed it with "could not confirm" and the model never saw it. The engine patch held-queued-input leaves it queued, and the
// gateway resumes it: its own turn meets the limit too, but the message is in the conversation.
const MODEL = new URL("../fixtures/account-hold-model.ts", import.meta.url).pathname;

test("a message queued behind a turn that ends in a usage limit with a reset reaches the model", async () => {
	const server = await startInboxServer({ modelFixture: MODEL });
	const sockets: InboxSocket[] = [];
	const control = async (path: string): Promise<unknown> =>
		(await fetch(`${server.harness.fakeModelUrl}/__control/${path}`, { signal: AbortSignal.timeout(60_000) })).json();
	try {
		const socket = await (await server.pair()).connect();
		sockets.push(socket);
		const say = (text: string) => socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
		const warm = socket.wait((event) => event.type === "turn.completed", socket.events.length);
		say("QUEUED-WARM");
		await warm;

		await control("hold/QUEUED-ONE");
		await control("limit/timed");
		const mark = socket.events.length, wire = server.rpcWire.length;
		say("QUEUED-ONE");
		await control("entered");
		say("QUEUED-TWO");
		const sent = await server.waitWire("the second message", (entry) => entry.direction === "gateway-to-native" && entry.frame.type === "prompt"
			&& JSON.stringify(entry.frame).includes("QUEUED-TWO"), wire);
		await server.waitWire("the engine's answer to it", (entry) => entry.direction === "native-to-gateway" && entry.frame.type === "response"
			&& entry.frame.id === sent.frame.id, wire);

		// The end: the turn after which no message waits, or the gateway giving the second one up.
		const lost = (event: { readonly type: string; readonly data?: unknown }) => event.type === "notice"
			&& (event.data as { readonly kind?: string }).kind === "user-input-consumption-unknown";
		const end = socket.wait((event) => lost(event) || (event.type === "turn.completed"
			&& ((event.data as { readonly pending_input_seqs?: readonly number[] }).pending_input_seqs ?? []).length === 0), mark, 60_000);
		await control("release");
		await end;
		expect(socket.events.slice(mark).filter(lost)).toEqual([]);
		const requests = await control("requests") as string[];
		expect(requests.filter((text) => text.includes("QUEUED-TWO"))).toHaveLength(1);
		expect(requests.at(-1)).toContain("QUEUED-ONE");
	} finally { await cleanupInbox(server, sockets); }
}, 180_000);
