// Improvement 996 (work f264ccd4): the new tests on the code before the change. Each has to fail there.
// Run: bun .omo/evidence/chat-bookmark-f264ccd4/red-f264ccd4.ts <a copy of origin/dev with src/ and web/ as it was>
import { join } from "node:path";
import * as bookmark from "../../../test/unit/bookmark.guards.ts";
import * as follow from "../../../test/unit/follow-web.guards.ts";

const root = process.argv[2]!;
let red = 0, all = 0;
const count = (name: string, error: unknown) => {
	all++;
	if (error !== null) red++;
	console.log(`${error === null ? "GREEN" : "RED"} ${name}${error === null ? "" : `: ${String((error as Error).message ?? error).split("\n")[0]!.replaceAll(root, "<before>")}`}`);
};
const tried = async (run: () => unknown) => { try { await run(); return null; } catch (error) { return error; } };
const before = await follow.load("", root);
for (const guard of follow.GUARDS.filter((each) => /^F3[234] /.test(each.name))) count(guard.name, await tried(() => guard.run(before)));
const missing = await tried(() => bookmark.load("", root));
for (const guard of bookmark.GUARDS) count(guard.name, missing);
console.log(`RED_BEFORE ${red}/${all} (${join("origin", "dev")})`);
process.exit(red === all ? 0 : 1);
