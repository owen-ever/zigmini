import { afterAll, expect, test } from "bun:test";
import { attachmentQuery, replaceAttachmentQuery, hostFilesSupported, createAttachmentDrafts, validDocument, visibleOwnerText } from "../../web/attachments.js";
import * as Attachments from "../../web/attachments.js";
import { t } from "../../web/i18n.js";
import { GUARDS } from "./attachment-compose.guards.ts";
import { MACHINE_GUARDS, fail, file, machine, receipt, restoreDom } from "./attachment-compose.machine.ts";

afterAll(restoreDom);

for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(Attachments));
for (const guard of MACHINE_GUARDS) test(`mutation surveillance (state machine): ${guard.name}`, () => guard.run(Attachments));

test("a pointer on a row selects it and hands over only the active query span", async () => {
	// Given: an open menu. When: a row is tapped. Then: that row is selected and the span is the explicit query only.
	const s = machine(Attachments);
	await s.open("left @a");
	s.rows()[0]?.onpointerdown?.({ preventDefault() {} });
	expect(s.draft().items.length).toBe(1);
	expect(s.api.visible).toBe(false);
	await s.until(() => s.item(0)?.busy === false, "pointer selection");
	expect(s.item(0)?.state).toBe("ready");
	expect(s.spans).toEqual([{ start: 5, end: 7, query: "a", raw: "@a" }]);
});
test("a directory row navigates with its opaque token instead of selecting", async () => {
	// Given: a directory row. When: Enter chooses it. Then: the picker lists that token and selects nothing.
	const s = machine(Attachments, { list: body => ({ entries: body.directoryToken === "dir-child" ? [file("inner", "inner.txt")] : [{ entryToken: "dir-child", name: "Docs", kind: "directory", selectable: true }] }) });
	await s.open();
	expect(s.key("Enter")).toBe(true);
	await s.idle();
	expect(s.calls.filter(c => c.path.endsWith("/select")).length).toBe(0);
	expect((s.calls.filter(c => c.path.endsWith("/list")).at(-1)?.body as { directoryToken: string }).directoryToken).toBe("dir-child");
	expect(s.rows().map(row => row.text)).toEqual(["inner.txt"]);
	expect(s.api.visible).toBe(true);
});
test("a draft holds at most four chips and says so", async () => {
	// Given: five selectable files. When: a fifth is chosen. Then: the draft keeps four and shows the limit notice.
	let n = 0;
	const ids = Array.from({ length: 5 }, (_, i) => `00000000-0000-4000-8000-00000000000${i + 1}`);
	const s = machine(Attachments, { list: () => ({ entries: ids.map((_, i) => file(`e${i}`, `${i}.txt`)) }), select: () => receipt(ids[n++]!) });
	for (let i = 0; i < 5; i++) {
		await s.open();
		expect(s.key("Enter")).toBe(true);
		await s.until(() => s.draft().items.every(item => item.busy === false), `selection ${i}`);
	}
	expect(s.draft().items.length).toBe(4);
	expect(s.draft().notice).toBe(t("documents.limit"));
	expect(s.calls.filter(c => c.path.endsWith("/select")).length).toBe(4);
});
test("an attachment event for a removed chip asks for no status", async () => {
	// Given: a chip removed through the server. When: a later event names it. Then: nothing is fetched or shown.
	const s = machine(Attachments);
	await s.open();
	expect(s.key("Enter")).toBe(true);
	await s.until(() => s.item(0)?.state === "ready" && s.item(0)?.busy === false, "ready chip");
	s.chip(0).remove.onclick?.({});
	await s.until(() => s.draft().items.length === 0, "removal");
	const statusCalls = () => s.calls.filter(c => /^\/api\/attachments\/[^/]+$/.test(c.path)).length;
	const before = statusCalls();
	s.api.event({ conv: "A", data: { draftId: s.draft().id, attachmentId: "00000000-0000-4000-8000-000000000001", revision: 9, state: "ready" } });
	await s.idle();
	expect(statusCalls()).toBe(before);
	expect(s.ui.tray.children.length).toBe(0);
});
test("disconnect marks a pending submission uncertain and the note says offline", async () => {
	// Given: a draft waiting for acceptance. When: the socket drops. Then: the submission is uncertain and the UI says offline.
	const s = machine(Attachments);
	s.draft().submission = { id: "submission-1", state: "sending" };
	s.api.disconnect();
	expect(s.draft().submission?.state).toBe("uncertain");
	expect(s.api.ready()).toBe(false);
	expect(s.ui.note.textContent).toBe(t("documents.offline"));
});
test("a snapshot without the capability closes the menu and the note explains", async () => {
	// Given: an open menu. When: the server stops offering host files. Then: the menu closes and the note explains.
	const s = machine(Attachments);
	await s.open();
	s.api.snapshot({ capabilities: {} });
	expect(s.api.visible).toBe(false);
	expect(s.ui.note.textContent).toBe(t("documents.unsupported"));
	// A typed "@" then opens nothing.
	await s.open("@");
	expect(s.api.visible).toBe(false);
	expect(s.ui.input.hasAttribute("aria-controls")).toBe(false);
});
test("textarea composition neither opens the menu nor lets Enter select", async () => {
	// Given: an IME composition in the textarea. When: input and Enter arrive. Then: nothing opens; the end of composition opens it.
	const s = machine(Attachments, { select: () => { throw fail("file_changed"); } });
	s.ui.input.value = "@a"; s.ui.input.selectionStart = 2;
	s.api.composition(true);
	s.api.input();
	expect(s.api.visible).toBe(false);
	expect(s.key("Enter")).toBe(false);
	expect(s.calls.length).toBe(0);
	s.api.composition(false);
	await s.idle();
	expect(s.api.visible).toBe(true);
	expect(s.calls.filter(c => c.path.endsWith("/select")).length).toBe(0);
});

