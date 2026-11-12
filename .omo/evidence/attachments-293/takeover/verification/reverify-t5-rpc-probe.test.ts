// Scratch verifier probe: old-shape RPC commands carrying documents, against the real candidate validator.
import { expect, test } from "bun:test";
import { join } from "node:path";
import { engineRoot } from "../../../../../test/fixtures/attachments/engine/candidate.ts";
import { twoPageInput } from "../../../../../test/fixtures/attachments/engine/boundary.ts";

const { rpcCommandPayloadError } = await import(join(engineRoot, "node_modules/@code-yeongyu/senpi/dist/modes/rpc/rpc-input-validation.js"));
const valid = { type: "prompt", message: "", streamingBehavior: "steer", sessionTitlePrompt: "", ...twoPageInput };
const without = (key: string) => Object.fromEntries(Object.entries(valid).filter(([name]) => name !== key));

test("reverify-t5 old RPC shapes", () => {
	const cases: Record<string, unknown> = {
		valid, noClientInputId: without("clientInputId"), noAttachments: without("attachments"), noDocuments: without("documents"),
		attachmentsEmpty: { ...valid, attachments: [] }, documentAsImages: { ...without("documents"), images: valid.documents },
	};
	const seen = Object.fromEntries(Object.entries(cases).map(([label, command]) => [label, rpcCommandPayloadError(command) ?? null]));
	console.log("REVERIFY_T5_RPC", JSON.stringify(seen));
	expect(seen.valid).toBeNull();
	expect(seen.noClientInputId).not.toBeNull();
	expect(seen.noAttachments).not.toBeNull();
	expect(seen.attachmentsEmpty).not.toBeNull();
});
