import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { record } from "../../src/maintenance.ts";
import { cleanupInbox, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { answerPermission, archive, bootstrapIdle, digest, internal, list, processIdentity,
	seedAndSnapshot, startFive } from "./parking-log/fixture.ts";
import { compareStageOne } from "../../.omo/evidence/recovery-receipts-09740f57/stage-one-compare.ts";

const PREFIX = "zgw.recovery_receipt ";

function receipts(stdout: string): Record<string, unknown>[] {
	return stdout.split("\n").filter(line => line.startsWith(PREFIX)).map(line => {
		const value: unknown = JSON.parse(line.slice(PREFIX.length));
		if (!record(value)) throw new TypeError("invalid recovery receipt");
		return value;
	});
}

async function snapshot(server: InboxServer) {
	const rows = await list(server);
	return Promise.all(rows.map(async row => ({
		row,
		state: await server.harness.omo.command<Record<string, unknown>>("get_state", { sessionId: row.sessionId }),
		history: readFileSync(row.sessionPath),
		goal: readFileSync(join(server.harness.sessionDir, "extensions/goal", `${row.durableSessionId}.json`), "utf8"),
	})));
}

async function gatewayExecution(pid: number | null): Promise<string> {
	if (pid === null) throw new TypeError("missing gateway process");
	const proc = Bun.spawn(["ps", "-p", String(pid), "-o", "pid=,lstart=,comm="], { stdout: "pipe", stderr: "pipe" });
	const [identity, error, code] = await Promise.all([
		new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	expect({ code, error }).toEqual({ code: 0, error: "" });
	return `process:${identity.trim()}`;
}

test("first receipt deployment preserves a legacy requester and delivers one private effect", async () => {
	// Given: actual legacy native/bridge and old gateway code with no receipt feature.
	const oldRoot = process.env.ZGW_RECOVERY_BASELINE_ROOT;
	const evidence = process.env.ZGW_TEST_EVIDENCE_DIR;
	if (!oldRoot || !evidence) throw new TypeError("explicit baseline and evidence roots required");
	const revision = Bun.spawn(["git", "-C", oldRoot, "rev-parse", "HEAD"], { stdout: "pipe", stderr: "pipe" });
	const revisionText = await new Response(revision.stdout).text();
	expect(await revision.exited).toBe(0);
	expect(revisionText.trim()).toBe("d6f7ed9d734dcbd46026c34ba7d0c0d0a69cde00");
	const clean = Bun.spawn(["git", "-C", oldRoot, "diff", "--exit-code", "HEAD", "--", "src"], { stdout: "pipe", stderr: "pipe" });
	await Promise.all([new Response(clean.stdout).text(), new Response(clean.stderr).text()]);
	expect(await clean.exited).toBe(0);
	let entry = join(oldRoot, "src/main.ts");
	const { server, roles, logs } = await startFive({ gatewayEntry: () => entry });
	const sockets: InboxSocket[] = [];
	let result: Record<string, unknown> = { status: "INCOMPLETE" };
	try {
		await bootstrapIdle(server);
		await seedAndSnapshot(server);
		expect(receipts(logs.chunks.join(""))).toEqual([]);
		const oldGatewayPid = server.gatewayPid;
		const identity = await processIdentity(server);
		const health = await fetch(`${server.webUrl}/api/health`, { signal: AbortSignal.timeout(10_000) });
		const oldHealth: unknown = await health.json();
		const databasePath = join(server.dataDir, "gateway.sqlite");
		const databaseIdentity = () => {
			const stat = statSync(databasePath);
			return { path: databasePath, dev: stat.dev, ino: stat.ino };
		};
		const oldGateway = { pid: oldGatewayPid, health: oldHealth, healthStatus: health.status,
			readyAt: Date.now(), database: databaseIdentity(), executionIdentity: await gatewayExecution(oldGatewayPid) };
		const device = await server.pair();
		const oldSocket = await device.connect();
		sockets.push(oldSocket);
		const role = roles[0];
		if (!role) throw new TypeError("missing private worker");
		const worker = (await list(server)).find(row => row.sessionPath === role.path);
		if (!worker) throw new TypeError("missing worker handle");
		const before = await snapshot(server);
		result = { ...result, before, identity, oldGatewayPid };
		expect(before).toHaveLength(5);
		expect(before.every(saved => saved.row.attachments === 1)).toBe(true);
		const providerBefore = server.harness.fakeModelRequests().length;
		const protectedBefore = ["auth.json", "settings.json"].map(name =>
			({ name, hash: digest(readFileSync(join(server.harness.agentDir, name))) }));
		const ledgerResponse = await fetch(`${server.webUrl}/internal/cutover`, {
			headers: { authorization: `Bearer ${server.harness.token}` },
			signal: AbortSignal.timeout(10_000),
		});
		expect(ledgerResponse.status).toBe(200);
		const ledgerBefore: unknown = await ledgerResponse.json();
		const immutable = () => Object.fromEntries([
			...["auth.json", "settings.json"].map(name => [name, digest(readFileSync(join(server.harness.agentDir, name)))]),
			["bridge", digest(readFileSync(new URL("../../host/omo-bridge/bridge.ts", import.meta.url)))],
			["wrapper", digest(readFileSync(new URL("./parking-log/shared-auth-fixture", import.meta.url)))],
		]);
		const immutableBefore = immutable();
		const capturedBefore = Date.now();
		const commandMark = server.rpcCommands.length;
		let backup: Record<string, unknown> | undefined;

		// When: only the old gateway exits; finish cold backup, then start new source.
		await server.restart(async () => {
			expect(server.gatewayPid).toBeNull();
			const stoppedAt = Date.now();
			const path = join(server.dataDir, "recovery-cold.sqlite");
			const source = new Database(join(server.dataDir, "gateway.sqlite"));
			try { source.query("VACUUM INTO ?").run(path); }
			finally { source.close(); }
			const completedAt = Date.now();
			const cold = new Database(path, { readonly: true });
			try {
				const row = cold.query<{ value: string }, [string]>(
					"SELECT value FROM settings WHERE key = ?").get("omo.requesterConnectionId");
				if (!row || !/^[0-9a-f-]{36}$/.test(row.value)) throw new TypeError("missing cold requester identity");
				backup = { stoppedAt, completedAt, oldGatewayPid, path,
					sha256: digest(readFileSync(path)), requesterSha256: digest(row.value), sourceDatabase: databaseIdentity(),
					sourceExecutionIdentity: oldGateway.executionIdentity };
			} finally { cold.close(); }
			copyFileSync(path, join(evidence, "recovery-cold.sqlite"));
			entry = process.env.ZGW_RECOVERY_TARGET_ENTRY ?? new URL("../../src/main.ts", import.meta.url).pathname;
		});
		// Existing owning routes settle each rebind; no observer opens a session.
		for (const role of roles) expect(await internal(server, "get", { work_id: role.workId }))
			.toMatchObject({ reconciliationError: null });
		const after = await snapshot(server);
		const afterIdentity = await processIdentity(server);
		const immutableAfter = immutable();
		const capturedAfter = Date.now();
		result = { ...result, after, backup };

		// Then: one counted ref per existing owner, no duplicate prompt/provider execution.
		expect(server.gatewayPid).not.toBe(oldGatewayPid);
		expect(afterIdentity).toEqual(identity);
		expect(after).toHaveLength(5);
		for (const saved of before) {
			const next = after.find(value => value.row.durableSessionId === saved.row.durableSessionId);
			if (!next) throw new TypeError("lost durable session");
			expect(next.row).toEqual({ ...saved.row, attachments: 2 });
			expect(next.state).toEqual(saved.state);
			expect(next.goal).toBe(saved.goal);
			expect(next.history.subarray(0, saved.history.length)).toEqual(saved.history);
		}
		expect(server.harness.fakeModelRequests()).toHaveLength(providerBefore);
		for (const { name, hash } of protectedBefore) {
			expect(digest(readFileSync(join(server.harness.agentDir, name)))).toBe(hash);
		}
		const ledgerAfter: unknown = await (await fetch(`${server.webUrl}/internal/cutover`, {
			headers: { authorization: `Bearer ${server.harness.token}` }, signal: AbortSignal.timeout(10_000),
		})).json();
		expect(ledgerAfter).toEqual(ledgerBefore);
		const recoveryCommands = server.rpcCommands.slice(commandMark);
		expect(recoveryCommands.filter(command => command.type === "open_session")).toHaveLength(5);
		expect(recoveryCommands.filter(command => command.type === "prompt")).toEqual([]);
		const emitted = receipts(logs.chunks.join(""));
		expect(emitted.length).toBeGreaterThan(0);
		expect(emitted.every(value => value.v === 1)).toBe(true);
		if (!backup || !record(identity.protocol)) throw new TypeError("missing cold or native provenance");
		const handshakes = emitted.filter(value => value.event === "handshake");
		expect(handshakes).toHaveLength(1);
		const handshake = handshakes[0];
		if (!handshake) throw new TypeError("missing own handshake");
		expect(handshake).toMatchObject({
			outcome: "acknowledged", reason: null, pid: server.gatewayPid,
			requester: { state: "identified", uuidSha256: backup.requesterSha256 },
			transport: { previousFailure: { state: "null", sha256: null } },
			nativeInstanceId: identity.protocol.instanceId, nativeGeneration: identity.protocol.generation,
		});
		expect(typeof handshake.bridgeEpoch).toBe("string");
		expect(emitted.map(value => value.seq)).toEqual(emitted.map((_, index) => index + 1));
		const requested = emitted.filter(value => value.event === "open_session" && value.outcome === "requested");
		const acknowledged = emitted.filter(value => value.event === "open_session" && value.outcome === "acknowledged");
		expect(requested).toHaveLength(5);
		expect(acknowledged).toHaveLength(5);
		expect(emitted).toHaveLength(11);
		for (const saved of before) {
			const pathHash = digest(saved.row.sessionPath);
			const requests = requested.filter(value => record(value.open) && value.open.requestedPathSha256 === pathHash);
			expect(requests).toHaveLength(1);
			const acks = acknowledged.filter(value => value.requestId === requests[0]?.requestId);
			expect(acks).toHaveLength(1);
			expect(acks[0]).toMatchObject({
				gatewayId: handshake.gatewayId, connectionGeneration: handshake.connectionGeneration,
				requester: handshake.requester, bridgeEpoch: handshake.bridgeEpoch,
				nativeInstanceId: handshake.nativeInstanceId, nativeGeneration: handshake.nativeGeneration,
				reason: null, open: { requestedPathSha256: pathHash, returnedPathSha256: pathHash, attached: true,
					returnedRoutingId: saved.row.sessionId, returnedDurableId: saved.row.durableSessionId },
			});
		}
		result = { status: "PRESERVED", identity, backup, protectedBefore, ledgerBefore, ledgerAfter,
			before, after, recoveryCommands, receipts: emitted };
		const newGateway = { pid: server.gatewayPid, executionIdentity: await gatewayExecution(server.gatewayPid) };
		const proof = { version: 1, oldGatewaySource: revisionText.trim(), oldGateway, newGateway, backup,
			beforeIdentity: identity, afterIdentity, receipts: emitted,
			sessions: before.map(saved => ({ durable: saved.row.durableSessionId, path: saved.row.sessionPath,
				routingId: saved.row.sessionId, before: saved.row.attachments,
				after: after.find(next => next.row.durableSessionId === saved.row.durableSessionId)?.row.attachments })) };
		const frame = (saved: typeof before, captured: number, hashes: Record<string, string>) => ({
			version: 1, capturedAtMs: captured,
			frozen: { coverage: saved.map(s => ({ durable: s.row.durableSessionId, path: s.row.sessionPath })),
				native: identity, packages: { wrapper: hashes.wrapper }, startup: { bridge: hashes.bridge },
				accounts: { auth: hashes["auth.json"] }, protected: hashes,
				controls: saved.map(s => ({ durable: s.row.durableSessionId, state: s.state })),
				unfinished: saved.map(s => ({ durable: s.row.durableSessionId, goal: s.goal })) },
			ledger: record(ledgerBefore) ? ledgerBefore.ledger : null,
			sessions: saved.map(s => ({ durable: s.row.durableSessionId, path: s.row.sessionPath,
				routingId: s.row.sessionId, attachments: s.row.attachments,
				goal: JSON.parse(s.goal), history: s.history.toString("base64") })),
		});
		const b0 = frame(before, capturedBefore, immutableBefore);
		const b1 = frame(after, capturedAfter, immutableAfter);
		b1.frozen.native = afterIdentity;
		b1.ledger = record(ledgerAfter) ? ledgerAfter.ledger : null;
		result = { ...result, proof, b0, b1 };
		expect(() => compareStageOne(b0, b1)).toThrow("session_identity_controls_attachments");
		const acceptance = compareStageOne(b0, b1, proof);
		expect(acceptance).toMatchObject({ status: "VERIFIED", sessions: 5, referenceAcceptance: "same-requester-recovery" });
		result = { ...result, acceptance };

		// Intentional UI proof begins after closing the unchanged comparison interval.
		const nextSocket = await device.connect();
		sockets.push(nextSocket);
		const effectMark = server.rpcEvents.length;
		const pending = nextSocket.wait(event => event.type === "decision.updated" &&
			record(event.data) && record(event.data.decision) &&
			event.data.decision.scope === `work:${role.workId}` &&
			event.data.decision.permission === true && event.data.decision.status === "pending", nextSocket.events.length);
		await internal(server, "send", { work_id: role.workId, instructions: "Verify retained private permission effect" });
		const decisionEvent = await pending;
		if (!record(decisionEvent.data) || !record(decisionEvent.data.decision)) throw new TypeError("missing real decision");
		const decisionId = decisionEvent.data.decision.id;
		const privateReplay = server.rpcEvents.slice(effectMark).filter(event =>
			event.type === "extension_ui_request" && event.sessionId === worker.sessionId);
		expect(privateReplay).toHaveLength(1);
		const decisionResponse = await device.request(`/api/decisions/${decisionId}`);
		expect(decisionResponse.status).toBe(200);
		const decisionData: unknown = await decisionResponse.json();
		const idle = server.waitRpc("private permission effect settled", event =>
			event.type === "agent_idle" && event.sessionId === worker.sessionId, server.rpcEvents.length);
		await Promise.all([idle, answerPermission(device, { decision: decisionData })]);
		const replies = server.rpcEvents.slice(effectMark).filter(event => event.type === "extension_event" &&
			event.name === "zgw.native_permission_replied" && event.sessionId === worker.sessionId);
		expect(replies).toHaveLength(1);
		expect(server.rpcCommands.slice(commandMark).filter(command =>
			command.type === "extension_ui_response" && command.sessionId === worker.sessionId)).toHaveLength(1);
		expect(server.harness.events.filter(event =>
			event.type === "extension_ui_request" && event.sessionId === worker.sessionId)).toEqual([]);
		result = { ...result, status: "PASS", decisionId, privateReplay, replies };
		console.log("RECOVERY_FIRST_DEPLOYMENT_PASS", JSON.stringify({ backup, identity, decisionId }));
	} catch (error) {
		result = { ...result, status: "HOLD", error: error instanceof Error ? error.message : String(error) };
		throw error;
	} finally {
		try { archive(server, "recovery-first-deployment", { ...result, rawStdout: logs.chunks.join("") }); }
		finally { await cleanupInbox(server, sockets); }
		expect(existsSync(server.dataDir)).toBe(false);
	}
}, 120_000);
