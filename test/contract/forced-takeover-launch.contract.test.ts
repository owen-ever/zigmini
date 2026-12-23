import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import type { Envelope } from "../../src/protocol.ts";
import { cleanupInbox, type InboxSocket, startInboxServer } from "../fixtures/inbox-server.ts";

// Bug 633, end to end: main forces a new session while its category child is still starting. The engine parks a child of a closing
// session only when the child's launch ended within its 5 s shutdown wait; slow-child-launch.ts makes the launch longer than that.
// The gateway must wait for the launch before it closes the old session, so the new session reconnects the child and gets its
// completion notice.

const MODEL = new URL("../fixtures/forced-takeover-model.ts", import.meta.url).pathname;
const SLOW = new URL("../fixtures/slow-child-launch.ts", import.meta.url).pathname;

type Data = Record<string, unknown>;
const data = (event: Envelope) => (event.data ?? {}) as Data;
const finalText = (event: Envelope) => event.type === "message.final" ? String(data(event).text ?? "") : "";

test("a forced new session waits for a child that is still starting, then reconnects it", async () => {
	const server = await startInboxServer({
		modelFixture: MODEL,
		extensions: [SLOW],
		omoConfig: { categories: { quick: { model: "fake/fake-1" } } },
		env: { ZGW_OMO_PERMISSION_PRESET: "full-access", ZGW_SESSION_TAKEOVER_WAIT_MS: "120000", ZGW_SESSION_SWEEP_MS: "2000" },
	});
	const sockets: InboxSocket[] = [];
	const evidence: Record<string, unknown> = {};
	try {
		const h = server.harness;
		const control = (operation: "hold" | "release", id: string) =>
			fetch(`${h.fakeModelUrl}/__control/${operation}/${id}`, { method: "POST", signal: AbortSignal.timeout(30_000) });
		const modelLog = () => (existsSync(h.fakeModelLog) ? readFileSync(h.fakeModelLog, "utf8") : "").split("\n").filter(Boolean)
			.map((line) => JSON.parse(line) as { role: string; lastUser: string });
		const device = await server.pair();
		const socket = await device.connect();
		sockets.push(socket);
		const send = (frame: unknown) => socket.socket.send(JSON.stringify(frame));
		const mark = () => socket.events.length;
		const answered = (after: number, text: string, ms = 120_000) => socket.wait((event) => finalText(event).includes(text), after, ms);

		// The child's first model request waits on its gate, so it still runs when main switches.
		await control("hold", "child-c1");
		let from = mark();
		send({ type: "input.text", conv: "main", data: { text: "FT_SPAWN c1" } });
		await answered(from, "FT_SPAWNED c1");
		from = mark();
		send({ type: "conversation.rotate", conv: "main", force: true });
		const rotated = await socket.wait((event) => event.type === "session.rotated" && event.conv === "main" && data(event).reason === "manual_force", from, 120_000);
		await answered(from, "FT_TAKEOVER_SEEN");
		const memo = modelLog().filter((request) => request.role === "main" && request.lastUser.includes("\"reattached\"")).at(-1)?.lastUser ?? "";
		const reattached = /"reattached":(\[[^\]]*\])/.exec(memo)?.[1] ?? "[]";
		evidence.reattached = JSON.parse(reattached);
		const child = (evidence.reattached as { id: string; outcome: string }[])[0];
		// The engine waits 1 s for the reconnect. When it takes longer the memo says "delivering", and the new session gets the end result later.
		if (child?.outcome === "delivering") expect(finalText(await answered(from, "FT_SEND_OUTCOME"))).toContain(`Revived ${child.id}`);
		else expect(child?.outcome).toBe("revived");
		await control("release", "child-c1");
		const notice = await answered(from, "FT_COMPLETION_SEEN", 120_000);
		expect(finalText(notice)).toContain(child!.id);
		expect(notice.seq! > rotated.seq!).toBe(true);
		evidence.completion = finalText(notice);
	} finally {
		const dir = process.env.ZGW_TEST_EVIDENCE_DIR;
		if (dir) await Bun.write(`${dir}/forced-takeover-launch-contract.json`, `${JSON.stringify(evidence, null, 2)}\n`);
		await cleanupInbox(server, sockets);
	}
}, 400_000);
