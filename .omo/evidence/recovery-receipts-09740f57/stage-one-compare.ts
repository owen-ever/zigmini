import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { record } from "../../../src/maintenance.ts";
import { recoveryOwnership, RecoveryOwnershipHold } from "./ownership.ts";

/** Supplementary gate, not a collector or proof of manifest completeness. */
export class StageOneHold extends Error {
	constructor(readonly code: string) { super(code); }
}
function requireFact(value: unknown, code: string): asserts value {
	if (!value) throw new StageOneHold(code);
}
function object(value: unknown, name: string): Record<string, unknown> {
	requireFact(record(value), `invalid_${name}`);
	return value;
}
function array(value: unknown, name: string): unknown[] {
	requireFact(Array.isArray(value), `invalid_${name}`);
	return value;
}
function text(value: unknown, name: string): string {
	requireFact(typeof value === "string" && value.length > 0, `invalid_${name}`);
	return value;
}
function integer(value: unknown, name: string): number {
	requireFact(typeof value === "number" && Number.isSafeInteger(value) && value >= 0, `invalid_${name}`);
	return value;
}
function unique(values: readonly unknown[], name: string): void {
	requireFact(new Set(values).size === values.length, `duplicate_${name}`);
}
function same(before: unknown, after: unknown, name: string): void {
	requireFact(isDeepStrictEqual(before, after), `${name}_changed`);
}
function ledger(value: unknown): Record<string, unknown> {
	const raw = object(value, "ledger");
	const conversations = array(raw.conversations, "conversations").map(v => object(v, "conversation"));
	requireFact(conversations.length > 0, "empty_ledger_coverage");
	unique(conversations.map(v => text(v.id, "conversation_id")), "conversation");
	const workIds: string[] = [];
	const commandIds: string[] = [];
	for (const conv of conversations) {
		requireFact(conv.path === null || typeof conv.path === "string", "invalid_conversation_path");
		integer(conv.userSeq, "user_seq");
		const pending = array(conv.pendingUsers, "pending_users").map(v => integer(v, "pending_seq"));
		unique(pending, "pending_input");
		if (conv.turn !== null) integer(conv.turn, "turn");
		const works = array(conv.works, "works").map(v => object(v, "work"));
		for (const work of works) {
			workIds.push(text(work.id, "work_id"));
			text(work.path, "work_path");
			text(work.cwd, "work_cwd");
		}
		const sequences: string[] = [];
		for (const value of array(conv.commands, "commands")) {
			const command = object(value, "command");
			const workId = text(command.workId, "command_work");
			requireFact(works.some(w => w.id === workId), "command_owner_missing");
			commandIds.push(text(command.id, "command_id"));
			sequences.push(`${workId}:${integer(command.seq, "command_seq")}`);
			requireFact(["pending", "sending", "accepted", "rejected", "unknown", "superseded"].includes(
				text(command.delivery, "delivery")), "invalid_delivery");
		}
		unique(sequences, "command_seq");
	}
	unique(workIds, "work");
	unique(commandIds, "command");
	same(raw.sha256, createHash("sha256").update(JSON.stringify(raw.conversations)).digest("hex"), "ledger_digest");
	return raw;
}
type History = { readonly bytes: Buffer; readonly entries: readonly Record<string, unknown>[] };
function history(value: unknown, durable: string): History {
	const encoded = text(value, "history");
	const bytes = Buffer.from(encoded, "base64");
	same(bytes.toString("base64"), encoded, "history_encoding");
	requireFact(bytes.at(-1) === 10, "partial_history_record");
	const entries = bytes.toString("utf8").trimEnd().split("\n")
		.map(line => object(JSON.parse(line), "history_entry"));
	const header = entries[0];
	requireFact(header?.type === "session" && header.id === durable, "history_identity");
	unique(entries.map(v => text(v.id, "entry_id")), "entry");
	const inputIds: string[] = [];
	for (const entry of entries.slice(1)) {
		if (entry.type !== "message" || !record(entry.message) || entry.message.role !== "user") continue;
		const id = entry.message.clientInputId;
		if (id !== undefined) inputIds.push(text(id, "client_input_id"));
	}
	unique(inputIds, "native_input");
	return { bytes, entries };
}
type SessionEvidence = {
	readonly raw: Record<string, unknown>;
	readonly durable: string;
	readonly history: History;
};
function sessions(value: unknown): SessionEvidence[] {
	const result = array(value, "sessions").map(value => {
		const raw = object(value, "session");
		const durable = text(raw.durable, "durable");
		text(raw.path, "session_path");
		integer(raw.attachments, "attachments");
		requireFact(raw.goal === null || record(raw.goal), "goal_evidence_missing");
		if (record(raw.goal)) {
			const goal = object(raw.goal.goal, "goal");
			same(text(goal.threadId, "goal_thread"), durable, "goal_session_binding");
			for (const field of ["tokensUsed", "timeUsedSeconds", "createdAt", "updatedAt"]) integer(goal[field], field);
		}
		return { raw, durable, history: history(raw.history, durable) };
	});
	requireFact(result.length > 0, "empty_session_coverage");
	unique(result.map(v => v.durable), "durable");
	unique(result.map(v => v.raw.path), "session_path");
	return result;
}
function goalProgress(original: SessionEvidence, current: SessionEvidence, elapsed: number): void {
	const before = original.raw.goal, after = current.raw.goal;
	const suffix = current.history.entries.slice(original.history.entries.length);
	if (before === null || after === null) { same(before, after, "goal_presence"); return; }
	const a = object(before, "goal_file"), b = object(after, "goal_file");
	requireFact(a.version === 1 && b.version === 1, "goal_version");
	const old = object(a.goal, "goal"), next = object(b.goal, "goal");
	text(old.id, "goal_id"); text(old.threadId, "goal_thread"); text(old.objective, "goal_objective");
	requireFact(["active", "paused", "blocked", "complete"].includes(text(old.status, "goal_status")), "goal_status");
	if (isDeepStrictEqual(a, b)) return;
	requireFact(old.status === "active" && next.status === "active", "goal_status_changed");
	const allowed = new Set(["tokensUsed", "timeUsedSeconds", "updatedAt"]);
	same(Object.fromEntries(Object.entries(a).filter(([k]) => k !== "goal")),
		Object.fromEntries(Object.entries(b).filter(([k]) => k !== "goal")), "goal_file_fields");
	same(Object.fromEntries(Object.entries(old).filter(([k]) => !allowed.has(k))),
		Object.fromEntries(Object.entries(next).filter(([k]) => !allowed.has(k))), "goal_semantics");
	const tokens = integer(next.tokensUsed, "tokens") - integer(old.tokensUsed, "tokens");
	const seconds = integer(next.timeUsedSeconds, "elapsed") - integer(old.timeUsedSeconds, "elapsed");
	requireFact(tokens >= 0 && seconds >= 0 &&
		integer(next.updatedAt, "goal_updated") >= integer(old.updatedAt, "goal_updated"), "goal_accounting_regressed");
	let evidencedTokens = 0;
	let responses = 0;
	for (const entry of suffix) {
		if (entry.type !== "message" || !record(entry.message) || entry.message.role !== "assistant") continue;
		const usage = object(entry.message.usage, "assistant_usage");
		evidencedTokens += integer(usage.input, "input_tokens") + integer(usage.output, "output_tokens");
		responses++;
	}
	requireFact(responses > 0 && tokens <= evidencedTokens && seconds <= Math.ceil(elapsed / 1000) + 1,
		"goal_accounting_unattributed");
}

