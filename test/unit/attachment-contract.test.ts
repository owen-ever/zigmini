import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import corpus from "../fixtures/attachments/contracts/corpus.json";
import recovery from "../fixtures/attachments/contracts/recovery.json";
import wire from "../fixtures/attachments/contracts/wire.json";
import shipped from "../fixtures/attachments/contracts/schemas.json";
import * as contracts from "../fixtures/attachments/contracts/contracts.ts";
import { accepts } from "../fixtures/attachments/contracts/schema.ts";
import { GUARDS } from "./attachment-contract.guards.ts";

for (const guard of GUARDS) test(`attachment surveillance: ${guard.name}`, () => guard.run(contracts));

test("shipped client JSON schemas match the invoked schemas", () => {
	// Given: machine-consumed client schemas, not prose or prompt text.
	// When: the shipped corpus is compared with the executable definitions.
	const actual: Readonly<Record<string, unknown>> = shipped.contracts;
	// Then: clients and the T1 invocation share the exact contract.
	expect(actual).toEqual(contracts.CONTRACTS);
});

test("four original formats preserve exact bytes and private identity through JSON roundtrip", () => {
	// Given: immutable synthetic original bytes, independently recorded digests and source identities.
	for (const document of corpus.documents) {
		const { original, identity, ...metadata } = document;
		// When: JSON serializes and parses the client metadata and private identity separately.
		const wire: unknown = JSON.parse(JSON.stringify(metadata));
		const privateWire: unknown = JSON.parse(JSON.stringify(identity));
		// Then: metadata stays valid and original identity never needs a public path.
		expect(contracts.validateContract("ownerDocument", wire)).toBe(true);
		expect(contracts.validateContract("privateIdentity", privateWire)).toBe(true);
		expect(wire).toEqual(metadata);
		expect(Buffer.byteLength(original)).toBe(metadata.bytes);
		expect(createHash("sha256").update(original).digest("hex")).toBe(metadata.sha256);
	}
});

test("web and Android can consume the same exact client JSON contracts", () => {
	// Given: a shared fixture used by both future clients.
	for (const [key, value] of Object.entries(corpus.client)) {
		// When: the actual T1 schema receives that payload.
		const allowed = contracts.validateContract(key, value);
		// Then: the payload is accepted without implicit mutation.
		expect(allowed).toBe(true);
	}
});

test("malformed types and missing fields fail instead of being normalized", () => {
	// Given: malformed values for every client action.
	const inputs = [null, [], 1, "reader", {}, { ...corpus.client.read, limit: 0 }, { ...corpus.client.read, view: "native-document" }];
	// When: those values reach the reader boundary.
	const results = inputs.map(value => contracts.validateContract("read", value));
	// Then: no malformed read is accepted.
	expect(results).toEqual(inputs.map(() => false));
});

test("listing can explain empty and oversized files without selecting them", () => {
	// Given: supported-extension files which are visible but disabled by selection bounds.
	const disabled = [0, 10485761].map(size => ({
		entryToken: `entry-${size}`, kind: "disabled", name: "note.txt",
		relativeDisplay: "note.txt", size, selectable: false, reason: size === 0 ? "empty_file" : "too_large",
	}));
	// When: a directory listing returns these rows.
	const allowed = contracts.validateContract("pickerListed", { entries: disabled });
	// Then: clients can display the refusal instead of losing the listing.
	expect(allowed).toBe(true);
});

test("document-only input requires a submission and preserves existing images and references", () => {
	// Given: a Send containing documents, images and canonical reference IDs.
	const data = { ...corpus.client.input.data, images: ["existing.png"], references: [1] };
	const { submissionId: _submission, ...missingSubmission } = data;
	// When: admission shape validation sees both complete and incomplete envelopes.
	const outcomes = [data, missingSubmission, { ...data, attachments: Array(5).fill(data.attachments[0]) }]
		.map(value => contracts.validateContract("input", { ...corpus.client.input, data: value }));
	// Then: only the complete bounded envelope is accepted.
	expect(outcomes).toEqual([true, false, false]);
});

