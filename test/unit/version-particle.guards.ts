import { deepStrictEqual } from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

// Bug 881: a Korean particle depends on the last sound of the word before it, so no fixed particle fits every version
// number. Every text is read from its source file, so a new sentence is checked without being listed here.

export const TEXT_ROOTS = ["src", "web/i18n", "android/core/src/main/kotlin/dev/zigmini/core/strings"] as const;

/** A placeholder, a closing quote or bracket, and a particle (also the two-form writing such as (으)로). */
const PARTICLE_AFTER = /(?:\$\{([^{}]*)\}|\{(\w+)\})[)\]'"`]*\(?(?:으\)?로|이|가|은|는|을|를|과|와|로)/g;
/** The placeholder names that hold a version of zigmini or of a package. */
const VERSION_NAME = /version|latest|pinned|engine$|^(?:current|installed|actual|requested|spec|from|to|omo)$/i;

/** The same names used for something else. The reason is the value. */
const NOT_A_VERSION: Readonly<Record<string, string>> = {
	"web/i18n/main.js {current}을": "a model name",
};

export function particlesAfterVersion(text: string): string[] {
	return [...text.matchAll(PARTICLE_AFTER)]
		.filter(([, expression, name]) => VERSION_NAME.test(name ?? expression!.match(/\w+(?=\W*$)/)?.[0] ?? ""))
		.map(([found]) => found);
}

function problems(root: string): string[] {
	return TEXT_ROOTS.flatMap((folder) => readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
		.filter((name) => /\.(?:ts|js|kt)$/.test(name))
		.flatMap((name) => {
			const file = `${folder}/${name.replaceAll("\\", "/")}`;
			return readFileSync(join(root, file), "utf8").split("\n").flatMap((line, index) => particlesAfterVersion(line)
				.filter((found) => !(`${file} ${found}` in NOT_A_VERSION))
				.map((found) => `${file}:${index + 1} ${found}`));
		}));
}

export const GUARDS: readonly Guard<string>[] = [
	{ name: "bug-881-no-text-puts-a-particle-right-after-a-version", run: (root) => {
		deepStrictEqual(problems(root), []);
	} },
];

export const load = async (_src: string, root: string): Promise<string> => root;
