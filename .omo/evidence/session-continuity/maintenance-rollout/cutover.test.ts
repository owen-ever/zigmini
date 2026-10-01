import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	assertDrainProtocol, assertExternalOperator, assertIdle, assertOwnership, assertPreserved, assertResolvedTools,
	composeIdentity, futurePlist, gatewayGoalCommand, Hold, latestTodo, main, parentRow,
	resumeOnce, reviewDigest, TARGET, waitGatewayQuiescent,
} from "./cutover.ts";
import { bounded, record } from "../../../../src/maintenance.ts";

test("requires the effective operator to preserve descendants after its own exit", () => {
	// Given: the loaded service, not just an on-disk plist or an environment variable.
	const args = ["/opt/homebrew/bin/bun", "/owned/cutover.ts", "execute", "review", "fresh-run"];
	const operator = `gui/501/com.zigmini.continuity-cutover = {
	type = LaunchAgent
	state = running
	arguments = {
${args.map(arg => `\t\t${arg}`).join("\n")}
	}
	pid = 23456
	properties = abandon process group | inferred program
}`;
	// When / Then
	expect(() => assertExternalOperator(operator, 23456, args)).not.toThrow();
	for (const changed of [
		operator.replace("abandon process group | ", ""),
		operator.replace("inferred program", "inferred program | keepalive"),
		operator.replace("pid = 23456", "pid = 34567"),
		operator.replace("fresh-run", "old-run"),
		operator.replace("gui/501/", "user/501/"),
	]) expect(() => assertExternalOperator(changed, 23456, args)).toThrow(Hold);
});

