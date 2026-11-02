import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Env, runtimeHome, runtimePaths } from "./runtime/paths.ts";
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
최대 32KB입니다. 더 크면 게이트웨이는 이 파일을 쓰지 않습니다. 이런 주석은 지시문에 붙지 않습니다.
-->
`;

export type RulesStatus = "used" | "missing" | "empty" | "too_large" | "unreadable";

/** Improvement 250: the package rule text between these markers is the repository security check duty. */
export const REPO_SECURITY_SECTION = /<!--repo-security-check-->[\s\S]*?<!--\/repo-security-check-->/g;

/** What to drop from the package rules: the repository security check duty while that switch is off. */
export function packageRulesDrop(env: Env = process.env): RegExp | undefined {
	return readVoiceSetting(runtimePaths(env).repoSecurityCheckFile) ? undefined : REPO_SECURITY_SECTION;
}

export function readRulesFile(path: string, drop?: RegExp): { status: RulesStatus; text: string } {
	if (!existsSync(path)) return { status: "missing", text: "" };
	let raw: string;
	try {
		if (statSync(path).size > AGENT_RULES_MAX_BYTES) return { status: "too_large", text: "" };
		raw = readFileSync(path, "utf8");
	} catch {
		return { status: "unreadable", text: "" };
	}
	const text = (drop ? raw.replace(drop, "") : raw).replace(/<!--[\s\S]*?-->/g, "").trim();
	return text === "" ? { status: "empty", text } : { status: "used", text };
}

/** The text to append after the role instructions, and one log line that names the files but never their content. */
export function agentRules(env: Env = process.env, packageFile: string = PACKAGE_RULES_FILE): { text: string; log: string } {
	const sources = [
		{ name: "package", path: packageFile, heading: PACKAGE_RULES_HEADING, drop: packageRulesDrop(env) },
		{ name: "install", path: join(runtimeHome(env), INSTALL_RULES_FILE), heading: INSTALL_RULES_HEADING },
	];
	const parts: string[] = [];
	const notes: string[] = [];
	for (const source of sources) {
		const read = readRulesFile(source.path, "drop" in source ? source.drop : undefined);
		if (read.status === "used") parts.push(`${source.heading}\n\n${read.text}`);
		notes.push(`${source.name}=${read.status === "used" ? `used(${source.path})` : read.status}`);
	}
	return { text: parts.join("\n\n"), log: `agent rules: ${notes.join(" ")}` };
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
