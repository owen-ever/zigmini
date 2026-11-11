import { GUARDS, lifecycleModules } from "../../../unit/attachment-lifecycle.guards.ts";

const src = process.argv[2], selected = process.argv[3];
if (!src) throw new Error("mutant_source_required");
const modules = await lifecycleModules(src);
const guards = selected ? GUARDS.filter(guard => guard.name === selected) : GUARDS;
if (guards.length === 0) throw new Error(`mutant_guard_missing:${selected}`);
const killedBy: string[] = [];
let current = "";
const kill = () => { if (current && !killedBy.includes(current)) killedBy.push(current); };
process.on("unhandledRejection", kill);
for (const guard of guards) {
	current = guard.name;
	try { await guard.run(modules); }
	catch { kill(); }
}
console.log("ATTACHMENT_MUTANT_VERDICT", JSON.stringify({ killedBy }));
