import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as BuildModule from "../../host/omo-check/source/build.ts";
import type * as CommandsModule from "../../host/omo-check/source/skill-commands.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 1005: a new computer has no Node.js, so the skill documents of the engine must start their scripts with bun, and a build
// must stop while one of them still needs node.

interface Modules {
	readonly commands: typeof CommandsModule;
	readonly build: typeof BuildModule;
}

export const load = async (_src: string, root: string): Promise<Modules> => ({
	commands: await import(join(root, "host/omo-check/source/skill-commands.ts")) as typeof CommandsModule,
	build: await import(join(root, "host/omo-check/source/build.ts")) as typeof BuildModule,
});

/** The forms of OMO 5.1.188's documents, each with the text a user's agent must get. */
const CHANGED: readonly (readonly [before: string, after: string])[] = [
	['node "$SKILL_DIR/scripts/report-tools.mjs" check "$SESSION_DIR/report.html" > "$SESSION_DIR/defects.json"',
		'bun "$SKILL_DIR/scripts/report-tools.mjs" check "$SESSION_DIR/report.html" > "$SESSION_DIR/defects.json"'],
	['node "<skill-root>/scripts/browser-doctor.mjs" --json', 'bun "<skill-root>/scripts/browser-doctor.mjs" --json'],
	['Inspect with `node "<skill>/scripts/look.mjs" index.html`.', 'Inspect with `bun "<skill>/scripts/look.mjs" index.html`.'],
	["node scripts/visual-qa.mjs tui-check <capture.txt> --cols 80", "bun scripts/visual-qa.mjs tui-check <capture.txt> --cols 80"],
	['node script/qa/web-terminal-visual-qa.mjs --title "TUI Visual QA" \\', 'bun script/qa/web-terminal-visual-qa.mjs --title "TUI Visual QA" \\'],
	['(`node scripts/claim-kinds.mjs --render-doc`)', '(`bun scripts/claim-kinds.mjs --render-doc`)'],
	['if [ -f "$f" ]; then exec node "$f" --hook claude; fi', 'if [ -f "$f" ]; then exec bun "$f" --hook claude; fi'],
	["FILES=$(git ls-files -z | node -e 'let c=0;process.stdin.on(\"data\",d=>c+=d.length)')",
		"FILES=$(git ls-files -z | bun -e 'let c=0;process.stdin.on(\"data\",d=>c+=d.length)')"],
	["NOW=$(node -e 'console.log(Date.now())')", "NOW=$(bun -e 'console.log(Date.now())')"],
	["node -p 'process.platform'", "bun -p 'process.platform'"],
	['node "a.mjs" && node "b.cjs" x|node "c.js";node "d.ts" &node "e.mts"', 'bun "a.mjs" && bun "b.cjs" x|bun "c.js";bun "d.ts" &bun "e.mts"'],
	['A=1 B="$x" node "$SKILL_DIR/x.mjs"\r\n\tnode scripts/y.mjs.\r\n', 'A=1 B="$x" bun "$SKILL_DIR/x.mjs"\r\n\tbun scripts/y.mjs.\r\n'],
];

/** Lines about Node.js itself, and prose with the word: they stay, and the build accepts them. */
const ABOUT_NODE: readonly string[] = [
	"node --version",
	"node --inspect-brk=9229 dist/index.js",
	"node --inspect=9229 --import tsx index.ts     # (no `watch`)",
	"node --enable-source-maps --inspect dist/index.js",
	"node --inspect-brk -r ts-node/register src/index.ts",
	"node --inspect --loader ts-node/esm src/index.ts",
	"tmux send-keys -t debug-server 'node --inspect=9229 --import tsx index.ts' Enter",
	"node inspect 127.0.0.1:9229         # attach to an existing --inspect process",
	"`node --build-sea sea-config.json` and `node --experimental-sea-config sea-config.json` *generate* SEA blobs",
	"kill <recorded-pid> || true                      # node --inspect, recorded PID only",
	"$ node --input-type=module <<'NODE'",
	"## Recovering one node - retry, send, amend",
	"A focused node is one node per claim; node ids and node rules: `+`/`-` apply to a node / edge.",
	"# Node.js / tsx / ts-node / Bun / Deno Debugging",
	"see [node.md](references/runtimes/node.md), not ts-node src/index.ts or actions/setup-node build.js",
	"bun run build.ts --node <node> --npm <npm>",
	"The helpers run under `node` or `bun`.",
	'| nexe | Plaintext JS appended to node binary | spawn("node", args)',
	// Only the word right after node is its script, and three dots are a shortened path, not a folder.
	"A focused node writes one report.js and reads scripts/x.mjs",
	"every node .../reports",
];

