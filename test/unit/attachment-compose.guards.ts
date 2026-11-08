import { strictEqual, deepStrictEqual } from "node:assert/strict";
import type * as Attachments from "../../web/attachments.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

type Module = typeof Attachments;
const doc = {
	id: "00000000-0000-4000-8000-000000000001", grantId: "10000000-0000-4000-8000-000000000001",
	name: "same.txt", format: "txt", bytes: 12, sha256: "a".repeat(64), readMode: "text",
};
export const GUARDS: readonly Guard<Module>[] = [
	{ name: "capability exact numeric owner version", run(m) {
		// Given: incompatible server versions and a notify-only identity.
		for (const value of [undefined, null, false, true, "1", 0, 2, {}, []]) {
			// When/Then: only explicit numeric version one enables host actions.
			strictEqual(m.hostFilesSupported({ capabilities: { hostFileAttachments: value } }), false);
		}
		strictEqual(m.hostFilesSupported({ capabilities: { hostFileAttachments: 1 } }), true);
		strictEqual(m.hostFilesSupported({ capabilities: { hostFileAttachments: 1 }, notifyOnly: true }), false);
	} },
	{ name: "query replacement preserves changed and surrounding text", run(m) {
		// Given: an active span with surrounding bytes.
		const before = "left  @same.txt right";
		const span = m.attachmentQuery(before, 15);
		// When/Then: success removes that span only; an edited query stays literal.
		strictEqual(m.replaceAttachmentQuery(before, span), "left   right");
		strictEqual(m.replaceAttachmentQuery("left  @other.md right", span), "left  @other.md right");
		strictEqual(m.replaceAttachmentQuery(before, null), before);
	} },
	{ name: "query literals never become host authority", run(m) {
		// Given: email, escape, double marker, quoted and path-looking literals.
		for (const text of ['a@b.test', "\\@a", "@@", '"@a"', "'@a'", "`@a`", "/fixture/report.txt"]) {
			// When/Then: none produces a selection span.
			strictEqual(m.attachmentQuery(text, text.length), null);
		}
		deepStrictEqual(m.attachmentQuery(" @a suffix", 3), { start: 1, end: 3, query: "a", raw: "@a" });
	} },
	{ name: "draft updates refuse other draft conversation and stale revision", run(m) {
		// Given: an exact staged attachment in one draft, including a removed terminal record.
		const drafts = m.createAttachmentDrafts();
		const a = drafts.get("a"), b = drafts.get("b");
		a.items.push({ key: "key", id: doc.id, revision: 3, state: "preparing" });
		const update = { draftId: a.id, attachmentId: doc.id, revision: 4 };
		// When/Then: foreign or stale hints cannot request a readiness refresh.
		for (const event of [
			{ conv: "b", data: update }, { conv: "missing", data: update },
			{ conv: "a", data: { ...update, draftId: b.id } },
			{ conv: "a", data: { ...update, attachmentId: "different" } },
			{ conv: "a", data: { ...update, revision: 3 } },
			{ conv: "a", data: { ...update, revision: 2 } },
		]) strictEqual(drafts.update(event), false);
		strictEqual(drafts.update({ conv: "a", data: update }), true);
		strictEqual(a.items[0]?.state, "preparing");
	} },
	{ name: "ready admits exact prepared digest and never removed items", run(m) {
		// Given: metadata before and after actual preparation.
		const drafts = m.createAttachmentDrafts(), a = drafts.get("a");
		const ready = { ...doc, revision: 4, state: "ready", preparation: { revision: 2, state: "ready" } };
		strictEqual(m.validAttachmentStatus(ready), true);
		// When/Then: truthfully early null states pass parsing, but cannot enable sending.
		for (const status of [
			{ state: "snapshotting", sha256: null, readMode: null, preparation: { revision: 0, state: "pending" } },
			{ state: "sealed", sha256: doc.sha256, readMode: null, preparation: { revision: 0, state: "pending" } },
			{ state: "preparing", sha256: doc.sha256, readMode: null, preparation: { revision: 1, state: "pending" } },
		]) {
			const item = { ...ready, ...status, key: "key" };
			strictEqual(m.validAttachmentStatus(item), true);
			a.items = [item]; strictEqual(drafts.ready(a), false);
		}
		for (const status of [
			{ ...ready, sha256: null }, { ...ready, readMode: null },
			{ ...ready, preparation: { revision: 0, state: "ready" } },
			{ ...ready, preparation: { revision: 2, state: "pending" } },
		]) strictEqual(m.validAttachmentStatus(status), false);
		a.items = [{ ...ready, key: "key" }]; strictEqual(drafts.ready(a), true);
		a.items = [{ ...ready, key: "key", removed: true }]; strictEqual(drafts.ready(a), false);
	} },
	{ name: "legacy marker cannot erase owner text without complete granted documents", run(m) {
		// Given: genuine owner text that resembles a generated fallback.
		const text = "[Attached: same.txt]";
		strictEqual(m.visibleOwnerText({ text, attachments: [doc] }), text);
		// When/Then: the server marker is required, with every document valid.
		strictEqual(m.visibleOwnerText({ text, attachments: [doc], attachmentFallback: true }), "");
		for (const docs of [[], [{}], [doc, {}]]) strictEqual(m.visibleOwnerText({ text, attachments: docs, attachmentFallback: true }), text);
		for (const marker of ["true", 1, null, false]) strictEqual(m.visibleOwnerText({ text, attachments: [doc], attachmentFallback: marker }), text);
	} },
	{ name: "same name never deduplicates snapshot identities", run(m) {
		// Given: two same-name snapshots in one draft.
		const drafts = m.createAttachmentDrafts(), a = drafts.get("a");
		a.items = [
			{ ...doc, id: "one", key: "one", state: "preparing", revision: 1 },
			{ ...doc, id: "two", key: "two", state: "preparing", revision: 1 },
		];
		// When: an event names exactly one snapshot. Then: only that snapshot records the hint.
		strictEqual(drafts.update({ conv: "a", data: { draftId: a.id, attachmentId: "two", revision: 2 } }), true);
		strictEqual(a.items[0]?.eventRevision, undefined);
		strictEqual(a.items[1]?.eventRevision, 2);
	} },
];
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/attachments.js", anchor: "return snapshot?.capabilities", lines: 1 },
	{ file: "web/attachments.js", anchor: "if (!draft || draft.id", lines: 1 },
	{ file: "web/attachments.js", anchor: "const item = draft.items.find", lines: 1 },
	{ file: "web/attachments.js", anchor: "return data?.attachmentFallback", lines: 1 },
	{ file: "web/attachments.js", anchor: "if (!span || text.slice", lines: 1 },
];

/** Transform actual browser source in memory; no candidate files or alternate implementation. */
export async function loadSource(source: string): Promise<Module> {
	const ready = source.replace('"./i18n.js"', JSON.stringify(new URL("../../web/i18n.js", import.meta.url).href))
		.replace('"./i18n/attachments.js"', JSON.stringify(new URL("../../web/i18n/attachments.js", import.meta.url).href));
	return import(`data:text/javascript;base64,${Buffer.from(ready).toString("base64")}`);
}
