import { expect, test } from "bun:test";
import { join } from "node:path";
import { evidence, FACTS, seedCompaction, snapshot, workingProjection } from "../fixtures/compaction-policy.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";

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
			});
		} finally { await cleanupInbox(server, sockets, async () => { await control("/__release"); }); }
	}, 180_000);
}