/** Ways to start a script that the change does not know: a later OMO release that writes one stops the build. */
const UNKNOWN: readonly string[] = [
	'node\t"scripts/x.mjs"',
	'node  "scripts/x.mjs"',
	"/usr/bin/env node x.mjs",
	'/usr/local/bin/node "x.mjs"',
	"node ./x.mjs",
	"node ./run",
	"node x.mjs",
	"node ../tools/run",
	"node ~/tools/run",
	"node /opt/tools/run",
	"node script/run",
	"node bin/run.js",
	"node $SCRIPT",
	'node "$@"',
	'node "<skill>/bin/cli"',
	"node <skill>/bin/cli",
	"nodejs x.mjs",
	'node.exe "scripts\\x.mjs"',
	'"node" scripts/x.mjs',
	'spawnSync("node", ["x.mjs"])',
	'command: ["node", "-e", code]',
	"node \\\n  scripts/x.mjs",
	"node --no-warnings x.mjs",
	"node --import tsx index.ts",
	"node --require ./setup --max-old-space-size 4096 x.mjs",
	"node --eval 'process.exit(0)'",
	"node --print=process.platform",
	"node -pe 'process.platform'",
	"node -r dotenv/config -e 'x()'",
	"node <<'EOF'",
	"node - <<EOF",
];

/** What the scripts print or say about themselves, in the quoting of their source, and once with escaped quotes. */
const SCRIPT_CHANGED: readonly string[] = [
	`      return 'Run node "<skill-root>/scripts/browser-install.mjs". It installs the CLI.'`,
	`      return \`Ask the user, then run node "<skill-root>/scripts/browser-install.mjs" --browser=<id>.\``,
	`      \`\\nNothing was registered. \${result.humanStep}\\nRe-run: node "<skill-root>/scripts/browser-install.mjs" --browser=<id>\`,`,
	'      return "Run node \\"<skill-root>/scripts/browser-install.mjs\\", then run this again."',
	'// Usage:  node "<skill-root>/scripts/scaffold-plan.mjs" <slug> [--clear]\r',
	'//   node "$SKILL_DIR/scripts/report-tools.mjs" <command> ... && node "${SKILL_DIR}/x.mjs" \`node "<skill>/y.mjs"\`',
];

/** The word node as code, and the messages for people with a checkout of OMO: they stay and are accepted. */
const SCRIPT_CODE: readonly string[] = [
	"#!/usr/bin/env node",
	'visit(node, "x.mjs")',
	'visit(node, "<skill-root>")',
	'const node = "<skill-root>"',
	'if (node) root = "<skill>/scripts"',
	'parent.node + "<skill-root>"',
	'nodeOf("<skill-root>/x.mjs") ?? anode("<skill>") ?? $node + "$SKILL_DIR"',
	'node.path + "<skill-root>"',
	'join("$SKILL_DIRECTORY", node "<skills>/x")',
	"// a node is read long before anything else in the folder of the skill that is named <skill-root>",
	'process.stderr.write("usage: node claim-kinds.mjs --render-doc\\n")',
	"// node packages/shared-skills/stage-omowright-runtime.mjs",
	'// A node of the tree, which a later pass over every file of it reads from "<skill-root>".',
];

