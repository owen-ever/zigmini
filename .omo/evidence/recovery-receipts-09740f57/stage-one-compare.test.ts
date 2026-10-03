import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareStageOne } from "./stage-one-compare.ts";

const header = { type: "session", id: "durable-a", version: 3, cwd: "/fixture" };
const user = { type: "message", id: "entry-user", parentId: null,
	message: { role: "user", clientInputId: "input-a", content: [{ type: "text", text: "retained request" }] } };
const assistant = { type: "message", id: "entry-answer", parentId: "entry-user",
	message: { role: "assistant", content: [{ type: "text", text: "normal response" }],
		api: "fixture", provider: "fixture", model: "unchanged", stopReason: "stop", timestamp: 100004,
		usage: { input: 17, output: 3 } } };
const encode = (entries: readonly unknown[]) => Buffer.from(entries.map(v => JSON.stringify(v)).join("\n") + "\n").toString("base64");
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function fixture() {
	const conversations = [{
		id: "main", path: "/fixture/main.jsonl", userSeq: 8, pendingUsers: [],
		turn: null, works: [{ id: "work-a", path: "/fixture/work.jsonl", cwd: "/fixture" }],
		commands: [{ workId: "work-a", id: "command-a", seq: 1, delivery: "accepted" }],
	}];
	return {
		version: 1, capturedAtMs: 100_000,
		frozen: {
			coverage: { sessions: ["durable-a"], sidecars: ["/fixture/todo.json"] },
			native: { instance: "old-instance", processes: ["native-pid-start", "bridge-pid-start"] },
			packages: { legacy: "full-package-hash" }, startup: { plist: "plist-hash" },
			accounts: [{ name: "login-3", pinned: true }],
			protected: { auth: "auth-hash", settings: "settings-hash", token: "token-hash" },
			controls: { "durable-a": { model: "unchanged", thinking: "xhigh", selection: "explicit" } },
			unfinished: { todo: [{ content: "preserve task", status: "in_progress" }], appSource: "app-source", apk: "apk-hash" },
		},
		ledger: { conversations, sha256: digest(conversations) },
		sessions: [{ durable: "durable-a", path: "/fixture/main.jsonl", attachments: 1,
			history: encode([header, user]), goal: { version: 1, goal: {
				id: "goal-a", threadId: "durable-a", objective: "same goal", status: "active",
				tokensUsed: 40, timeUsedSeconds: 3, createdAt: 1, updatedAt: 99, lastStartedAt: 99,
				consecutiveContinuations: 0, unattendedContinuations: 0,
			} } }],
	};
}
type Fixture = ReturnType<typeof fixture>;
function progressing(before: Fixture): Fixture {
	const after = structuredClone(before);
	after.capturedAtMs += 4000;
	const session = after.sessions[0];
	if (!session) throw new TypeError("fixture session missing");
	session.history = encode([header, user, assistant]);
	session.goal.goal.tokensUsed += 20;
	session.goal.goal.timeUsedSeconds += 4;
	session.goal.goal.updatedAt += 1;
	return after;
}

test("same-session attributed response and usage progress is preserved", () => {
	// Given: one exact accepted input and unfinished Goal.
	const before = fixture();
	// When: an assistant response appends and its accounting progresses.
	const result = compareStageOne(before, progressing(before));
	// Then: the supplementary gate accepts without requiring native idle.
	expect(result).toEqual({ status: "VERIFIED", sessions: 1 });
});

