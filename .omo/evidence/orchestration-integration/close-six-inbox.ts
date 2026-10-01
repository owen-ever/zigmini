import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";

// One-off authority: ZGW work e7b6891e-af1b-440b-92f4-7edf61b72c17,
// command_seq 1, explicitly closing these items on userseq16368.
export const targets = [
	{ id: "dafdc349-bfbe-40aa-b299-a85a9c7f9a69", title: "폰 연결", revision: 8 },
	{ id: "e2bcf071-b059-4088-a340-ed388854f5b6", title: "화면 잠금", revision: 5 },
	{ id: "fb7a9826-4d10-4a1e-a3e7-708fedad72cf", title: "앱 실기기 검증", revision: 5 },
	{ id: "c451290d-3f51-42ca-b452-3a6357c15861", title: "복구 경로", revision: 5 },
	{ id: "ba626064-1b84-401f-9b02-8ae50aa367bd", title: "계획 축소", revision: 5 },
	{ id: "e5df52b6-0b4d-4477-8f56-670d87c88f2c", title: "두뇌 범위", revision: 5 },
] as const;
export const reason = "user_request:userseq16368";

interface ClosureRow {
	readonly id: string;
	readonly revision: number;
	readonly title: string;
	readonly owner_conv: string;
	readonly scope: string;
	readonly work_id: string | null;
	readonly source_session_path: string | null;
	readonly permission: number;
	readonly status: string;
	readonly reason: string;
	readonly legacy_action_id: string | null;
	readonly source_request_id: string;
}

export function closeSix(db: Database) {
	return db.transaction(() => {
		const authority = db.query<{ conv: string; type: string }, [number]>(
			"SELECT conv, type FROM events WHERE seq = ?",
		).get(16368);
		assert.deepEqual(authority, { conv: "main", type: "message.user" }, "authorization event mismatch");
		const rows = targets.map((target) => {
			const row = db.query<ClosureRow, [string]>(
				`SELECT id, revision, json_extract(payload, '$.title') AS title, owner_conv, scope,
					work_id, source_session_path, permission, status, reason, legacy_action_id, source_request_id
					FROM decisions WHERE id = ?`,
			).get(target.id);
			assert.ok(row, `missing decision ${target.id}`);
			assert.deepEqual(
				{ id: row.id, title: row.title, revision: row.revision },
				target,
				`identity/revision mismatch ${target.id}`,
			);
			assert.equal(row.owner_conv, "main");
			assert.equal(row.scope, "conv:main");
			assert.equal(row.work_id, null);
			assert.equal(row.source_session_path, null);
			assert.equal(row.permission, 0);
			assert.equal(row.status, "needs_review");
			assert.equal(row.reason, "owner_unknown");
			return row;
		});
		const now = new Date().toISOString();
		return rows.map((row) => {
			const update = db.query(`UPDATE decisions SET status = 'closed', reason = ?,
				revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ? AND status = 'needs_review'`)
				.run(reason, now, row.id, row.revision);
			assert.equal(update.changes, 1);
			const event = db.query("INSERT INTO events (conv, type, data, ts) VALUES (?, ?, ?, ?)")
				.run(row.owner_conv, "action.resolved", JSON.stringify({
					actionId: row.legacy_action_id ?? `${row.scope}::${row.source_request_id}`,
					decisionId: row.id, receiptConfirmed: false, by: "cancelled",
					answer: { kind: "cancel", reason, supersededBy: null },
					authority: { userSeq: 16368, workId: "e7b6891e-af1b-440b-92f4-7edf61b72c17", commandSeq: 1 },
					previousRevision: row.revision, previousStatus: row.status, previousReason: row.reason,
				}), now);
			return { id: row.id, beforeRevision: row.revision, revision: row.revision + 1,
				status: "closed", reason, eventSeq: Number(event.lastInsertRowid) };
		});
	}).immediate();
}

if (import.meta.main) {
	assert.ok(existsSync("/.dockerenv"), "production operation must run in the stopped-gateway container");
	assert.equal(process.env.ZGW_STOPPED_GATEWAY_ID, "d8bb8f42b53f");
	const backup = "/data/backups/before-six-user-request-closures-20261002.sqlite";
	assert.ok(!existsSync(backup), "backup already exists; do not replay");
	using db = new Database("/data/gateway.sqlite", { readwrite: true, strict: true });
	db.query("VACUUM INTO ?").run(backup);
	assert.equal(db.query<{ integrity_check: string }, []>("PRAGMA integrity_check").get()?.integrity_check, "ok");
	console.log(JSON.stringify({ backup, closures: closeSix(db) }));
}
