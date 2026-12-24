import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { gapsRig } from "../fixtures/agent-collaboration-gaps-rig.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import type { OmoEvent } from "../../src/omo/client.ts";

// Plan agent-isolation-review-20261114 todo 18 through the real Hub, bridge and candidate engine (test/fixtures/agent-collaboration-gaps-rig.ts):
// the owner's Stop of a registered agent reaches the engine even when the Hub has not handled the turn's agent_start yet (verifier F2 of todo 17),
// it is the engine's session Stop with receipts, and it never stops another agent's running turn. It also records what a peer agent's request
// does after the owner's Stop (carried question (b) of todo 17). Scripted inference only.
const WAIT_MS = 180_000;
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;

test("T18-F/A owner Stop before the Hub saw agent_start stops the agent's turn; another agent's turn runs on", async () => {
	const temp = mkdtempSync(join(tmpdir(), "t18h-engine-"));
	const row: Record<string, unknown> = { case: "F2 race and peer after Stop" };
	const commands: { type: string; params: Record<string, unknown>; answer?: unknown }[] = [];
	let holdStart: { session: string; release: ReturnType<typeof Promise.withResolvers<void>> } | null = null;
	try {
		const rig = await gapsRig("t18h", async (command, forward) => {
			const entry: (typeof commands)[number] = { type: command.type, params: command.params };
			if (command.type === "interrupt" || command.type === "abort") commands.push(entry);
			const answer = await forward();
			entry.answer = answer;
			return answer;
		}, {
			omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true,
			holdFrame: (event: OmoEvent) => holdStart !== null && event.type === "agent_start" && event.sessionId === holdStart.session ? holdStart.release.promise : undefined,
		});
		row.engine = engineDescription();
		try {
			const b = rig.define("B", []), a = rig.define("A", [b]), c = rig.define("C", [b]);
			rig.store.toolPermissions.startManaged(a);
			rig.store.toolPermissions.startManaged(b);
			rig.store.toolPermissions.startManaged(c);
			const convA = rig.hub().createConversation("A", a);
			const convB = rig.hub().createConversation("B", b);
			const convC = rig.hub().createConversation("C", c);
			// The owner allows C's collaboration request tool once (as the todo 17 Hub contract does), so C can ask B later.
			const hello = rig.store.appendEvent(convC.id, "message.user", { text: "Q0T18_C_GRANT" }).seq;
			const request = rig.store.createAgentToolRequest({ agentId: c, convId: convC.id, originInputSeq: hello, originKind: "user", durableSessionId: "t18h-request",
				logicalCallId: "agent-op:t18h-request", sourceToolCallId: "t18h-request", toolKey: { sourceKind: "extension", ownerId: "omo", originalName: "zgw_agent_request",
					registrationDigest: "0".repeat(64) }, operation: "call", args: null, scope: null });
			rig.store.answerAgentToolDecision(request.decisionId, { expectedRevision: rig.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
				mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
			await rig.script({
				"B:Q0T18_HELLO": [{ text: "B READY" }],
				"A:Q0T18_HELLO": [{ text: "A READY" }],
				"B:Q1T18_HOLD": [{ park: "t18b" }, { text: "B FINISHED NORMALLY" }],
				"A:Q1T18_HOLD": [{ park: "t18a" }, { text: "A FINISHED NORMALLY" }],
				"C:Q2T18_ASK": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "t18 ping" } }, { text: "ASKED B" }],
				"B:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "t18 pong" } }, { text: "B RAN THE PEER REQUEST" }],
				"C:reply": [{ text: "C GOT IT" }],
				"B:Q3T18_BACK": [{ text: "B BACK" }],
			});
			await rig.connect();
			await rig.owner(convB.id, "Q0T18_HELLO");
			await rig.owner(convA.id, "Q0T18_HELLO");
			const sessionA = await rig.sessionId(convA.id), sessionB = await rig.sessionId(convB.id);
			await rig.waitUntil("both agents idle", () => !rig.hub().activity(convA.id).main && !rig.hub().activity(convB.id).main, WAIT_MS);
			const ended = (session: string, after: number) => rig.h.events.slice(after).find((e) => e.type === "agent_end" && e.sessionId === session) as
				(OmoEvent & { aborted?: boolean }) | undefined;

			// A's turn runs (held at its model request) while the owner stops B.
			const fromA = rig.h.events.length;
			await rig.owner(convA.id, "Q1T18_HOLD");
			await rig.parked("t18a");
			// B's turn starts in the engine; its agent_start frame is held back from the Hub, so the Hub still shows B idle.
			holdStart = { session: sessionB, release: Promise.withResolvers<void>() };
			const fromB = rig.h.events.length;
			await rig.owner(convB.id, "Q1T18_HOLD");
			await rig.parked("t18b");
			row.hubSawStart = rig.hub().activity(convB.id).main;
			expect(row.hubSawStart).toBe(false);
			await rig.hub().interrupt(convB.id);
			row.stopCommands = commands.map((c) => ({ type: c.type, session: c.params.sessionId === sessionB ? "B" : c.params.sessionId === sessionA ? "A" : "?",
				background: c.params.background ?? null, answer: c.answer }));
			holdStart.release.resolve();
			holdStart = null;
			await rig.unpark("t18b");
			await rig.waitUntil("B's turn ended", () => ended(sessionB, fromB) !== undefined, WAIT_MS);
			row.bAborted = ended(sessionB, fromB)?.aborted === true;
			// QA-T18-A: A's turn was not touched by B's Stop.
			row.aAbortedBeforeRelease = ended(sessionA, fromA)?.aborted === true;
			await rig.unpark("t18a");
			await rig.waitUntil("A's turn ended", () => ended(sessionA, fromA) !== undefined, WAIT_MS);
			row.aAborted = ended(sessionA, fromA)?.aborted === true;
			expect(row.bAborted).toBe(true);
			expect(row.aAborted).toBe(false);
			expect(commands.some((c) => c.params.sessionId === sessionA)).toBe(false);
			const stop = commands.find((c) => c.params.sessionId === sessionB && c.type === "interrupt");
			expect(stop?.params.background).toBe("session");
			expect((stop?.answer as { background?: { failed?: unknown[] } } | undefined)?.background?.failed).toEqual([]);

			// Operator decision q1 "(A) one Stop state": a peer agent's request to B waits while the owner's Stop stands. It stays queued, C hears
			// why once, and B runs no turn for it until B's owner speaks; then it runs exactly once, after the owner's own turn.
			const fromPeer = rig.h.events.length, promptsBefore = rig.prompts.length;
			await rig.owner(convC.id, "Q2T18_ASK");
			const ask = () => rig.store.listAgentRequests(convC.id).requests.find((r) => r.requesterConv === convC.id);
			const told = () => rig.store.eventsAfter(convC.id, 0, -1).filter((e) => e.type === "agent.collaboration.status" && e.data !== null && typeof e.data === "object"
				&& (e.data as { requestId?: unknown }).requestId === ask()?.id && (e.data as { reason?: unknown }).reason === "target_owner_stopped");
			// Before the fix the request ran at once: either outcome ends the wait, and the row shows which.
			await rig.waitUntil("C told its request waits, or the request settled", () => ask() !== undefined && (told().length > 0 ||
				["completed", "failed", "cancelled", "interrupted"].includes(ask()!.state)), WAIT_MS);
			await rig.settle();
			row.peerWhileStopped = { state: ask()?.state, activations: rig.store.agentActivations(ask()!.id).map((x) => `${x.direction}:${x.state}`), told: told().length,
				bRanATurn: rig.h.events.slice(fromPeer).some((e) => e.type === "agent_start" && e.sessionId === sessionB),
				promptsToB: rig.prompts.slice(promptsBefore).filter((p) => p.sessionId === sessionB).length };
			expect(row.peerWhileStopped).toEqual({ state: "queued", activations: ["request:queued"], told: 1, bRanATurn: false, promptsToB: 0 });
			// B's owner speaks: the Stop is lifted, the owner's turn runs, then C's request runs once.
			await rig.owner(convB.id, "Q3T18_BACK");
			await rig.waitUntil("C's request completed after B's owner spoke", () => ask()?.state === "completed" && rig.store.agentActivations(ask()!.id).every((x) => x.quiesced), WAIT_MS);
			await rig.settle();
			row.peerAfterOwner = { state: ask()?.state, told: told().length,
				promptsToB: rig.prompts.slice(promptsBefore).filter((p) => p.sessionId === sessionB).map((p) => p.collaboration ? "collaboration" : "owner"),
				bLifecycle: (await rig.native<{ lifecycle?: { state?: string } }>("get_state", { sessionId: sessionB })).lifecycle?.state };
			expect(row.peerAfterOwner).toMatchObject({ state: "completed", told: 1, promptsToB: ["owner", "collaboration"] });
			row.errors = rig.errors.map(String);
			await rig.settle();
		} finally {
			console.log("T18_HUB_EVIDENCE", JSON.stringify(row).replaceAll(rig.h.home, "<fixture>"));
			await rig.stop();
		}
	} finally {
		removeOwnedTemp(temp);
	}
}, 600_000);

