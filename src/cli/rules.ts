import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { INSTALL_RULES_FILE, PACKAGE_RULES_FILE, ruleMapping, splitRuleItems } from "../agent-rules.ts";

/**
 * `zigmini rules` lists the package (common) rule items with their number, fixed id and first line.
 * `zigmini rules check` shows how each item of <home>/rules.md maps onto them: it replaces one (by id), it is new, or it
 * names an id the package no longer has (exit 1). The numbers are only a reading order, never a priority.
 */
export interface RulesDeps {
	readonly home: string;
	readonly lang: "en" | "ko";
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
	readonly packageFile?: string;
}

const TEXT = {
	en: { usage: "Usage: zigmini rules [check]", noPackage: "package rules file not found", noInstall: "no rules.md in this installation: nothing to map",
		replaces: (id: string, target: string) => `replaces common ${target} (${id})`, fresh: "new rule (appended after the common rules)",
		unknown: (id: string) => `unknown id ${id}: appended as a new rule; fix or remove the replaces comment` },
	ko: { usage: "사용법: zigmini rules [check]", noPackage: "공통 규칙 파일이 없습니다", noInstall: "이 설치에 rules.md가 없습니다. 매핑할 항목이 없습니다",
		replaces: (id: string, target: string) => `공통 ${target}번(${id})을 대체`, fresh: "신규 규칙(공통 규칙 뒤에 붙음)",
		unknown: (id: string) => `없는 ID ${id}: 신규로 붙습니다. replaces 주석을 고치거나 지우세요` },
} as const;

function firstLine(raw: string): string {
	const line = raw.split("\n")[0]!.replace(/<!--[\s\S]*?-->/g, "").replace(/^\d+\.\s*/, "").trim();
	return line.length > 60 ? `${line.slice(0, 60)}…` : line;
}

function readText(path: string): string | null {
	return existsSync(path) ? readFileSync(path, "utf8") : null;
}

export function rulesCommand(argv: readonly string[], deps: RulesDeps): number {
	const text = TEXT[deps.lang];
	if (argv.length > 1 || (argv.length === 1 && argv[0] !== "check")) {
		deps.err(`${text.usage}\n`);
		return 2;
	}
	const pkg = readText(deps.packageFile ?? PACKAGE_RULES_FILE);
	if (pkg === null) {
		deps.err(`${text.noPackage}\n`);
		return 2;
	}
	if (argv.length === 0) {
		for (const item of splitRuleItems(pkg).items) deps.out(`${item.number.padStart(2)}  ${item.id ?? "------"}  ${firstLine(item.raw)}\n`);
		return 0;
	}
	const install = readText(join(deps.home, INSTALL_RULES_FILE));
	if (install === null) {
		deps.out(`${text.noInstall}\n`);
		return 0;
	}
	const mapping = ruleMapping(pkg, install);
	for (const entry of mapping) {
		const state = entry.state === "replaces" ? text.replaces(entry.replaces!, entry.target!) : entry.state === "new" ? text.fresh : text.unknown(entry.replaces!);
		deps.out(`${entry.number.padStart(2)}  ${state}\n`);
	}
	return mapping.some((entry) => entry.state === "unknown_id") ? 1 : 0;
}

/** Ids named in rules.md that the package rules no longer have (doctor warns about them). */
export function unknownRuleIds(home: string, packageFile: string = PACKAGE_RULES_FILE): string[] {
	const pkg = readText(packageFile);
	const install = readText(join(home, INSTALL_RULES_FILE));
	if (pkg === null || install === null) return [];
	return ruleMapping(pkg, install).filter((entry) => entry.state === "unknown_id").map((entry) => entry.replaces!);
}
