import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { record } from "../../../src/maintenance.ts";
import { cleanupInbox, type InboxSocket } from "../../../test/fixtures/inbox-server.ts";
import { within } from "../../../test/contract/harness.ts";
import { assertIdle } from "../../../.omo/evidence/session-continuity/maintenance-rollout/cutover.ts";
import { answerPermission, archive, bootstrapIdle, capture, digest, internal, list, PARK_BOUND_MS,
	ping, processIdentity, seedAndSnapshot, startFive } from "./fixture.ts";

test("quiet preflight refuses an actual active main before passive parking", async () => {
	const { server, logs } = await startFive();
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const latch = Bun.serve({ port: 0, hostname: "127.0.0.1",
		async fetch() { entered.resolve(); await release.promise; return new Response("released"); } });
	let pending: Promise<unknown> | undefined;
	try {
		await bootstrapIdle(server);
		const main = server.mainSessionId;
		if (!main) throw new TypeError("main handle missing");
		pending = server.harness.omo.command("bash", { sessionId: main,
			command: `curl --noproxy '*' -fsS http://127.0.0.1:${latch.port}/` });
		await within(entered.promise, "busy main latch entered", 10_000);
		const state = await server.harness.omo.command<Record<string, unknown>>("get_state", { sessionId: main });
		expect(state.isBashRunning).toBe(true);
		expect(() => assertIdle(state)).toThrow("native_not_idle");
		expect(logs.records.some((event) => event.event === "session_parked")).toBe(false);
		archive(server, "refused-active-main", { status: "REFUSED", reason: "native_not_idle", main, state });
		console.log("PARKING_REFUSAL_TRACE native_not_idle");
	} finally {
		release.resolve();
		try { if (pending) await within(pending, "busy main latch released", 10_000); }
		finally { latch.stop(true); await server.stop(); }
	}
}, 120_000);

