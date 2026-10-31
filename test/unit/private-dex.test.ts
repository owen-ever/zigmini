import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as ps from "../../src/security/repo-scan.ts";
import { hideDexStrings, makeDex } from "../fixtures/private-dex.ts";
import { makeZip } from "./private-strings.guards.ts";
import { GUARDS } from "./private-dex.guards.ts";

for (const guard of GUARDS) test(`private-dex guard: ${guard.name}`, () => guard.run({ ps }));

const email = ["fixture", "mail.invalidmail.org"].join("@");
const pkg = ["fixture", "code", "internal"].join(".");
const metadata = { packageName: pkg, file: "Source.common.kt", getter: "getValue" };
const invalidPrototype = makeDex({ strings: [`${pkg}.<get-value> (${metadata.file}:42)`], metadata });
const prototypeView = new DataView(invalidPrototype.buffer);
prototypeView.setUint16(prototypeView.getUint32(92, true) + 2, 65535, true);
const cases = [
	{ name: "declared source metadata", data: makeDex({ strings: [`${pkg}.<get-value> (${metadata.file}:42)`], metadata }), code: 0 },
	{ name: "real sensitive string", data: makeDex({ strings: [email] }), code: 1 },
	{ name: "truncated DEX", data: makeDex({ strings: [email] }).slice(0, -1), code: 2 },
	{ name: "zero counts", data: hideDexStrings(makeDex({ strings: [email] })), code: 2 },
	{ name: "zero counts with retained map", data: hideDexStrings(makeDex({ strings: [email] }), true), code: 2 },
	{ name: "reference only", data: makeDex({ strings: [`${pkg}.<get-value> (${metadata.file}:42)`], metadata, declaration: "reference" }), code: 1 },
	{ name: "virtual declaration", data: makeDex({ strings: [`${pkg}.<get-value> (${metadata.file}:42)`], metadata, declaration: "virtual" }), code: 0 },
	{ name: "invalid prototype", data: invalidPrototype, code: 2 },
] as const;

for (const fixture of cases) for (const zipped of [false, true]) test(`secret-scan CLI returns ${fixture.code} for ${zipped ? "APK" : "DEX"} with ${fixture.name}`, async () => {
	// Given: a real ZIP and the existing scanner's pack-list input.
	const dir = mkdtempSync(join(tmpdir(), "zgw-dex-cli-"));
	try {
		const name = zipped ? "fixture.apk" : "fixture.dex";
		writeFileSync(join(dir, name), zipped ? makeZip([{ name: "classes.dex", data: fixture.data, deflate: true }]) : fixture.data);
		writeFileSync(join(dir, "pack.txt"), `${name}\n`);
		writeFileSync(join(dir, "private-list"), "fixture-nonmatching-registration\n");
		// When: invoke the actual committed CLI surface, not a mocked scanner.
		const child = Bun.spawn([process.execPath, join(import.meta.dir, "../../scripts/secret-scan.ts"), "--pack", "pack.txt", "--private-list", "private-list"], {
			cwd: dir, stdout: "pipe", stderr: "pipe", timeout: 15_000,
		});
		const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
		// Then: clean, sensitive and malformed inputs have distinct exit contracts.
		expect(code).toBe(fixture.code);
		expect(stdout + stderr).not.toContain(email);
		if (fixture.code === 2) expect(stderr).toContain("private_scan_dex_");
		else {
			const report: unknown = JSON.parse(stdout);
			expect(report).toMatchObject({ counts: { total: fixture.code, failing: fixture.code } });
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
