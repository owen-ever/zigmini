// Re-registers the unchanged earlier E2 probe, then adds adversarial boundary cases.
import "../../wave1/verification/engine-attempt3-probe.test.ts";
import { expect, test } from "bun:test";
import { join } from "node:path";
import { engineRoot } from "../../../../../test/fixtures/attachments/engine/candidate.ts";
import { inputId, publicModel, png, sha } from "../../../../../test/fixtures/attachments/engine/runtime.ts";
import { twoPageInput } from "../../../../../test/fixtures/attachments/engine/boundary.ts";
import { captureAdapter, AdapterPreparationError } from "../../../../../test/fixtures/attachments/engine/payload.ts";

const ai = await import(join(engineRoot, "node_modules/@earendil-works/pi-ai/dist/types.js"));
const normalized = ai.normalizeDocumentInput(twoPageInput);
const messages = [{ role: "user", origin: "owner-attachment", clientInputId: inputId,
	content: normalized.documents, attachments: normalized.attachments, timestamp: 1 }];
const ocrModel = { ...publicModel, input: ["text"] };
const pagesModel = { ...publicModel, provider: "chatgpt-subscription", api: "openai-codex-responses" };
const source = twoPageInput.documents[0]?.provenance;
const text = "VERIFY_T5_PAGE_ONE\n";
const base = {
	status: "ready", originalSha256: source?.originalSha256, representationSha256: sha(text),
	grantRevision: 9, estimatedTokens: 100, content: [{ type: "text", text }],
	coverage: { totalPages: 2, pages: [{ page: 1, representation: "ocr-text" }] },
	nextCursor: "verify-t5-cursor",
};
type Reply = typeof base | Record<string, unknown>;
const seal = (value: Reply) => {
	const item = value as { content: unknown; coverage: unknown; nextCursor?: unknown };
	return { ...value, payloadSha256: sha(JSON.stringify({ content: item.content, coverage: item.coverage,
		...(item.nextCursor === undefined ? {} : { nextCursor: item.nextCursor }) })) };
};
const resolve = (value: unknown, model: unknown = ocrModel) => ai.resolveDocumentMessages(messages, model, {
	sessionId: "verify-t5", inputId, resolve: async () => value });

async function outcome(api: "openai-responses" | "openai-codex-responses", action: () => Promise<unknown[]>) {
	try {
		const sent = await captureAdapter(api, action);
		return { accepted: true, requests: sent.bodies.length, code: undefined as string | undefined };
	} catch (caught) {
		if (!(caught instanceof AdapterPreparationError)) throw caught;
		return { accepted: false, requests: caught.requests, code: (caught.cause as { code?: string }).code };
	}
}
async function refused(label: string, value: unknown, code: string, model: unknown = ocrModel,
	api: "openai-responses" | "openai-codex-responses" = "openai-responses") {
	const seen = await outcome(api, () => resolve(value, model));
	console.log("VERIFY_T5_REFUSED", JSON.stringify({ label, ...seen }));
	expect(seen).toEqual({ accepted: false, requests: 0, code });
}
async function observe(label: string, value: unknown, model: unknown = ocrModel,
	api: "openai-responses" | "openai-codex-responses" = "openai-responses") {
	const seen = await outcome(api, () => resolve(value, model));
	console.log("VERIFY_T5_OBSERVED", JSON.stringify({ label, ...seen }));
}

test("verify-t5 bad cursors are refused before dispatch", async () => {
	await refused("empty-cursor", seal({ ...base, nextCursor: "" }), "attachment_representation_invalid");
	await refused("numeric-cursor", seal({ ...base, nextCursor: 7 }), "attachment_representation_invalid");
	await refused("null-cursor", seal({ ...base, nextCursor: null }), "attachment_representation_invalid");
	const swapped = { ...seal(base), nextCursor: "verify-t5-swapped-cursor" };
	await refused("cursor-swapped-after-seal", swapped, "attachment_representation_integrity");
}, 30_000);

test("verify-t5 bad digests and grant revisions are refused before dispatch", async () => {
	await refused("short-representation-digest", seal({ ...base, representationSha256: "abc" }), "attachment_representation_invalid");
	await refused("zero-grant-revision", seal({ ...base, grantRevision: 0 }), "attachment_representation_invalid");
	await refused("text-swapped-after-seal", { ...seal(base), content: [{ type: "text", text: "SWAPPED" }] }, "attachment_representation_integrity");
}, 30_000);

test("verify-t5 UTF-8 limit is exact and counted in bytes", async () => {
	const one = (body: string) => seal({ ...base, content: [{ type: "text", text: body }] });
	const atLimit = await outcome("openai-responses", () => resolve(one("a".repeat(49152))));
	expect(atLimit).toMatchObject({ accepted: true, requests: 1 });
	await refused("one-char-over-schema", one("a".repeat(49153)), "attachment_representation_invalid");
	await refused("multibyte-under-char-limit", one("\uac00".repeat(16385)), "attachment_text_limit");
}, 30_000);

test("verify-t5 image route refuses text standing in for rendered pages", async () => {
	const rendered = { totalPages: 2, pages: [{ page: 1, representation: "rendered-image" }] };
	await refused("text-only-for-rendered-page", seal({ ...base, coverage: rendered }),
		"attachment_coverage_incomplete", pagesModel, "openai-codex-responses");
	const corrupt = seal({ ...base, coverage: rendered, content: [{ type: "image", mimeType: "image/png", data: Buffer.from("not-a-png").toString("base64") }] });
	await refused("non-png-bytes", corrupt, "attachment_image_invalid", pagesModel, "openai-codex-responses");
	const ok = seal({ ...base, coverage: rendered, content: [{ type: "image", mimeType: "image/png", data: png.toString("base64") }] });
	expect(await outcome("openai-codex-responses", () => resolve(ok, pagesModel))).toMatchObject({ accepted: true, requests: 1 });
}, 30_000);

test("verify-t5 records boundary behavior the engine cannot or does not judge", async () => {
	await observe("whitespace-only-ocr-text", seal({ ...base, content: [{ type: "text", text: " \n\t " }] }));
	await observe("wrong-but-well-formed-representation-digest", seal({ ...base, representationSha256: "0".repeat(64) }));
	await observe("unexpected-grant-revision", seal({ ...base, grantRevision: 999 }));
	await observe("cursor-on-complete-coverage", seal({ ...base, coverage: { totalPages: 2,
		pages: [{ page: 1, representation: "ocr-text" }, { page: 2, representation: "ocr-text" }] } }));
	await observe("blank-claim-no-image-on-image-route", seal({ ...base, content: [{ type: "text", text: "" }],
		coverage: { totalPages: 2, pages: [{ page: 1, representation: "verified-blank" }] } }), pagesModel, "openai-codex-responses");
	await observe("native-text-no-image-on-image-route", seal({ ...base,
		coverage: { totalPages: 2, pages: [{ page: 1, representation: "native-text" }] } }), pagesModel, "openai-codex-responses");
}, 30_000);
