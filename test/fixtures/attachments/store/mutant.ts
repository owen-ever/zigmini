import { AssertionError } from "node:assert";
import { GUARDS, load } from "../../../unit/attachment-store.guards.ts";

const src = process.argv[2], selected = process.argv[3];
if (!src) throw new Error("mutant_source_required");
const modules = await load(src);
const guards = selected ? GUARDS.filter(guard => guard.name === selected) : GUARDS;
if (guards.length === 0) throw new Error("mutant_guard_missing");
const killedBy: string[] = [];
for (const guard of guards) {
	try { await guard.run(modules); }
	catch (error) {
		if (!(error instanceof AssertionError)) throw error;
		killedBy.push(guard.name);
	}
}
console.log("ATTACHMENT_MUTANT_VERDICT", JSON.stringify({ killedBy }));
