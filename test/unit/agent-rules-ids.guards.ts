import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as RulesModule from "../../src/agent-rules.ts";
import type * as CliModule from "../../src/cli/rules.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the common rule ids (an install item replaces a package item by its fixed id). The home is a
// temp folder; the production home is never read. node:assert keeps a killed mutant from failing the test file.

export type Modules = { rules: typeof RulesModule; cli: typeof CliModule };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent-rules.ts", anchor: "export function splitRuleItems" },
	{ file: "src/agent-rules.ts", anchor: "export function ruleMapping" },
	{ file: "src/agent-rules.ts", anchor: "export function dropReplaced" },
	{ file: "src/agent-rules.ts", anchor: "export function agentRules" },
	{ file: "src/cli/rules.ts", anchor: "export function rulesCommand" },
	{ file: "src/cli/rules.ts", anchor: "export function unknownRuleIds" },
];

const PKG = "<!-- head -->\n1. <!--id:aaaaaa--> rule one\n   - detail of one\n2. <!--id:bbbbbb--> rule two\n3. <!--id:cccccc--> rule three\n";

/** Runs `body` with process.platform set to `platform`: agentRules takes no platform, because its text is the same on every one. */
function onPlatform<T>(platform: string, body: () => T): T {
	const own = Object.getOwnPropertyDescriptor(process, "platform")!;
	Object.defineProperty(process, "platform", { ...own, value: platform });
	try {
		return body();
	} finally {
		Object.defineProperty(process, "platform", own);
	}
}

