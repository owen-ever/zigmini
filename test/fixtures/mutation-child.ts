import { AssertionError } from "node:assert/strict";
import type { Guard } from "./mutation.ts";
import { ERROR_PREFIX, LEAF_CHILD_ENV, LEAF_READY, VERDICT_PREFIX } from "./mutation-safe.ts";

// Child of runMutant (bug 121): runs one mutant tree's guards in this process so the parent can SIGKILL a spinning
// mutant. Prints one verdict line; a harness problem (guards module or export missing) prints an error line instead.

interface Input { module: string; guards: string[]; only: string | null; src: string; root: string }

const input = JSON.parse(process.argv[2]!) as Input;
const leaf = process.env[LEAF_CHILD_ENV] === "1";
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error)).split("\n")[0];
const finish = (killedBy: string | null): never => {
	console.log(`\n${VERDICT_PREFIX}${JSON.stringify({ killedBy })}`);
	process.exit(killedBy === null ? 0 : 1);
};
const fail = (message: string): never => {
	console.log(`\n${ERROR_PREFIX}${message}`);
	process.exit(2);
};

const spec = await import(input.module).catch((error: unknown) => fail(`mutation_guards_module: ${input.module}: ${reason(error)}`)) as
	Record<string, unknown> & { load?: (src: string, root: string) => Promise<unknown> };
if (typeof spec.load !== "function") fail(`mutation_guards_load_missing: ${input.module}`);
const guards = input.guards.flatMap((name) => {
	const list = spec[name];
	if (!Array.isArray(list)) return fail(`mutation_guards_export_missing: ${input.module} ${name}`);
	return list as Guard<unknown>[];
}).filter((guard) => input.only === null || guard.name.startsWith(input.only));
if (guards.length === 0) fail(`mutation_guards_missing: ${input.module} ${input.guards.join(",")} only=${input.only}`);

let modules: unknown;
try {
	modules = await spec.load!(input.src, input.root);
} catch (error) {
	if (leaf) fail(`mutation_leaf_load: ${reason(error)}`);
	finish(`load: ${reason(error)}`);
}
if (leaf) console.log(LEAF_READY);
for (const guard of guards) {
	try {
		await guard.run(modules);
	} catch (error) {
		if (leaf && !(error instanceof AssertionError)) fail(`mutation_leaf_guard: ${guard.name}: ${reason(error)}`);
		finish(`${guard.name}: ${reason(error)}`);
	}
}
finish(null);
