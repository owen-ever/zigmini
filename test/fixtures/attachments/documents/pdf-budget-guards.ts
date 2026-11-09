import { strict as assert } from "node:assert";
import type { AttachmentService } from "../../../../src/attachments/service.ts";
import type { NativeDocumentBuild } from "../../../../src/attachments/document-reader.ts";

type Page = { readonly page: number; readonly representation: string };
type Derived = { readonly prepared: { readonly text: string; readonly bytes: number }; readonly pages: readonly Page[] };
type PdfDocument = (original: Uint8Array, ocrPages: (page: number, text: string) => boolean, signal: AbortSignal, isCurrent: () => boolean) => Promise<Derived>;
export interface PdfBudgetWorld {
	readonly Service: typeof AttachmentService;
	readonly helper: NativeDocumentBuild;
	readonly fixture: (name: string) => Promise<Uint8Array>;
	readonly invoke: (original: Uint8Array, operation: string, options: object) => Promise<{ readonly exit: number; readonly stdout: string }>;
}
interface Deadline { expire: () => void; readonly armed: number[]; cancelled: number }

function subject(world: PdfBudgetWorld, deadline?: Deadline, preparedTextBytes?: number): PdfDocument {
	const service = new world.Service({ helper: world.helper, ...(preparedTextBytes === undefined ? {} : { preparedTextBytes }),
		...(deadline ? { documentDeadline: (expire: () => void, ms: number) => {
			deadline.expire = expire; deadline.armed.push(ms);
			return () => { deadline.cancelled++; };
		} } : {}) } as unknown as ConstructorParameters<typeof AttachmentService>[0]);
	const document = (service as unknown as { pdfDocument: PdfDocument }).pdfDocument;
	return document.bind(service);
}
const deadlineDouble = (): Deadline => ({ expire: () => assert.fail("deadline was never armed"), armed: [], cancelled: 0 });
const never = () => new AbortController().signal;
const occurrences = (text: string, needle: string) => text.split(needle).length - 1;
function section(text: string, page: number): string {
	const start = text.indexOf(`[page ${page}: `);
	assert(start >= 0, `missing heading for page ${page}`);
	const next = text.indexOf(`[page ${page + 1}: `);
	return text.slice(start, next < 0 ? undefined : next);
}

