import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { supervised } from "../fixtures/mutation.ts";
import { removeTemp } from "../fixtures/mutation-safe.ts";

// Bug 137: a mutant of the supervisor's cleanup list once removed the bun binary. The cleanup code removes only temp dirs
// named zgw-mutant-* under a temp root (/tmp or /var/folders), and it lives outside every mutation region. Decoys stand in
// for system paths; no real system path is ever passed.

function decoys() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "bug137-decoy-")));
	mkdirSync(join(root, "bin"));
	const bun = join(root, "bin", "bun");
	writeFileSync(bun, "#!/bin/sh\nexit 0\n");
	chmodSync(bun, 0o755);
	const temp = join(root, "zgw-mutant-ok");
	mkdirSync(temp);
	const link = join(root, "zgw-mutant-link");
	symlinkSync(join(root, "bin"), link);
	return { root, bun, temp, link, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("bug 137: the supervisor never removes a cleanup path outside a zgw-mutant-* temp dir, not even the command itself", async () => {
	const d = decoys();
	try {
		const child = Bun.spawn(supervised([d.bun], [d.bun, join(d.root, "bin"), d.root, d.link, d.temp]), { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
		expect(await child.exited).toBe(0);
		expect(existsSync(d.bun)).toBe(true);
		expect(existsSync(join(d.root, "bin"))).toBe(true);
		expect(existsSync(d.temp)).toBe(false);
	} finally {
		d.done();
	}
});

test("bug 137: removeTemp removes a zgw-mutant-* temp dir and refuses any other path before touching it", () => {
	const d = decoys();
	try {
		for (const path of [d.bun, join(d.root, "bin"), d.root, d.link, "/", "relative/zgw-mutant-x"]) {
			expect(() => removeTemp(path)).toThrow(/mutation_temp_refused/);
		}
		expect(existsSync(d.bun)).toBe(true);
		removeTemp(d.temp);
		expect(existsSync(d.temp)).toBe(false);
		removeTemp(join(d.root, "zgw-mutant-missing"));
	} finally {
		d.done();
	}
});
