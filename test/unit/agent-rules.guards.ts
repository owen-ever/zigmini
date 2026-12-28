import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as RulesModule from "../../src/agent-rules.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as ruleIds from "./agent-rules-ids.guards.ts";

// Mutation guard tests for improvement 117 (agent rules files). They take the module as a parameter so the mutation run
// can execute them against a mutated copy of src/. node:assert is used so a killed mutant does not fail the test.

export type Modules = typeof RulesModule;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent-rules.ts", anchor: "export function readRulesFile" },
	{ file: "src/agent-rules.ts", anchor: "export function agentRules" },
	{ file: "src/agent-rules.ts", anchor: "export function ensureInstallRules" },
];

function withHome(body: (dirs: { home: string; pkg: string }) => void): void {
	const root = mkdtempSync(join(tmpdir(), "zgw-agent-rules-"));
	try {
		const home = join(root, "home");
		mkdirSync(home);
		body({ home, pkg: join(root, "gateway-rules.md") });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "no-files-add-nothing-and-the-log-says-missing", run: (m) => withHome(({ home, pkg }) => {
		const rules = m.agentRules({ ZIGMINI_HOME: home }, pkg);
		strictEqual(rules.text, "");
		strictEqual(rules.log, `agent rules: package=missing install=missing`);
	}) },
	{ name: "package-rules-alone-are-added-under-their-heading", run: (m) => withHome(({ home, pkg }) => {
		writeFileSync(pkg, "  rule A\n");
		const rules = m.agentRules({ ZIGMINI_HOME: home }, pkg);
		strictEqual(rules.text, `${m.PACKAGE_RULES_HEADING}\n\nrule A`);
		strictEqual(rules.log, `agent rules: package=used(${pkg}) install=missing`);
	}) },
	{ name: "both-files-package-first-then-install", run: (m) => withHome(({ home, pkg }) => {
		writeFileSync(pkg, "rule A");
		writeFileSync(join(home, m.INSTALL_RULES_FILE), "rule B\n");
		const rules = m.agentRules({ ZIGMINI_HOME: home }, pkg);
		strictEqual(rules.text, `${m.PACKAGE_RULES_HEADING}\n\nrule A\n\n${m.INSTALL_RULES_HEADING}\n\nrule B`);
		strictEqual(rules.log, `agent rules: package=used(${pkg}) install=used(${join(home, m.INSTALL_RULES_FILE)})`);
	}) },
	// Bug 299: an install item naming a package id replaces that package item; a name the package lacks is logged as unknown.
	{ name: "an-install-replacement-drops-the-package-item-and-an-unknown-id-is-logged", run: (m) => withHome(({ home, pkg }) => {
		writeFileSync(pkg, "1. rule A <!-- id:aaaaaa -->\n2. rule C <!-- id:cccccc -->\n");
		writeFileSync(join(home, m.INSTALL_RULES_FILE), "1. new A <!-- replaces:aaaaaa -->\n2. orphan <!-- replaces:bbbbbb -->\n3. plain\n");
		const rules = m.agentRules({ ZIGMINI_HOME: home }, pkg);
		strictEqual(rules.text.includes("rule A"), false);
		strictEqual(rules.text.includes("2. rule C"), true);
		for (const item of ["1. new A", "2. orphan", "3. plain"]) strictEqual(rules.text.includes(item), true);
		strictEqual(rules.log, `agent rules: package=used(${pkg}) install=used(${join(home, m.INSTALL_RULES_FILE)}) replaced=aaaaaa unknown_ids=bbbbbb`);
	}) },
	{ name: "without-package-rules-an-install-replacement-is-not-reported-as-unknown", run: (m) => withHome(({ home, pkg }) => {
		writeFileSync(join(home, m.INSTALL_RULES_FILE), "1. new A <!-- replaces:aaaaaa -->\n");
		strictEqual(m.agentRules({ ZIGMINI_HOME: home }, pkg).log, `agent rules: package=missing install=used(${join(home, m.INSTALL_RULES_FILE)})`);
	}) },
	{ name: "a-file-over-the-cap-is-skipped-and-one-at-the-cap-is-used", run: (m) => withHome(({ home, pkg }) => {
		const install = join(home, m.INSTALL_RULES_FILE);
		writeFileSync(install, "x".repeat(m.AGENT_RULES_MAX_BYTES + 1));
		deepStrictEqual(m.readRulesFile(install), { status: "too_large", text: "" });
		strictEqual(m.agentRules({ ZIGMINI_HOME: home }, pkg).log, "agent rules: package=missing install=too_large");
		writeFileSync(install, "x".repeat(m.AGENT_RULES_MAX_BYTES));
		deepStrictEqual(m.readRulesFile(install), { status: "used", text: "x".repeat(m.AGENT_RULES_MAX_BYTES) });
	}) },
	{ name: "comments-are-dropped-and-a-comment-only-file-counts-as-empty", run: (m) => withHome(({ home, pkg }) => {
		const install = join(home, m.INSTALL_RULES_FILE);
		writeFileSync(install, m.INSTALL_RULES_TEMPLATE);
		deepStrictEqual(m.readRulesFile(install), { status: "empty", text: "" });
		writeFileSync(install, "<!-- a -->\nrule C\n<!-- b\nc -->\n");
		deepStrictEqual(m.readRulesFile(install), { status: "used", text: "rule C" });
		strictEqual(m.agentRules({ ZIGMINI_HOME: home }, pkg).text, `${m.INSTALL_RULES_HEADING}\n\nrule C`);
	}) },
	{ name: "a-folder-in-place-of-the-file-is-unreadable-not-a-crash", run: (m) => withHome(({ home, pkg }) => {
		mkdirSync(join(home, m.INSTALL_RULES_FILE));
		deepStrictEqual(m.readRulesFile(join(home, m.INSTALL_RULES_FILE)), { status: "unreadable", text: "" });
		strictEqual(m.agentRules({ ZIGMINI_HOME: home }, pkg).text, "");
	}) },
	{ name: "setup-creates-the-empty-install-file-once-and-never-overwrites", run: (m) => withHome(({ home }) => {
		const install = join(home, m.INSTALL_RULES_FILE);
		strictEqual(m.ensureInstallRules(home), true);
		strictEqual(readFileSync(install, "utf8"), m.INSTALL_RULES_TEMPLATE);
		writeFileSync(install, "mine\n");
		strictEqual(m.ensureInstallRules(home), false);
		strictEqual(readFileSync(install, "utf8"), "mine\n");
		ok(existsSync(install));
	}) },
	...borrowed(ruleIds, (rules: Modules) => ({ rules }), "the-shipped-rules-are-the-same-on-windows-with-the-heavy-command-rule-for-sub-tasks-too"),
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "agent-rules.ts")) as Modules;
