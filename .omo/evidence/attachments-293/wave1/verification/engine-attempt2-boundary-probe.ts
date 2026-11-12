import assert from "node:assert/strict";
import { join } from "node:path";
import { engineRoot } from "../../../../../test/fixtures/attachments/engine/candidate.ts";
import { document, attachment, inputId, representation, publicModel, sha } from "../../../../../test/fixtures/attachments/engine/runtime.ts";
import { captureAdapter } from "../../../../../test/fixtures/attachments/engine/payload.ts";

const module = await import(join(engineRoot, "node_modules/@earendil-works/pi-ai/dist/types.js"));
const adapter = await import(join(engineRoot, "node_modules/@earendil-works/pi-ai/dist/api/openai-responses.js"));
const normalized = module.normalizeDocumentInput({ clientInputId: inputId, documents: [document], attachments: [attachment] });
const history = [{ role: "user", origin: "owner-attachment", clientInputId: inputId,
	content: normalized.documents, attachments: normalized.attachments, timestamp: 1 }];
const boundary = { sessionId: "independent-boundary-session", inputId };

// Falsification: the real resolver accepts a rendered-page claim with zero images,
// and the real subscription HTTP adapter sends that omission as a successful request.
const content = [{ type: "text", text: "" }];
const coverage = { totalPages: 1, pages: [{ page: 1, representation: "rendered-image" }] };
const response = { ...representation("pages"), content, coverage,
	payloadSha256: sha(JSON.stringify({ content, coverage })) };
const resolved = await module.resolveDocumentMessages(history,
	{ ...publicModel, provider: "chatgpt-subscription", api: "openai-codex-responses" },
	{ ...boundary, resolve: async () => response });
const sent = await captureAdapter("openai-codex-responses", resolved);
console.log("ENGINE_FALSE_COVERAGE", JSON.stringify({
	response, resolved, outbound: sent.bodies, stopReason: sent.result.stopReason,
	imageBlocks: JSON.stringify(sent.bodies).match(/"type":"input_image"/g)?.length ?? 0,
	modelSemantics: "not tested; successful scripted response is not document comprehension",
}));

// The module's missing abort check is not by itself proof of a provider leak.
// Test the actual adapter with a pre-aborted signal and count real HTTP requests.
let requests = 0;
const arrived = Promise.withResolvers<void>();
const release = Promise.withResolvers<Response>();
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch() {
	requests++;
	arrived.resolve();
	return release.promise;
} });
const selected = { ...publicModel, name: "Independent abort fixture", baseUrl: `http://127.0.0.1:${server.port}/v1` };
try {
	const aborted = new AbortController();
	aborted.abort(new Error("synthetic-already-aborted"));
	const result = await adapter.stream(selected, { messages: [{ role: "user", content: [document], timestamp: 1 }] },
		{ apiKey: "fixture-local-only", maxRetries: 3, transport: "sse", signal: aborted.signal }).result();
	console.log("ENGINE_ABORTED_HTTP", JSON.stringify({ requests, stopReason: result.stopReason, error: result.errorMessage }));
	assert.equal(requests, 0);
	assert.equal(result.stopReason, "aborted");

	// Subscribe before dispatch, then abort exactly after the server receives the request.
	const abort = new AbortController();
	const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(10_000)]);
	const pending = adapter.stream(selected, { messages: [{ role: "user", content: [document], timestamp: 1 }] },
		{ apiKey: "fixture-local-only", maxRetries: 3, transport: "sse", signal }).result();
	await arrived.promise;
	abort.abort(new Error("synthetic-hung-response"));
	release.resolve(Response.json({ error: "synthetic-aborted" }, { status: 500 }));
	const stopped = await pending;
	console.log("ENGINE_HUNG_HTTP", JSON.stringify({ requests, stopReason: stopped.stopReason, error: stopped.errorMessage }));
	assert.equal(requests, 1);
	assert.equal(stopped.stopReason, "aborted");
} finally {
	release.resolve(Response.json({ error: "synthetic-cleanup" }, { status: 500 }));
	server.stop(true);
	console.log("ENGINE_BOUNDARY_CLEANUP", JSON.stringify({ serverStopped: true, childProcesses: 0, temporaryRoots: [] }));
}
