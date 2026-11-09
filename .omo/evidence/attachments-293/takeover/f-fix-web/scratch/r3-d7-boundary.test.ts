// Scratch evidence for r3-d7. The default mutation operators do not change relational operators or the limit constant, so these
// hand-written mutants prove the count boundary of the limit notice is watched. Not a product test and not part of any test command.
import { afterAll, expect, test } from "bun:test";
import { AssertionError } from "node:assert";
import { loadSource } from "../../../../../../test/unit/attachment-compose.guards.ts";
import { MACHINE_GUARDS, restoreDom } from "../../../../../../test/unit/attachment-compose.machine.ts";

afterAll(restoreDom);
const LINE = 'draft.items.length < MAX_DOCUMENTS) draft.notice = "";';
const MUTANTS: Record<string, readonly [string, string]> = {
	"< becomes <=": [LINE, 'draft.items.length <= MAX_DOCUMENTS) draft.notice = "";'],
	"< becomes >=": [LINE, 'draft.items.length >= MAX_DOCUMENTS) draft.notice = "";'],
	"< becomes >": [LINE, 'draft.items.length > MAX_DOCUMENTS) draft.notice = "";'],
	"limit 3": ["const MAX_DOCUMENTS = 4;", "const MAX_DOCUMENTS = 3;"],
	"limit 5": ["const MAX_DOCUMENTS = 4;", "const MAX_DOCUMENTS = 5;"],
	"check deleted": ['if (draft.notice === t("documents.limit") && draft.items.length < MAX_DOCUMENTS) draft.notice = "";', ""],
};
test("every hand-written boundary mutant is killed", async () => {
	const source = await Bun.file(new URL("../../../../../../web/attachments.js", import.meta.url)).text();
	const control = await loadSource(source);
	for (const guard of MACHINE_GUARDS) await guard.run(control);
	const results: { label: string; killedBy: string[] }[] = [];
	for (const [label, [before, after]] of Object.entries(MUTANTS)) {
		expect(source.split(before).length).toBe(2);
		const changed = await loadSource(source.replace(before, after));
		const killedBy: string[] = [];
		for (const guard of MACHINE_GUARDS) {
			try { await guard.run(changed); }
			catch (e) { if (!(e instanceof AssertionError)) throw e; killedBy.push(guard.name); }
		}
		results.push({ label, killedBy });
	}
	console.log("ATTACHMENT_D7_BOUNDARY" + JSON.stringify(results));
	expect(results.filter(r => r.killedBy.length === 0)).toEqual([]);
}, 120_000);
