import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import type { TextReceipt } from "../../src/protocol.ts";
import { load, type Modules, type Rig, SOURCE, turns, withRig } from "../fixtures/message-line.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the gateway's side of bug 717: a text a client numbered is stored once however often it arrives, and its
// client learns what became of it before the engine is asked for anything.

export { load };
export type { Modules };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "const known = submissionId === undefined ? null", lines: 2 },
	{ file: "src/hub.ts", anchor: "if (this.options.guard?.existing(context)) return onReceipt", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (this.options.versionReport && images.length === 0", lines: 2 },
	{ file: "src/hub.ts", anchor: "if (this.options.usageReport && images.length === 0", lines: 2 },
	{ file: "src/hub.ts", anchor: "if (!body && attached.length === 0 && references.length === 0) return onReceipt", lines: 1 },
	{ file: "src/hub.ts", anchor: "this.publishStored(submissionId === undefined ? input", lines: 2 },
	{ file: "src/hub.ts", anchor: "this.options.guard!.hold(convId, \"message\", found, send, body, context);", lines: 2 },
	{ file: "src/store.ts", anchor: "if (submissionId !== undefined) this.db.query(\"INSERT INTO main_user_submissions", lines: 1 },
	{ file: "src/attachments/api.ts", anchor: "...(hello.capabilities?.textReceipts === 1", lines: 1 },
];

const ID = "00000000-0000-4000-8000-000000000001", OTHER = "00000000-0000-4000-8000-000000000002";

/** Sends one numbered text and returns the receipts with what the engine had been asked when each came. */
async function submit(t: Rig, text: string, id = ID, conv = "main"): Promise<TextReceipt[]> {
	const receipts: TextReceipt[] = [];
	const asked = t.asked.length;
	await t.hub.sendText(conv, text, SOURCE, "owner", [], undefined, false, id, null, undefined, (receipt) => {
		strictEqual(t.asked.length, asked, "the receipt does not wait for the engine");
		receipts.push(receipt);
	});
	return receipts;
}
const messages = (t: Rig, conv = "main") => t.store.eventsAfter(conv, 0, -1).filter((event) => event.type === "message.user");

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-text-sent-again-under-its-number-is-stored-and-run-once", run: (m) => withRig(m, async (t) => {
		await t.ready();
		const first = await submit(t, "one");
		const [stored] = messages(t);
		deepStrictEqual(first, [{ state: "stored", messageSeq: stored?.seq }]);
		deepStrictEqual(await submit(t, "one"), first, "the answer that got lost, again");
		await turns();
		strictEqual(messages(t).length, 1);
		deepStrictEqual(t.wires.map((wire) => wire.text), ["one"]);
		const second = await submit(t, "one", OTHER);
		strictEqual(messages(t).length, 2, "the same words under a new number are a new message");
		ok(second[0]?.state === "stored" && second[0].messageSeq !== stored?.seq);
	}) },
	{ name: "a-number-belongs-to-its-conversation-and-outlives-the-gateway-run", run: (m) => withRig(m, async (t) => {
		t.store.createConversation("second", "Second");
		await t.ready();
		await submit(t, "one");
		await submit(t, "one", ID, "second");
		strictEqual(messages(t, "second").length, 1);
		const reopened = new m.store.Store(t.dir);
		try {
			strictEqual(reopened.submittedMessage("main", ID), messages(t)[0]?.seq);
			strictEqual(reopened.submittedMessage("second", ID), messages(t, "second")[0]?.seq);
			strictEqual(reopened.submittedMessage("main", OTHER), null);
		} finally { reopened.close(); }
	}) },
	{ name: "only-the-live-frame-names-the-number", run: (m) => withRig(m, async (t) => {
		await t.ready();
		await submit(t, "one");
		await t.send("two");
		const live = t.frames.filter((frame) => frame.type === "message.user");
		deepStrictEqual(live.map((frame) => frame.data.submissionId), [ID, undefined]);
		deepStrictEqual(live.map((frame) => frame.data.text), ["one", "two"]);
		for (const message of messages(t)) ok(!Object.hasOwn(message.data as object, "submissionId"));
	}) },
	{ name: "a-text-without-an-engine-is-stored-and-answered-at-once", run: (m) => withRig(m, async (t) => {
		const receipts = await submit(t, "one");
		strictEqual(receipts[0]?.state, "stored");
		deepStrictEqual(t.pending(), ["one"]);
		await submit(t, "one");
		deepStrictEqual(t.pending(), ["one"]);
	}) },
	{ name: "a-command-that-stores-nothing-is-done", run: (m) => withRig(m, async (t) => {
		await t.ready();
		for (const text of ["/version", "/usage", "   "]) deepStrictEqual(await submit(t, text), [{ state: "done" }], text);
		strictEqual(messages(t).length, 0);
		deepStrictEqual(t.frames.filter((frame) => frame.type === "notice").map((frame) => frame.data.kind), ["version", "usage"]);
	}, { versionReport: async () => "v", usageReport: async () => "u" }) },
	{ name: "a-text-the-security-check-holds-is-held-and-stays-held", run: (m) => {
		const holds: (() => Promise<void>)[] = [];
		const keys = new Set<string>();
		return withRig(m, async (t) => {
			await t.ready();
			deepStrictEqual(await submit(t, "secret"), [{ state: "held" }]);
			deepStrictEqual(await submit(t, "secret"), [{ state: "held" }], "sent again while its card is open");
			strictEqual(holds.length, 1);
			strictEqual(messages(t).length, 0);
			await holds[0]!();
			strictEqual(messages(t).length, 1);
			deepStrictEqual(await submit(t, "secret"), [{ state: "stored", messageSeq: messages(t)[0]?.seq }], "released meanwhile");
		}, { guard: {
			check: ([text]: string[]) => text?.includes("secret") ? [{ rule: "r" }] : null,
			existing: (context: { key?: string }) => context.key !== undefined && keys.has(context.key) ? { status: "held" } : null,
			hold: (_conv: string, _kind: string, _found: unknown, send: (receipt: (ref: unknown) => void) => Promise<void>, _body: string, context: { key?: string }) => {
				if (context.key) keys.add(context.key);
				holds.push(() => send(() => {}));
			},
		} });
	} },
	{ name: "a-client-that-asks-is-told-that-this-gateway-answers-numbered-texts", run: (m) => {
		const told = (capabilities?: Record<string, unknown>) => m.attachments.snapshotCapabilities(capabilities ? { capabilities } : {}, false);
		deepStrictEqual(told({ textReceipts: 1 }), { capabilities: { textReceipts: 1 } });
		for (const other of [undefined, {}, { textReceipts: 2 }, { textReceipts: true }]) deepStrictEqual(told(other), {});
	} },
	{ name: "a-refused-text-throws-and-gets-no-receipt", run: (m) => withRig(m, async (t) => {
		await t.ready();
		const receipts: TextReceipt[] = [];
		await rejects(t.hub.sendText("gone", "one", SOURCE, "owner", [], undefined, false, ID, null, undefined, (receipt) => receipts.push(receipt)), /unknown_conversation/);
		await rejects(submit(t, "one", "not-a-number"));
		deepStrictEqual(receipts, []);
		strictEqual(messages(t).length, 0);
	}) },
];