function withHome(body: (dirs: { home: string; pkg: string }) => void): void {
	const root = mkdtempSync(join(tmpdir(), "zgw-rule-ids-"));
	try {
		const home = join(root, "home");
		mkdirSync(home);
		const pkg = join(root, "gateway-rules.md");
		writeFileSync(pkg, PKG);
		body({ home, pkg });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function capture(): { out: string[]; err: string[]; deps: { out: (t: string) => void; err: (t: string) => void } } {
	const out: string[] = [];
	const err: string[] = [];
	return { out, err, deps: { out: (t) => out.push(t), err: (t) => err.push(t) } };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "items-split-on-numbered-lines-and-keep-their-detail-lines", run: ({ rules }) => {
		const { head, items } = rules.splitRuleItems(PKG);
		strictEqual(head, "<!-- head -->");
		deepStrictEqual(items.map((i) => [i.number, i.id]), [["1", "aaaaaa"], ["2", "bbbbbb"], ["3", "cccccc"]]);
		strictEqual(items[0]!.raw, "1. <!--id:aaaaaa--> rule one\n   - detail of one");
	} },
	{ name: "an-install-item-with-a-known-id-drops-the-whole-package-item", run: ({ rules }) => withHome(({ home, pkg }) => {
		writeFileSync(join(home, rules.INSTALL_RULES_FILE), "1. <!--replaces:aaaaaa--> my one\n");
		const out = rules.agentRules({ ZIGMINI_HOME: home }, pkg);
		strictEqual(out.text, `${rules.PACKAGE_RULES_HEADING}\n\n2.  rule two\n3.  rule three\n\n${rules.INSTALL_RULES_HEADING}\n\n1.  my one`);
		ok(out.log.endsWith(" replaced=aaaaaa"));
	}) },
	{ name: "the-shipped-rules-are-the-same-on-windows-with-the-heavy-command-rule-for-sub-tasks-too", run: ({ rules }) => withHome(({ home }) => {
		// The shipped file, so a new id of that rule fails here.
		const file = join(import.meta.dir, "../../assets/agent/gateway-rules.md");
		const shipped = (platform: string) => onPlatform(platform, () => rules.agentRules({ ZIGMINI_HOME: home }, file));
		const [mac, windows] = [shipped("darwin"), shipped("win32")];
		const heavy = rules.splitRuleItems(readFileSync(file, "utf8")).items.find((item) => item.id === "3b9f61")!;
		ok(rules.splitRuleItems(windows.text).items.some((item) => item.number === heavy.number && item.raw.includes("`zigmini heavy ")), windows.text);
		ok(windows.subTasks.includes("`zigmini heavy "), windows.subTasks);
		deepStrictEqual(windows, mac);
	}) },
	{ name: "an-item-without-replaces-is-new-and-drops-nothing", run: ({ rules }) => withHome(({ home, pkg }) => {
		writeFileSync(join(home, rules.INSTALL_RULES_FILE), "1. extra\n");
		const out = rules.agentRules({ ZIGMINI_HOME: home }, pkg);
		ok(out.text.includes("rule one\n   - detail of one") && out.text.includes("rule three"));
		ok(out.text.endsWith(`${rules.INSTALL_RULES_HEADING}\n\n1. extra`));
		ok(!out.log.includes("replaced="));
	}) },
	{ name: "an-unknown-id-is-appended-as-new-and-logged", run: ({ rules }) => withHome(({ home, pkg }) => {
		writeFileSync(join(home, rules.INSTALL_RULES_FILE), "1. <!--replaces:dddddd--> old\n");
		const out = rules.agentRules({ ZIGMINI_HOME: home }, pkg);
		ok(out.text.includes("rule one") && out.text.endsWith("1.  old"));
		ok(out.log.endsWith(" unknown_ids=dddddd"));
		deepStrictEqual(rules.ruleMapping(PKG, "1. <!--replaces:dddddd--> old"), [{ number: "1", replaces: "dddddd", state: "unknown_id", target: null }]);
	}) },
	{ name: "without-a-package-file-no-id-is-called-unknown", run: ({ rules }) => withHome(({ home, pkg }) => {
		writeFileSync(join(home, rules.INSTALL_RULES_FILE), "1. <!--replaces:aaaaaa--> mine\n");
		const out = rules.agentRules({ ZIGMINI_HOME: home }, `${pkg}.missing`);
		strictEqual(out.text, `${rules.INSTALL_RULES_HEADING}\n\n1.  mine`);
		ok(out.log.startsWith("agent rules: package=missing install=used(") && !out.log.includes("unknown_ids"));
	}) },
	{ name: "mapping-reports-target-number-and-state-per-item", run: ({ rules }) => {
		deepStrictEqual(rules.ruleMapping(PKG, "4. <!--replaces:cccccc--> x\n5. y"), [
			{ number: "4", replaces: "cccccc", state: "replaces", target: "3" },
			{ number: "5", replaces: null, state: "new", target: null },
		]);
		strictEqual(rules.dropReplaced(PKG, new Set()), PKG);
	} },
	{ name: "cli-lists-number-id-and-first-line", run: ({ cli }) => withHome(({ home, pkg }) => {
		const c = capture();
		strictEqual(cli.rulesCommand([], { home, lang: "en", packageFile: pkg, ...c.deps }), 0);
		deepStrictEqual(c.out, [" 1  aaaaaa  rule one\n", " 2  bbbbbb  rule two\n", " 3  cccccc  rule three\n"]);
	}) },
	{ name: "cli-check-exits-1-on-unknown-ids-and-0-otherwise", run: ({ cli, rules }) => withHome(({ home, pkg }) => {
		const c = capture();
		strictEqual(cli.rulesCommand(["check"], { home, lang: "en", packageFile: pkg, ...c.deps }), 0);
		writeFileSync(join(home, rules.INSTALL_RULES_FILE), "1. <!--replaces:bbbbbb--> a\n2. b\n");
		strictEqual(cli.rulesCommand(["check"], { home, lang: "en", packageFile: pkg, ...c.deps }), 0);
		writeFileSync(join(home, rules.INSTALL_RULES_FILE), "1. <!--replaces:bbbbbb--> a\n2. <!--replaces:eeeeee--> b\n");
		const d = capture();
		strictEqual(cli.rulesCommand(["check"], { home, lang: "en", packageFile: pkg, ...d.deps }), 1);
		ok(d.out[0]!.startsWith(" 1  replaces common 2 (bbbbbb)") && d.out[1]!.includes("unknown id eeeeee"));
		deepStrictEqual(cli.unknownRuleIds(home, pkg), ["eeeeee"]);
		strictEqual(cli.rulesCommand(["bad"], { home, lang: "en", packageFile: pkg, ...d.deps }), 2);
		strictEqual(cli.rulesCommand(["check", "x"], { home, lang: "en", packageFile: pkg, ...d.deps }), 2);
		deepStrictEqual(cli.unknownRuleIds(home, `${pkg}.missing`), []);
		deepStrictEqual(cli.unknownRuleIds(join(home, "none"), pkg), []);
	}) },
	// Work 63902443 (bug 607 sweep): a missing package file ends with exit 2 and one error line, for both forms.
	{ name: "cli-without-a-package-file-exits-2-with-one-error-and-no-output", run: ({ cli }) => withHome(({ home, pkg }) => {
		for (const argv of [[], ["check"]]) {
			const c = capture();
			strictEqual(cli.rulesCommand(argv, { home, lang: "en", packageFile: `${pkg}.missing`, ...c.deps }), 2);
			deepStrictEqual([c.out, c.err.length], [[], 1]);
		}
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> =>
	({ rules: await import(join(src, "agent-rules.ts")), cli: await import(join(src, "cli/rules.ts")) }) as Modules;
