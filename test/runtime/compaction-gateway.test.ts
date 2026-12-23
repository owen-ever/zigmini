import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { DEFAULT_WATCH, WorkWatcher } from "../../src/work-watch.ts";
import { candidatePolicy, evidence, FACTS, seedCompaction, snapshot, workingProjection } from "../fixtures/compaction-policy.ts";
import { cleanupInbox, startInboxServer, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";

const waiting = (event: Envelope) => ["notice", "error", "session.compaction"].includes(event.type);

async function storedEvents(server: InboxServer, socket: InboxSocket): Promise<readonly Envelope[]> {
	// The response traverses the same owning RPC socket after all replayed frames.
	const barrier = await fetch(`${server.webUrl}/api/commands?conv=main`, { signal: AbortSignal.timeout(30_000) });
	if (!barrier.ok) throw new TypeError("fixture_gateway_rpc_barrier_failed");
	const history = socket.wait((event) => event.type === "history", socket.events.length);
	socket.socket.send(JSON.stringify({ type: "history.get", conv: "main", after: 0 }));
	const data = (await history).data;
	if (typeof data !== "object" || data === null || !("events" in data) || !Array.isArray(data.events))
		throw new TypeError("fixture_history_events_missing");
	return data.events;
}

for (const mode of ["idle-success", "idle-context-budget", "blocking-warm"] as const) {
	test(`gateway actual native producer ${mode} preserves nonblocking ownership`, async () => {
		// Given: unchanged production geometry and an actual native turn held at the fake HTTP boundary.
		const policy = await candidatePolicy();
		const server = await startInboxServer({
			modelGeometry: policy.model,
			modelFixture: new URL("../fixtures/compaction-runtime-model.ts", import.meta.url).pathname,
			extensions: [new URL("../fixtures/compaction-runtime-probe.ts", import.meta.url).pathname],
			async prepare(h) { await seedCompaction(h, "zgw-main.jsonl", policy.geometry.thresholdTokens - 100_000); },
		});
		const sockets: InboxSocket[] = [];
		const control = (path: string) => fetch(`${server.harness.fakeModelUrl}${path}`, {
			method: "POST", signal: AbortSignal.timeout(90_000),
		});
		try {
			const sessionId = server.mainSessionId;
			if (!sessionId) throw new TypeError("candidate_main_not_attached");
			const socket = await (await server.pair()).connect();
			sockets.push(socket);
			const geometry = await server.harness.omo.command("extension_request", { sessionId, name: "zgw.compaction.geometry" });
			await control("/__mode/normal?hold");
			await control("/__main/hold");
			await control(`/__main/usage?tokens=${policy.geometry.thresholdTokens + 1}`);
			if (mode === "idle-context-budget") await control(`/__summary/padding?tokens=${policy.model.contextWindow}`);
			const mainEntered = control("/__main/entered");
			const summaryEntered = control("/__entered");
			const mark = server.rpcEvents.length;
			const start = server.waitRpc("actual application start", (event) =>
				event.sessionId === sessionId && event.type === "compaction_start", mark, 90_000);
			const terminal = server.waitRpc("actual application terminal", (event) =>
				event.sessionId === sessionId && event.type === "compaction_end", mark, 90_000);
			const settled = server.waitRpc("actual trigger turn settled", (event) =>
				event.sessionId === sessionId && event.type === "agent_settled", mark, 90_000);
			const final = socket.wait((event) => event.type === "message.final", socket.events.length, 90_000);
			// When: the real completed provider usage crosses the unchanged idle threshold.
			const [begin, end, usage] = await Promise.all([start, terminal, (async () => {
				socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "PUBLIC_IDLE_TRIGGER" } }));
				await mainEntered;
				await control("/__main/release");
				await Promise.all([settled, final, summaryEntered]);
				const usage = await server.harness.omo.command<{ contextUsage: { tokens: number }; model: { contextWindow: number } }>("get_state", { sessionId });
				expect(usage.model.contextWindow).toBe(policy.model.contextWindow);
				expect(usage.contextUsage.tokens).toBeGreaterThan(policy.geometry.thresholdTokens);
				if (mode === "blocking-warm") {
					await server.harness.omo.command("append_user_message", {
						sessionId, content: "PUBLIC_BLOCKING_GROWTH " + "z ".repeat(400_000),
					});
					socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "PUBLIC_BLOCKING_CONSUME" } }));
					await start;
				}
				await control("/__release");
				return usage;
			})(), mainEntered, summaryEntered, settled, final]);
			const frames = [begin, end];
			expect(begin.requestId).toBe(end.requestId);
			expect(typeof begin.requestId).toBe("string");
			expect(end.accepted).toBe(mode !== "idle-context-budget");
			if (mode === "idle-context-budget") expect(end.failure).toMatchObject({ kind: "context_budget" });
			if (mode === "blocking-warm") expect(frames.some((frame) => frame.blocking === false)).toBe(false);
			else expect(frames.map((frame) => frame.blocking)).toEqual([false, false]);
			// The same owning proxy replays observed native frames, never invented idle events.
			for (const frame of frames) server.injectRpc(frame);
			const history = await storedEvents(server, socket);
			const transmitted = socket.events.filter(waiting);
			const stored = history.filter(waiting);
			expect(stored.length).toBe(mode === "blocking-warm" ? 4 : 0);
			expect(transmitted.length).toBe(stored.length);
			const dir = mkdtempSync(join(tmpdir(), "zgw-native-idle-watch-"));
			const store = new Store(dir);
			const watcher = new WorkWatcher(store, { requestStatus() {}, alerted() {}, changed() {} }, DEFAULT_WATCH);
			try {
				store.createConversation("main", "main");
				const { work, command } = store.createWork({ ownerConv: "main", title: "public", goal: "fixture", cwd: "/work",
					sessionPath: "/sessions/public-native.jsonl", requestKey: "native-idle", sourceSessionPath: "/sessions/main.jsonl", payload: {} });
				store.setWorkCommandDelivery(command.id, "accepted");
				watcher.resume();
				watcher.observe(work.id, { type: "agent_start" });
				for (const frame of [...frames, ...frames]) watcher.observe(work.id, frame);
				watcher.observe(work.id, { type: "agent_settled" });
				expect(watcher.verdict(work).reason).toBe("stopped");
				expect(store["listWorkUpdates"](work.id).filter((update) =>
					typeof update.details === "object" && update.details !== null && "source" in update.details &&
					update.details.source === "compaction-watcher")).toHaveLength(0);
				evidence("task-7-continuity", `native-${mode}`, {
					execution: "actual revision7 native CLI/bridge/gateway", geometry, usage,
					frames: frames.map(({ result, ...frame }) => ({ ...frame, resultPresent: result !== undefined })),
					stored, transmitted, counts: { native: frames.length, replayed: frames.length, stored: stored.length, transmitted: transmitted.length },
					watcher: { reason: watcher.verdict(work).reason, compactionFailures: 0 },
				});
			} finally { watcher.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); }
		} catch (error) {
			evidence("task-7-failure", `native-${mode}-failure`, {
				error: error instanceof Error ? error.message : String(error),
				frames: server.rpcEvents.filter((event) => ["compaction_start", "compaction_end", "agent_settled"].includes(event.type))
					.map(({ result, ...frame }) => ({ ...frame, resultPresent: result !== undefined })),
				transmitted: sockets.flatMap((socket) => socket.events).filter(waiting),
			});
			throw error;
		} finally {
			await cleanupInbox(server, sockets, async () => { await Promise.all([control("/__release"), control("/__main/release")]); });
		}
	}, 180_000);
}

