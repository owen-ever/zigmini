import { afterAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MACHINE_GUARDS, restoreDom } from "../../../../../test/unit/attachment-compose.machine.ts";

// reverify-t7 r1: hand-made mutants of the four new discard lines, run against the repository's own state-machine guards.
afterAll(restoreDom);
const here = import.meta.dir, dir = join(here, "reverify-t7-r1-mutants");
mkdirSync(dir, { recursive: true });
const source = readFileSync(join(here, "../../../../../web/attachments.js"), "utf8").replace(/from "\.\//g, 'from "../../../../../../web/');
const FORGET = "record is released best-effort and never deleted here (C8): on failure it stays unbound against the staging quota.\n\t\tforget(draft, item);";
const MUTANTS: Record<string, [string, string]> = {
	"L150-delete-forget": [FORGET, FORGET.replace("forget(draft, item);", "")],
	"L154-discarded-not-done": ['if (latest.state === "discarded") return;', ""],
	"L157-not-found-not-done": ['if ((e?.code ?? e?.message) === "attachment_not_found") return;', ""],
	"L158-delete-notice": ['draft.notice = t("documents.discardFailed"); notify();', ""],
};
for (const [name, [from, to]] of Object.entries(MUTANTS)) test(name, async () => {
	expect(source.split(from).length).toBe(2);
	const file = join(dir, `${name}.js`);
	writeFileSync(file, source.replace(from, to));
	const m = await import(file);
	const killedBy: string[] = [];
	for (const guard of MACHINE_GUARDS) { try { await guard.run(m); } catch { killedBy.push(guard.name); } }
	console.log(`R1_MUTANT ${JSON.stringify({ name, killedBy })}`);
	expect(killedBy.length).toBeGreaterThan(0);
}, 30000);