const mutations: readonly [string, (after: Fixture) => void, string][] = [
	["lost accepted command", a => { a.ledger.conversations[0]?.commands.pop(); a.ledger.sha256 = digest(a.ledger.conversations); }, "input_ledger_changed"],
	["duplicated accepted command", a => {
		const command = a.ledger.conversations[0]?.commands[0];
		if (command) a.ledger.conversations[0]?.commands.push(command);
		a.ledger.sha256 = digest(a.ledger.conversations);
	}, "duplicate_command"],
	["rewritten prior history", a => { const s = a.sessions[0]; if (s) s.history = encode([header, { ...user, message: { ...user.message, content: [] } }, assistant]); }, "history_prefix_rewritten"],
	["Goal identity changed", a => { const s = a.sessions[0]; if (s) s.goal.goal.id = "replacement"; }, "goal_semantics"],
	["Goal objective changed", a => { const s = a.sessions[0]; if (s) s.goal.goal.objective = "different"; }, "goal_semantics"],
	["Goal status changed", a => { const s = a.sessions[0]; if (s) s.goal.goal.status = "complete"; }, "goal_status_changed"],
	["protected auth drift", a => { a.frozen.protected.auth = "different"; }, "frozen_changed"],
	["thinking provenance drift", a => { a.frozen.controls["durable-a"].selection = "default"; }, "frozen_changed"],
	["unfinished task loss", a => { a.frozen.unfinished.todo = []; }, "frozen_changed"],
	["native process replacement", a => { a.frozen.native.processes = ["new-pid"]; }, "frozen_changed"],
	["attachment increase", a => { const s = a.sessions[0]; if (s) s.attachments = 2; }, "session_identity_controls_attachments"],
	["unattributed accounting", a => { const s = a.sessions[0]; if (s) s.history = encode([header, user]); }, "goal_accounting_unattributed"],
	["excess usage", a => { const s = a.sessions[0]; if (s) s.goal.goal.tokensUsed += 100; }, "goal_accounting_unattributed"],
	["regressed usage", a => { const s = a.sessions[0]; if (s) s.goal.goal.tokensUsed = 0; }, "goal_accounting_regressed"],
	["native duplicate input", a => { const s = a.sessions[0]; if (s) s.history = encode([header, user, assistant, { ...user, id: "duplicated-user" }]); }, "duplicate_native_input"],
	["new input without reconciliation", a => { const s = a.sessions[0]; if (s) s.history = encode([header, user, assistant, { ...user, id: "new-user", message: { ...user.message, clientInputId: "new-input" } }]); }, "new_input_without_reconciliation"],
	["transient model change", a => { const s = a.sessions[0]; if (s) s.history = encode([header, user, assistant, { type: "model_change", id: "control", provider: "other", modelId: "other" }]); }, "history_control_changed"],
	["unverified ledger hash", a => { a.ledger.sha256 = "wrong"; }, "ledger_digest_changed"],
	["unsupported Goal continuation", a => { const s = a.sessions[0]; if (s) s.goal.goal.consecutiveContinuations++; }, "goal_semantics"],
];
for (const [name, change, code] of mutations) {
	test(`HOLD on ${name}`, () => {
		// Given: the same complete evidence pair as the positive case.
		const before = fixture(), after = progressing(before);
		// When: one named preservation invariant is violated.
		change(after);
		// Then: exact refusal, never a partial pass.
		expect(() => compareStageOne(before, after)).toThrow(code);
	});
}
test("missing Goal evidence cannot count as unchanged", () => {
	const before = fixture();
	const after = { ...progressing(before), sessions: [{ ...before.sessions[0], goal: undefined }] };
	expect(() => compareStageOne(before, after)).toThrow("goal_evidence_missing");
});

test("a Goal belonging to another session cannot pass even when unchanged", () => {
	const before = fixture();
	const session = before.sessions[0];
	if (session) session.goal.goal.threadId = "other-session";
	expect(() => compareStageOne(before, structuredClone(before))).toThrow("goal_session_binding");
});

test("invalid accounting cannot pass merely because both copies agree", () => {
	const before = fixture();
	const session = before.sessions[0];
	if (session) session.goal.goal.tokensUsed = -1;
	expect(() => compareStageOne(before, structuredClone(before))).toThrow("invalid_tokensUsed");
});