for (const mode of ["normal", "refusal", "timeout", "partial", "empty"] as const) {
	test(`gateway manual ${mode} retains native ownership and queued input through restart`, async () => {
		// Given: real gateway/bridge/candidate and a valid synthetic software transcript.
		const server = await startInboxServer({
			modelFixture: new URL("../fixtures/compaction-runtime-model.ts", import.meta.url).pathname,
			extensions: [new URL("../fixtures/compaction-runtime-probe.ts", import.meta.url).pathname],
			async prepare(h) { await seedCompaction(h, "zgw-main.jsonl", 50_000); },
		});
		const sockets: InboxSocket[] = [];
		const control = (path: string) => fetch(`${server.harness.fakeModelUrl}${path}`, {
			method: "POST", signal: AbortSignal.timeout(90_000),
		});
		try {
			const sessionId = server.mainSessionId;
			if (!sessionId) throw new TypeError("candidate_main_not_attached");
			const h = server.harness;
			const device = await server.pair();
			const socket = await device.connect();
			sockets.push(socket);
			const stateBefore = await h.omo.command<{ sessionId: string; sessionFile: string }>("get_state", { sessionId });
			const before = await snapshot(h, sessionId);
			expect(before.records.length).toBeGreaterThan(100);
			expect((await control(`/__mode/${mode}?hold`)).ok).toBe(true);
			const entered = control("/__entered");
			const mark = server.rpcEvents.length;
			const terminal = server.waitRpc("manual candidate terminal", (event) =>
				event.sessionId === sessionId && event.type === "compaction_end", mark, 90_000);
			// When: pending user input arrives while the provider request is held.
			const compact = h.omo.command("compact", { sessionId }).then(
				() => true,
				(error: unknown) => {
					if (!(error instanceof Error)) throw error;
					return false;
				},
			);
			await Promise.race([entered, terminal.then((event) => {
				throw new Error(`manual_ended_before_provider_entry:${JSON.stringify({ accepted: event.accepted, failure: event.failure })}`);
			})]);
			const pending = `PUBLIC_PENDING_${mode}`;
			if (mode !== "normal") await h.omo.command("append_user_message", { sessionId, content: pending });
			await control("/__release");
			const end = await terminal;
			const begin = server.rpcEvents.slice(mark).find((event) => event.type === "compaction_start");
			if (!begin) throw new TypeError("manual_native_start_missing");
			expect(begin.blocking).not.toBe(false);
			expect(end.blocking).not.toBe(false);
			for (const frame of [begin, end]) server.injectRpc(frame);
			const stored = (await storedEvents(server, socket)).filter(waiting);
			const transmitted = socket.events.filter(waiting);
			expect(stored).toHaveLength(4);
			expect(transmitted).toHaveLength(4);
			expect(await compact).toBe(mode === "normal");
			if (mode === "normal") await h.omo.command("append_user_message", { sessionId, content: pending });
			const after = await snapshot(h, sessionId);
			// Then: source records, active projection and acceptance are tested independently.
			for (const entry of before.records) expect(after.records.find((current) => current.id === entry.id)).toEqual(entry);
			expect(after.records.filter((entry) => entry.message?.role === "user" &&
				JSON.stringify(entry.message.content).includes(pending))).toHaveLength(1);
			if (mode === "normal") {
				expect(end.accepted).toBe(true);
				expect(after.records.filter((entry) => entry.type === "compaction")).toHaveLength(1);
			} else {
				expect(end.accepted).toBe(false);
				expect(end.aborted).toBe(false);
				expect(after.records.filter((entry) => entry.type === "compaction")).toHaveLength(0);
				expect(workingProjection(after.active.slice(0, before.active.length))).toEqual(workingProjection(before.active));
			}
			await server.restart();
			expect(server.mainSessionId).toBe(sessionId);
			const stateAfter = await h.omo.command<{ sessionId: string; sessionFile: string }>("get_state", { sessionId });
			expect(stateAfter.sessionId).toBe(stateBefore.sessionId);
			expect(stateAfter.sessionFile).toBe(stateBefore.sessionFile);
			const next = await device.connect();
			sockets.push(next);
			await control("/__mode/normal");
			const recovered = next.wait((event) => event.type === "message.final" &&
				(event.data as { text?: string }).text === "PUBLIC_COMPACTION_READY", next.events.length, 90_000);
			const idle = server.waitRpc("explicit recovery settled", (event) =>
				event.sessionId === sessionId && event.type === "agent_settled", server.rpcEvents.length, 90_000);
			next.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `PUBLIC_EXPLICIT_RECOVERY_${mode}` } }));
			await Promise.all([recovered, idle]);
			const final = await snapshot(h, sessionId);
			const requests: { summary: boolean; messages: unknown[] }[] = await (await control("/__requests")).json();
			const payload = JSON.stringify([...requests].reverse().find((request) => !request.summary)?.messages);
			for (const fact of FACTS) expect(payload).toContain(fact);
			expect(final.records.filter((entry) => entry.message?.role === "user" &&
				JSON.stringify(entry.message.content).includes(pending))).toHaveLength(1);
			expect(server.rpcEvents.filter((event) => event.sessionId === sessionId &&
				(event.type === "session_closed" || event.type === "session_replaced"))).toHaveLength(0);
			evidence(mode === "normal" ? "task-7-continuity" : "task-7-failure", `gateway-${mode}`, {
				mode, accepted: end.accepted, aborted: end.aborted, failure: end.failure,
				sameNativeIdentity: true, sameDurablePath: true, originalRecordsPreserved: before.records.length,
				activePrefixPreserved: mode !== "normal", pendingSourceCount: 1, nextPayloadFacts: FACTS.map(() => true),
				restartedGateway: true, explicitRecovery: true,
				summaryRequests: requests.filter((request) => request.summary).length,
				waitCounts: { stored: stored.length, transmitted: transmitted.length, replayedActualFrames: 2 },
			});
		} finally { await cleanupInbox(server, sockets, async () => { await control("/__release"); }); }
	}, 180_000);
}
