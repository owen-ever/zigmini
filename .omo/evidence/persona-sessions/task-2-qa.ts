import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PersonaFileError, PersonaFileStore } from "../../../src/persona/files.ts";

const home = mkdtempSync(join(tmpdir(), "zgw-persona-task2-qa-"));
try {
	const store = new PersonaFileStore({ ZIGMINI_HOME: home });
	const id = store.create("---\nname: Coach\ndescription: Practice\n---\nRole\n");
	const clone = store.clone(id);
	const listed = store.list();
	strictEqual(listed.length, 2);
	deepStrictEqual(listed.map((row) => row.definition.fields.name).sort(), ["Coach", "Coach 사본"]);
	console.log("HAPPY PASS: create -> clone -> list contains two independent persona ids");
	strictEqual(listed.some((row) => row.id === clone), true);
	const entry = store.trash(id);
	mkdirSync(join(store.root, id));
	throws(() => store.restore(entry), (error: unknown) => error instanceof PersonaFileError && error.code === "exists");
	console.log("FAILURE PASS: restore over existing id refused with code=exists");
	rmSync(join(store.root, id), { recursive: true });
	strictEqual(store.restore(entry), id);
	console.log("ROUND_TRIP PASS: restore succeeds after removing only the empty conflict fixture");
} finally {
	rmSync(home, { recursive: true, force: true });
	console.log("CLEANUP PASS: QA-owned temp home removed; no services or browser started");
}
