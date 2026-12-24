import { expect, test } from "bun:test";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { DecisionInfo, Envelope } from "../../src/protocol.ts";
import type { WorkItem, WorkUpdate } from "../../src/store.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket, type RpcWireFrame } from "../fixtures/inbox-server.ts";

// When a provider refuses a request for its content, senpi 2026.12.23-4 ends the turn and lets no other model take over
// (senpi#7989). After two refused turns in a row it also holds every turn it would start by itself (senpi#8003). The work
// stands still both times and cannot report it, so the watcher has to tell main.

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function workRequest<T>(server: InboxServer, operation: string, payload: Record<string, unknown>): Promise<T> {
	const response = await fetch(`${server.webUrl}/internal/work`, {
		method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
		body: JSON.stringify({ operation, payload, sourceSessionPath: server.mainPath, requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]) }),
		signal: AbortSignal.timeout(30_000),
	});
	if (response.status !== 200) throw new Error(`work_${operation}:${response.status}:${await response.text()}`);
	return response.json();
}

/** An engine answer (get_state) that says it holds the turns a session would start by itself, because its history was refused twice. */
const heldByHistory = ({ direction, frame }: RpcWireFrame): boolean => direction === "native-to-gateway" && JSON.stringify(frame).includes('"blockedByHistory"');

test("real gateway: main is told when a provider's refusal stops a work, after one refusal and after two in a row", async () => {
	const server = await startInboxServer();
	const sockets: InboxSocket[] = [];
	try {
		const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
		sockets.push(socket);
		/** The operator's card and the watcher's alert for one command of the work, and main's session receiving that alert. */
		const told = async (work: WorkItem, seq: number): Promise<void> => {
			const opened = await socket.wait((event: Envelope) => {
				const card = event.type === "decision.updated" && record(event.data) ? event.data.decision as DecisionInfo : undefined;
				return record(card?.payload) && card.payload.kind === "work_broken" && card.payload.workId === work.id && card.payload.commandSeq === seq;
			}, 0, 60_000);
			const card = (opened.data as { decision: DecisionInfo }).decision;
			expect([card.ownerConv, card.status, (card.payload as { reason: string }).reason]).toEqual(["main", "pending", "model_error"]);
			const { updates } = await workRequest<{ updates: WorkUpdate[] }>(server, "get", { work_id: work.id });
			const alerts = updates.filter((update) => record(update.details) && update.details.verdict === "broken" && update.commandSeq === seq);
			expect(alerts).toHaveLength(1);
			await server.waitRpc(`alert ${seq} in main`, (event) => event.type === "message_end" && event.sessionId === server.mainSessionId &&
				JSON.stringify(event.message).includes(alerts[0]!.id), 0, 60_000);
		};

		const { work } = await workRequest<{ work: WorkItem }>(server, "start", {
			title: "refused work", goal: "refusal contract", cwd: server.harness.workDir, instructions: "fixture:refuse one",
		});
		await told(work, 1);
		expect(server.rpcWire.some(heldByHistory)).toBe(false);

		await workRequest(server, "send", { work_id: work.id, instructions: "fixture:refuse two" });
		await told(work, 2);
		await server.waitWire("the hold after two refusals", heldByHistory, 0, 30_000);
	} catch (error) {
		const brief = (event: OmoEvent) => JSON.stringify([event.type, event.sessionId, event.lifecycle ?? (record(event.message) ? [event.message.role, event.message.stopReason, event.message.errorMessage] : undefined)]).slice(0, 400);
		console.log(`REFUSAL_SENT ${server.rpcCommands.map((frame) => `${String(frame.type)}:${String(frame.sessionId ?? "")}`).slice(-60).join(" ")}`);
		console.log(`REFUSAL_SEEN ${server.rpcEvents.filter((event) => event.type === "session_lifecycle" || event.type === "message_end" || event.type === "model_changed").slice(-30).map(brief).join("\n")}`);
		throw error;
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 240_000);