function idle() {
	return {
		isStreaming: false, isCompacting: false, isBashRunning: false,
		pendingMessageCount: 0, retryAttempt: 0, pendingQuestions: [],
		steering: [], followUp: [], ordered: [],
	};
}
test("legacy bootstrap requires the advertised native drain contract", () => {
	const protocol = { mode: "multi", engineVersion: "2026.9.27", capabilities: ["generation_handoff"] };
	expect(() => assertDrainProtocol(protocol)).not.toThrow();
	for (const change of [
		{ capabilities: [] }, { capabilities: undefined }, { engineVersion: "unknown" }, { mode: "single" },
	]) expect(() => assertDrainProtocol({ ...protocol, ...change })).toThrow(Hold);
});
test("plan approval tolerates only transient history and Goal accounting changes", () => {
	const plan = {
		source: "reviewed-source",
		protectedState: {
			historySha256: "before-turn-end", goalSha256: "before-accounting",
			todoSha256: "reviewed-todo", goalObjectiveSha256: "reviewed-objective",
		},
	};
	const finishedTurn = {
		...plan,
		protectedState: { ...plan.protectedState, historySha256: "after-turn-end", goalSha256: "after-accounting" },
	};
	expect(reviewDigest(finishedTurn)).toBe(reviewDigest(plan));
	expect(reviewDigest({ ...finishedTurn, source: "unreviewed-source" })).not.toBe(reviewDigest(plan));
	expect(reviewDigest({
		...finishedTurn, protectedState: { ...finishedTurn.protectedState, goalObjectiveSha256: "new-objective" },
	})).not.toBe(reviewDigest(plan));
	expect(reviewDigest({
		...finishedTurn, protectedState: { ...finishedTurn.protectedState, todoSha256: "new-work" },
	})).not.toBe(reviewDigest(plan));
});
test.each([
	{ isStreaming: true }, { isCompacting: true }, { isBashRunning: true },
	{ pendingMessageCount: 1 }, { retryAttempt: 1 }, { pendingQuestions: [{}] },
	{ steering: ["input"] }, { followUp: ["input"] }, { ordered: [{}] },
	{ retryAttempt: undefined },
])("holds when native work or incomplete state exists: %j", change => {
	// Given
	const state = { ...idle(), ...change };
	// When / Then
	expect(() => assertIdle(state)).toThrow(Hold);
});
test("accepts complete idle state without treating it as wake proof", () => {
	// Given
	const state = idle();
	// When / Then
	expect(() => assertIdle(state)).not.toThrow();
	expect(() => assertOwnership(state, TARGET.session, TARGET.uuid)).toThrow(Hold);
});
test.each([
	undefined, null, {},
	{ status: "ready", reason: null },
	{ status: "unknown", reason: "native_wake_ownership" },
	{ status: "unknown", reason: "task_registry_uninitialized" },
	{ status: "unknown", reason: "native_compaction" },
])("holds when full wake ownership is missing or positive: %j", change => {
	// Given
	const reply = record(change) ? { version: 1, sessionId: TARGET.uuid, sessionPath: TARGET.session, ...change } : change;
	// When / Then
	expect(() => assertOwnership(reply, TARGET.session, TARGET.uuid)).toThrow(Hold);
});
test("accepts only the exact unfinished-Goal bootstrap refusal", () => {
	// Given
	const reply = { version: 1, sessionId: TARGET.uuid, sessionPath: TARGET.session, status: "unknown", reason: "unfinished_goal" };
	// When / Then
	expect(() => assertOwnership(reply, TARGET.session, TARGET.uuid)).not.toThrow();
	expect(() => assertOwnership(reply, "/different", TARGET.uuid)).toThrow(Hold);
});
function registry(attachments = 1) {
	return { sessions: [{
		sessionId: "rpc-77", durableSessionId: TARGET.uuid, sessionPath: TARGET.session,
		kind: "interactive", status: "open", attachments, context: { zgw_conv: "main" },
	}] };
}
test("uses durable UUID rather than a process-local routing handle", () => {
	// Given
	const rows = registry();
	// When
	const parent = parentRow(rows, 1, false);
	// Then
	expect(parent.sessionId).toBe("rpc-77");
});
test("rejects the former parent even when a paused Goal and restored todo still exist", () => {
	// Given: durable task information is not authority to reopen another parent.
	const rows = { sessions: registry().sessions.map(row => ({
		...row, durableSessionId: "01a0f25b-cbd7-7f75-b3ba-f236d81bf905",
		sessionPath: "/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20260930T115358Z.jsonl",
	})) };
	// When / Then
	expect(() => parentRow(rows, 1, false)).toThrow(Hold);
});
test("rejects another parent or worker even when target is idle", () => {
	// Given
	const rows = registry();
	rows.sessions.push({ ...rows.sessions[0], sessionId: "worker", kind: "worker",
		durableSessionId: TARGET.uuid, sessionPath: TARGET.session, status: "open", attachments: 0, context: { zgw_conv: "main" } });
	// When / Then
	expect(() => parentRow(rows, 1, false)).toThrow(Hold);
});
test("requires attachment removal after stopping the old gateway", () => {
	// Given
	const rows = registry(1);
	// When / Then
	expect(() => parentRow(rows, 0, false)).toThrow(Hold);
});
function docker() {
	return [{
		Id: "owned-container", Image: "sha256:owned-image", State: { Running: true },
		Config: { Labels: {
			"com.docker.compose.project": "actual-project",
			"com.docker.compose.service": "gateway", "com.docker.compose.oneoff": "False",
		} },
		Mounts: [{ Source: join(TARGET.zgw, "gateway-data"), Destination: "/data", RW: true }],
	}];
}
test("takes project ownership from labels rather than worktree name", () => {
	// Given
	const inspected = docker();
	// When
	const identity = composeIdentity(inspected);
	// Then
	expect(identity.project).toBe("actual-project");
});
test("rejects a second Compose project sharing the database", () => {
	// Given
	const inspected = [...docker(), ...docker()];
	// When / Then
	expect(() => composeIdentity(inspected)).toThrow(Hold);
});
test("rejects a container with an unproved database mount", () => {
	// Given
	const inspected = docker().map(row => ({ ...row, Mounts: [] }));
	// When / Then
	expect(() => composeIdentity(inspected)).toThrow(Hold);
});
const todo = { schema: "v2", phases: [{ name: "Continuity", tasks: [{ content: "Finish guarded continuity cutover", status: "in_progress" }] }] };
function preserved() {
	return {
		handle: "rpc-old",
		state: { model: { provider: "test", id: "model" }, thinkingLevel: "high", autoCompactionEnabled: true, sessionFile: TARGET.session },
		entries: [{ type: "custom", customType: "senpi.todo-state", data: todo }],
		todo, goal: { version: 1, goal: { id: TARGET.goal, status: "paused", threadId: TARGET.uuid } },
		sessionBytes: Buffer.from('{"type":"session","id":"durable"}\n'),
		goalBytes: Buffer.from("owned-goal-bytes"),
	};
}
test("allows new routing handle but preserves the complete history prefix", () => {
	// Given
	const before = preserved();
	const after = { ...before, handle: "rpc-new", entries: [...before.entries, { type: "session_info", customType: "", data: todo }],
		sessionBytes: Buffer.concat([before.sessionBytes, Buffer.from('{"type":"session_info"}\n')]) };
	// When / Then
	expect(() => assertPreserved(before, after)).not.toThrow();
});
test("holds changed Goal bytes even when parsed Goal data is identical", () => {
	// Given
	const snapshot = preserved();
	const before = { ...snapshot, goalBytes: Buffer.from(JSON.stringify(snapshot.goal)) };
	const after = { ...snapshot, goalBytes: Buffer.from(JSON.stringify(snapshot.goal, null, 2)) };
	// When / Then
	expect(() => assertPreserved(before, after)).toThrow("goal_bytes_changed");
});
test.each(["goal", "todo", "history", "bytes", "model", "thinking", "compaction"])("rejects protected %s mutation", field => {
	// Given
	const before = preserved();
	const after = {
		...before,
		...(field === "goal" ? { goal: { ...before.goal, goal: { ...before.goal.goal, id: "replacement" } } } : {}),
		...(field === "todo" ? { todo: { ...todo, phases: [] } } : {}),
		...(field === "history" ? { entries: [] } : {}),
		...(field === "bytes" ? { sessionBytes: Buffer.from("fabricated") } : {}),
		state: { ...before.state,
			...(field === "model" ? { model: { provider: "test", id: "changed" } } : {}),
			...(field === "thinking" ? { thinkingLevel: "low" } : {}),
			...(field === "compaction" ? { autoCompactionEnabled: false } : {}),
		},
	};
	// When / Then
	expect(() => assertPreserved(before, after)).toThrow(Hold);
});
test("does not let malformed latest todo erase the preserved todo", () => {
	// Given
	const entries = [...preserved().entries, { type: "custom", customType: "senpi.todo-state", data: {} }];
	// When / Then
	expect(() => latestTodo(entries)).toThrow(Hold);
});
test("preserves durable todo when native appends a derived tool display result", () => {
	// Given: installed native writes v2 custom state before an unversioned display result.
	const entries = [...preserved().entries, { message: {
		role: "toolResult", toolName: "todo",
		details: { op: "init", phases: todo.phases, storage: "session" },
	} }];
	// When / Then
	expect(latestTodo(entries)).toEqual(todo);
});
test("holds an unresolved tool call even when native streaming stopped", () => {
	// Given
	const entries = [{ message: { role: "assistant", content: [{ type: "toolCall", name: "bash", id: "owned-call" }] } }];
	// When / Then
	expect(() => assertResolvedTools(entries)).toThrow(Hold);
});
test("repoints the checker only to guarded nightly with exact project and schedule", () => {
	// Given
	const old = {
		Label: "com.zigmini.omo-check", AbandonProcessGroup: true,
		WorkingDirectory: TARGET.root, StartCalendarInterval: { Hour: 4, Minute: 0 },
		ProgramArguments: ["/opt/homebrew/bin/bun", `${TARGET.root}/host/omo-check/check.ts`, "latest"],
		EnvironmentVariables: { PATH: "/original/path", ZGW_HOME: TARGET.zgw },
	};
	// When
	const next = futurePlist(old, true, "actual-project");
	// Then
	expect(next.ProgramArguments).toEqual(["/opt/homebrew/bin/bun", `${TARGET.repo}/host/omo-check/check.ts`, "latest", "--nightly"]);
	expect(next.StartCalendarInterval).toEqual({ Hour: 4, Minute: 0 });
	expect(next.EnvironmentVariables).toEqual({
		PATH: `${TARGET.home}/.hermes/node/bin:/original/path`,
		ZGW_HOME: TARGET.zgw, COMPOSE_PROJECT_NAME: "actual-project", OMO_RUNTIME: "node",
	});
	expect(old.WorkingDirectory).toBe(TARGET.root);
});
test("execute cannot start from a tool-owned process", async () => {
	// Given: no actual runtime command is reached by this boundary.
	// When / Then
	await expect(main(["execute", "a".repeat(64), "isolated-boundary"])).rejects.toMatchObject({ code: "external_launchd_operator_required" });
});
test("unknown modes never silently fall through into execution", async () => {
	// Given / When / Then
	await expect(main(["--force"])).rejects.toMatchObject({ code: "usage" });
});

