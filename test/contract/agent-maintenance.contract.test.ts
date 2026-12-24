import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { maintenanceRequest, nativeMaintenanceBlocker, type MaintenanceLease } from "../../src/maintenance.ts";
import { whileAttached } from "../../src/omo/generations.ts";
import { cleanupInbox, startInboxServer } from "../fixtures/inbox-server.ts";

test("main and agent permit maintenance while mismatched agent ownership and unknown roles fail closed", async () => {
	// Given an isolated gateway, real bridge/native host and the local fake model.
	const server = await startInboxServer({
		agentsOpen: true,
		modelFixture: new URL("../fixtures/fake-model.ts", import.meta.url).pathname,
		prepare(_harness, dataDir) {
			const db = new Database(join(dataDir, "gateway.sqlite"));
			try { db.run("DELETE FROM decisions WHERE source_request_id LIKE 'seed-%'"); }
			finally { db.close(); }
		},
	});
	let lease: MaintenanceLease | undefined;
	try {
		const created = await fetch(`${server.webUrl}/api/agents`, {
			method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000),
			body: JSON.stringify({ source: "---\nname: Readiness fixture\ndescription: Maintenance contract\nmodel: { provider: fake, modelId: fake-1 }\n---\n" }),
		});
		expect(created.status).toBe(201);
		const agent: { id: string; convId: string } = await created.json();
		const commands = await fetch(`${server.webUrl}/api/commands?conv=${agent.convId}`, { signal: AbortSignal.timeout(30_000) });
		expect(commands.status).toBe(200);
		const listed = await server.harness.omo.command<{
			sessions: { sessionId: string; durableSessionId: string; sessionPath: string; kind: string; context: { zgw_role: string } }[];
		}>("list_sessions", { include_workers: true });
		expect(listed.sessions.map(row => row.context.zgw_role).sort()).toEqual(["agent", "main"]);
		const agentRow = listed.sessions.find(row => row.context.zgw_role === "agent");
		if (!agentRow) throw new Error("agent_session_missing");
		expect(agentRow.kind).toBe("interactive");

		// When the operator asks the real maintenance HTTP boundary for restart readiness.
		const mark = server.rpcCommands.length;
		lease = await maintenanceRequest(server.webUrl, server.harness.token, { operation: "acquire", id: crypto.randomUUID() });
		// Then both sessions were checked by the same extension, without starting model work.
		expect(lease.phase).toBe("held");
		expect(server.rpcCommands.slice(mark).filter(command => command.type === "extension_request").map(command => ({
			sessionId: command.sessionId, name: command.name,
		}))).toEqual(listed.sessions.map(row => ({ sessionId: row.sessionId, name: "zgw.continuity_readiness" })));
		expect((await maintenanceRequest(server.webUrl, server.harness.token, { ...lease, operation: "cancel" })).phase).toBe("released");
		lease = undefined;
		console.log('AGENT_MAINTENANCE_QA {"scenario":"main-plus-agent","phase":"held","readinessRequests":2,"cancelled":true}');

		// An incorrect owner map is input to the real admission function, not a changed native registry.
		// The gateway opened these sessions; the engine takes a request from this connection only while it is attached (senpi#7598).
		const call = <T>(type: string, params?: Record<string, unknown>) => {
			const row = listed.sessions.find(({ sessionId }) => sessionId === params?.sessionId);
			const ask = () => server.harness.omo.command<T>(type, params);
			return row === undefined ? ask() : whileAttached(server.harness.omo, row, ask);
		};
		const owners = new Map(listed.sessions.map(row => [row.sessionId, row.sessionPath]));
		owners.set(agentRow.sessionId, join(server.harness.sessionDir, "wrong-owner.jsonl"));
		expect(await nativeMaintenanceBlocker(call, owners, AbortSignal.timeout(10_000)))
			.toBe("native_owner_unverified");
		console.log('AGENT_MAINTENANCE_QA {"scenario":"agent-owner-path-mismatch","reason":"native_owner_unverified"}');

		const unknownPath = join(server.harness.sessionDir, "unknown-role.jsonl");
		const unknown = await server.harness.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: unknownPath, cwd: server.harness.workDir, kind: "interactive", retain_on_disconnect: true,
			auto_title: false, context: { zgw_role: "unknown", zgw_conv: "unknown-conversation" }, permissionPreset: "read-only",
		});
		owners.set(agentRow.sessionId, agentRow.sessionPath);
		owners.set(unknown.sessionId, unknownPath);
		expect(await nativeMaintenanceBlocker(call, owners, AbortSignal.timeout(10_000)))
			.toBe("native_owner_unverified");
		console.log('AGENT_MAINTENANCE_QA {"scenario":"unknown-role-matching-owner","reason":"native_owner_unverified"}');
		expect(server.harness.fakeModelRequests()).toHaveLength(0);
	} finally {
		try {
			if (lease) await maintenanceRequest(server.webUrl, server.harness.token, { ...lease, operation: "cancel" });
		} finally { await cleanupInbox(server, []); }
	}
	expect(existsSync(server.harness.home)).toBe(false);
	expect(existsSync(server.dataDir)).toBe(false);
	console.log('AGENT_MAINTENANCE_QA {"cleanup":"gateway-bridge-native-fake-model-stopped-and-temporary-homes-removed"}');
}, 120_000);
