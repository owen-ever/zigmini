import { say, type Text } from "../../server-text.ts";
import type { Candidate, Collector } from "../types.ts";

export interface AttachmentBusy { readonly grants: number; readonly readers: number; readonly preparing: number; readonly uncertain: number }
export interface AttachmentCleanupRow { readonly attachmentId: string; readonly target: string; readonly state: string; readonly bytes: number; readonly busy: AttachmentBusy }
export interface AttachmentCleanupDeps {
	readonly list: () => readonly AttachmentCleanupRow[];
	readonly cleanup: (attachmentId: string) => Promise<void>;
}

const REASON: Text = { en: "Attachment no longer in use ({state})", ko: "더 이상 쓰지 않는 첨부 파일입니다({state})" };
const isBusy = (busy: AttachmentBusy) => busy.grants + busy.readers + busy.preparing + busy.uncertain > 0;
const candidate = (row: AttachmentCleanupRow): Candidate => ({ id: `attachment-cleanup:${row.attachmentId}`, collector: "attachment-cleanup", target: row.target,
	reason: say(REASON, { state: row.state }), ageMs: null, bytes: row.bytes, details: { attachmentId: row.attachmentId, busy: row.busy } });

/** Only a selected id moves to the Trash: the operator confirmation keeps every scan read-only and time plays no part. */
export const attachmentCleanup: Collector<AttachmentCleanupDeps> = {
	name: "attachment-cleanup",
	role: "gc",
	triggers: ["web_open", "doctor"],
	confirmation: "operator",
	reversibility: "trash",
	find: async deps => deps.list().map(candidate),
	judge: async (c, deps) => {
		const row = deps.list().find(item => item.attachmentId === c.details?.attachmentId);
		if (!row) return { kind: "keep", why: "no_longer_a_candidate" };
		if (isBusy(row.busy)) return { kind: "keep", why: "in_use_by_process" };
		return { kind: "act", why: "rule_holds", evidence: { state: row.state } };
	},
	act: async (c, deps) => {
		try { await deps.cleanup(String(c.details?.attachmentId)); }
		catch (error) { return { ok: false, method: "trash", error: error instanceof Error ? error.message : String(error) }; }
		return { ok: true, method: "trash" };
	},
};
