import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appendContinuityHistory } from "../fixtures/compaction-policy.ts";
import { data, definition, MEMORY, agentRig, ROLE, system, text } from "./agent-compaction.harness.ts";

test("agent (a): automatic compaction preserves the role and original MEMORY snapshot", async () => {
	// Given an opened agent with history above the hard reserve and changed files after opening.
	const t = await agentRig({ seed: "large" });
	try {
		const sessionId = await t.open();
		const path = t.db.getConversation(t.conv)?.threadId;
		t.files.save(t.id, definition("AGENT_ROLE_V2"));
		writeFileSync(join(t.knowledge, "MEMORY.md"), "AGENT_MEMORY_V2");
		const done = t.wait("turn.completed");
		const compacted = t.wait("notice", event => data(event.data).kind === "compaction-completed");
		// When a real native prompt triggers automatic compaction.
		await t.send("AGENT_AUTO_INPUT");
		await Promise.all([done, compacted]);
		// Then both notices share the native request identity and the subsequent wire retains the snapshots.
		const notices = t.events.filter(event => event.type === "notice" && String(data(event.data).kind).startsWith("compaction-"));
		expect(notices.map(event => data(event.data).kind)).toEqual(["compaction-started", "compaction-completed"]);
		expect(data(notices[0]?.data).requestId).toBe(data(notices[1]?.data).requestId);
		expect(t.h.events).toContainEqual(expect.objectContaining({ type: "compaction_end", sessionId, accepted: true, reason: "pre_prompt" }));
		const requests = await t.requests();
		expect(requests[0]?.summary).toBe(true);
		const prompt = system(requests.find(request => !request.summary));
		for (const marker of [ROLE, MEMORY]) expect(prompt).toContain(marker);
		for (const marker of ["AGENT_ROLE_V2", "AGENT_MEMORY_V2"]) expect(prompt).not.toContain(marker);
		expect(t.db.getConversation(t.conv)?.threadId).toBe(path);
	} finally { await t.stop(); }
}, 180_000);

test("agent (b): manual compact succeeds, but an active answer refuses it without queuing", async () => {
	// Given an idle native agent with summarizable history.
	const t = await agentRig({ seed: "small" });
	try {
		const sessionId = await t.open();
		const completed = t.wait("notice", event => data(event.data).kind === "compaction-completed");
		const compactRpc = t.rpc("compact");
		// When the gateway receives its own slash command.
		await t.send("/compact AGENT_SUMMARY_INSTRUCTION");
		await Promise.all([completed, compactRpc]);
		expect(t.calls.filter(call => call.type === "compact").map(call => call.params)).toEqual([
			{ sessionId, customInstructions: "AGENT_SUMMARY_INSTRUCTION" },
		]);
		expect(t.calls.filter(call => call.type === "prompt")).toHaveLength(0);
		expect(t.events.filter(event => event.type === "main.input.handled").map(event => data(event.data).reason)).toEqual(["compact"]);
		await t.control("/__main/hold");
		const entered = t.control("/__main/entered");
		const done = t.wait("turn.completed");
		await t.send("AGENT_HELD_ANSWER");
		await entered;
		const refused = t.wait("notice", event => data(event.data).kind === "compact-refused");
		await t.send("/compact");
		await refused;
		expect(t.calls.filter(call => call.type === "compact")).toHaveLength(1);
		await t.control("/__main/release");
		await done;
		await t.hub.recover();
		expect(t.calls.filter(call => call.type === "prompt")).toHaveLength(1);
		expect(t.db.pendingMainUsers(t.conv)).toHaveLength(0);
	} finally { await t.control("/__main/release"); await t.stop(); }
}, 180_000);