test("real gateway stdout proves five private parks then ordinary preserved recovery", async () => {
	const started = Date.now();
	const { server, roles, logs } = await startFive();
	const sockets: InboxSocket[] = [];
	let result: Record<string, unknown> = { status: "INCOMPLETE" };
	try {
		await bootstrapIdle(server);
		const device = await server.pair();
		const original = await device.connect();
		sockets.push(original);
		const inputToken = `before_parking_${crypto.randomUUID()}`;
		await ping(server, original, inputToken);
		await seedAndSnapshot(server);
		await server.restart(); // The real same-requester recovery creates the duplicate references.
		// Restart readiness precedes the serialized work rebinds. Await each existing
		// owning route's ensure/reconcile completion, not a timing delay or registry poll.
		for (const role of roles) expect(await internal(server, "get", { work_id: role.workId })).toMatchObject({ reconciliationError: null });
		const socket = await device.connect();
		sockets.push(socket);
		const before = await capture(server);
		result = { status: "DUPLICATES_OBSERVED", rows: before.map((saved) => saved.row) };
		expect(before).toHaveLength(5);
		expect(before.every((saved) => saved.row.attachments === 2)).toBe(true);
		for (const saved of before) {
			if (!record(saved.state.model)) throw new TypeError("missing native model");
			expect(saved.state.model.id).toBe("fake-2");
			expect(saved.state.thinkingLevel).toBe("high");
		}
		expect(before.find((saved) => saved.row.context.zgw_conv === "main" &&
			saved.row.context.zgw_role === "main")?.row.kind).toBe("interactive");
		// A setup bound below half the configured idle window excludes setup-time eviction.
		expect(Date.now() - started).toBeLessThan(40_000);
		const identity = await processIdentity(server);
		const admissionBefore: unknown = await (await fetch(`${server.webUrl}/internal/cutover`, {
			headers: { authorization: `Bearer ${server.harness.token}` }, signal: AbortSignal.timeout(10_000),
		})).json();
		expect(admissionBefore).toMatchObject({ owner: null, blocker: null });
		const protectedFiles = ["auth.json", "settings.json"].map((name) =>
			({ path: `${server.harness.agentDir}/${name}`, hash: digest(readFileSync(`${server.harness.agentDir}/${name}`)) }));
		const mark = server.rpcEvents.length;
		const commandMark = server.rpcCommands.length;
		const requestMark = server.harness.fakeModelRequests().length;
		const parkStarted = Date.now();
		const source = logs.records.at(-1);
		if (!source || source.event !== "ready" || !record(identity.protocol)) throw new TypeError("missing source handshake");
		expect(source.nativeInstanceId).toBe(identity.protocol.instanceId);
		expect(source.nativeGeneration).toBe(identity.protocol.generation);
		const plan = {
			gatewayId: source.gatewayId, pid: source.pid, connectionGeneration: source.connectionGeneration,
			bridgeEpoch: source.bridgeEpoch, nativeInstanceId: source.nativeInstanceId,
			nativeGeneration: source.nativeGeneration, afterSeq: source.seq, timeoutMs: PARK_BOUND_MS,
			sessions: before.map((saved) => ({ sessionId: saved.row.sessionId, sessionPathSha256: digest(saved.row.sessionPath) })),
		};
		result = { ...result, plan, identity, protectedFiles, admissionBefore };
		// The external OS child receives only raw gateway stdout, subscribed before T0.
		// No proxy park waiter or target command participates in the observation.
		await logs.observe(plan);
		const receipt = await logs.result();
		result = { ...result, receipt };
		expect(receipt.status).toBe("VERIFIED");
		expect(receipt.exitCode).toBe(0);
		const parked = logs.records.filter((entry) => entry.gatewayId === source.gatewayId && entry.event === "session_parked");
		expect(parked.map((entry) => entry.sessionId).sort()).toEqual(before.map((saved) => saved.row.sessionId).sort());
		for (const saved of before) {
			expect(parked.find((entry) => entry.sessionId === saved.row.sessionId)?.sessionPathSha256).toBe(digest(saved.row.sessionPath));
		}
		const during = server.rpcEvents.slice(mark);
		expect(during.some((event) => event.type === "session_replaced" || event.type === "session_closed")).toBe(false);
		expect(server.rpcCommands.slice(commandMark)).toEqual([]);
		expect(during.some((event) => ["agent_start", "compaction_start"].includes(event.type))).toBe(false);
		expect(server.harness.fakeModelRequests()).toHaveLength(requestMark);
		expect(await list(server)).toEqual([]);
		for (const saved of before) {
			expect(digest(readFileSync(saved.row.sessionPath).subarray(0, saved.history.length))).toBe(digest(saved.history));
			expect(readFileSync(saved.goalPath, "utf8")).toBe(saved.goal);
		}
		const parkedIdentity = await processIdentity(server);
		expect(parkedIdentity).toEqual(identity);
		const independentParks = server.harness.events.filter((event) => event.type === "session_parked");
		expect(independentParks.map((event) => event.sessionId)).toEqual([
			before.find((saved) => saved.row.kind === "interactive")?.row.sessionId,
		]);
		result = { ...result, parkedIdentity, independentParks };
		// Existing owning-gateway routes only; no observer open or requester impersonation.
		expect((await fetch(`${server.webUrl}/api/commands?conv=main`, { signal: AbortSignal.timeout(30_000) })).status).toBe(200);
		for (const role of roles) expect(await internal(server, "get", { work_id: role.workId })).toMatchObject({ reconciliationError: null });
		const after = await capture(server);
		expect(after).toHaveLength(5);
		for (const saved of before) {
			const next = after.find((entry) => entry.row.durableSessionId === saved.row.durableSessionId);
			if (!next) throw new TypeError("durable session lost");
			expect(next.row.attachments).toBe(1);
			expect(next.row.sessionId).not.toBe(saved.row.sessionId);
			expect(next.row.sessionPath).toBe(saved.row.sessionPath);
			expect(next.row.kind).toBe(saved.row.kind);
			expect(next.row.context).toEqual(saved.row.context);
			expect(next.state.model).toEqual(saved.state.model);
			expect(next.state.thinkingLevel).toBe(saved.state.thinkingLevel);
			expect(next.state.thinkingSelection).toEqual(saved.state.thinkingSelection);
			expect(next.goal).toBe(saved.goal);
			expect(next.history.subarray(0, saved.history.length)).toEqual(saved.history);
		}
		expect(server.harness.fakeModelRequests()).toHaveLength(requestMark);
		for (const { path, hash } of protectedFiles) {
			expect(digest(readFileSync(path))).toBe(hash);
		}
		const recoveredIdentity = await processIdentity(server);
		expect(recoveredIdentity).toEqual(identity);
		const admissionAfter: unknown = await (await fetch(`${server.webUrl}/internal/cutover`, {
			headers: { authorization: `Bearer ${server.harness.token}` }, signal: AbortSignal.timeout(10_000),
		})).json();
		expect(admissionAfter).toEqual(admissionBefore);
		const parkElapsedMs = Date.now() - parkStarted;
		result = { ...result, stage: "PARKED_AND_RECOVERED", parked, parkElapsedMs, identity,
			recoveredIdentity, providerRequestsBefore: requestMark,
			providerRequestsAfterRecovery: server.harness.fakeModelRequests().length,
			protectedFilesAfterRecovery: protectedFiles.map(({ path }) => ({ path, hash: digest(readFileSync(path)) })),
			source: before.map((saved) => saved.row), recovered: after.map((saved) => saved.row),
			admissionBefore, admissionAfter, historyHashes: before.map((saved) => digest(saved.history)),
			goalHashes: before.map((saved) => digest(saved.goal)) };
		// Actual private permission UI after ordinary main recovery, answered through gateway HTTP.
		const permission = socket.wait((event) => event.type === "decision.updated" &&
			record(event.data) && record(event.data.decision) && event.data.decision.scope === "conv:main" &&
			event.data.decision.permission === true && event.data.decision.status === "pending", socket.events.length);
		const main = after.find((saved) => saved.row.context.zgw_role === "main");
		if (!main) throw new TypeError("recovered main missing");
		const mainIdle = server.waitRpc("recovered main UI turn idle", (event) =>
			event.type === "agent_idle" && event.sessionId === main.row.sessionId, server.rpcEvents.length);
		const uiGate = `parking_ui_${crypto.randomUUID().replaceAll("-", "")}`;
		for (const operation of ["hold", "release"]) expect((await fetch(
			`${server.harness.fakeModelUrl}/__control/${operation}/${uiGate}`,
			{ method: "POST", signal: AbortSignal.timeout(10_000) },
		)).status).toBe(200);
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main",
			data: { text: `ZGW_TEST_INBOX_WRITE_HOLD ${uiGate}` } }));
		const event = await permission;
		const uiDecisions = [await answerPermission(device, event.data)];
		await mainIdle;
		for (const role of roles) {
			const recovered = after.find((saved) => saved.row.sessionPath === role.path);
			if (!recovered) throw new TypeError("work role missing");
			const mark = server.rpcEvents.length;
			const textEvent = server.waitRpc("recovered work event delivery", (event) =>
				event.type === "message_end" && event.sessionId === recovered.row.sessionId &&
				record(event.message) && event.message.role === "assistant", mark);
			const idle = server.waitRpc("recovered work idle", (event) =>
				event.type === "agent_idle" && event.sessionId === recovered.row.sessionId, mark);
			const permission = socket.wait((event) => event.type === "decision.updated" &&
				record(event.data) && record(event.data.decision) &&
				event.data.decision.scope === `work:${role.workId}` &&
				event.data.decision.permission === true && event.data.decision.status === "pending", socket.events.length);
			await Promise.all([textEvent, idle, (async () => {
				await internal(server, "send", { work_id: role.workId, instructions: "Verify resumed owned event delivery" });
				uiDecisions.push(await answerPermission(device, (await permission).data));
			})()]);
		}
		const history = await server.harness.omo.command<{ readonly entries: readonly unknown[] }>(
			"get_entries", { sessionId: main.row.sessionId });
		expect(history.entries.filter((entry) => record(entry) && entry.type === "message" &&
			record(entry.message) && entry.message.role === "user" &&
			JSON.stringify(entry.message.content).includes(inputToken))).toHaveLength(1);
		expect(server.rpcCommands.filter((command) => command.type === "prompt" &&
			JSON.stringify(command).includes(inputToken))).toHaveLength(1);
		expect((await list(server)).every((row) => row.attachments === 1)).toBe(true);
		expect(await processIdentity(server)).toEqual(identity);
		result = { ...result, status: "PASS", parked, parkElapsedMs, idleConfiguredMs: 120_000,
			roles, source: before.map((s) => s.row), recovered: after.map((s) => s.row), identity, admissionBefore, admissionAfter,
			goalHashes: before.map((s) => digest(s.goal)), uiDecisions, inputToken,
			compaction: after.map((s) => ({ durable: s.row.durableSessionId,
				before: before.find((b) => b.row.durableSessionId === s.row.durableSessionId)?.state.autoCompactionEnabled,
				after: s.state.autoCompactionEnabled })),
			note: "Effective compaction only; no durable per-session override guarantee" };
		console.log("PARKING_PRESERVATION_TRACE", JSON.stringify(result));
	} catch (error) {
		result = { ...result, status: "HOLD", reason: error instanceof Error ? error.message : String(error) };
		throw error;
	} finally {
		try {
			archive(server, "preservation", { ...result, rawGatewayStdout: logs.chunks.join(""),
				lifecycle: logs.records, observerReceipts: logs.receipts, clientEvents: sockets.flatMap((socket) => socket.events) });
		} finally {
			try { await logs.stop(); }
			finally { await cleanupInbox(server, sockets); }
		}
	}
}, 300_000);
