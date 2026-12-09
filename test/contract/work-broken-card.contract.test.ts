import { expect, test } from "bun:test";
import type { DecisionInfo, Envelope } from "../../src/protocol.ts";
import type { WorkItem } from "../../src/store.ts";
import type { WorkStatusData } from "../../src/work-status.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";

// Bug 597 end to end: an isolated gateway, the real bridge and the native engine with the scripted model. A work that never
// reports (fixture:mute) leaves the watcher's status request unanswered, so the watcher judges it broken. The board refuses
// to clear the broken card, the gateway opens its own card in main's conversation, and the operator's answer reaches main's
// session as a ZGW_DECISION_COMMAND naming the card, the work and the choice.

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

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" && record(event.data) ? event.data.decision as DecisionInfo : undefined;
}

test("real gateway: a broken work keeps its card, the gateway asks the operator, and the answer reaches main as a decision command", async () => {
	const server = await startInboxServer({ env: { ZGW_WATCH_REPORT_REQUEST_MS: "1", ZGW_WATCH_REPORT_RESPONSE_MS: "3000" } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
		sockets.push(socket);
		// The read-only test preset asks before zgw_work_report; answer each live permission request once, as the e2e suite does.
		socket.socket.addEventListener("message", (message) => {
			const value = decisionOf(JSON.parse(String(message.data)) as Envelope);
			if (!value?.permission || value.status !== "pending" || value.bindingState !== "live") return;
			approvals.push(fetch(`${server.webUrl}/api/decisions/${value.id}/answer`, {
				method: "POST", headers: { "content-type": "application/json" },
				body: JSON.stringify({ expectedRevision: value.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }),
				signal: AbortSignal.timeout(30_000),
			}));
		});

		const { work } = await workRequest<{ work: WorkItem }>(server, "start", {
			title: "muted build", goal: "broken card e2e", cwd: server.harness.workDir, instructions: "fixture:mute",
		});
		const opened = await socket.wait((event) => {
			const value = decisionOf(event);
			return value !== undefined && record(value.payload) && value.payload.kind === "work_broken" && value.payload.workId === work.id;
		}, 0, 180_000);
		const card = decisionOf(opened)!;
		const payload = card.payload as { commandSeq: number; reason: string; choices: Record<"cancel" | "instruct" | "wait", string> };
		expect([card.ownerConv, card.workId, card.method, card.status, card.bindingState, card.allowedActions]).toEqual(["main", null, "question", "pending", "closed", ["resume"]]);
		expect(payload.reason).toBe("status_request_unanswered");

		const board = async () => (await (await fetch(`${server.webUrl}/api/work-status`)).json()) as WorkStatusData;
		expect((await board()).slots.find((slot) => slot?.id === work.id)?.state).toBe("broken");
		const dismissed = await fetch(`${server.webUrl}/api/work-status/dismiss`, {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: work.id }),
		});
		expect([dismissed.status, await dismissed.json()]).toEqual([409, { error: "broken" }]);
		expect((await board()).slots.find((slot) => slot?.id === work.id)?.state).toBe("broken");

		const answered = await fetch(`${server.webUrl}/api/decisions/${card.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "resume",
				response: { answers: { action: { selected: [payload.choices.wait] } } } }),
		});
		expect(answered.status).toBe(200);
		expect(((await answered.json()) as DecisionInfo).answerRoute).toBe("follow_up_command");
		// The watcher's alert to main also names the card; the decision command is main's user message that starts with it.
		const delivered = await server.waitRpc("decision command in main", (event) => {
			const message = record(event.message) ? event.message : null;
			const text = JSON.stringify(message?.content ?? "");
			return event.type === "message_end" && message?.role === "user" && text.includes("ZGW_DECISION_COMMAND ") && text.includes(card.id);
		}, 0, 120_000);
		const command = JSON.stringify(delivered);
		for (const part of [work.id, "zgw_work_cancel", "zgw_work_send", JSON.stringify(payload.choices.wait).slice(1, -1)]) expect(command).toContain(part);
		const carried = server.rpcCommands.filter((frame) => typeof frame.sessionId === "string" && JSON.stringify(frame).includes(card.id));
		expect(carried.length).toBeGreaterThan(0);
		expect(carried.every((frame) => frame.sessionId === server.mainSessionId)).toBe(true);
		await Promise.all(approvals);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 300_000);