test("agent (c): provider prompt-too-long compacts in the same session without gateway replay", async () => {
	const t = await agentRig({ seed: "small" });
	try {
		// Given valid history below automatic admission thresholds and a one-shot provider overflow.
		const sessionId = await t.open();
		const path = t.db.getConversation(t.conv)?.threadId;
		await t.control("/__main/overflow");
		const done = t.wait("turn.completed");
		// When the actual HTTP model rejects the first answer request.
		await t.send("AGENT_OVERFLOW_INPUT");
		await done;
		await t.hub.recover();
		// Then native recovery owns the retry; gateway input and prompt each occur once.
		expect(t.h.events).toContainEqual(expect.objectContaining({ type: "compaction_end", sessionId, accepted: true, reason: "overflow" }));
		expect((await t.requests()).map(request => request.summary)).toEqual([false, true, false]);
		expect(t.calls.filter(call => call.type === "prompt")).toHaveLength(1);
		expect(t.events.filter(event => event.type === "message.user")).toHaveLength(1);
		expect(t.events.filter(event => event.type === "main.input")).toHaveLength(1);
		expect(t.events.filter(event => event.type === "session.rotated")).toHaveLength(0);
		expect(t.db.getConversation(t.conv)?.threadId).toBe(path);
		expect(system((await t.requests()).at(-1))).toContain(MEMORY);
		console.log("AGENT_COMPACTION_QA overflow native-compaction=1 gateway-prompts=1 message-user-events=1 rotation=0");
	} finally { await t.stop(); }
}, 180_000);

test("agent (d): consecutive failures retire the session and the next input uses fresh definition and memory", async () => {
	const t = await agentRig({ seed: "large", model: "deadlock" });
	try {
		const sessionId = await t.open();
		const oldPath = t.db.getConversation(t.conv)?.threadId;
		t.files.save(t.id, definition("AGENT_ROLE_V2"));
		writeFileSync(join(t.knowledge, "MEMORY.md"), "AGENT_MEMORY_V2");
		const expectedSha = t.sha();
		const rotated = t.wait("session.rotated");
		const closed = t.rpc("close_session");
		// When two distinct native blocking requests are refused by the summary provider. Improvement 357 (plan R-4'):
		// an empty summary now gets the deterministic fallback; a structured refusal stays a real failure.
		await t.control("/__mode/refused");
		for (let index = 0; index < 2; index++) {
			const failed = t.wait("session.compaction", event => data(event.data).status === "failed");
			await t.send(`AGENT_REFUSED_${index}`);
			await failed;
			if (index === 0) expect(t.events.filter(event => event.type === "session.rotated")).toHaveLength(0);
		}
		expect((await rotated).data).toMatchObject({ reason: "compaction_failed", from: oldPath });
		await closed;
		await t.hub.recover();
		expect(t.calls.filter(call => call.type === "prompt")).toHaveLength(2);
		expect((await t.requests()).map(request => request.summary)).toEqual([true, true]);
		const handoff = t.db.getSessionMeta(t.conv).handoff;
		if (handoff === null) throw new TypeError("agent_handoff_missing");
		expect(handoff).toContain(String(oldPath));
		expect(handoff).toContain("AGENT_REFUSED_1");
		expect(t.db.mainTurn(t.conv)).toBeNull();
		const done = t.wait("turn.completed");
		await t.send("AGENT_FRESH_INPUT");
		await done;
		const applied = t.events.filter(event => event.type === "agent.applied").at(-1);
		expect(applied?.data).toMatchObject({ sha: expectedSha });
		const request = (await t.requests()).at(-1);
		expect(system(request)).toContain("AGENT_ROLE_V2");
		expect(system(request)).toContain("AGENT_MEMORY_V2");
		expect(system(request)).not.toContain(MEMORY);
		// Bug 699: the model reads the whole memo, its heading and then the rest in a fence.
		const read = request?.messages.filter(message => message.role === "user").map(message => text(message.content)).join("\n");
		const heading = handoff.split("\n", 1)[0]!;
		expect(read).toContain(`${heading}\n\`\`\``);
		expect(read).toContain(`\`\`\`\n${handoff.slice(heading.length).trimStart()}`);
		expect(t.calls.filter(call => call.type === "prompt").at(-1)?.params.sessionId).not.toBe(sessionId);
		expect(existsSync(String(oldPath))).toBe(true);
		console.log(`AGENT_COMPACTION_QA fresh-definition expected=${expectedSha} actual=${data(applied?.data).sha} handoff=true auto-resend=false`);
	} finally { await t.stop(); }
}, 180_000);

