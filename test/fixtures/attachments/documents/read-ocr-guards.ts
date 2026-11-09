import { strict as assert } from "node:assert";
import { fixture } from "./native-harness.ts";
import { world as apiWorld } from "../api/world.ts";
import { scope, world as storeWorld } from "../store/world.ts";

type ApiWorld = ReturnType<typeof apiWorld>;
type Modules = Parameters<typeof apiWorld>[0] & Parameters<typeof storeWorld>[0];
export interface ReadOcrContext { readonly modules: Modules; readonly helper: unknown }
type Deferred = { readonly promise: Promise<void>; readonly open: () => void };
type Call = { readonly signal: AbortSignal; readonly release: () => void };
type Private = {
	pdfDocument: (original: Uint8Array, pages: unknown, signal: AbortSignal, current: () => boolean) => Promise<unknown>;
	waiting: (() => void)[];
	joinOcr?: (job: unknown, signal: AbortSignal) => Promise<unknown>;
};

function deferred(): Deferred {
	let open = () => {};
	const promise = new Promise<void>(resolve => { open = resolve; });
	return { promise, open };
}
/** Real limiter, grants and HTTP route; only the moment the OCR body may run is held by the test. */
function hold(w: ApiWorld) {
	const service = w.service as unknown as Private, real = service.pdfDocument.bind(service);
	const calls: Call[] = [], counted = new Map<number, Deferred>(), joins = new Map<number, Deferred>();
	let joined = 0;
	const reach = (table: Map<number, Deferred>, n: number) => { const item = table.get(n) ?? deferred(); table.set(n, item); return item; };
	service.pdfDocument = (original, pages, signal, current) => new Promise((resolve, reject) => {
		const cancelled = () => reject(Object.assign(new Error("cancelled"), { code: "cancelled" }));
		if (signal.aborted) { cancelled(); return; }
		signal.addEventListener("abort", cancelled, { once: true });
		calls.push({ signal, release: () => { real(original, pages, signal, current).then(resolve, reject); } });
		reach(counted, calls.length).open();
	});
	const join = service.joinOcr?.bind(service);
	if (join) service.joinOcr = (job, signal) => { joined += 1; reach(joins, joined).open(); return join(job, signal); };
	const queued = deferred(), push = service.waiting.push.bind(service.waiting);
	service.waiting.push = (...items) => { queued.open(); return push(...items); };
	return { calls, queued: queued.promise, started: (n: number) => reach(counted, n).promise, joined: (n: number) => reach(joins, n).promise };
}
const failWhen = (promise: Promise<void>, message: string) => promise.then(() => assert.fail(message));
async function scans(w: ApiWorld, names: readonly string[]) {
	const bytes = await fixture("scan"), ids: string[] = [];
	for (const name of names) ids.push((await w.select(name, bytes)).attachmentId);
	const accepted = await w.send({ attachments: ids });
	return { ids, attachments: accepted.attachments, binding: w.bind() };
}
const ok = async (read: ReturnType<ApiWorld["read"]>) => assert.equal((await (await read).response).status, 200);
const readers = (w: ApiWorld, id: string) => (w.store.attachments as unknown as { busy(id: string): { readers: number } }).busy(id).readers;
const api = async (context: ReadOcrContext, run: (w: ApiWorld) => Promise<void>) => {
	const w = apiWorld(context.modules, { helper: context.helper });
	try { await run(w); } finally { w.close(); }
};

function hubWorld(context: ReadOcrContext) {
	const w = storeWorld(context.modules);
	const m = context.modules as unknown as { Hub: new (...args: unknown[]) => { history(conv: string, query?: object): { events: { seq: number; data: any }[] }; publishStored(event: unknown): void }; DialogGate: new (ms: number) => unknown };
	const broadcast: { seq?: number; data: any }[] = [];
	const hub = new m.Hub(w.store, new m.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, (event: { seq?: number; data: any }) => broadcast.push(event));
	return { w, hub, broadcast };
}
function twoGrants(w: ReturnType<typeof storeWorld>) {
	const a = w.ready();
	const first = w.admit(w.input([a]));
	const current = w.store.attachments.status(scope, a.attachmentId, w.gate);
	const second = w.admit(w.input([{ ...a, expectedRevision: current.revision }], { text: "again", attachments: [a.attachmentId] },
		crypto.randomUUID(), { ...scope, draftId: crypto.randomUUID() }));
	const grant = (accepted: typeof first) => { const item = accepted.attachments[0]; assert(item); return item.grantId; };
	return { first, second, firstGrant: grant(first), secondGrant: grant(second) };
}
const flag = (event: { data: any } | undefined) => event?.data.attachments[0].grantRevoked;

