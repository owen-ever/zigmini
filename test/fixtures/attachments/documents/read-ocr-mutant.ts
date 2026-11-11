import { AssertionError } from "node:assert";
import { build, cleanup, nativeBuild } from "./native-harness.ts";
import { READ_OCR_GUARDS, type ReadOcrContext } from "./read-ocr-guards.ts";
import { load as loadApi } from "../api/world.ts";
import { load as loadStore } from "../../../unit/attachment-store.guards.ts";

const raw = process.argv[2];
if (!raw) throw new Error("usage: read-ocr-mutant.ts '[{\"source\":...,\"guards\":[...]|null}]'");
const targets = JSON.parse(raw) as { readonly source: string; readonly guards: readonly string[] | null }[];
const verdicts: { readonly source: string; readonly killedBy: readonly string[] }[] = [];
await build();
try {
	const helper = await nativeBuild();
	for (const { source, guards } of targets) {
		const selected = guards ? READ_OCR_GUARDS.filter(guard => guards.includes(guard.name)) : READ_OCR_GUARDS;
		if (guards && selected.length !== guards.length) throw new Error(`unknown guard in ${JSON.stringify(guards)}`);
		const context: ReadOcrContext = { modules: { ...await loadApi(source), ...await loadStore(source) } as ReadOcrContext["modules"], helper };
		const killedBy: string[] = [];
		for (const guard of selected) {
			let bound: ReturnType<typeof setTimeout> | undefined;
			const expired = new Promise<never>((_, reject) => { bound = setTimeout(() => reject(new AssertionError({ message: "guard bound" })), 8_000); });
			try { await Promise.race([guard.run(context), expired]); }
			catch (error) { killedBy.push(guard.name); if (!(error instanceof AssertionError) && !(error instanceof Error)) throw error; }
			finally { clearTimeout(bound); }
		}
		verdicts.push({ source, killedBy });
	}
} finally { await cleanup(); }
console.log("READ_OCR_VERDICT", JSON.stringify(verdicts));
// A mutant can leave held OCR work pending; its verdict is complete at this line.
process.exit(0);