test("agent (d) 357 contract change: a terminal provider summary failure applies the fallback and keeps the session", async () => {
	const t = await agentRig({ seed: "large", model: "deadlock" });
	try {
		const sessionId = await t.open();
		const oldPath = t.db.getConversation(t.conv)?.threadId;
		// Given the stimulus agent (d) used before improvement 357: a terminal provider error on the summary request.
		await t.control("/__mode/provider");
		const compacted = t.wait("session.compaction", event => data(event.data).status === "completed");
		const done = t.wait("turn.completed");
		// When a real native prompt needs blocking compaction.
		await t.send("AGENT_PROVIDER_FAILURE_INPUT");
		await Promise.all([compacted, done]);
		// Then (plan R-4') the deterministic fallback is accepted: no failure counts, no rotation, the same session answers.
		const end = t.h.events.find(event => event.sessionId === sessionId && event.type === "compaction_end");
		expect(end).toMatchObject({ accepted: true, reason: "pre_prompt", fallback: { summaryFailure: { kind: "provider" } } });
		expect(t.events.filter(event => event.type === "session.compaction").map(event => data(event.data).status)).toEqual(["running", "completed"]);
		expect(t.events.filter(event => event.type === "session.rotated")).toHaveLength(0);
		expect(t.db.getConversation(t.conv)?.threadId).toBe(oldPath);
		expect((await t.requests()).map(request => request.summary)).toEqual([true, false]);
		expect(t.calls.filter(call => call.type === "prompt").map(call => call.params.sessionId)).toEqual([sessionId]);
	} finally { await t.stop(); }
}, 180_000);

for (const reason of ["size", "compactions"] as const) test(`agent (e): forced ${reason} rotation opens the latest agent snapshot`, async () => {
	const t = await agentRig({ seed: "small", rotation: reason === "size" ? { forceMaxBytes: 1 } : { forceUpdateCompactions: 1 } });
	try {
		const sessionId = await t.open();
		if (reason === "compactions") for (let index = 0; index < 2; index++) {
			if (index > 0) await appendContinuityHistory(t.h, sessionId);
			const done = t.rpc("compact");
			await t.send("/compact");
			expect((await done).error).toBeUndefined();
		}
		t.files.save(t.id, definition("AGENT_FORCED_V2"));
		const oldPath = t.db.getConversation(t.conv)?.threadId;
		// When the normal gateway sweep evaluates lowered policy thresholds at an idle boundary.
		await t.hub.sweepSessions();
		expect(t.events.filter(event => event.type === "session.rotated").map(event => event.data)).toEqual([
			expect.objectContaining({ reason, from: oldPath }),
		]);
		const done = t.wait("turn.completed");
		await t.send("AGENT_AFTER_FORCED");
		await done;
		expect(t.events.filter(event => event.type === "agent.applied").at(-1)?.data).toMatchObject({ sha: t.sha() });
		expect(system((await t.requests()).at(-1))).toContain("AGENT_FORCED_V2");
	} finally { await t.stop(); }
}, 180_000);