test("encoding selection and revision bounds remain explicit before preparation", () => {
	// Given: the exact approved encoding names and invalid owner choices.
	const encodings = ["utf-8", "utf-16le", "utf-16be", "euc-kr", "cp949", "automatic", "latin1"];
	// When: each explicit choice reaches the prepare shape.
	const outcomes = encodings.map(encoding => contracts.validateContract("prepare", { ...corpus.client.prepare, encoding }));
	// Then: no guessed or unsupported encoding is accepted.
	expect(outcomes).toEqual([true, true, true, true, true, false, false]);
	expect(contracts.validateContract("prepare", { ...corpus.client.prepare, expectedRevision: -1 })).toBe(false);
});

test("schema validation never pretends a stale positive revision is a live CAS proof", () => {
	// Given: two positive revisions with different jobs.
	const old = { expectedRevision: 1, jobGeneration: "70000000-0000-4000-8000-000000000001" };
	const current = { expectedRevision: 2, jobGeneration: "70000000-0000-4000-8000-000000000002" };
	// When: structural validation sees both.
	const outcomes = [old, current].map(value => contracts.validateContract("cas", value));
	// Then: both are shapes; state eligibility still requires the future Store transaction.
	expect(outcomes).toEqual([true, true]);
});

test("helper dispatch separates host selection from nonpath document operations", () => {
	// Given: a sealed document request and a separate authenticated selector operation.
	const base = { version: 1, requestId: "80000000-0000-4000-8000-000000000001" };
	const doc = { ...base, operation: "document.inspect", originalBase64: "JVBERi0xLjQ=", options: { format: "pdf" } };
	// When: the document branch receives a valid request or a selector path option.
	const outcomes = [doc, { ...doc, root: "home" }, { ...doc, options: { format: "pdf", path: "/fixture/private" } },
		{ ...base, operation: "selector.list", root: "home", segments: [], showHidden: false }]
		.map(value => contracts.validateContract("helperRequest", value));
	// Then: document parsing has no filesystem selector privilege.
	expect(outcomes).toEqual([true, false, false, true]);
});

test("unknown schema keys and unknown object fields fail closed", () => {
	// Given: an unknown contract and an extra-field object.
	const schema = { type: "object", properties: {}, required: [], additionalProperties: false } as const;
	// When: the validator sees keys it does not own.
	const outcomes = [contracts.validateContract("constructor", {}), accepts(schema, { arbitrary: true })];
	// Then: neither is treated as an accepted contract.
	expect(outcomes).toEqual([false, false]);
});

test("B2 ready error and late updates retain envelope and draft correlation", () => {
	// Given: client fixtures for ready, error and a late different-draft event.
	// When: each event crosses the JSON wire unchanged.
	const results = recovery.updates.map(event => contracts.validateContract("attachmentUpdated", JSON.parse(JSON.stringify(event))));
	// Then: every well-formed event is consumable; live stale-event routing remains T6.
	expect(results).toEqual([true, true, true]);
});

test("B2 updates reject missing correlation and inconsistent ready state", () => {
	// Given: an otherwise valid ready event.
	const event = recovery.updates[0];
	if (event === undefined) throw new RangeError("update_fixture_missing");
	const { draftId: _draft, ...missingDraft } = event.data;
	const { attachmentId: _attachment, ...missingAttachment } = event.data;
	const { revision: _revision, ...missingRevision } = event.data;
	const invalid = [missingDraft, missingAttachment, missingRevision, { ...event.data, preparation: { revision: 2, state: "error" } }];
	// When: a producer omits correlation or contradicts readiness.
	const results = invalid.map(data => contracts.validateContract("attachmentUpdated", { ...event, data }));
	// Then: clients never receive a structurally ambiguous readiness update.
	expect(results).toEqual([false, false, false, false]);
});

test("B3 identity accepts native signed and unsigned decimal boundaries", () => {
	// Given: Darwin dev_t is Int32, ino_t is UInt64, timespec seconds are signed 64-bit.
	const identity = corpus.documents[0]?.identity;
	if (identity === undefined) throw new RangeError("identity_fixture_missing");
	const inputs = [
		{ ...identity, device: "-2147483648", inode: "18446744073709551615", mtimeNs: "-1", ctimeNs: "0" },
		{ ...identity, device: "2147483647", inode: "0", mtimeNs: "-9223372036854775808000000000", ctimeNs: "9223372036854775807999999999" },
	];
	// When: integer identities roundtrip without conversion to imprecise JSON numbers.
	const results = inputs.map(value => contracts.validateContract("privateIdentity", JSON.parse(JSON.stringify(value))));
	// Then: both sign and all native precision survive.
	expect(results).toEqual([true, true]);
});

