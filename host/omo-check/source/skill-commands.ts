/**
 * Bug 1005: a new computer has no Node.js, while the gateway always puts Bun on PATH. So the skill documents of the omo-ai package
 * start their scripts with bun, and the build stops while one of them still starts a script with node. Giving bun the name node is
 * no way out: `node --version` would open a prompt and hang.
 *
 * The .mjs scripts of the skills are included, because they print the next command for the agent: a new computer could start the
 * doctor and then fail at the command it names. In a script the word node is also code, so only a command with a path below the
 * skill's folder counts there; a bare file name is a message for people with a checkout of OMO.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PackFiles } from "../../../src/engine/artifact.ts";

const SKILL_FILE = /^plugin\/skills(-conditional)?\/.+\.(md|mjs)$/;
/** `node` as a command in the forms that OMO writes: one blank, then a script in quotes or below script(s)/, or -e / -p. */
const KNOWN_NODE = /(?<![^\s`(|&;])node(?= (?:"[^"\n]*(?:\.[cm]?[jt]s|\$\w+)"|scripts?\/[\w./-]+\.[cm]?[jt]s(?!\w|[.-]\w)|-[ep] ))/g;
/** `node` before a quoted path that starts with the placeholder of the skill's folder, the quote escaped or not. */
const KNOWN_SCRIPT_NODE = /(?<![^\s'"`])node(?= \\?"(?:<skill(?:-root)?>|\$SKILL_DIR|\$\{SKILL_DIR\})\/[^"\n]*")/g;
/** In a script: `node` or `nodejs` with such a placeholder shortly behind it on the same line, and no code (`=` `,` `;` `)`) between them. */
const SCRIPT_NODE = /(?:(?<![\w$.-])|(?<=\\[nrt]))node(?:js)?(?:\.exe)?(?![\w.-])(?:["']\s*,|(?:[ \t]+--?[A-Za-z][\w-]*(?:=[^\s"']*)?)*)[^\n=,;)]{0,40}?(?:<skill(?:-root)?>|\$\{?SKILL_DIR(?!\w))/g;
/*
 * The check knows more ways to write it than the change does: a new way in a later OMO release stops the build, and a person reads
 * it. NODE_WORD is `node` or `nodejs` as a command, a path, a quoted word or the first element of a list, up to its first argument.
 */
const NODE_WORD = /(?<![\w.$-])node(?:js)?(?:\.exe)?(?:["']\s*,\s*\[?\s*|["']?(?:[ \t]|\\\r?\n)+)/g;
/** One argument of a command, which ends with its line, its inline code or the next command. */
const ARGUMENT = /[ \t]*("[^"\n]*"|'[^'\n]*'|[^\s"'`;|&)]+)/y;
/** A script: by the ending of the file, or by the way its path starts (a variable, a folder, a placeholder). */
const SCRIPT = /\.[cm]?[jt]sx?$|^(?:\$|\.{1,2}\/|~?\/[\w$<]|scripts?\/|<[^>]*>\/)/;
const EVALUATE = /^(?:-e|-p|-pe|--eval|--print)(?:=|$)/;

export function bunCommands(text: string): string {
	return text.replace(KNOWN_NODE, "bun");
}

export function bunScriptCommands(text: string): string {
	return text.replace(KNOWN_SCRIPT_NODE, "bun");
}

const lineAt = (text: string, index: number): number => text.slice(0, index).split("\n").length;

/** The arguments from `start` on, without their quotes. */
function argumentsAt(text: string, start: number): string[] {
	const found: string[] = [];
	ARGUMENT.lastIndex = start;
	for (let match = ARGUMENT.exec(text); match !== null; match = ARGUMENT.exec(text)) found.push(match[1]!.replace(/^(["'])(.*)\1$/, "$2"));
	return found;
}

function startsCode(args: readonly string[]): boolean {
	const [first = "", second = ""] = args;
	// The script comes from a here-document.
	if (first.startsWith("<<") || (first === "-" && second.startsWith("<<"))) return true;
	if (!first.startsWith("-")) return SCRIPT.test(first);
	// The inspector is Node.js's own: a line that debugs Node.js is right as it is.
	if (args.some((arg) => arg.startsWith("--inspect"))) return false;
	// With options in front, any later word may be the script.
	return args.some((arg) => EVALUATE.test(arg) || SCRIPT.test(arg));
}

/** The line of every place where node starts a script or -e / -p. */
export function nodeCommandLines(text: string): number[] {
	return [...text.matchAll(NODE_WORD)].filter((match) => startsCode(argumentsAt(text, match.index + match[0].length)))
		.map((match) => lineAt(text, match.index));
}

/** The same for a script, where only a command with a path below the skill's folder counts. */
export function nodeScriptLines(text: string): number[] {
	return [...text.matchAll(SCRIPT_NODE)].map((match) => lineAt(text, match.index));
}

/** Changes the skill documents and scripts of the unpacked omo-ai package in `folder`. */
export function useBunInSkills(folder: string): void {
	for (const path of readdirSync(join(folder, "plugin"), { recursive: true, encoding: "utf8" })) {
		if (!SKILL_FILE.test(`plugin/${path}`)) continue;
		const file = join(folder, "plugin", path);
		const text = readFileSync(file, "utf8");
		const changed = path.endsWith(".mjs") ? bunScriptCommands(text) : bunCommands(text);
		if (changed !== text) writeFileSync(file, changed);
	}
}

/** `path:line` for every place in a skill document or script of the packed omo-ai that still needs node; the line itself is not repeated. */
export function nodeSkillProblems(files: PackFiles): string[] {
	return [...files].filter(([path]) => SKILL_FILE.test(path))
		.flatMap(([path, bytes]) => (path.endsWith(".mjs") ? nodeScriptLines : nodeCommandLines)(new TextDecoder().decode(bytes)).map((line) => `${path}:${line}`));
}