/** Forms the change does not know: the build stops at them. */
const SCRIPT_UNKNOWN: readonly string[] = [
	"'Run node <skill-root>/scripts/x.mjs'",
	"'Run node \\'<skill-root>/scripts/x.mjs\\''",
	`"Run node '<skill>/x.mjs'"`,
	'"Run node \\\\\\"<skill>/x.mjs\\\\\\""',
	'\`node \\\`\\${SKILL_DIR}/x.mjs\\\`\`',
	'"first\\nnode \\"<skill-root>/x.mjs\\""',
	'\'node  "<skill-root>/x.mjs"\'',
	'\'node\\t"<skill-root>/x.mjs"\'',
	'\'nodejs "<skill-root>/x.mjs"\'',
	'\'node.exe "<skill-root>\\\\x.mjs"\'',
	'\'/usr/bin/node "<skill-root>/x.mjs"\'',
	'\'node "$SKILL_DIR"/x.mjs\'',
	'\'node --no-warnings --max-old-space-size=4096 "<skill-root>/x.mjs"\'',
	'spawnSync("node", ["<skill-root>/x.mjs"])',
	"'node ' + '\"<skill-root>/x.mjs\"'",
];

const document = (text: string): Uint8Array => new TextEncoder().encode(text);

async function inTemp(run: (folder: string) => void | Promise<void>): Promise<void> {
	const folder = mkdtempSync(join(tmpdir(), "zgw-skill-commands-test-"));
	try {
		await run(folder);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "every form of OMO's documents starts bun, and arguments, quotes and line ends stay", run: ({ commands }) => {
		for (const [before, after] of CHANGED) {
			strictEqual(commands.bunCommands(before), after);
			deepStrictEqual(commands.nodeCommandLines(after), [], after);
		}
		const all = CHANGED.map(([before]) => before).join("\n");
		strictEqual(commands.bunCommands(all), CHANGED.map(([, after]) => after).join("\n"));
	} },
	{ name: "a script that ran before the change is one the build finds", run: ({ commands }) => {
		for (const [before] of CHANGED) strictEqual(commands.nodeCommandLines(before).length > 0, true, before);
		deepStrictEqual(commands.nodeCommandLines('x\nnode "a.mjs" && node "b.mjs"\n\nnode -e 1'), [2, 2, 4]);
		deepStrictEqual(commands.nodeCommandLines('\nnode "a.mjs"'), [2]);
	} },
	{ name: "lines about Node.js itself stay and are accepted", run: ({ commands }) => {
		for (const text of ABOUT_NODE) {
			strictEqual(commands.bunCommands(text), text);
			deepStrictEqual(commands.nodeCommandLines(text), [], text);
		}
		deepStrictEqual(commands.nodeCommandLines(ABOUT_NODE.join("\n")), []);
	} },
	{ name: "the build finds the ways to start a script that the change does not know", run: ({ commands }) => {
		for (const text of UNKNOWN) {
			strictEqual(commands.bunCommands(text), text);
			deepStrictEqual(commands.nodeCommandLines(`first\n${text}`), [2], text);
		}
	} },
	{ name: "only the word node in the known forms is changed", run: ({ commands }) => {
		for (const text of ['ts-node "x.mjs"', 'mynode "x.mjs"', 'nodes "x.mjs"', 'node "$SKILL_DIR/data.json"', "node scripts/x.mjson", "Node scripts/x.mjs", 'bun "x.mjs"', "node -x"]) {
			strictEqual(commands.bunCommands(text), text);
		}
	} },
	{ name: "the next commands a script prints start bun, and nothing else of the script changes", run: ({ commands }) => {
		for (const before of SCRIPT_CHANGED) {
			const after = before.replace(/\bnode(?= )/g, "bun");
			strictEqual(commands.bunScriptCommands(before), after);
			deepStrictEqual(commands.nodeScriptLines(after), [], after);
			strictEqual(commands.nodeScriptLines(before).length > 0, true, before);
		}
		deepStrictEqual(commands.nodeScriptLines(`x\n${SCRIPT_CHANGED.at(-1)}`), [2, 2, 2]);
		deepStrictEqual(commands.nodeScriptLines('\nnode "<skill>/a.mjs"'), [2]);
	} },
	{ name: "node as code and the messages for a checkout of OMO stay and are accepted", run: ({ commands }) => {
		for (const text of SCRIPT_CODE) {
			strictEqual(commands.bunScriptCommands(text), text);
			deepStrictEqual(commands.nodeScriptLines(text), [], text);
		}
		deepStrictEqual(commands.nodeScriptLines(SCRIPT_CODE.join("\n")), []);
	} },
	{ name: "the build finds an escaped or unquoted command of a script that the change does not know", run: ({ commands }) => {
		for (const text of SCRIPT_UNKNOWN) {
			strictEqual(commands.bunScriptCommands(text), text);
			deepStrictEqual(commands.nodeScriptLines(`first\n${text}`), [2], text);
		}
		// "Shortly behind": from nothing up to 40 characters between the word and the placeholder.
		const behind = (between: string) => commands.nodeScriptLines(`node${between}<skill>/x.mjs`);
		deepStrictEqual([behind(""), behind(` ${"a".repeat(38)} `), behind(` ${"a".repeat(39)} `)], [[1], [1], []]);
		const files = new Map(["plugin/skills/a/scripts/x.mjs", "plugin/skills-conditional/b/y.mjs", "plugin/skills/a/x.py", "plugin/skills/a/x.sh",
			"plugin/skills/a/x.mjs.map", "plugin/runtime/x.mjs"].map((path) => [path, document(`#!/usr/bin/env node\n${SCRIPT_UNKNOWN[0]}`)]));
		deepStrictEqual(commands.nodeSkillProblems(files), ["plugin/skills/a/scripts/x.mjs:2", "plugin/skills-conditional/b/y.mjs:2"]);
	} },
	{ name: "a problem names the document and the line, and only skill documents are read", run: ({ commands }) => {
		const text = "secret words\nnode ./x.mjs --token secret";
		const files = new Map(["plugin/skills/a/SKILL.md", "plugin/skills-conditional/b/references/c.md", "plugin/skills/a/scripts/x.mjs", "plugin/skills/a/run.sh",
			"plugin/docs/d.md", "plugin/skills-other/e.md", "README.md", "x/plugin/skills/f.md", "plugin/skills/a/g.mdx"].map((path) => [path, document(text)]));
		deepStrictEqual(commands.nodeSkillProblems(files), ["plugin/skills/a/SKILL.md:2", "plugin/skills-conditional/b/references/c.md:2"]);
	} },
	{ name: "the build changes the skill documents of the omo-ai package and no other file", run: ({ commands, build }) => inTemp((folder) => {
		const command = 'Run `node "$SKILL_DIR/scripts/x.mjs"`.\n';
		const other = { "plugin/skills/a/x.py": command, "plugin/skills/a/x.sh": command, "plugin/docs/d.mjs": command, "plugin/docs/d.md": command, "README.md": command };
		// In a script only a path below the skill's folder says that node starts it: the same words in prose of the script stay.
		const script = 'say(\'node "<skill-root>/x.mjs"\', "node scripts/x.mjs");\n';
		// Bytes that are no UTF-8: a document the change has nothing to do in is not written again.
		const untouched = Uint8Array.of(0x6e, 0x6f, 0xff, 0x0d, 0x0a);
		const tree: Record<string, string | Uint8Array> = { ...other, "plugin/skills/a/SKILL.md": command, "plugin/skills-conditional/b/SKILL.md": command,
			"plugin/skills/a/scripts/x.mjs": script, "plugin/skills/a/binary.md": untouched, "plugin/runtime/ast-grep-mcp/manifest.json": "{}", "package.json": JSON.stringify({ name: "omo-ai" }) };
		for (const [path, content] of Object.entries(tree)) {
			mkdirSync(dirname(join(folder, path)), { recursive: true });
			writeFileSync(join(folder, path), content);
		}
		build.finishOmoPackage(folder, { omo: "5.1.188-zgw.2", senpi: "2026.12.23-4.zgw.2" }, {});
		const text = (path: string) => readFileSync(join(folder, path), "utf8");
		for (const path of ["plugin/skills/a/SKILL.md", "plugin/skills-conditional/b/SKILL.md"]) strictEqual(text(path), command.replace("node", "bun"), path);
		strictEqual(text("plugin/skills/a/scripts/x.mjs"), script.replace('node "<', 'bun "<'));
		for (const path of Object.keys(other)) strictEqual(text(path), command, path);
		deepStrictEqual(new Uint8Array(readFileSync(join(folder, "plugin/skills/a/binary.md"))), untouched);
		deepStrictEqual(commands.nodeSkillProblems(new Map(Object.keys(tree).map((path) => [path, readFileSync(join(folder, path))]))), []);
	}) },
];

