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
/** The counts find read for this candidate. The engine judges right after find, so judge does not build the whole list again. */
const busyOf = (c: Candidate) => c.details?.busy as AttachmentBusy | undefined;
const candidate = (row: AttachmentCleanupRow): Candidate => ({ id: `attachment-cleanup:${row.attachmentId}`, collector: "attachment-cleanup", target: row.target,
	reason: say(REASON, { state: row.state }), ageMs: null, bytes: row.bytes, details: { attachmentId: row.attachmentId, state: row.state, busy: row.busy } });

/** Only a selected id moves to the Trash: the operator confirmation keeps every scan read-only and time plays no part. */
export const attachmentCleanup: Collector<AttachmentCleanupDeps> = {
	name: "attachment-cleanup",
	role: "gc",
	triggers: ["web_open", "doctor"],
	confirmation: "operator",
	reversibility: "trash",
	find: async deps => deps.list().map(candidate),
	judge: async c => {
		const busy = busyOf(c);
		if (!busy || isBusy(busy)) return { kind: "keep", why: "in_use_by_process" };
		return { kind: "act", why: "rule_holds", evidence: { state: c.details?.state } };
	},
	/** cleanup checks again, inside the transaction that reserves the record, that nothing uses the attachment. */
	act: async (c, deps) => {
		try { await deps.cleanup(String(c.details?.attachmentId)); }
		catch (error) { return { ok: false, method: "trash", error: error instanceof Error ? error.message : String(error) }; }
		return { ok: true, method: "trash" };
	},
};
