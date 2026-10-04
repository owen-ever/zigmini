import { expect, test } from "bun:test";
import type { DecisionInfo, Envelope } from "../../src/protocol.ts";
import type { WorkCommand, WorkItem, WorkUpdate } from "../../src/store.ts";
import type { WorkStatusData } from "../../src/work-status.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";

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

function workState(event: Envelope, workId: string): string | undefined {
	if (event.type !== "work.status" || !record(event.data)) return;
	return (event.data as unknown as WorkStatusData).items.find((item) => item.id === workId)?.state;
}

test("a real work that ends its turn without a report gets one status request on its own session and its report is recorded", async () => {
	const server = await startInboxServer({ env: { ZGW_WATCH_REPORT_REQUEST_MS: "3000", ZGW_WATCH_REPORT_RESPONSE_MS: "120000" } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
		sockets.push(socket);
		// The read-only test preset asks before zgw_work_report; answer each live request once, as the e2e suite does.
		socket.socket.addEventListener("message", (message) => {
			const event = JSON.parse(String(message.data)) as Envelope;
			const value = event.type === "decision.updated" && record(event.data) ? event.data.decision as DecisionInfo : undefined;
			if (!value?.permission || value.status !== "pending" || value.bindingState !== "live") return;
			approvals.push(fetch(`${server.webUrl}/api/decisions/${value.id}/answer`, {
				method: "POST", headers: { "content-type": "application/json" },
				body: JSON.stringify({ expectedRevision: value.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }),
				signal: AbortSignal.timeout(30_000),
			}));
		});

		const { work } = await workRequest<{ work: WorkItem }>(server, "start", {
			title: "silent work", goal: "watcher e2e", cwd: server.harness.workDir, instructions: "fixture:silent",
		});
		await server.waitRpc("silent turn", (event) => event.type === "message_end" && JSON.stringify(event.message ?? "").includes("ZGW_WORK_SILENT"), 0, 60_000);
		await socket.wait((event) => workState(event, work.id) === "completed", 0, 90_000);

		const detail = await workRequest<{ work: WorkItem; commands: WorkCommand[]; updates: WorkUpdate[] }>(server, "get", { work_id: work.id });
		expect(detail.work.status).toBe("completed");
		expect(detail.commands.map((command) => [command.seq, command.kind, command.delivery])).toEqual([[1, "start", "accepted"], [2, "instruct", "accepted"]]);
		expect(detail.commands[1]).toMatchObject({ requestKey: `watch:status:${work.id}:1`, sourceSessionPath: work.sessionPath, payload: { watcher: "status_request" } });
		const reports = detail.updates.filter((update) => update.kind !== "observation");
		expect(reports.map((update) => [update.kind, update.commandSeq])).toEqual([["completed", 2]]);

		const requests = server.rpcCommands.filter((frame) => frame.type === "prompt" && String(frame.message).includes("status_request"));
		expect(requests).toHaveLength(1);
		expect(requests[0]?.sessionId).not.toBe(server.mainSessionId);
		const opened = server.rpcCommands.filter((frame) => frame.type === "open_session" && frame.sessionPath === work.sessionPath);
		expect(opened.length).toBeGreaterThan(0);
		await Promise.all(approvals);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 240_000);

test("a real work that answers the status request with progress and then completes on its original command is closed", async () => {
	const server = await startInboxServer({ env: { ZGW_WATCH_REPORT_REQUEST_MS: "3000", ZGW_WATCH_REPORT_RESPONSE_MS: "120000" } });
	const sockets: InboxSocket[] = [];
	const approvals: Promise<unknown>[] = [];
	try {
		const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
		sockets.push(socket);
		socket.socket.addEventListener("message", (message) => {
			const event = JSON.parse(String(message.data)) as Envelope;
			const value = event.type === "decision.updated" && record(event.data) ? event.data.decision as DecisionInfo : undefined;
			if (!value?.permission || value.status !== "pending" || value.bindingState !== "live") return;
			approvals.push(fetch(`${server.webUrl}/api/decisions/${value.id}/answer`, {
				method: "POST", headers: { "content-type": "application/json" },
				body: JSON.stringify({ expectedRevision: value.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }),
				signal: AbortSignal.timeout(30_000),
			}));
		});

		const { work } = await workRequest<{ work: WorkItem }>(server, "start", {
			title: "original-seq work", goal: "watcher e2e", cwd: server.harness.workDir, instructions: "fixture:silent-original",
		});
		await server.waitRpc("original-seq report turn", (event) => event.type === "message_end" && JSON.stringify(event.message ?? "").includes("ZGW_WORK_ORIGINAL_REPORTED"), 0, 90_000);
		await socket.wait((event) => workState(event, work.id) === "completed", 0, 90_000);

		const detail = await workRequest<{ work: WorkItem; commands: WorkCommand[]; updates: WorkUpdate[] }>(server, "get", { work_id: work.id });
		expect(detail.work.status).toBe("completed");
		expect(detail.commands.map((command) => [command.seq, command.kind, command.delivery])).toEqual([[1, "start", "accepted"], [2, "instruct", "accepted"]]);
		expect(detail.commands[1]).toMatchObject({ requestKey: `watch:status:${work.id}:1`, payload: { watcher: "status_request" } });
		const reports = detail.updates.filter((update) => update.kind !== "observation");
		expect(reports.map((update) => [update.kind, update.commandSeq])).toEqual([["progress", 2], ["completed", 1]]);
		await Promise.all(approvals);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 240_000);
