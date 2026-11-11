import { AssertionError, strict as assert } from "node:assert";
import { pathToFileURL } from "node:url";
import { GUARDS } from "../../../unit/document-prepare.guards.ts";

const source = process.argv[2];
assert(source);
const modules = await import(pathToFileURL(source).href);
const killedBy: string[] = [];
for (const guard of GUARDS) {
	try { await guard.run(modules); }
	catch (error) {
		if (!(error instanceof AssertionError)) throw error;
		killedBy.push(guard.name);
	}
}
console.log("DOCUMENT_MUTANT_VERDICT", JSON.stringify({ killedBy }));
