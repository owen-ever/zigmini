import { deepStrictEqual } from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

// Bug 881: a Korean particle depends on the last sound of the word before it, so no fixed particle fits every version
// number. Every text is read from its source file, so a new sentence is checked without being listed here.

export const TEXT_ROOTS = ["src", "web/i18n", "android/core/src/main/kotlin/dev/zigmini/core/strings"] as const;

/** A placeholder, a closing quote or bracket, and a particle (also the two-form writing such as (으)로). */
const PARTICLE_AFTER = /(?:\$\{([^{}]*)\}|\{(\w+)\})[)\]'"`]*\(?(?:으\)?로|이|가|은|는|을|를|과|와|로)/g;
/** A version placeholder that the fixed wording keeps apart with a noun. */
export const KEPT_APART = /(\$\{[\w.]+\}|\{\w+\}) (?=버전|엔진)/g;

// Bug 1015: a list of version names missed every new name, so every placeholder holds a version unless it is listed here.
/** The placeholder names that hold something else, in every file or ("file name") in one. The value is what they hold. */
const NOT_A_VERSION: Readonly<Record<string, string>> = {
	blocked: "a command number",
	code: "an exit code",
	command: "a command line or command number",
	ctx: "a health URL built from the launchd context",
	deadline: "a time",
	decision: "a decision card number",
	due: "a time",
	file: "a file path",
	home: "a folder path",
	id: "a rule or work id",
	items: "a list of background work",
	kind: "a kind of heavy command",
	label: "a launchd service name",
	last: "a time",
	limit: "a memory size",
	mode: "a send mode",
	name: "a file, agent or model name",
	next: "a schema number",
	path: "a file, folder or field path",
	pid: "a process id",
	port: "a port number",
	requestedAt: "a time",
	saved: "a file name",
	schema: "a schema number",
	seq: "a command number",
	services: "service names",
	size: "a memory size",
	slot: "a generation slot",
	state: "a generation state",
	store: "a schema number",
	supported: "a supported schema number",
	tool: "a tool name",
	tz: "a time zone",
	url: "an address",
	wanted: "a port number",
	webPort: "a port number",
	"web/i18n/main.js current": "a model name",
};

function versionParticles(text: string, file = ""): string[] {
	return [...text.matchAll(PARTICLE_AFTER)]
		.filter(([, expression, braced]) => {
			const name = braced ?? expression!.match(/\w+(?=\W*$)/)?.[0] ?? "";
			return !Object.hasOwn(NOT_A_VERSION, name) && !Object.hasOwn(NOT_A_VERSION, `${file} ${name}`);
		})
		.map(([found]) => found);
}

export const particlesAfterVersion = (text: string): string[] => versionParticles(text);

export function textLines(root: string): { file: string; line: number; text: string }[] {
	return TEXT_ROOTS.flatMap((folder) => readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
		.filter((name) => /\.(?:ts|js|kt)$/.test(name)).sort()
		.flatMap((name) => {
			const file = `${folder}/${name.replaceAll("\\", "/")}`;
			return readFileSync(join(root, file), "utf8").split("\n").map((text, index) => ({ file, line: index + 1, text }));
		}));
}

export const GUARDS: readonly Guard<string>[] = [
	{ name: "bug-881-no-text-puts-a-particle-right-after-a-version", run: (root) => {
		deepStrictEqual(textLines(root).flatMap(({ file, line, text }) => versionParticles(text, file)
			.map((found) => `${file}:${line} ${found} - reword so no particle follows, or list the name in NOT_A_VERSION if it is not a version`)), []);
	} },
	{ name: "bug-1015-a-placeholder-kept-apart-from-a-version-noun-counts-as-a-version", run: (root) => {
		deepStrictEqual(textLines(root).flatMap(({ file, line, text }) => [...text.matchAll(KEPT_APART)]
			.filter(([, placeholder]) => versionParticles(`${placeholder}이`, file).length === 0)
			.map(([found]) => `${file}:${line} ${found.trim()} - holds a version here: take the name out of NOT_A_VERSION or reword`)), []);
	} },
];

export const load = async (_src: string, root: string): Promise<string> => root;