const stateSuffixCases: readonly [string, readonly unknown[], readonly unknown[], string][] = [
	["reasoning restored after transient configuration change",
		[{ type: "configuration_update", id: "config0", parentId: null, reasoning: { effort: "xhigh" } }],
		[{ type: "configuration_update", id: "config1", parentId: "entry-user", reasoning: { effort: "low" } },
			{ type: "configuration_update", id: "config2", parentId: "config1", reasoning: { effort: "xhigh" } }],
		"history_control_changed"],
	["todo deletion restored through native custom state",
		[{ type: "custom", id: "todo0", parentId: null, customType: "senpi.todo-state",
			data: { schema: "v2", phases: [{ name: "phase", tasks: [{ content: "preserve task", status: "in_progress" }] }] } }],
		[{ type: "custom", id: "todo1", parentId: "entry-user", customType: "senpi.todo-state", data: { schema: "v2", phases: [] } },
			{ type: "custom", id: "todo2", parentId: "todo1", customType: "senpi.todo-state",
				data: { schema: "v2", phases: [{ name: "phase", tasks: [{ content: "preserve task", status: "in_progress" }] }] } }],
		"unsupported_todo_transition"],
	["todo deletion through native tool-result fallback", [],
		[{ type: "message", id: "todo-result", parentId: "entry-user",
			message: { role: "toolResult", toolCallId: "call-todo", toolName: "todo", content: [], details: { schema: "v2", phases: [] }, isError: false, timestamp: 100004 } }],
		"unsupported_todo_transition"],
	["todowrite fallback state", [],
		[{ type: "message", id: "todowrite-result", parentId: "entry-user",
			message: { role: "toolResult", toolCallId: "call-write", toolName: "todowrite", content: [], details: { todos: [] }, isError: false, timestamp: 100004 } }],
		"unsupported_todo_transition"],
	["message missing body", [], [{ type: "message", id: "missing-message", parentId: "entry-user" }], "invalid_history_message"],
	["unknown entry variant", [], [{ type: "unreviewed_control", id: "unknown", parentId: "entry-user", value: "mutation" }], "unsupported_history_entry"],
	["assistant missing content", [], [{ type: "message", id: "missing-content", parentId: "entry-user", message: { role: "assistant", usage: { input: 1, output: 1 } } }], "invalid_assistant_content"],
	["assistant with unknown content variant", [], [{ ...assistant, id: "unknown-content",
		message: { ...assistant.message, content: [{ type: "unreviewed_action", value: "mutation" }] } }], "unsupported_assistant_content"],
	["unsupported tool call", [], [{ ...assistant, id: "todo-call",
		message: { ...assistant.message, content: [{ type: "toolCall", id: "call", name: "todo", arguments: { op: "rm" } }] } }], "unsupported_assistant_content"],
];
for (const [name, prefix, suffix, code] of stateSuffixCases) {
	test(`suffix gate rejects ${name} despite equal endpoint state`, () => {
		// Given: unchanged complete endpoints, including original native state entries.
		const before = fixture();
		const original = before.sessions[0];
		if (!original) throw new TypeError("fixture missing");
		original.history = encode([header, ...prefix, user]);
		const after = structuredClone(before);
		const current = after.sessions[0];
		if (!current) throw new TypeError("fixture missing");
		// When: unsupported transitions or malformed variants append to the same file.
		current.history = encode([header, ...prefix, user, ...suffix]);
		// Then: endpoint equality cannot hide an unsafe suffix.
		expect(() => compareStageOne(before, after)).toThrow(code);
	});
}

test("real CLI emits VERIFIED and exits0, then HOLD and exits2 for rewritten history", async () => {
	const root = mkdtempSync(join(tmpdir(), "stage-one-compare-"));
	const before = fixture(), after = progressing(before);
	const beforePath = join(root, "before.json"), afterPath = join(root, "after.json");
	const cli = join(import.meta.dir, "stage-one-compare.ts");
	try {
		writeFileSync(beforePath, JSON.stringify(before));
		writeFileSync(afterPath, JSON.stringify(after));
		const pass = Bun.spawn([process.execPath, cli, beforePath, afterPath], { stdout: "pipe", stderr: "pipe" });
		const [stdout, stderr, exit] = await Promise.all([new Response(pass.stdout).text(), new Response(pass.stderr).text(), pass.exited]);
		expect({ exit, stderr, result: JSON.parse(stdout) }).toEqual({ exit: 0, stderr: "", result: { status: "VERIFIED", sessions: 1 } });
		const session = after.sessions[0];
		if (session) session.history = encode([header, assistant]);
		writeFileSync(afterPath, JSON.stringify(after));
		const hold = Bun.spawn([process.execPath, cli, beforePath, afterPath], { stdout: "pipe", stderr: "pipe" });
		const [out, error, code] = await Promise.all([new Response(hold.stdout).text(), new Response(hold.stderr).text(), hold.exited]);
		expect({ code, out, error: JSON.parse(error) }).toEqual({ code: 2, out: "", error: { status: "HOLD", code: "history_prefix_rewritten" } });
		console.log("STAGE_ONE_CLI_RECEIPT", JSON.stringify({ pass: { exit, stdout }, hold: { exit: code, stderr: error } }));
	} finally {
		rmSync(root, { recursive: true, force: true });
		console.log("STAGE_ONE_FIXTURE_REMOVED", root);
	}
}, 15_000);