test.each(["@", "hello @report", "\n@한글", "it's @report"])("explicit query opens at start or whitespace: %s", text => {
	// Given: the caret is after an explicit query. When: grammar runs. Then: only its span is selected.
	const span = attachmentQuery(text, text.length);
	expect(span?.query).toBe(text.slice(text.lastIndexOf("@") + 1));
});
test.each(["a@b.test", "\\@report", "@@", '"@report', "'@report'", "text `@file`", "/@file"])(
	"literal input has no host authority: %s", text => {
		// Given: literal text. When: grammar runs. Then: no selector opens.
		expect(attachmentQuery(text, text.length)).toBeNull();
	},
);
test("successful replacement touches only the unchanged active span", () => {
	// Given: text around a selected query. When: selection succeeds. Then: surrounding bytes remain.
	const text = "left  @report right";
	const span = attachmentQuery(text, 13);
	expect(replaceAttachmentQuery(text, span)).toBe("left   right");
	expect(replaceAttachmentQuery("left  @changed right", span)).toBe("left  @changed right");
});
test.each([undefined, null, true, "1", 2, {}, []].map(value => ({ value })))("capability fails closed for %j", ({ value }) => {
	// Given: absent or malformed negotiation. When: evaluated. Then: host actions stay disabled.
	expect(hostFilesSupported({ capabilities: { hostFileAttachments: value } })).toBe(false);
});
test("capability requires numeric version one and an owner client", () => {
	// Given: an explicit version. When: negotiated. Then: only an owner enables it.
	expect(hostFilesSupported({ capabilities: { hostFileAttachments: 1 } })).toBe(true);
	expect(hostFilesSupported({ capabilities: { hostFileAttachments: 1 }, notifyOnly: true })).toBe(false);
});
test("same filename snapshots and draft event revisions remain independent", () => {
	// Given: distinct drafts and selected IDs. When: a stale or foreign update arrives. Then: no other draft changes.
	const drafts = createAttachmentDrafts();
	const a = drafts.get("a");
	const b = drafts.get("b");
	a.items.push({ key: "one", id: "file-one", revision: 3, state: "preparing" });
	b.items.push({ key: "two", id: "file-two", revision: 1, state: "preparing" });
	expect(drafts.update({ conv: "b", data: { draftId: a.id, attachmentId: "file-one", revision: 4, state: "ready" } })).toBe(false);
	expect(drafts.update({ conv: "a", data: { draftId: a.id, attachmentId: "file-one", revision: 2, state: "ready" } })).toBe(false);
	expect(a.items[0]?.state).toBe("preparing");
	expect(b.items[0]?.state).toBe("preparing");
});
test("fallback suppression needs server marker and valid granted chips", () => {
	// Given: label-like owner text. When: displayed. Then: it is hidden only with explicit server authority.
	const doc = { id: "00000000-0000-4000-8000-000000000001", grantId: "10000000-0000-4000-8000-000000000001", name: "a.txt", format: "txt", bytes: 8, sha256: "a".repeat(64), readMode: "text" };
	expect(validDocument(doc)).toBe(true);
	expect(visibleOwnerText({ text: "[Attached: a.txt]", attachments: [doc] })).toBe("[Attached: a.txt]");
	expect(visibleOwnerText({ text: "[Attached: a.txt]", attachments: [doc], attachmentFallback: true })).toBe("");
	expect(visibleOwnerText({ text: "owner", attachments: [{}], attachmentFallback: true })).toBe("owner");
});