test("agent (f): gateway restart during compaction recovers the same native thread and agent context", async () => {
	const t = await agentRig({ seed: "large" });
	try {
		const sessionId = await t.open();
		const path = t.db.getConversation(t.conv)?.threadId;
		await t.control("/__mode/normal?hold");
		const entered = t.control("/__entered");
		const sent = t.send("AGENT_RESTART_INPUT");
		await entered;
		// When gateway state and its Store connection are reconstructed while native compaction is held.
		await t.restart();
		const recovered = t.calls.filter(call => call.type === "open_session").at(-1);
		expect(recovered?.params).toMatchObject({ sessionPath: path, cwd: t.knowledge,
			context: { zgw_role: "agent", zgw_agent: t.id, zgw_conv: t.conv } });
		expect(data(recovered?.result).sessionId).toBe(sessionId);
		const done = t.wait("turn.completed");
		await t.control("/__release");
		await Promise.all([sent, done]);
		expect(t.db.getConversation(t.conv)?.threadId).toBe(path);
		expect(t.calls.filter(call => call.type === "prompt")).toHaveLength(1);
		expect(system((await t.requests()).at(-1))).toContain(ROLE);
		expect(system((await t.requests()).at(-1))).toContain(MEMORY);
	} finally { await t.control("/__release"); await t.stop(); }
}, 180_000);

test("agent (g): rotation releases the old writer lock and the replacement acquires it", async () => {
	const t = await agentRig({ model: "default" });
	try {
		const sessionId = await t.open();
		const old = t.lock();
		const refused = t.wait("turn.completed");
		await t.send("write a note");
		await refused;
		expect(existsSync(join(t.knowledge, "zgw-note.txt"))).toBe(false);
		const rootWrite = t.h.events.find(event => event.sessionId === sessionId && event.type === "tool_execution_end" && event.toolName === "write");
		expect(rootWrite?.isError).toBe(true);
		expect(text(data(rootWrite?.result).content)).toContain("agent_write_outside_outputs");
		const other = await t.command<{ sessionId: string }>("open_session", {
			sessionPath: join(t.h.sessionDir, "agent-contender.jsonl"), cwd: t.knowledge, kind: "interactive",
			permissionPreset: "full-access", context: { zgw_role: "agent", zgw_agent: t.id, zgw_conv: t.conv },
		});
		const idle = t.h.waitForEvent("contender settled", event => event.sessionId === other.sessionId && event.type === "agent_settled");
		await t.command("prompt", { sessionId: other.sessionId, message: "write a note under notes/" });
		await idle;
		expect(existsSync(join(t.knowledge, "notes", "zgw-note.txt"))).toBe(false);
		expect(t.h.events).toContainEqual(expect.objectContaining({ sessionId: other.sessionId, type: "tool_execution_end", isError: true }));
		await t.command("close_session", { sessionId: other.sessionId });
		expect(t.lock()).toEqual(old);
		// When the owner rotates, its shutdown releases the lock before the next session opens.
		await t.hub.rotateSession(t.conv, "manual");
		expect(existsSync(join(t.knowledge, ".lock"))).toBe(false);
		const done = t.wait("turn.completed");
		await t.send("write a note under notes/");
		await done;
		expect(t.lock().sessionId).not.toBe(old.sessionId);
		expect(readFileSync(join(t.knowledge, "notes", "zgw-note.txt"), "utf8")).toBe("written through the gateway\n");
	} finally { await t.stop(); }
}, 180_000);

test("agent (h): over-cap MEMORY warns in the conversation and still opens without truncation", async () => {
	const t = await agentRig({ model: "default", extra: "memory: { maxBytes: 5 }", memory: "123456" });
	try {
		// When a fresh agent session starts with manually oversized memory.
		const done = t.wait("turn.completed");
		await t.send("AGENT_OVERSIZED_MEMORY");
		await done;
		// Then the warning reaches the conversation, memory is omitted, and the file stays untouched.
		expect(t.events.filter(event => event.type === "notice").map(event => data(event.data).level)).toContain("warning");
		expect(system((await t.requests()).at(-1))).not.toContain("<agent-memory>");
		expect(system((await t.requests()).at(-1))).toContain(ROLE);
		expect(readFileSync(join(t.knowledge, "MEMORY.md"), "utf8")).toBe("123456");
	} finally { await t.stop(); }
}, 180_000);
