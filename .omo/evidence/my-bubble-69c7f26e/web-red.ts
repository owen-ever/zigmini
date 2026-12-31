// Improvement 963: the guards of my own message with the rules the web had before (those of an answer). They have to fail.
//   bun .omo/evidence/my-bubble-69c7f26e/web-red.ts
import { join } from "node:path";
import { GUARDS, load } from "../../../test/unit/typed-web.guards.ts";

const now = await load("", join(import.meta.dir, "../../.."));
const answerRules = { typedMarkdown: (markdown: unknown) => markdown } as unknown as typeof now.typed;
for (const [when, modules] of [["before", { ...now, typed: answerRules }], ["after", now]] as const) {
	let failed = 0;
	for (const guard of GUARDS) {
		try {
			await guard.run(modules);
			console.log(`${when} pass ${guard.name}`);
		} catch (error) {
			failed++;
			console.log(`${when} FAIL ${guard.name}: ${String((error as Error).message).split("\n")[0]}`);
		}
	}
	console.log(`WEB_GUARDS ${when} failed=${failed}/${GUARDS.length}`);
}
