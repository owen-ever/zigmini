import { expect } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../../src/store.ts";
import { record } from "../../../src/maintenance.ts";
import { startInboxServer, type InboxDevice, type InboxServer, type InboxSocket } from "../../../test/fixtures/inbox-server.ts";
import { assertIdle } from "../../../.omo/evidence/session-continuity/maintenance-rollout/cutover.ts";
import { discover } from "../../../host/omo-check/account-cutover-runtime.ts";
import { GatewayLogStream } from "./log-stream.ts";

export const IDLE_MS = 120_000;
export const PARK_BOUND_MS = IDLE_MS + 25_000;
export const digest = (bytes: string | Buffer): string => createHash("sha256").update(bytes).digest("hex");
export type Role = { readonly name: string; readonly workId: string; readonly path: string };
export type Row = {
	readonly sessionId: string; readonly durableSessionId: string; readonly sessionPath: string;
	readonly attachments: number; readonly kind: string; readonly context: Readonly<Record<string, string>>;
};
export type Saved = {
	readonly row: Row; readonly state: Readonly<Record<string, unknown>>;
	readonly history: Buffer; readonly goalPath: string; readonly goal: string;
};

export async function startFive(options: { readonly gatewayEntry?: () => string } = {}) {
	const roles: Role[] = [];
	const logs = new GatewayLogStream();
	const server = await startInboxServer({
		omoBin: new URL("./shared-auth-fixture", import.meta.url).pathname,
		gatewayLog: logs,
		gatewayEntry: options.gatewayEntry,
		prepare(h, dataDir) {
			const store = new Store(dataDir);
			try {
				store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "fake-1" }));
				for (const name of ["app", "old-operator", "persistence", "preparation"]) {
					const path = join(h.sessionDir, `${name}.jsonl`);
					const created = store.createWork({
						ownerConv: "main", title: name, goal: "Synthetic paused preservation checkpoint",
						cwd: h.workDir, sessionPath: path, sourceSessionPath: join(h.sessionDir, "zgw-main.jsonl"),
						requestKey: `parking-${name}`, payload: { instructions: "Undispatched synthetic setup" },
					});
					store.setWorkCommandDelivery(created.command.id, "rejected");
					roles.push({ name, path, workId: created.work.id });
				}
			} finally { store.close(); }
		},
	});
	return { server, roles, logs };
}

export async function list(server: InboxServer): Promise<readonly Row[]> {
	return (await server.harness.omo.command<{ readonly sessions: readonly Row[] }>(
		"list_sessions", { include_workers: true, include_all: true })).sessions;
}

export async function internal(server: InboxServer, operation: string, payload: Readonly<Record<string, unknown>>) {
	const response = await fetch(`${server.webUrl}/internal/work`, {
		method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
		body: JSON.stringify({ operation, payload, sourceSessionPath: server.mainPath,
			requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]) }),
		signal: AbortSignal.timeout(30_000),
	});
	expect(response.status).toBe(200);
	return response.json();
}

export async function bootstrapIdle(server: InboxServer): Promise<void> {
	const bootstrap = await server.waitRpc("native onboarding bootstrap", (event) =>
		event.sessionId === server.mainSessionId && event.type === "message_end" &&
		record(event.message) && event.message.customType === "omo-onboarding:bootstrap", 0);
	await server.waitRpc("onboarding idle", (event) => event.type === "agent_idle" &&
		event.sessionId === bootstrap.sessionId, server.rpcEvents.indexOf(bootstrap) + 1);
}

