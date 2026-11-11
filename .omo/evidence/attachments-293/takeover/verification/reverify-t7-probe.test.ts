import { afterAll, expect, test } from "bun:test";
import * as m from "../../../../../web/attachments.js";
import { fail, gate, machine, readyStatus, receipt, restoreDom, type Machine } from "../../../../../test/unit/attachment-compose.machine.ts";

// reverify-t7 F1 path probe. Real mountHostFiles on the repository's fake DOM; only HTTP is synthetic.
afterAll(restoreDom);
const flush = async (s: Machine) => { await s.idle(); };
const pick = async (s: Machine) => { await s.open(); s.key("Enter"); };
const ready = async (s: Machine) => { await pick(s); await s.until(() => s.item(0)?.state === "ready" && s.item(0)?.busy === false, "ready"); };
const clickRemove = async (s: Machine) => { s.chip(0).remove.onclick?.({}); await flush(s); };

test("no id, nothing in flight: x removes and Send recovers", async () => {
	const s = machine(m, { select: () => { throw fail("file_changed"); } });
	await pick(s); await s.until(() => s.item(0)?.state === "error" && s.item(0)?.busy === false, "failed");
	await clickRemove(s);
	expect(s.draft().items.length).toBe(0); expect(s.api.ready()).toBe(true);
});
test("retries keep failing, then x removes and Send recovers", async () => {
	const s = machine(m, { select: () => { throw fail("file_changed"); } });
	await pick(s); await s.until(() => s.item(0)?.state === "error" && s.item(0)?.busy === false, "failed");
	for (let i = 0; i < 3; i++) { s.chip(0).retry?.onclick?.({}); await flush(s); }
	expect(s.calls.filter(c => c.path.endsWith("/select")).length).toBe(4);
	await clickRemove(s);
	expect(s.draft().items.length).toBe(0); expect(s.api.ready()).toBe(true);
});
test("in flight, receipt arrives later: discarded, chip gone, Send recovers", async () => {
	const held = gate<ReturnType<typeof receipt>>();
	const s = machine(m, { select: held.hold });
	await pick(s); await held.reached(); s.chip(0).remove.onclick?.({});
	held.resolve(receipt()); await s.until(() => s.draft().items.length === 0, "gone");
	expect(s.api.ready()).toBe(true);
});
test("in flight, selection then fails: x works afterwards and Send recovers", async () => {
	const held = gate<never>();
	const s = machine(m, { select: held.hold });
	await pick(s); await held.reached(); s.chip(0).remove.onclick?.({});
	held.reject(fail("file_changed")); await s.until(() => s.item(0)?.busy === false, "settled");
	expect(s.chip(0).remove.disabled).toBe(false);
	await clickRemove(s);
	expect(s.draft().items.length).toBe(0); expect(s.api.ready()).toBe(true);
});
test("with id, healthy server: discarded and Send recovers", async () => {
	const s = machine(m); await ready(s); await clickRemove(s);
	expect(s.draft().items.length).toBe(0); expect(s.api.ready()).toBe(true);
});
test("with id, record is gone (status keeps failing 404): x still clears the chip and Send recovers", async () => {
	let gone = false;
	const s = machine(m, { status: id => { if (gone) throw fail("attachment_not_found"); return readyStatus(id); } });
	await ready(s); gone = true;
	for (let i = 0; i < 3; i++) if (s.draft().items.length) await clickRemove(s);
	expect(s.draft().items.length).toBe(0); expect(s.api.ready()).toBe(true);
});
test("with id, discard keeps failing: x still clears the chip and Send recovers", async () => {
	const s = machine(m, { discard: () => { throw fail("discard_conflict"); } });
	await ready(s);
	for (let i = 0; i < 3; i++) if (s.draft().items.length) await clickRemove(s);
	expect(s.draft().items.length).toBe(0); expect(s.api.ready()).toBe(true);
});
test("with id, first discard landed but its reply was lost: repeated x clears the chip", async () => {
	let done = false;
	const s = machine(m, {
		status: id => done ? { ...readyStatus(id, 3), state: "discarded", error: "discarded" } : readyStatus(id),
		discard: () => { if (!done) { done = true; throw fail("network_lost"); } throw fail("invalid_state"); },
	});
	await ready(s);
	for (let i = 0; i < 3; i++) if (s.draft().items.length) await clickRemove(s);
	expect(s.draft().items.length).toBe(0); expect(s.api.ready()).toBe(true);
});
test("in flight, receipt arrives later but discard keeps failing: chip clears and Send recovers", async () => {
	const held = gate<ReturnType<typeof receipt>>();
	const s = machine(m, { select: held.hold, discard: () => { throw fail("discard_conflict"); } });
	await pick(s); await held.reached(); s.chip(0).remove.onclick?.({});
	held.resolve(receipt()); await s.until(() => s.draft().items.length === 0 || s.item(0)?.busy === false, "settled");
	for (let i = 0; i < 3; i++) if (s.draft().items.length) await clickRemove(s);
	expect(s.draft().items.length).toBe(0); expect(s.api.ready()).toBe(true);
});