const COMMANDS = "host/omo-check/source/skill-commands.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: COMMANDS, anchor: "const SKILL_FILE", lines: 1 },
	{ file: COMMANDS, anchor: "const KNOWN_SCRIPT_NODE", lines: 1 },
	{ file: COMMANDS, anchor: "const SCRIPT_NODE", lines: 1 },
	{ file: COMMANDS, anchor: "export function bunScriptCommands(" },
	{ file: COMMANDS, anchor: "const lineAt", lines: 1 },
	{ file: COMMANDS, anchor: "export function nodeScriptLines(" },
	{ file: COMMANDS, anchor: "const KNOWN_NODE", lines: 1 },
	{ file: COMMANDS, anchor: "const NODE_WORD", lines: 1 },
	{ file: COMMANDS, anchor: "const ARGUMENT", lines: 1 },
	{ file: COMMANDS, anchor: "const SCRIPT", lines: 1 },
	{ file: COMMANDS, anchor: "const EVALUATE", lines: 1 },
	{ file: COMMANDS, anchor: "export function bunCommands(" },
	{ file: COMMANDS, anchor: "function argumentsAt(" },
	{ file: COMMANDS, anchor: "function startsCode(" },
	{ file: COMMANDS, anchor: "export function nodeCommandLines(" },
	{ file: COMMANDS, anchor: "export function useBunInSkills(" },
	{ file: COMMANDS, anchor: "export function nodeSkillProblems(" },
	{ file: "host/omo-check/source/build.ts", anchor: "\tuseBunInSkills(folder);", lines: 1 },
];
const without = (name: string, pattern: RegExp, by = ""): MutationOperator => ({ name, pattern, replace: () => by });
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	without("word-boundary-lost", /\(\?<!\[[^\]]*\]\)/g),
	without("first-place-only", /(?<=\/)g(?=;$)/g),
	without("conditional-skills-lost", /\(-conditional\)\?/g),
	without("any-file-is-a-skill-file", /\(md\|mjs\)\$/g),
	without("scripts-read-as-documents", /path\.endsWith\("\.mjs"\)/g, "false"),
	without("escaped-quote-lost", /\\\\\?(?=")/g),
	without("after-an-escape-lost", /\|\(\?<=\\\\\[nrt\]\)/g),
	without("property-is-a-command", /\(\?!\[\\w\.-\]\)/g),
	without("code-between-allowed", /=,;\)(?=\])/g),
	without("far-behind-counts", /(?<=\{0,)40(?=\})/g, "400"),
	without("options-lost", /\(\?:\[ \\t\]\+--\?\[A-Za-z\]\[\\w-\]\*\(\?:=\[\^\\s"'\]\*\)\?\)\*/g),
	without("quoted-word-lost", /\["'\]\\s\*,\|(?=\(\?:\[)/g),
	without("path-start-not-anchored", /(?<=\/)\^(?=plugin)/g),
	without("variable-lost", /\|\\\$\\w\+/g),
	without("script-folder-lost", /\|scripts\?\\\/\[\\w\.\/-\]\+\\\.\[cm\]\?\[jt\]s\(\?!\\w\|\[\.-\]\\w\)/g),
	without("evaluate-lost", /\|-\[ep\] /g),
	without("longer-name-changed", /\(\?!\\w\|\[\.-\]\\w\)/g),
	without("continued-line-lost", /\|\\\\\\r\?\\n/g),
	without("nodejs-lost", /\(\?:js\)\?/g),
	without("list-element-lost", /\["'\]\\s\*,\\s\*\\\[\?\\s\*\|/g),
	without("inspector-reported", /"--inspect"/g, '"--no-such-option"'),
	without("skills-left-with-node", /^\tuseBunInSkills\(folder\);$/g),
	without("document-not-written", /^\t\tif \(changed !== text\) writeFileSync\(file, changed\);$/g),
];
