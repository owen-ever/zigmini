import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Env, runtimeHome, runtimePaths } from "./runtime/paths.ts";
import { unsupportedFeature } from "./runtime/platform.ts";
import { readVoiceSetting } from "./voice-setting.ts";

/**
 * Improvement 117: the agent rules the bridge appends to the main and work session instructions. The package file
 * changes with an update; `<home>/rules.md` belongs to one installation and no update touches it. A session reads both
 * when its extension loads (a new session, a session rotation, a bridge or update restart); open sessions keep theirs.
 */
export const AGENT_RULES_MAX_BYTES = 32 * 1024;
export const INSTALL_RULES_FILE = "rules.md";
export const PACKAGE_RULES_FILE = fileURLToPath(new URL("../assets/agent/gateway-rules.md", import.meta.url));
export const PACKAGE_RULES_HEADING = "# zigmini gateway rules";
export const INSTALL_RULES_HEADING = "# This installation's rules (they win over the gateway rules above when the two conflict)";

export const INSTALL_RULES_TEMPLATE = `<!--
이 파일은 이 설치에만 쓰는 에이전트 규칙입니다. zigmini 업데이트는 이 파일을 바꾸지 않습니다.
여기에 쓴 내용은 게이트웨이가 main과 작업 세션의 지시문 뒤에 붙입니다. 패키지 규칙과 부딪치면 이 파일이 이깁니다.
새 세션부터 적용됩니다(새 대화, 세션 교체, 브리지 재시작, 업데이트). 이미 열린 세션은 이전 내용을 씁니다.
공통 규칙 항목을 통째로 바꾸려면 이 파일의 항목 안에 replaces:<공통 ID>를 HTML 주석으로 적습니다(여는 표시 <!-- 바로 뒤에 replaces:ID, 그 뒤에 닫는 표시).
공통 항목의 번호·ID·첫 줄은 zigmini rules, 이 파일의 대체 상태는 zigmini rules check로 봅니다.
ID가 없는 항목은 새 규칙으로 뒤에 붙습니다. 공통에 없는 ID를 적으면 새 규칙으로 붙고 doctor가 경고합니다.
최대 32KB입니다. 더 크면 게이트웨이는 이 파일을 쓰지 않습니다. 이런 주석은 지시문에 붙지 않습니다.
-->
`;

export type RulesStatus = "used" | "missing" | "empty" | "too_large" | "unreadable";

/** Improvement 250: the package rule text between these markers is the repository security check duty. */
export const REPO_SECURITY_SECTION = /<!--repo-security-check-->[\s\S]*?<!--\/repo-security-check-->/g;

/** The rule text between these markers is also appended to the first prompt of every sub-task (src/sub-task-rules.ts). */
export const SUB_TASK_SECTION = /<!--sub-tasks-->([\s\S]*?)<!--\/sub-tasks-->/g;

/** What to drop from the package rules: the repository security check duty while that switch is off. */
export function packageRulesDrop(env: Env = process.env): RegExp | undefined {
	return readVoiceSetting(runtimePaths(env).repoSecurityCheckFile) ? undefined : REPO_SECURITY_SECTION;
}

/** A package rule item carries a fixed id comment; it is assigned once and never derived from the text, so editing the text keeps it. */
export const RULE_ID = /<!--\s*id:([0-9a-f]{6})\s*-->/;
/** The package rule that sends heavy commands through `zigmini heavy`. */
const HEAVY_RULE_ID = "3b9f61";
/** An install rule item that names a package rule id replaces that whole package item. */
export const RULE_REPLACES = /<!--\s*replaces:([0-9a-f]{6})\s*-->/;
const ITEM_START = /^\d+\.\s/;

export interface RuleItem {
	readonly number: string;
	readonly id: string | null;
	readonly replaces: string | null;
	readonly raw: string;
}

/** Splits rule text into the lines before the first numbered item and the numbered items; an item runs to the next `N. ` line. */
export function splitRuleItems(raw: string): { head: string; items: RuleItem[] } {
	const head: string[] = [];
	const items: string[][] = [];
	for (const line of raw.split("\n")) {
		if (ITEM_START.test(line)) items.push([line]);
		else if (items.length === 0) head.push(line);
		else items[items.length - 1]!.push(line);
	}
	return {
		head: head.join("\n"),
		items: items.map((lines) => {
			const text = lines.join("\n");
			return { number: lines[0]!.match(/^(\d+)\./)![1]!, id: text.match(RULE_ID)?.[1] ?? null, replaces: text.match(RULE_REPLACES)?.[1] ?? null, raw: text };
		}),
	};
}

function readRaw(path: string): { status: RulesStatus; raw: string } {
	if (!existsSync(path)) return { status: "missing", raw: "" };
	try {
		if (statSync(path).size > AGENT_RULES_MAX_BYTES) return { status: "too_large", raw: "" };
		return { status: "used", raw: readFileSync(path, "utf8") };
	} catch {
		return { status: "unreadable", raw: "" };
	}
}