export async function ping(server: InboxServer, socket: InboxSocket, token: string): Promise<void> {
	const idle = server.waitRpc("ping final", (event) => event.type === "message_end" &&
		record(event.message) && event.message.role === "assistant" && Array.isArray(event.message.content) &&
		event.message.content.some((part) => record(part) && part.text === token),
	server.rpcEvents.length).then((final) => server.waitRpc("ping idle", (event) =>
		event.type === "agent_idle" && event.sessionId === final.sessionId, server.rpcEvents.indexOf(final) + 1));
	const final = socket.wait((event) => event.type === "message.final" &&
		record(event.data) && event.data.text === token, socket.events.length);
	socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_TEST_MAIN_PING ${token}` } }));
	await Promise.all([idle, final]);
}

export async function seedAndSnapshot(server: InboxServer): Promise<readonly Saved[]> {
	const rows = await list(server);
	expect(rows).toHaveLength(5);
	expect(rows.every((row) => row.attachments === 1)).toBe(true);
	const h = server.harness;
	for (const row of rows) {
		// Persist synthetic work histories without starting active Goals or suppressing native hooks.
		const history = await h.omo.command<{ readonly entries: readonly { readonly id: string }[] }>(
			"get_entries", { sessionId: row.sessionId });
		await h.omo.command("append_session_entry", { sessionId: row.sessionId, entry: {
			type: "message", id: crypto.randomUUID().slice(0, 8), parentId: history.entries.at(-1)?.id ?? null,
			timestamp: new Date().toISOString(), message: {
				role: "assistant", content: [{ type: "text", text: `Durable parking checkpoint ${row.durableSessionId}` }],
				api: "openai-completions", provider: "fake", model: "fake-1", stopReason: "stop", timestamp: 1,
				usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
			},
		} });
		await h.omo.command("set_model", { sessionId: row.sessionId, provider: "fake", modelId: "fake-2" });
		await h.omo.command("set_thinking_level", { sessionId: row.sessionId, level: "high", scope: "turn" });
		const goalDir = join(h.sessionDir, "extensions/goal");
		mkdirSync(goalDir, { recursive: true });
		writeFileSync(join(goalDir, `${row.durableSessionId}.json`), JSON.stringify({ version: 1, goal: {
			id: crypto.randomUUID(), threadId: row.durableSessionId, objective: "Retain this synthetic paused checkpoint",
			status: "paused", tokensUsed: 0, timeUsedSeconds: 0, createdAt: 1, updatedAt: 1,
		} }));
	}
	return capture(server);
}

export async function capture(server: InboxServer): Promise<readonly Saved[]> {
	const result: Saved[] = [];
	for (const row of await list(server)) {
		const state = await server.harness.omo.command<Record<string, unknown>>("get_state", { sessionId: row.sessionId });
		assertIdle(state);
		const goalPath = join(server.harness.sessionDir, "extensions/goal", `${row.durableSessionId}.json`);
		result.push({ row, state, history: readFileSync(row.sessionPath), goalPath, goal: readFileSync(goalPath, "utf8") });
	}
	return result;
}

export async function processIdentity(server: InboxServer) {
	return {
		protocol: await server.harness.omo.command("get_protocol_info"),
		pair: await discover(Number(new URL(server.harness.url).port),
			join(server.harness.home, "run/omo-rpc.sock"), "/Users/janos/.hermes/node/bin/node"),
	};
}

export async function answerPermission(device: InboxDevice, data: unknown): Promise<string> {
	if (!record(data) || !record(data.decision) ||
		typeof data.decision.id !== "string" || typeof data.decision.revision !== "number") {
		throw new TypeError("invalid permission decision");
	}
	const decision = data.decision;
	expect((await device.request(`/api/decisions/${decision.id}/answer`, {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(),
			mode: "answer", response: { value: "Allow once" } }),
	})).status).toBe(200);
	return data.decision.id;
}

export function archive(server: InboxServer, name: string, data: unknown): void {
	const output = process.env.ZGW_TEST_EVIDENCE_DIR;
	if (!output) throw new TypeError("ZGW_TEST_EVIDENCE_DIR required");
	mkdirSync(output, { recursive: true });
	writeFileSync(join(output, `${name}.json`), JSON.stringify({
		...record(data) ? data : { data },
		rpcEvents: server.rpcEvents, rpcCommands: server.rpcCommands, providerRequests: server.harness.fakeModelRequests(),
	}, null, 2));
}