export const PDF_BUDGET_GUARDS: readonly { readonly name: string; readonly run: (world: PdfBudgetWorld) => Promise<void> }[] = [
	{ name: "ranged text call returns only the requested page", async run(world) {
		// Given: the real four-page PDF with different text on pages one and three.
		const original = await world.fixture("all");
		// When: the real helper reads page three alone.
		const result = await world.invoke(original, "document.text", { format: "pdf", firstPage: 3, pageLimit: 1 });
		// Then: page one neither appears in the text nor in the coverage.
		assert.equal(result.exit, 0);
		const frame = JSON.parse(result.stdout.trim());
		assert.deepEqual(frame.coverage.pages.map((page: Page) => page.page), [3]);
		assert.match(frame.content[0].text, /NATIVE HEADER 829/);
		assert.doesNotMatch(frame.content[0].text, /NATIVE ORCHID 742/);
	} },
	{ name: "ranged OCR call recognizes only the requested page", async run(world) {
		// Given: the real four-page PDF where only pages two and three are raster scans.
		const original = await world.fixture("all");
		// When: the real helper runs OCR on page one alone.
		const result = await world.invoke(original, "document.ocr", { format: "pdf", firstPage: 1, pageLimit: 1 });
		// Then: the scanned text of later pages is not recognized under this call.
		assert.equal(result.exit, 0);
		const frame = JSON.parse(result.stdout.trim());
		assert.deepEqual(frame.coverage.pages.map((page: Page) => page.page), [1]);
		assert.match(frame.content[0].text, /NATIVE ORCHID 742/);
		assert.doesNotMatch(frame.content[0].text, /BLUE ORCHID SEVEN/);
	} },
	{ name: "vision route labels each page from that page alone", async run(world) {
		// Given: a PDF of text, scan, mixed and blank pages.
		const original = await world.fixture("all");
		// When: the service prepares it without OCR.
		const derived = await subject(world)(original, () => false, never(), () => true);
		// Then: scan and blank pages stay images, and no page carries another page's text.
		assert.deepEqual(derived.pages.map(page => page.representation), ["native-text", "rendered-image", "native-text", "rendered-image"]);
		const { text } = derived.prepared;
		assert.match(section(text, 1), /NATIVE ORCHID 742/);
		assert.doesNotMatch(section(text, 1), /NATIVE HEADER 829/);
		assert.match(section(text, 3), /NATIVE HEADER 829/);
		assert.doesNotMatch(section(text, 3), /NATIVE ORCHID 742/);
		assert.doesNotMatch(section(text, 2), /NATIVE/);
		assert.doesNotMatch(section(text, 4), /NATIVE/);
	} },
	{ name: "OCR route keeps each page's scan under its own heading", async run(world) {
		// Given: the same mixed PDF on a text-only route.
		const original = await world.fixture("all");
		// When: the service runs OCR for every page.
		const derived = await subject(world)(original, () => true, never(), () => true);
		// Then: recognized scan text is under pages two and three and absent from page one.
		const { text } = derived.prepared;
		assert.match(section(text, 2), /BLUE ORCHID SEVEN/);
		assert.match(section(text, 3), /BLUE ORCHID SEVEN/);
		assert.match(section(text, 3), /NATIVE HEADER 829/);
		assert.doesNotMatch(section(text, 1), /BLUE ORCHID SEVEN/);
		assert.doesNotMatch(section(text, 2), /NATIVE ORCHID 742/);
	} },
	{ name: "document deadline kills the running helper and ends preparation", async run(world) {
		// Given: a four-page PDF and a deadline the test controls.
		const original = await world.fixture("all"), deadline = deadlineDouble();
		let currentChecks = 0;
		// When: the deadline fires at the second helper's isolated barrier. Each helper checks
		// isCurrent at admission, isolation and exit, so check five is that exact barrier.
		const pending = subject(world, deadline)(original, () => false, never(), () => {
			if (++currentChecks === 5) deadline.expire();
			return true;
		});
		// Then: one document-level limit of 600s was armed, and no later page ran.
		await assert.rejects(pending, { code: "processing_limit", limit: "total_time" });
		assert.deepEqual(deadline.armed, [600_000]);
		assert.equal(currentChecks, 5);
		assert.equal(deadline.cancelled, 1);
	} },
	{ name: "expired deadline stops the next helper before it starts", async run(world) {
		// Given: a deadline that fires after the first helper has already finished.
		const original = await world.fixture("all"), deadline = deadlineDouble();
		let currentChecks = 0;
		// When: check three, the first helper's exit check, expires the deadline.
		const pending = subject(world, deadline)(original, () => false, never(), () => {
			if (++currentChecks === 3) deadline.expire();
			return true;
		});
		// Then: preparation stops with no admission check for a second helper.
		await assert.rejects(pending, { code: "processing_limit", limit: "total_time" });
		assert.equal(currentChecks, 3);
	} },
	{ name: "finished document cancels its deadline", async run(world) {
		// Given: a one-page PDF and a controlled deadline.
		const original = await world.fixture("text"), deadline = deadlineDouble();
		// When: preparation succeeds.
		const derived = await subject(world, deadline)(original, () => false, never(), () => true);
		// Then: the single timer is released rather than left to fire later.
		assert.deepEqual(derived.pages.map(page => page.page), [1]);
		assert.deepEqual(deadline.armed, [600_000]);
		assert.equal(deadline.cancelled, 1);
	} },
	{ name: "document one byte over the prepared text cap fails typed", async run(world) {
		// Given: the exact prepared size of a real document, and a cap one byte below it.
		const original = await world.fixture("all");
		const size = (await subject(world)(original, () => false, never(), () => true)).prepared.bytes;
		// When: the service gathers the same document under that cap.
		const pending = subject(world, undefined, size - 1)(original, () => false, never(), () => true);
		// Then: the whole document is refused rather than published over its cap.
		await assert.rejects(pending, { code: "processing_limit", limit: "output_bytes" });
	} },
	{ name: "document exactly at the prepared text cap is published whole", async run(world) {
		// Given: a cap equal to the exact prepared size of a real document.
		const original = await world.fixture("all");
		const whole = await subject(world)(original, () => false, never(), () => true);
		// When: the service prepares it under that cap.
		const capped = await subject(world, undefined, whole.prepared.bytes)(original, () => false, never(), () => true);
		// Then: nothing is cut, and the reported size is the real UTF-8 size.
		assert.equal(capped.prepared.text, whole.prepared.text);
		assert.equal(capped.prepared.bytes, Buffer.byteLength(whole.prepared.text));
	} },
	{ name: "default prepared text cap is 20 MiB", async run(world) {
		// Given: a service with no cap option, as production builds it.
		const service = new world.Service({ helper: world.helper } as unknown as ConstructorParameters<typeof AttachmentService>[0]);
		// When: the effective document cap is read.
		const cap = (service as unknown as { preparedTextBytes: number }).preparedTextBytes;
		// Then: it is the C3 budget.
		assert.equal(cap, 20 * 1024 * 1024);
	} },
	{ name: "OCR page longer than one response is read to its end", async run(world) {
		// Given: one real page with about 70 KB of text, more than one 48 KiB response.
		const original = await world.fixture("dense");
		// When: the text-only route prepares it.
		const derived = await subject(world)(original, () => true, never(), () => true);
		// Then: the page is whole, past the first response's 48 KiB.
		assert(derived.prepared.bytes >= 70_000, `prepared only ${derived.prepared.bytes} bytes`);
	} },
	{ name: "OCR route holds a text page's native line once", async run(world) {
		// Given: a real PDF whose first page is selectable text.
		const original = await world.fixture("all");
		// When: the text-only route prepares every page with OCR.
		const { prepared } = await subject(world)(original, () => true, never(), () => true);
		// Then: the page's line appears once, though Vision also read it.
		assert.equal(occurrences(section(prepared.text, 1), "NATIVE ORCHID 742"), 1);
	} },
	{ name: "OCR route holds a mixed page's header once and keeps its scan", async run(world) {
		// Given: a real mixed page with a native header over a scanned body.
		const original = await world.fixture("all");
		// When: the text-only route prepares it.
		const block = section((await subject(world)(original, () => true, never(), () => true)).prepared.text, 3);
		// Then: the header appears once, and OCR adds only the scanned text.
		assert.equal(occurrences(block, "NATIVE HEADER 829"), 1);
		assert.equal(occurrences(block, "BLUE ORCHID SEVEN"), 1);
		assert.match(block, /파란 하늘 문서 확인/);
	} },
	{ name: "OCR route keeps every recognized line of a scanned page", async run(world) {
		// Given: a real scanned page with no native text.
		const original = await world.fixture("all");
		// When: the text-only route prepares it.
		const block = section((await subject(world)(original, () => true, never(), () => true)).prepared.text, 2);
		// Then: OCR supplies all of the page's content.
		assert.match(block, /BLUE ORCHID SEVEN/);
		assert.match(block, /파란 하늘 문서 확인/);
	} },
	{ name: "helper OCR output omits lines native text already holds", async run(world) {
		// Given: a real text page.
		const original = await world.fixture("all");
		// When: the real helper runs OCR on that page alone.
		const result = await world.invoke(original, "document.ocr", { format: "pdf", firstPage: 1, pageLimit: 1 });
		// Then: the OCR section is present and adds no repeat of the native line.
		assert.equal(result.exit, 0);
		const text: string = JSON.parse(result.stdout.trim()).content[0].text;
		assert.match(text, /\[Page 1 OCR\]/);
		assert.equal(occurrences(text, "NATIVE ORCHID 742"), 1);
	} },
];