test("B3 identity rejects malformed decimals and native integer overflow", () => {
	// Given: invalid syntax and out-of-range device, inode and total-timespec values.
	const identity = corpus.documents[0]?.identity;
	if (identity === undefined) throw new RangeError("identity_fixture_missing");
	const inputs = ["device", "inode", "mtimeNs", "ctimeNs"].flatMap(field =>
		["not-a-number", "../outside", "NaN", "1.5", "1e9", "+1", " 1", "01", "-0", ""].map(value => ({ ...identity, [field]: value })));
	inputs.push({ ...identity, device: "2147483648" }, { ...identity, device: "-2147483649" },
		{ ...identity, inode: "-1" }, { ...identity, inode: "18446744073709551616" },
		{ ...identity, mtimeNs: "-9223372036854775808000000001" }, { ...identity, ctimeNs: "9223372036854775808000000000" });
	// When: each malformed identity crosses the native JSON boundary.
	const results = inputs.map(value => contracts.validateContract("privateIdentity", value));
	// Then: none is accepted or normalized.
	expect(results).toEqual(inputs.map(() => false));
});

test("B4 repeated page images and text blocks remain ordered content", () => {
	// Given: two distinct pages with identical rendered bytes and repeated text.
	const image = { type: "image", mimeType: "image/png", data: "aWRlbnRpY2FsLXBhZ2U=" };
	const text = { type: "text", text: "same page text" };
	const response = {
		originalSha256: "a".repeat(64), representationSha256: "b".repeat(64), view: "pages",
		coverage: { totalPages: 2, pages: [{ page: 1, representation: "rendered-image" }, { page: 2, representation: "rendered-image" }] },
		content: [image, image, text, text, { type: "text", text: "last block" }], truncated: false,
	};
	// When: the owner, artifact and native helper result boundaries receive repeated blocks.
	const results = [
		contracts.validateContract("ownerRead", { attachmentId: corpus.client.read.attachmentId, ...response }),
		contracts.validateContract("artifactRead", { requestId: corpus.client.artifactReadRequest.requestId, artifactId: corpus.client.artifactReadRequest.artifactId, supportedViews: ["pages"], ...response }),
		contracts.validateContract("helperFrame", { requestId: corpus.client.artifactReadRequest.requestId, type: "document.complete",
			originalSha256: response.originalSha256, representationSha256: response.representationSha256, coverage: response.coverage, content: response.content }),
	];
	// Then: no response treats content as a set or rejects repeated pages.
	expect(results).toEqual([true, true, true]);
});

test("B4 duplicate IDs remain invalid in attachment image and reference sets", () => {
	// Given: the same identifier repeated in each actual ID set.
	const data = corpus.client.input.data;
	const invalid = [
		{ ...data, attachments: [data.attachments[0], data.attachments[0]] },
		{ ...data, images: ["same.png", "same.png"] },
		{ ...data, references: [3, 3] },
	];
	// When: those inputs reach admission shape validation.
	const results = invalid.map(value => contracts.validateContract("input", { ...corpus.client.input, data: value }));
	// Then: changing content ordering does not weaken identifier uniqueness.
	expect(results).toEqual([false, false, false]);
});

test("FREEZE owner admission and document RPC history shapes roundtrip losslessly", () => {
	// Given: owner-local DTOs derived from C2-C4 and the existing prompt RPC fields.
	// When: actual schema invocation receives each JSON payload.
	const results = Object.entries(wire.positive).map(([key, value]) =>
		contracts.validateContract(key, JSON.parse(JSON.stringify(value))));
	// Then: all six frozen shapes are accepted without a fake 292 or 294 authority type.
	expect(results).toEqual([true, true, true, true, true, true]);
});

test("FREEZE document boundaries reject inline history bytes and forged authority", () => {
	// Given: wrong variant, path, history inline data, fake proof and absent input correlation.
	// When: malformed payloads reach their actual owner-local schema.
	const results = wire.negative.map(({ key, payload }) => contracts.validateContract(key, payload));
	// Then: none passes as valid document transport or durable history.
	expect(results).toEqual(wire.negative.map(() => false));
});
