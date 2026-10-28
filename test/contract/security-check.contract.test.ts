import { expect, test } from "bun:test";
import type { DecisionInfo, Envelope } from "../../src/protocol.ts";
import type { HeldDetail } from "../../src/security-check.ts";
import type { AllowedValue } from "../../src/security-allow.ts";
import { cleanupInbox, startInboxServer, type InboxDevice, type InboxSocket } from "../fixtures/inbox-server.ts";

const allowedPath = "/api/settings/security-check/allowed-values";
const heldPath = "/api/security-check/held";
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
function isState(event: Envelope, id: string, status: string): boolean {
	const data = event.data;
	return event.type === "security-check.state" && typeof data === "object" && data !== null &&
		"id" in data && data.id === id && "status" in data && data.status === status;
}
async function detail(device: InboxDevice, id: string): Promise<HeldDetail> {
	const response = await device.request(`${heldPath}/${id}`);
	expect(response.status).toBe(200);
	return response.json();
}
async function listing(device: InboxDevice): Promise<{ revision: number; values: AllowedValue[] }> {
	const response = await device.request(allowedPath);
	expect(response.status).toBe(200);
	expect(response.headers.get("cache-control")).toBe("no-store");
	return response.json();
}

test("real security inbox preserves consent, authenticates both clients, dispatches once and survives restart", async () => {
	const server = await startInboxServer();
	const sockets: InboxSocket[] = [];
	try {
		const first = await server.pair();
		const second = await server.pair();
		const a = await first.connect();
		const b = await second.connect();
		sockets.push(a, b);
		const value = ["10", "39", "0", "47"].join(".");
		const newValue = ["10", "39", "0", "48"].join(".");
		expect((await fetch(`${server.appUrl}${allowedPath}`, { headers: { "user-agent": "zigmini-android/fixture" } })).status).toBe(401);
		expect((await first.request(allowedPath, { headers: { origin: "http://example.com" } })).status).toBe(403);
		expect((await first.request("/api/settings/security-check", {
			method: "PUT", body: JSON.stringify({ enabled: false }),
		})).status).toBe(403);

		async function hold(text: string, submissionId = crypto.randomUUID()): Promise<HeldDetail> {
			const created = a.wait((event) => event.type === "security-check.held", a.events.length);
			a.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text, submissionId } }));
			await created;
			const response = await first.request(heldPath);
			const data: { held: HeldDetail[] } = await response.json();
			const item = data.held.find((entry) => entry.draft === text);
			if (!item) throw new Error("held_fixture_missing");
			return item;
		}
		const sourceId = crypto.randomUUID();
		const text = `ZGW_TEST_MAIN_PING security-first\n${value}`;
		const providerBefore = server.harness.fakeModelRequests().length;
		const firstHold = await hold(text, sourceId);
		expect((await hold(text, sourceId)).id).toBe(firstHold.id);
		expect(server.harness.fakeModelRequests()).toHaveLength(providerBefore);
		expect(server.log()).not.toContain(value);
		const inboxResponse = await first.request(`/api/decisions/${firstHold.id}`);
		const inbox: DecisionInfo = await inboxResponse.json();
		expect(inbox.payload).toEqual({ kind: "security-check", heldId: firstHold.id });
		expect(JSON.stringify(inbox)).not.toContain(value);
		const alreadyPending = await hold(`ZGW_TEST_MAIN_PING security-still-held\n${value}`);

		const deliveredA = a.wait((event) => isState(event, firstHold.id, "sent"), a.events.length);
		const deliveredB = b.wait((event) => isState(event, firstHold.id, "sent"), b.events.length);
		const turn = a.wait((event) => event.type === "turn.completed", a.events.length);
		const approve = { send: true, remember: true, expectedRevision: 1, submissionId: crypto.randomUUID() };
		const alternate = { ...approve, submissionId: crypto.randomUUID() };
		const [responses] = await Promise.all([
			Promise.all([
				first.request(`${heldPath}/${firstHold.id}`, post(approve)),
				fetch(`${server.webUrl}${heldPath}/${firstHold.id}`, post(alternate)),
			]),
			deliveredA, deliveredB, turn,
		]);
		expect(responses.filter((response) => response.status === 409)).toHaveLength(1);
		expect(responses.filter((response) => response.status === 200 || response.status === 202)).toHaveLength(1);
		const winner = responses[0]?.status === 409 ? alternate : approve;
		expect((await first.request(`${heldPath}/${firstHold.id}`, post(winner))).status).toBe(200);
		expect((await detail(first, firstHold.id)).status).toBe("sent");
		expect((await detail(first, alreadyPending.id)).status).toBe("pending");
		expect((await listing(first)).values.map((entry) => entry.value)).toEqual([value]);
		expect(server.harness.fakeModelRequests()).toHaveLength(providerBefore + 1);

		const repeatedText = `ZGW_TEST_MAIN_PING security-repeat\n${value}`;
		const repeatMark = a.events.length;
		const repeated = a.wait((event) => event.type === "turn.completed", repeatMark);
		a.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: repeatedText, submissionId: crypto.randomUUID() } }));
		await repeated;
		expect(a.events.slice(repeatMark).filter((event) => event.type === "security-check.held")).toEqual([]);
		const mixed = await hold(`ZGW_TEST_MAIN_PING security-mixed\n${value} ${newValue}`);
		expect(mixed.occurrences?.map((entry) => entry.canonicalValue)).toContain(newValue);
		expect((await first.request(`${heldPath}/${mixed.id}`, post({ send: false, remember: true }))).status).toBe(200);
		expect((await listing(first)).values.map((entry) => entry.value)).toEqual([value]);

		const originalResponse = await first.request(`/api/decisions/${server.ids.expired}`);
		const original: DecisionInfo = await originalResponse.json();
		const blocked = await first.request(`/api/decisions/${original.id}/answer`, post({
			expectedRevision: original.revision, submissionId: crypto.randomUUID(),
			mode: "resume", response: { value: newValue },
		}));
		expect(blocked.status).toBe(422);
		expect(blocked.headers.get("cache-control")).toBe("no-store");
		const answer: { held: HeldDetail } = await blocked.json();
		expect((await first.request(`${heldPath}/${answer.held.id}`, post({ send: false }))).status).toBe(200);
		const unchanged: DecisionInfo = await (await first.request(`/api/decisions/${original.id}`)).json();
		expect(unchanged.revision).toBe(original.revision);
		expect(unchanged.answer).toEqual(original.answer);

		await server.restart();
		expect((await listing(first)).values.map((entry) => entry.value)).toEqual([value]);
		expect(await detail(first, firstHold.id)).toMatchObject({ status: "sent", remembered: true });
		expect(await detail(first, alreadyPending.id)).toMatchObject({ status: "failed", errorCode: "payload_lost" });
		const restored = await listing(first);
		const row = restored.values[0];
		if (!row) throw new Error("remembered_fixture_missing");
		expect((await first.request(`${allowedPath}/${row.id}`, {
			method: "DELETE", body: JSON.stringify({ expectedRevision: restored.revision }),
		})).status).toBe(200);
		expect((await listing(first)).values).toEqual([]);
		const current = await first.connect();
		sockets.push(current);
		const heldAfterRemoval = current.wait((event) => event.type === "security-check.held", current.events.length);
		current.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text, submissionId: crypto.randomUUID() } }));
		await heldAfterRemoval;
		const newListing: { held: HeldDetail[] } = await (await first.request(heldPath)).json();
		const legacy = newListing.held.find((entry) => entry.draft === text);
		if (!legacy) throw new Error("removed_value_not_checked");
		const legacyTurn = current.wait((event) => event.type === "turn.completed", current.events.length);
		await Promise.all([
			first.request(`${heldPath}/${legacy.id}`, post({ send: true })).then((response) => expect(response.status).toBe(200)),
			legacyTurn,
		]);
		expect((await listing(first)).values).toEqual([]);
		expect((await detail(first, legacy.id)).remembered).toBe(false);
		const empty = await listing(first);
		expect((await first.request(allowedPath, {
			method: "DELETE", body: JSON.stringify({ expectedRevision: empty.revision }),
		})).status).toBe(200);
		expect((await fetch(`${server.webUrl}/api/devices/${second.id}`, { method: "DELETE" })).status).toBe(200);
		expect((await second.request(allowedPath)).status).toBe(401);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 180_000);
