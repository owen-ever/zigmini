import { AssertionError } from "node:assert";
import { build, cleanup, nativeBuild } from "./native-harness.ts";
import { READ_OCR_GUARDS, type ReadOcrContext } from "./read-ocr-guards.ts";
import { load as loadApi } from "../api/world.ts";
import { load as loadStore } from "../../../unit/attachment-store.guards.ts";

const sources = process.argv.slice(2);
if (sources.length === 0) throw new Error("usage: read-ocr-mutant.ts <src>...");
const verdicts: { readonly source: string; readonly killedBy: readonly string[] }[] = [];
await build();
try {
	const helper = await nativeBuild();
	for (const source of sources) {
		const context: ReadOcrContext = { modules: { ...await loadApi(source), ...await loadStore(source) } as ReadOcrContext["modules"], helper };
		const killedBy: string[] = [];
		for (const guard of READ_OCR_GUARDS) {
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
