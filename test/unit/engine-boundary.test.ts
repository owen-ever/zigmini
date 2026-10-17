import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const ROOT = join(import.meta.dir, "../..");
const ALLOWED = ["src/engine/", "host/omo-check/", "host/omo-bridge/model-control.ts",
	"host/omo-bridge/task-control.ts", "host/omo-bridge/continuity-control.ts"];
const transpiler = new Bun.Transpiler({ loader: "ts", minifyWhitespace: true });

/** Check executable code, including string constants and property names, not explanatory comments. */
export function boundaryViolations(root: string): string[] {
	const violations: string[] = [];
	for (const file of new Bun.Glob("{src,host}/**/*.ts").scanSync({ cwd: root })) {
		if (ALLOWED.some((allowed) => allowed.endsWith("/") ? file.startsWith(allowed) : file === allowed)) continue;
		const code = transpiler.transformSync(readFileSync(join(root, file), "utf8"));
		if (/omo-ai|@code-yeongyu\/|@earendil-works\/|senpi/.test(code)) violations.push(file);
	}
	return violations.sort();
}

test("runtime engine dependencies stay behind the Docker-shipped src engine boundary", () => {
	expect(boundaryViolations(ROOT)).toEqual([]);
});

test("file exemptions do not exempt other filenames with the same prefix", () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-engine-boundary-"));
	try {
		mkdirSync(join(root, "host/omo-bridge"), { recursive: true });
		writeFileSync(join(root, "host/omo-bridge/model-control.ts"), 'import "omo-ai";');
		writeFileSync(join(root, "host/omo-bridge/model-control.ts-extra.ts"), 'import "omo-ai";');
		expect(boundaryViolations(root)).toEqual(["host/omo-bridge/model-control.ts-extra.ts"]);
	} finally { rmSync(root, { recursive: true, force: true }); }
});