function finish(status: RulesStatus, raw: string, drop?: RegExp): { status: RulesStatus; text: string } {
	if (status !== "used") return { status, text: "" };
	const text = (drop ? raw.replace(drop, "") : raw).replace(/<!--[\s\S]*?-->/g, "").trim();
	return text === "" ? { status: "empty", text } : { status: "used", text };
}

export function readRulesFile(path: string, drop?: RegExp): { status: RulesStatus; text: string } {
	const read = readRaw(path);
	return finish(read.status, read.raw, drop);
}

export type MappingState = "replaces" | "new" | "unknown_id";

export interface MappingEntry {
	readonly number: string;
	readonly replaces: string | null;
	readonly state: MappingState;
	/** The human number of the replaced package item, when the id is found. */
	readonly target: string | null;
}

/** How each install rule item maps onto the package items: it replaces one, it is new, or it names an id the package no longer has. */
export function ruleMapping(packageRaw: string, installRaw: string): MappingEntry[] {
	const byId = new Map(splitRuleItems(packageRaw).items.filter((item) => item.id !== null).map((item) => [item.id!, item.number]));
	return splitRuleItems(installRaw).items.map((item) => {
		if (item.replaces === null) return { number: item.number, replaces: null, state: "new", target: null };
		const target = byId.get(item.replaces) ?? null;
		return { number: item.number, replaces: item.replaces, state: target === null ? "unknown_id" : "replaces", target };
	});
}

/** The package text without the items an install item replaces (by id). */
export function dropReplaced(packageRaw: string, replaced: ReadonlySet<string>): string {
	const { head, items } = splitRuleItems(packageRaw);
	return [head, ...items.filter((item) => item.id === null || !replaced.has(item.id)).map((item) => item.raw)].join("\n");
}

/** The marked text for sub-tasks: a replaced package item takes its section with it, and the installation's own sections count. */
function subTaskText(pkg: { readonly status: RulesStatus; readonly raw: string }, installRaw: string, replaced: ReadonlySet<string>): string {
	if (pkg.status !== "used") return "";
	return [dropReplaced(pkg.raw, replaced), installRaw]
		.flatMap((raw) => [...raw.matchAll(SUB_TASK_SECTION)].map((match) => match[1]!.replace(/<!--[\s\S]*?-->/g, "").trim()))
		.filter((text) => text !== "")
		.join("\n\n");
}

/**
 * The text to append after the role instructions, the part of it that sub-tasks also get (empty when no rule is marked), and
 * one log line that names the files but never their content.
 */
export function agentRules(env: Env = process.env, packageFile: string = PACKAGE_RULES_FILE, platform: string = process.platform): { text: string; subTasks: string; log: string } {
	const installPath = join(runtimeHome(env), INSTALL_RULES_FILE);
	const pkg = readRaw(packageFile);
	const install = readRaw(installPath);
	const mapping = install.status === "used" && pkg.status === "used" ? ruleMapping(pkg.raw, install.raw) : [];
	const replaced = new Set(mapping.filter((entry) => entry.state === "replaces").map((entry) => entry.replaces!));
	// Improvement 700: Windows refuses `zigmini heavy`, so an agent there must not be told to use it.
	const dropped = unsupportedFeature("heavy", platform) === null ? replaced : new Set([...replaced, HEAVY_RULE_ID]);
	const sources = [
		{ name: "package", path: packageFile, heading: PACKAGE_RULES_HEADING, read: finish(pkg.status, dropReplaced(pkg.raw, dropped), packageRulesDrop(env)) },
		{ name: "install", path: installPath, heading: INSTALL_RULES_HEADING, read: finish(install.status, install.raw) },
	];
	const parts: string[] = [];
	const notes: string[] = [];
	for (const source of sources) {
		if (source.read.status === "used") parts.push(`${source.heading}\n\n${source.read.text}`);
		notes.push(`${source.name}=${source.read.status === "used" ? `used(${source.path})` : source.read.status}`);
	}
	const unknown = mapping.filter((entry) => entry.state === "unknown_id").map((entry) => entry.replaces);
	if (replaced.size > 0) notes.push(`replaced=${[...replaced].join(",")}`);
	if (unknown.length > 0) notes.push(`unknown_ids=${unknown.join(",")}`);
	return { text: parts.join("\n\n"), subTasks: subTaskText(pkg, install.raw, dropped), log: `agent rules: ${notes.join(" ")}` };
}

/** Creates the comment-only `<home>/rules.md` when it does not exist; an existing file is never touched. */
export function ensureInstallRules(home: string): boolean {
	try {
		writeFileSync(join(home, INSTALL_RULES_FILE), INSTALL_RULES_TEMPLATE, { flag: "wx", mode: 0o644 });
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
		throw error;
	}
}
