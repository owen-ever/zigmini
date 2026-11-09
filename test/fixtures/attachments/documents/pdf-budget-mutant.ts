import { AssertionError } from "node:assert";
import { pathToFileURL } from "node:url";
import { build, cleanup, fixture, invoke, nativeBuild } from "./native-harness.ts";
import { PDF_BUDGET_GUARDS } from "./pdf-budget-guards.ts";
import type { AttachmentService } from "../../../../src/attachments/service.ts";

const paths = process.argv.slice(2);
if (paths.length === 0) throw new Error("usage: pdf-budget-mutant.ts <service.ts>...");
const verdicts: { readonly path: string; readonly killedBy: readonly string[] }[] = [];
await build();
try {
	const helper = await nativeBuild();
	for (const path of paths) {
		const { AttachmentService: Service } = await import(pathToFileURL(path).href) as { AttachmentService: typeof AttachmentService };
		const killedBy: string[] = [];
		for (const guard of PDF_BUDGET_GUARDS) {
			try { await guard.run({ Service, helper, fixture, invoke }); }
			catch (error) {
				const typed = error as { code?: unknown };
				if (!(error instanceof AssertionError) && typed.code === undefined) throw error;
				killedBy.push(guard.name);
			}
		}
		verdicts.push({ path, killedBy });
	}
} finally { await cleanup(); }
console.log("PDF_BUDGET_VERDICT", JSON.stringify(verdicts));
// A mutant that leaks its deadline timer must not keep this process alive after its verdict.
process.exit(0);
