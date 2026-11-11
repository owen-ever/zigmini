import { AssertionError } from "node:assert";
import { load, world } from "./world.ts";
import { GUARDS as API } from "../../../unit/attachment-api.guards.ts";
import { GUARDS as ADMISSION } from "../../../unit/attachment-admission.guards.ts";
import { GUARDS as PDF } from "../../../unit/attachment-api-pdf.guards.ts";
import { build, cleanup, nativeBuild } from "../documents/native-harness.ts";

const src = process.argv[2], selected = process.argv[3];
if (!src) throw new Error("mutant_source_required");
const modules = await load(src);
const portable = [...API, ...ADMISSION];
const pdf = PDF.filter(guard => guard.name === selected);
const guards = selected ? portable.filter(guard => guard.name === selected) : portable;
if (guards.length === 0 && pdf.length === 0) throw new Error(`mutant_guard_missing:${selected}`);
const killedBy: string[] = [];
const attempt = async (name: string, run: () => Promise<void>) => {
	try { await run(); }
	catch (error) {
		if (!(error instanceof AssertionError)) throw error;
		killedBy.push(name);
	}
};
for (const guard of guards) await attempt(guard.name, () => guard.run(modules));
if (pdf.length) {
	await build();
	const helper = await nativeBuild();
	for (const guard of pdf) await attempt(guard.name, async () => {
		const w = world(modules, { helper });
		try { await guard.run(w); } finally { w.close(); }
	});
	await cleanup();
}
console.log("ATTACHMENT_MUTANT_VERDICT", JSON.stringify({ killedBy }));