/** Only ordinary assistant text/thinking is within this amendment's attribution. */
function ordinaryOutput(entry: Record<string, unknown>): void {
	switch (entry.type) {
		case "configuration_update":
		case "model_change":
		case "thinking_level_change": throw new StageOneHold("history_control_changed");
		case "custom":
			if (entry.customType === "senpi.todo-state") throw new StageOneHold("unsupported_todo_transition");
			throw new StageOneHold("unsupported_history_entry");
		case "message": break;
		default: throw new StageOneHold("unsupported_history_entry");
	}
	const message = object(entry.message, "history_message");
	switch (message.role) {
		case "user": throw new StageOneHold("new_input_without_reconciliation");
		case "toolResult":
			if (message.toolName === "todo" || message.toolName === "todowrite") throw new StageOneHold("unsupported_todo_transition");
			throw new StageOneHold("unsupported_tool_result");
		case "assistant": break;
		default: throw new StageOneHold("unsupported_message_role");
	}
	const content = array(message.content, "assistant_content");
	requireFact(content.length > 0, "invalid_assistant_content");
	for (const value of content) {
		const part = object(value, "assistant_content");
		switch (part.type) {
			case "text": requireFact(typeof part.text === "string", "invalid_assistant_text"); break;
			case "thinking": requireFact(typeof part.thinking === "string", "invalid_assistant_thinking"); break;
			default: throw new StageOneHold("unsupported_assistant_content");
		}
	}
	text(message.api, "assistant_api"); text(message.provider, "assistant_provider"); text(message.model, "assistant_model");
	integer(message.timestamp, "assistant_timestamp");
	requireFact(["stop", "length", "toolUse", "error", "aborted"].includes(text(message.stopReason, "assistant_stop")), "invalid_assistant_stop");
	const usage = object(message.usage, "assistant_usage");
	integer(usage.input, "input_tokens"); integer(usage.output, "output_tokens");
}