export const READ_OCR_GUARDS: readonly { readonly name: string; readonly run: (context: ReadOcrContext) => Promise<void> }[] = [
	{ name: "third tool-read OCR waits for one of the two processing slots", run: context => api(context, async w => {
		// Given: three sent scans and held OCR bodies.
		const { ids, binding } = await scans(w, ["a.pdf", "b.pdf", "c.pdf"]);
		const held = hold(w);
		// When: three text reads arrive at once.
		const reads = ids.map(attachmentId => w.read(binding, { attachmentId, view: "text" }));
		await held.started(2);
		await Promise.race([held.queued, failWhen(held.started(3), "third OCR ran past the limit")]);
		// Then: only two run, and the third starts when a slot frees.
		assert.equal(held.calls.length, 2);
		held.calls[0]?.release();
		await held.started(3);
		held.calls[1]?.release();
		held.calls[2]?.release();
		await Promise.all(reads.map(ok));
	}) },
	{ name: "concurrent reads of one document share one OCR job", run: context => api(context, async w => {
		// Given: one sent scan and a held OCR body.
		const { ids: [attachmentId], binding } = await scans(w, ["a.pdf"]);
		const held = hold(w);
		// When: a model retry arrives while the first read still runs.
		const reads = [w.read(binding, { attachmentId, view: "text" }), w.read(binding, { attachmentId, view: "text" })];
		await held.started(1);
		await Promise.race([held.joined(2), failWhen(held.started(2), "second OCR job started for one document")]);
		held.calls[0]?.release();
		// Then: both reads finish from the single job.
		await Promise.all(reads.map(ok));
		assert.equal(held.calls.length, 1);
	}) },
	{ name: "aborted tool-read request cancels OCR and frees its lease", run: context => api(context, async w => {
		// Given: a running OCR for one request.
		const { ids: [attachmentId], binding } = await scans(w, ["a.pdf"]);
		assert(attachmentId);
		const held = hold(w), controller = new AbortController();
		const read = w.read(binding, { attachmentId, view: "text" }, { signal: controller.signal });
		await held.started(1);
		// When: the bridge gives up on the request.
		controller.abort();
		// Then: the worker's signal fires, the read fails and no lease remains.
		const { response } = await read;
		assert.equal(response.status, 500);
		assert.equal(held.calls[0]?.signal.aborted, true);
		assert.equal(readers(w, attachmentId), 0);
	}) },
	{ name: "shared OCR job stops only when its last reader leaves", run: context => api(context, async w => {
		// Given: two requests attached to one OCR job.
		const { ids: [attachmentId], binding } = await scans(w, ["a.pdf"]);
		const held = hold(w), first = new AbortController(), second = new AbortController();
		const reads = [w.read(binding, { attachmentId, view: "text" }, { signal: first.signal }), w.read(binding, { attachmentId, view: "text" }, { signal: second.signal })];
		await held.joined(2);
		// When: one request leaves.
		first.abort();
		await reads[0];
		// Then: the job continues for the other, and stops when that one leaves too.
		assert.equal(held.calls[0]?.signal.aborted, false);
		second.abort();
		await reads[1];
		assert.equal(held.calls[0]?.signal.aborted, true);
	}) },
	{ name: "retiring the recipient cancels running tool-read OCR", run: context => api(context, async w => {
		// Given: a running OCR started by a tool read.
		const { ids: [attachmentId], binding } = await scans(w, ["a.pdf"]);
		const held = hold(w);
		const read = w.read(binding, { attachmentId, view: "text" });
		await held.started(1);
		// When: the same cancellation path that stops a preparation runs.
		w.service.retireRecipient("main", "main", () => {});
		// Then: the OCR worker's signal fires and the read ends.
		await read;
		assert.equal(held.calls[0]?.signal.aborted, true);
	}) },
	{ name: "revoking the last grant cancels running tool-read OCR", run: context => api(context, async w => {
		// Given: a running OCR for a file with one grant.
		const { ids: [attachmentId], attachments, binding } = await scans(w, ["a.pdf"]);
		const held = hold(w);
		const read = w.read(binding, { attachmentId, view: "text" });
		await held.started(1);
		// When: the owner revokes that grant.
		const revoked = await w.web(`/api/attachments/${attachmentId}/revoke`, { body: { grantId: attachments[0]?.grantId, expectedRevision: 1 } });
		assert.equal(revoked.status, 200, await revoked.clone().text());
		// Then: the OCR worker stops and the read ends.
		await read;
		assert.equal(held.calls[0]?.signal.aborted, true);
	}) },
	{ name: "revoking one of two grants keeps OCR running for the other", run: context => api(context, async w => {
		// Given: one file granted by a message and again by a reference to it.
		const { attachmentId } = await w.select("a.pdf", await fixture("scan"));
		const first = await w.send({ attachments: [attachmentId] });
		await w.send({ text: "again", attachments: [], references: [{ seq: first.messageSeq, role: "user", text: "send", attachments: first.attachments }] });
		const held = hold(w), binding = w.bind();
		const read = w.read(binding, { attachmentId, view: "text" });
		await held.started(1);
		// When: the owner revokes only the first grant.
		const revoked = await w.web(`/api/attachments/${attachmentId}/revoke`, { body: { grantId: first.attachments[0]?.grantId, expectedRevision: 1 } });
		assert.equal(revoked.status, 200, await revoked.clone().text());
		// Then: the job continues and the remaining grant's read completes.
		assert.equal(held.calls[0]?.signal.aborted, false);
		held.calls[0]?.release();
		await ok(read);
	}) },
	{ name: "on-demand OCR for the resolver waits in the same queue", run: context => api(context, async w => {
		// Given: two running tool-read OCR jobs fill both slots.
		const { ids, attachments, binding } = await scans(w, ["a.pdf", "b.pdf", "c.pdf"]);
		const [first, second, third] = attachments;
		assert(first && second && third);
		const held = hold(w);
		const reads = [w.read(binding, { attachmentId: ids[0], view: "text" }), w.read(binding, { attachmentId: ids[1], view: "text" })];
		await held.started(2);
		// When: the engine resolver asks for OCR of a third document.
		const resolved = w.document(binding, { attachmentId: third.id, grantId: third.grantId, originalSha256: third.sha256, mode: "ocr" });
		await Promise.race([held.queued, failWhen(held.started(3), "resolver OCR ran past the limit")]);
		// Then: it starts only after a slot frees.
		assert.equal(held.calls.length, 2);
		held.calls[0]?.release();
		await held.started(3);
		held.calls[1]?.release();
		held.calls[2]?.release();
		await Promise.all(reads.map(ok));
		assert.equal((await resolved).status, 200);
	}) },
	{ name: "history marks only the revoked grant of a shared file", async run(context) {
		const { w, hub } = hubWorld(context);
		try {
			// Given: one file granted in two messages, with only the first grant revoked.
			const { first, second, firstGrant } = twoGrants(w);
			w.store.attachments.revoke(scope, firstGrant, 1, w.gate);
			// When: a client loads history in each page mode.
			for (const page of [hub.history("main"), hub.history("main", { before: second.messageSeq + 1 }), hub.history("main", { after: first.messageSeq - 1 })]) {
				// Then: each message reports its own grant, not the file's state.
				assert.equal(flag(page.events.find(event => event.seq === first.messageSeq)), true);
				assert.equal(flag(page.events.find(event => event.seq === second.messageSeq)), false);
			}
		} finally { w.close(); }
	} },
	{ name: "live message frame carries the grant state", async run(context) {
		const { w, hub, broadcast } = hubWorld(context);
		try {
			// Given: a message whose grant is active and then revoked.
			const { first, firstGrant } = twoGrants(w);
			const stored = w.store.getEvent(first.messageSeq);
			// When: the stored message is published before and after the revoke.
			hub.publishStored(stored);
			w.store.attachments.revoke(scope, firstGrant, 1, w.gate);
			hub.publishStored(stored);
			// Then: each frame reports the state read from the grant at that time.
			assert.deepEqual(broadcast.map(flag), [false, true]);
		} finally { w.close(); }
	} },
	{ name: "grant state is not written into the stored message", async run(context) {
		const { w, hub } = hubWorld(context);
		try {
			// Given: a stored message and its exact persisted form.
			const { first, firstGrant } = twoGrants(w);
			w.store.attachments.revoke(scope, firstGrant, 1, w.gate);
			const before = JSON.stringify(w.store.getEvent(first.messageSeq));
			// When: history adds the state for a client.
			assert.equal(flag(hub.history("main").events.find(event => event.seq === first.messageSeq)), true);
			// Then: the immutable stored event is unchanged.
			assert.equal(JSON.stringify(w.store.getEvent(first.messageSeq)), before);
			assert.doesNotMatch(before, /grantRevoked/);
		} finally { w.close(); }
	} },
	{ name: "messages without attachments keep their exact shape", async run(context) {
		const { w, hub } = hubWorld(context);
		try {
			// Given: an older message with no attachment fields.
			const stored = w.store.appendEvent("main", "message.user", { text: "plain" });
			// When: history loads it.
			const event = hub.history("main").events.find(item => item.seq === stored.seq);
			// Then: no new field appears for old clients.
			assert.deepEqual(event?.data, { text: "plain" });
		} finally { w.close(); }
	} },
	{ name: "referenced attachments report their own grant state", async run(context) {
		const { w, hub } = hubWorld(context);
		try {
			// Given: a message that references a revoked grant and an active grant of one file.
			const { firstGrant, secondGrant } = twoGrants(w);
			w.store.attachments.revoke(scope, firstGrant, 1, w.gate);
			const stored = w.store.appendEvent("main", "message.user", { text: "see", references: [{ seq: 1, attachments: [{ grantId: firstGrant }, { grantId: secondGrant }] }] });
			// When: history loads the referencing message.
			const event = hub.history("main").events.find(item => item.seq === stored.seq);
			// Then: each nested item is marked from its own grant.
			assert.deepEqual(event?.data.references[0].attachments.map((item: { grantRevoked: boolean }) => item.grantRevoked), [true, false]);
		} finally { w.close(); }
	} },
	{ name: "attachment without a grant row is reported as revoked", async run(context) {
		const { w, hub } = hubWorld(context);
		try {
			// Given: a message naming a grant that has no row.
			const stored = w.store.appendEvent("main", "message.user", { text: "lost", attachments: [{ grantId: crypto.randomUUID() }] });
			// When: history loads it.
			const event = hub.history("main").events.find(item => item.seq === stored.seq);
			// Then: the file is shown as unavailable rather than active.
			assert.equal(flag(event), true);
		} finally { w.close(); }
	} },
	{ name: "revoke event names the revoked grants for connected clients", run: context => api(context, async w => {
		// Given: a sent text file with one grant.
		const { attachmentId } = await w.select("note.txt", "hello");
		const accepted = await w.send({ attachments: [attachmentId] });
		const grantId = accepted.attachments[0]?.grantId;
		assert(grantId);
		// When: the owner revokes that grant.
		const revoked = await w.web(`/api/attachments/${attachmentId}/revoke`, { body: { grantId, expectedRevision: 1 } });
		assert.equal(revoked.status, 200, await revoked.clone().text());
		// Then: the live update names exactly that grant.
		const update = w.events.map(item => item.event).filter(event => event.type === "attachment.updated").at(-1);
		assert.deepEqual(update?.data.revokedGrantIds, [grantId]);
	}) },
];