async function wireFixture(dropResume: boolean) {
	const directory = mkdtempSync(join(tmpdir(), "zgw-cutover-boundary-"));
	const messages: unknown[] = [];
	const server = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch(request, server) {
			return server.upgrade(request) ? undefined : new Response("", { status: 400 });
		},
		websocket: {
			message(ws, message) {
				const value: unknown = JSON.parse(String(message));
				if (!record(value)) { ws.close(); return; }
				messages.push(value);
				if (value.type === "hello") {
					ws.send(JSON.stringify({ type: "state.snapshot", data: { omo: "ready" } }));
				} else if (value.type === "input.text") {
					if (dropResume) { ws.close(); return; }
					ws.send(JSON.stringify({ type: "message.user", conv: "main", data: value.data }));
				}
			},
		},
	});
	const cleanup = async () => {
		await server.stop(true);
		rmSync(directory, { recursive: true, force: true });
	};
	const dispatch = () => gatewayGoalCommand(`http://127.0.0.1:${server.port}`, "resume");
	return { directory, messages, dispatch, cleanup };
}
test("waits for gateway settlement after native idle instead of rejecting busy", async () => {
	// Given: native can become idle before its agent_settled event reaches Hub.
	const firstHealth = Promise.withResolvers<void>();
	const busySamples: boolean[] = [];
	let busy = true;
	const server = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch(request, server) {
			if (new URL(request.url).pathname === "/api/health") {
				busySamples.push(busy);
				const response = Response.json({ ok: true, omo: "ready", busy });
				firstHealth.resolve();
				return response;
			}
			return server.upgrade(request) ? undefined : new Response("", { status: 400 });
		},
		websocket: {
			open(ws) { ws.subscribe("settlement"); },
			message(ws) { ws.send(JSON.stringify({ type: "state.snapshot", data: { omo: "ready" } })); },
		},
	});
	try {
		const waiting = waitGatewayQuiescent(`http://127.0.0.1:${server.port}`);
		await bounded(Promise.race([firstHealth.promise, waiting]), AbortSignal.timeout(5_000));
		// When: the real gateway event arrives, with no sleep or polling.
		busy = false;
		server.publish("settlement", JSON.stringify({ type: "turn.completed", conv: "main", data: { status: "completed" } }));
		await waiting;
		// Then: the initially busy gateway is rechecked before proceeding.
		expect(busySamples).toEqual([true, false]);
	} finally { await server.stop(true); }
});
test("public resume is sent once and a repeated call cannot replay it", async () => {
	// Given
	const fixture = await wireFixture(false);
	try {
		// When
		await resumeOnce(fixture.dispatch, fixture.directory, "rpc-owned");
		await expect(resumeOnce(fixture.dispatch, fixture.directory, "rpc-owned")).rejects.toThrow();
		// Then
		expect(fixture.messages.filter(x => record(x) && x.type === "input.text")).toEqual([
			{ type: "input.text", conv: "main", data: { text: "/goal resume" } },
		]);
		expect(JSON.parse(readFileSync(join(fixture.directory, "resume-attempt.json"), "utf8"))).toMatchObject({ uuid: TARGET.uuid, goal: TARGET.goal });
	} finally { await fixture.cleanup(); }
});
test("lost resume response retains uncertainty and prevents another dispatch", async () => {
	// Given
	const fixture = await wireFixture(true);
	try {
		// When
		await expect(resumeOnce(fixture.dispatch, fixture.directory, "rpc-owned")).rejects.toThrow();
		await expect(resumeOnce(fixture.dispatch, fixture.directory, "rpc-owned")).rejects.toThrow();
		// Then
		expect(fixture.messages.filter(x => record(x) && x.type === "input.text")).toHaveLength(1);
		expect(JSON.parse(readFileSync(join(fixture.directory, "resume-attempt.json"), "utf8"))).toMatchObject({ handle: "rpc-owned" });
	} finally { await fixture.cleanup(); }
});