test("T18-A (q1) an owner Stop holds a registered agent: the stopped shell's exit notice starts no turn; the owner's next message runs once", async () => {
	const temp = mkdtempSync(join(tmpdir(), "t18w-engine-"));
	const row: Record<string, unknown> = { case: "exit notice after an owner Stop" };
	const stops: { type: string; answer?: unknown }[] = [];
	try {
		const rig = await gapsRig("t18w", async (command, forward) => {
			const answer = await forward();
			if (command.type === "interrupt" || command.type === "resume_session") stops.push({ type: command.type, answer });
			return answer;
		}, { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true });
		row.engine = engineDescription();
		try {
			const b = rig.define("B", []);
			rig.store.toolPermissions.startManaged(b);
			const convB = rig.hub().createConversation("B", b);
			const hello = rig.store.appendEvent(convB.id, "message.user", { text: "Q0T18W_GRANT" }).seq;
			// The engine runs shells inside eval cells (tool.bash): B may run eval and bash.
			for (const tool of ["eval", "bash", "monitor"]) {
				const request = rig.store.createAgentToolRequest({ agentId: b, convId: convB.id, originInputSeq: hello, originKind: "user", durableSessionId: `t18w-${tool}`,
					logicalCallId: `agent-op:t18w-${tool}`, sourceToolCallId: `t18w-${tool}`, toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: tool,
						registrationDigest: "d".repeat(64) }, operation: "execute", args: null, scope: null });
				rig.store.answerAgentToolDecision(request.decisionId, { expectedRevision: rig.store.getDecision(request.decisionId)!.revision, submissionId: crypto.randomUUID(),
					mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
			}
			// A background shell and a silent command watch: each one's stop sends an exit notice ("killed", "watcher killed").
			const shell = 'const r = await tool.bash({ command: "/bin/sleep 600", run_in_background: true }); const m = await tool.monitor({ description: "t18w watch", ' +
				'command: "/bin/sleep 600" }); print("T18W_SHELL " + JSON.stringify([r, m]).slice(0, 400));';
			await rig.script({
				"B:Q1T18W_RUN": [{ name: "eval", arguments: { language: "js", summary: "t18w background shell", code: shell } }, { park: "t18w" }, { text: "B FINISHED NORMALLY" }],
				"B:Q2T18W_BACK": [{ text: "B BACK" }],
			});
			await rig.connect();
			await rig.owner(convB.id, "Q1T18W_RUN");
			await rig.parked("t18w");
			const sessionB = await rig.sessionId(convB.id);
			const turnsOfB = (after: number) => rig.h.events.slice(after).filter((e) => e.type === "agent_start" && e.sessionId === sessionB).length;
			await rig.waitUntil("the Hub runs B's turn", () => rig.hub().activity(convB.id).main, WAIT_MS);
			const fromStop = rig.h.events.length;
			await rig.hub().interrupt(convB.id);
			await rig.unpark("t18w");
			await rig.waitUntil("B's stopped turn ended", () => rig.h.events.slice(fromStop).some((e) => e.type === "agent_end" && e.sessionId === sessionB
				&& (e as { aborted?: unknown }).aborted === true), WAIT_MS);
			const receipt = (stops.find((s) => s.type === "interrupt")?.answer as { background?: { stopped?: { kind: string }[]; failed?: unknown[] } } | undefined)?.background;
			row.receipt = receipt;
			row.lifecycleAfterStop = (await rig.native<{ lifecycle?: { state?: string } }>("get_state", { sessionId: sessionB })).lifecycle?.state;
			// Before the fix the shell's "killed" exit notice woke B at once: record that turn (the wait ends when it starts).
			if (row.lifecycleAfterStop !== "paused") await rig.waitUntil("B woke after the Stop", () => turnsOfB(fromStop) > 0, WAIT_MS).catch(() => undefined);
			row.turnsBeforeOwner = turnsOfB(fromStop);
			expect(receipt?.failed).toEqual([]);
			expect(receipt?.stopped?.some((item) => item.kind === "terminal" || item.kind === "bash")).toBe(true);
			expect(row.lifecycleAfterStop).toBe("paused");
			expect(row.turnsBeforeOwner).toBe(0);
			// The owner's next message lifts the Stop: exactly one turn runs, the owner's own (the held exit notice goes into it).
			const fromOwner = rig.h.events.length;
			await rig.owner(convB.id, "Q2T18W_BACK");
			await rig.waitUntil("B's owner turn ended", () => rig.h.events.slice(fromOwner).some((e) => e.type === "agent_end" && e.sessionId === sessionB), WAIT_MS);
			await rig.settle();
			row.turnsAfterOwner = turnsOfB(fromOwner);
			row.ownerCalls = (await rig.observations()).filter((o) => o.actor === "B" && o.phase === "Q2T18W_BACK").length;
			row.resumes = stops.filter((s) => s.type === "resume_session").map((s) => s.answer);
			expect(row.turnsAfterOwner).toBe(1);
			expect(row.ownerCalls).toBeGreaterThanOrEqual(1);
			row.errors = rig.errors.map(String);
			expect(rig.errors).toEqual([]);
		} finally {
			console.log("T18_WAKE_EVIDENCE", JSON.stringify(row).replaceAll(rig.h.home, "<fixture>"));
			await rig.stop();
		}
	} finally {
		removeOwnedTemp(temp);
	}
}, 600_000);

test("T18-A (attempt 3) an owner message steered into a running turn and then stopped is cancelled: it never runs, the next message runs once", async () => {
	const temp = mkdtempSync(join(tmpdir(), "t18s-engine-"));
	const row: Record<string, unknown> = { case: "steer before an owner Stop" };
	try {
		const rig = await gapsRig("t18s", undefined, { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true });
		try {
			const b = rig.define("B", []);
			rig.store.toolPermissions.startManaged(b);
			const convB = rig.hub().createConversation("B", b);
			await rig.script({ "B:Q1T18S_RUN": [{ park: "t18s" }], "B:Q1T18S_MORE": [{ park: "t18s-owed" }, { text: "B FINISHED NORMALLY" }], "B:Q2T18S_STEER": [{ text: "B ANSWERED THE STEER" }],
				"B:Q3T18S_NEXT": [{ text: "B NEXT" }] });
			await rig.connect();
			await rig.owner(convB.id, "Q1T18S_RUN");
			await rig.parked("t18s");
			await rig.waitUntil("the Hub runs B's turn", () => rig.hub().activity(convB.id).main, WAIT_MS);
			const sessionB = await rig.sessionId(convB.id);
			// The owner writes twice while the turn runs (steers into it), then presses Stop before the turn takes the second message. Bug 719: the
			// first one ends the answer being written and is read at once; the answer after it is written to its end, so the second one waits.
			await rig.owner(convB.id, "Q1T18S_MORE");
			await rig.parked("t18s-owed");
			await rig.owner(convB.id, "Q2T18S_STEER");
			const fromStop = rig.h.events.length;
			await rig.hub().interrupt(convB.id);
			for (const label of ["t18s", "t18s-owed"]) await rig.unpark(label);
			await rig.waitUntil("B's stopped turn ended", () => rig.h.events.slice(fromStop).some((e) => e.type === "agent_end" && e.sessionId === sessionB), WAIT_MS);
			const fromNext = rig.h.events.length;
			await rig.owner(convB.id, "Q3T18S_NEXT");
			await rig.waitUntil("B's next owner turn ended", () => rig.store.mainTurn(convB.id) === null &&
				rig.h.events.slice(fromNext).some((e) => e.type === "agent_end" && e.sessionId === sessionB), WAIT_MS);
			await rig.settle();
			const obs = await rig.observations();
			row.steerCalls = obs.filter((o) => o.actor === "B" && o.phase === "Q2T18S_STEER").length;
			row.nextCalls = obs.filter((o) => o.actor === "B" && o.phase === "Q3T18S_NEXT").length;
			row.errors = rig.errors.map(String);
			expect(row.steerCalls).toBe(0);
			expect(row.nextCalls).toBeGreaterThanOrEqual(1);
		} finally {
			console.log("T18_STEER_EVIDENCE", JSON.stringify(row).replaceAll(rig.h.home, "<fixture>"));
			await rig.stop();
		}
	} finally {
		removeOwnedTemp(temp);
	}
}, 600_000);

for (const restart of [false, true]) {
	test(`T18-F (attempt 4) steer, owner Stop, peer request${restart ? ", gateway restart" : ""}, owner speaks: the peer is told once and its request runs once`, async () => {
		const temp = mkdtempSync(join(tmpdir(), "t18x-engine-"));
		const row: Record<string, unknown> = { case: `strand${restart ? " with restart" : ""}` };
		try {
			const rig = await gapsRig(`t18x${restart ? "r" : ""}`, undefined, { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo"), agentTools: true });
			try {
				const b = rig.define("B", []), c = rig.define("C", [b]);
				rig.store.toolPermissions.startManaged(b);
				rig.store.toolPermissions.startManaged(c);
				const convB = rig.hub().createConversation("B", b), convC = rig.hub().createConversation("C", c);
				const hello = rig.store.appendEvent(convC.id, "message.user", { text: "Q0T18X_C_GRANT" }).seq;
				const grant = rig.store.createAgentToolRequest({ agentId: c, convId: convC.id, originInputSeq: hello, originKind: "user", durableSessionId: "t18x-request",
					logicalCallId: "agent-op:t18x-request", sourceToolCallId: "t18x-request", toolKey: { sourceKind: "extension", ownerId: "omo", originalName: "zgw_agent_request",
						registrationDigest: "0".repeat(64) }, operation: "call", args: null, scope: null });
				rig.store.answerAgentToolDecision(grant.decisionId, { expectedRevision: rig.store.getDecision(grant.decisionId)!.revision, submissionId: crypto.randomUUID(),
					mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: grant.proposalDigest } } }, OWNER);
				await rig.script({
					"B:Q1T18X_RUN": [{ park: "t18x" }], "B:Q1T18X_MORE": [{ park: "t18x-owed" }, { text: "B FINISHED NORMALLY" }],
					"B:Q2T18X_STEER": [{ text: "B ANSWERED THE STEER" }],
					"C:Q3T18X_ASK": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "t18x ping" } }, { text: "ASKED B" }],
					"B:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "t18x pong" } }, { text: "B RAN THE PEER REQUEST" }],
					"C:reply": [{ text: "C GOT IT" }],
					"B:Q4T18X_BACK": [{ text: "B BACK" }],
				});
				await rig.connect();
				// The owner's steers go into B's running turn; then the owner presses Stop before the turn takes the second one (bug 719, as above).
				await rig.owner(convB.id, "Q1T18X_RUN");
				await rig.parked("t18x");
				await rig.waitUntil("the Hub runs B's turn", () => rig.hub().activity(convB.id).main, WAIT_MS);
				const sessionB = await rig.sessionId(convB.id);
				await rig.owner(convB.id, "Q1T18X_MORE");
				await rig.parked("t18x-owed");
				await rig.owner(convB.id, "Q2T18X_STEER");
				const fromStop = rig.h.events.length;
				await rig.hub().interrupt(convB.id);
				for (const label of ["t18x", "t18x-owed"]) await rig.unpark(label);
				await rig.waitUntil("B's stopped turn ended", () => rig.h.events.slice(fromStop).some((e) => e.type === "agent_end" && e.sessionId === sessionB), WAIT_MS);
				await rig.settle();
				row.turnOpenAfterStop = rig.store.mainTurn(convB.id) !== null;
				if (restart) {
					await rig.crash();
					rig.rebuild();
					await rig.connect();
				}
				// A peer asks B while the owner's Stop stands: C is told once why it waits; nothing runs for it.
				await rig.owner(convC.id, "Q3T18X_ASK");
				const ask = () => rig.store.listAgentRequests(convC.id).requests.find((r) => r.requesterConv === convC.id);
				const told = () => rig.store.eventsAfter(convC.id, 0, -1).filter((e) => e.type === "agent.collaboration.status" && e.data !== null && typeof e.data === "object"
					&& (e.data as { requestId?: unknown }).requestId === ask()?.id && (e.data as { reason?: unknown }).reason === "target_owner_stopped").length;
				await rig.waitUntil("C told its request waits for B's owner", () => ask() !== undefined && told() > 0, WAIT_MS)
					.catch((error) => { row.toldTimeout = String(error).slice(0, 160); });
				row.whileStopped = { state: ask()?.state, told: told() };
				// The owner speaks to B: the owner's turn runs once, then C's request runs exactly once and completes.
				await rig.owner(convB.id, "Q4T18X_BACK");
				await rig.waitUntil("C's request completed after B's owner spoke", () => ask()?.state === "completed" && rig.store.agentActivations(ask()!.id).every((x) => x.quiesced), WAIT_MS)
					.catch((error) => { row.completeTimeout = String(error).slice(0, 160); });
				await rig.settle();
				const obs = await rig.observations();
				row.after = { state: ask()?.state, told: told(), steerCalls: obs.filter((o) => o.actor === "B" && o.phase === "Q2T18X_STEER").length,
					ownerTurns: obs.filter((o) => o.actor === "B" && o.phase === "Q4T18X_BACK" && o.ordinal === 0).length,
					requestRuns: obs.filter((o) => o.actor === "B" && o.phase === "request" && o.ordinal === 0).length };
				row.errors = rig.errors.map(String);
				expect(row.turnOpenAfterStop).toBe(false);
				expect(row.whileStopped).toEqual({ state: "queued", told: 1 });
				expect(row.after).toEqual({ state: "completed", told: 1, steerCalls: 0, ownerTurns: 1, requestRuns: 1 });
			} finally {
				console.log("T18_STRAND_EVIDENCE", JSON.stringify(row).replaceAll(rig.h.home, "<fixture>"));
				await rig.stop();
			}
		} finally {
			removeOwnedTemp(temp);
		}
	}, 900_000);
}
