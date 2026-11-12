import { AssertionError } from "node:assert";
import { pathToFileURL } from "node:url";
import { build, cleanup, fixture, invoke, nativeBuild } from "./native-harness.ts";
import { PDF_BUDGET_GUARDS } from "./pdf-budget-guards.ts";
import type { AttachmentService } from "../../../../src/attachments/service.ts";

const raw = process.argv[2];
if (!raw) throw new Error("usage: pdf-budget-mutant.ts '[{\"path\":...,\"guards\":[...]|null}]'");
const targets = JSON.parse(raw) as { readonly path: string; readonly guards: readonly string[] | null }[];
const verdicts: { readonly path: string; readonly killedBy: readonly string[] }[] = [];
await build();
try {
	const helper = await nativeBuild();
	for (const { path, guards } of targets) {
		const selected = guards ? PDF_BUDGET_GUARDS.filter(guard => guards.includes(guard.name)) : PDF_BUDGET_GUARDS;
		if (guards && selected.length !== guards.length) throw new Error(`unknown guard in ${JSON.stringify(guards)}`);
		const { AttachmentService: Service } = await import(pathToFileURL(path).href) as { AttachmentService: typeof AttachmentService };
		const killedBy: string[] = [];
		for (const guard of selected) {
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
