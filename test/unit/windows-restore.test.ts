import { expect, test } from "bun:test";
import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { descendsFrom, openFiles } from "../../src/runtime/open-files.ts";
import { GUARDS, load } from "./windows-restore.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(`windows restore: ${guard.name}`, () => guard.run(modules));

/** The real question to Windows; a Mac cannot answer it. */
const onWindows = process.platform === "win32" ? test : test.skip;
onWindows("windows restore: Windows itself names this process while it has a file open and nobody after that", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-held \uc5d4-"));
	try {
		const file = join(dir, "gateway.sqlite");
		writeFileSync(file, "x");
		const fd = openSync(file, "r");
		try {
			const held = openFiles([file]);
			expect(held.holders.map(({ pid }) => pid)).toEqual([process.pid]);
			expect(descendsFrom(process.pid, new Set([process.ppid]), held.parents)).toBe(true);
		} finally {
			closeSync(fd);
		}
		expect(openFiles([file]).holders).toEqual([]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 70_000);