export function compareStageOne(before: unknown, after: unknown, ownershipProof?: unknown): {
	readonly status: "VERIFIED"; readonly sessions: number;
	readonly referenceAcceptance?: "same-requester-recovery";
} {
	const a = object(before, "before"), b = object(after, "after");
	requireFact(a.version === 1 && b.version === 1, "evidence_version");
	const elapsed = integer(b.capturedAtMs, "captured_at") - integer(a.capturedAtMs, "captured_at");
	requireFact(elapsed >= 0, "capture_order");
	for (const snap of [a, b]) {
		const frozen = object(snap.frozen, "frozen");
		for (const key of ["coverage", "native", "packages", "startup", "accounts", "protected", "controls", "unfinished"]) {
			requireFact(Object.hasOwn(frozen, key) && frozen[key] !== null, `missing_frozen_${key}`);
		}
		ledger(snap.ledger);
	}
	same(a.frozen, b.frozen, "frozen");
	same(a.ledger, b.ledger, "input_ledger");
	const known = new Set(["version", "capturedAtMs", "frozen", "ledger", "sessions"]);
	same(Object.fromEntries(Object.entries(a).filter(([k]) => !known.has(k))),
		Object.fromEntries(Object.entries(b).filter(([k]) => !known.has(k))), "extra_evidence");
	const old = sessions(a.sessions), next = sessions(b.sessions);
	same(old.map(s => s.durable).sort(), next.map(s => s.durable).sort(), "session_set");
	const transitions = ownershipProof === undefined ? [] : recoveryOwnership(ownershipProof);
	if (ownershipProof !== undefined) {
		const proof = object(ownershipProof, "ownership_proof"), backup = object(proof.backup, "ownership_backup");
		same(proof.beforeIdentity, object(a.frozen, "frozen").native, "ownership_before_native");
		same(proof.afterIdentity, object(b.frozen, "frozen").native, "ownership_after_native");
		const last = object(array(proof.receipts, "ownership_receipts").at(-1), "ownership_last_receipt");
		requireFact(integer(object(proof.oldGateway, "old_gateway").readyAt, "old_ready_at") <= integer(a.capturedAtMs, "captured_at") &&
			integer(backup.stoppedAt, "stopped_at") >= integer(a.capturedAtMs, "captured_at") &&
			integer(last.at, "receipt_at") <= integer(b.capturedAtMs, "captured_at"), "ownership_outside_capture");
	}
	for (const transition of transitions) {
		const original = old.find(s => s.durable === transition.durable), current = next.find(s => s.durable === transition.durable);
		requireFact(original && current, "ownership_snapshot_session_missing");
		for (const session of [original, current]) {
			same(session.raw.path, transition.path, "ownership_snapshot_path");
			same(session.raw.routingId, transition.routingId, "ownership_snapshot_routing");
		}
		requireFact(original.raw.attachments === 1 && current.raw.attachments === 2, "ownership_snapshot_attachment_mismatch");
	}
	for (const original of old) {
		const current = next.find(s => s.durable === original.durable);
		requireFact(current, "session_missing");
		const ownedRecovery = transitions.some(t => t.durable === original.durable);
		const sameFields = ([key]: [string, unknown]) => key !== "history" && key !== "goal" && !(ownedRecovery && key === "attachments");
		same(Object.fromEntries(Object.entries(original.raw).filter(sameFields)),
			Object.fromEntries(Object.entries(current.raw).filter(sameFields)), "session_identity_controls_attachments");
		requireFact(current.history.bytes.length >= original.history.bytes.length &&
			current.history.bytes.subarray(0, original.history.bytes.length).equals(original.history.bytes), "history_prefix_rewritten");
		const suffix = current.history.entries.slice(original.history.entries.length);
		for (const entry of suffix) ordinaryOutput(entry);
		goalProgress(original, current, elapsed);
	}
	return { status: "VERIFIED", sessions: old.length,
		...(ownershipProof === undefined ? {} : { referenceAcceptance: "same-requester-recovery" }) };
}

if (import.meta.main) {
	try {
		const [before, after, ownership] = process.argv.slice(2);
		requireFact(before && after, "usage_before_after_required");
		console.log(JSON.stringify(compareStageOne(
			JSON.parse(readFileSync(before, "utf8")), JSON.parse(readFileSync(after, "utf8")),
			ownership === undefined ? undefined : JSON.parse(readFileSync(ownership, "utf8")),
		)));
	} catch (error) {
		console.error(JSON.stringify({ status: "HOLD", code: error instanceof StageOneHold || error instanceof RecoveryOwnershipHold ? error.code : "invalid_evidence" }));
		process.exitCode = 2;
	}
}
