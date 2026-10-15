import { GUARDS, type ReleasePack } from "../unit/release-pack.guards.ts";

// Runs every release-pack guard against one mutated copy of scripts/release-pack.ts (argument 1), in its own process so a
// hung or memory-hungry mutant cannot affect the others. Prints "KILLED <guard>: <reason>" (exit 1) or "SURVIVED" (exit 0).

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error)).split("\n")[0];
let mod: ReleasePack;
try {
	mod = await import(process.argv[2]!) as ReleasePack;
} catch (error) {
	console.log(`KILLED load: ${reason(error)}`);
	process.exit(1);
}
for (const guard of GUARDS) {
	try {
		await guard.run(mod);
	} catch (error) {
		console.log(`KILLED ${guard.name}: ${reason(error)}`);
		process.exit(1);
	}
}
console.log("SURVIVED");
process.exit(0);
