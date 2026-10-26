import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DIAGRAM_FIXTURES } from "./diagram-data.ts";
import type { Guard } from "./mutation.ts";

export async function load(src: string) {
	const references: typeof import("../../src/message-references.ts") = await import(pathToFileURL(join(src, "message-references.ts")).href);
	const store: typeof import("../../src/store.ts") = await import(pathToFileURL(join(src, "store.ts")).href);
	return { ...references, Store: store.Store };
}
type Modules = Awaited<ReturnType<typeof load>>;
function withStore(modules: Modules, run: (store: InstanceType<Modules["Store"]>) => void) {
	const root = mkdtempSync(join(tmpdir(), "zgw-diagram-guard-"));
	const store = new modules.Store(root);
	try {
		store.createConversation("main", "main");
		store.createConversation("other", "other");
		run(store);
	} finally {
		store.close();
		rmSync(root, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "canonical diagram source is unchanged in references",
		run(modules) {
			withStore(modules, (store) => {
				for (const sample of DIAGRAM_FIXTURES) {
					const event = store.appendEvent("main", "message.final", { itemId: sample.id, text: sample.source });
					assert.deepEqual(modules.resolveMessageReferences(store, "main", [event.seq]), [
						{ seq: event.seq, role: "assistant", text: sample.source },
					]);
				}
			});
		},
	},
	{
		name: "unrelated diagram reference is denied",
		run(modules) {
			withStore(modules, (store) => {
				const event = store.appendEvent("other", "message.final", { itemId: "other", text: DIAGRAM_FIXTURES[0].source });
				assert.throws(() => modules.resolveMessageReferences(store, "main", [event.seq]),
					(error: unknown) => error instanceof Error && error.message === "message_reference_unavailable");
			});
		},
	},
	{
		name: "nonmessage diagram event cannot become a reference",
		run(modules) {
			withStore(modules, (store) => {
				const event = store.appendEvent("main", "message.delta", { text: DIAGRAM_FIXTURES[0].source });
				assert.throws(() => modules.resolveMessageReferences(store, "main", [event.seq]),
					(error: unknown) => error instanceof Error && error.message === "message_reference_unavailable");
			});
		},
	},
	{
		name: "diagram user source retains its original role",
		run(modules) {
			withStore(modules, (store) => {
				const source = DIAGRAM_FIXTURES[0].source;
				const event = store.appendEvent("main", "message.user", { text: source, trust: "owner" });
				const references = modules.resolveMessageReferences(store, "main", [event.seq]);
				assert.deepEqual(references, [{ seq: event.seq, role: "user", text: source }]);
				const result = modules.referencedInput("followup", [], references);
				assert.ok(result.text.includes(JSON.stringify(references)));
				assert.deepEqual(result.images, []);
			});
		},
	},
];
