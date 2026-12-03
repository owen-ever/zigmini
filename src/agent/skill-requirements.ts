import { CATALOG } from "./tool-catalog.ts";

/**
 * Agent isolation todo 19: what a bound skill needs beyond its applied body, derived from the bytes the engine registered and the session
 * bound (its SKILL.md and the markdown files it declares): the engine tools it calls, the children it starts and the QuickJS SDK roots it
 * imports. The inventory id and the output area are the operator's (.omo/drafts/agent-isolation-review-20261114/skill-inventory.md
 * S01-S31). The data is reported with the applied manifest (zgw.agent_skills) so the owner sees which grants a skill would use. It never
 * grants, requests or approves anything: selecting a skill changes no tool exposure, no plan gate and no implementation approval.
 */
export type SkillOutput = "workspace" | "outputs" | "notes" | "none";
export interface SkillRequirement {
	readonly id: string | null;
	readonly resources: "package" | "body";
	readonly tools: readonly string[];
	readonly outputs: readonly SkillOutput[];
	readonly children: readonly string[];
	readonly sdk: readonly { readonly root: string; readonly approved: boolean }[];
	/** script: package scripts run in a restricted launch; sdk: an approved QuickJS SDK; none: tools only. */
	readonly runtime: "script" | "sdk" | "none";
}
/** Where a skill registers: always with the engine, or only when its condition holds (an xAI credential; the memory identity's repo). */
export type SkillRegistration = "engine" | "host" | "xai_credential" | "memory_identity";
export interface SkillEntry { readonly id: string; readonly outputs: readonly SkillOutput[]; readonly registers: SkillRegistration }

const entry = (id: string, outputs: readonly SkillOutput[], registers: SkillRegistration = "engine"): SkillEntry => ({ id, outputs, registers });
/** The inventoried skills by the name the 5.1.79 engine registers (S29 bun-1-4 is registered as bun; S32 eval-integrity is new in 5.1.79). */
export const SKILL_ENTRIES: Readonly<Record<string, SkillEntry>> = {
	"ulw-research": entry("S01", ["workspace"]), "ast-grep": entry("S02", ["outputs"]), frontend: entry("S03", ["outputs"]),
	"dag-library": entry("S04", ["workspace"]), "init-deep": entry("S05", ["outputs"]), "mass-ulw": entry("S06", ["workspace"]),
	"coding-agent-sessions": entry("S07", ["none"]), ultrawork: entry("S08", ["workspace"]), "ulw-loop": entry("S09", ["workspace"]),
	debugging: entry("S10", ["outputs"]), "ultimate-browsing": entry("S11", ["outputs"]), visualize: entry("S12", ["outputs"]),
	"data-scientist": entry("S13", ["outputs"]), browser: entry("S14", ["outputs"]), "visual-qa": entry("S15", ["workspace"]),
	"git-master": entry("S16", ["none"]), "lsp-setup": entry("S17", ["none"]), programming: entry("S18", ["outputs"]),
	"remove-ai-slops": entry("S19", ["outputs"]), "ulw-execute": entry("S20", ["workspace"]), hyperplan: entry("S21", ["workspace"]),
	"give-me-tips": entry("S22", ["none"]), "ulw-plan": entry("S23", ["workspace"]), onboarding: entry("S24", ["none"]),
	"review-work": entry("S25", ["workspace"]), refactor: entry("S26", ["outputs"]), "x-search": entry("S27", ["none"], "xai_credential"),
	"gpt-image-gen": entry("S28", ["outputs"]), bun: entry("S29", ["outputs"]), "computer-use": entry("S30", ["none"], "host"),
	"memory-discipline": entry("S31", ["notes"], "memory_identity"), "eval-integrity": entry("S32", ["outputs"]),
};
/** The QuickJS SDK roots the engine serves to a governed cell (senpi-codemode eval-tool.ts AGENT_SDKS). */
export const APPROVED_SDK_ROOTS: readonly string[] = ["OMO_DAG_SDK_ROOT"];
/** The engine's task child types a skill text may name. */
export const CHILD_TYPES: readonly string[] = ["explore", "librarian", "oracle", "plan-consultant", "plan-reviewer", "omo-native-code-reviewer",
	"omo-native-gate-reviewer", "omo-native-qa-executor"];
const TOOL_NAMES: readonly string[] = [...new Set(CATALOG.map((tool) => tool.exposedName))].filter((name) => /^[a-z][a-z0-9_]*$/.test(name)).sort();
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A tool is called when the text names it in code: `name`, `name(...)`, tool.name(...) or name({...}) / name(key=...).
const toolPatterns = new Map(TOOL_NAMES.map((name) => [name, new RegExp(`\`${escaped(name)}[\`(]|\\btool\\.${escaped(name)}\\s*\\(|\\b${escaped(name)}\\s*\\(\\s*(?:\\{|[a-z_]+\\s*[=:])`)]));
const childPatterns = new Map(CHILD_TYPES.map((name) => [name, new RegExp(`subagent_type\\s*[=:]\\s*["'\`]${escaped(name)}["'\`]|\`${escaped(name)}\``)]));

/** The requirement of a bound skill from its texts (the body first, then its bound markdown files) and its number of bound scripts. */
export function skillRequirement(name: string, texts: readonly string[], resources: number, scripts: number): SkillRequirement {
	const text = texts.join("\n");
	const tools = TOOL_NAMES.filter((tool) => toolPatterns.get(tool)!.test(text));
	const children = CHILD_TYPES.filter((child) => childPatterns.get(child)!.test(text));
	if (/\bcategory\s*[=:]\s*["'`][a-z]/.test(text)) children.push("category");
	if (tools.includes("team_create")) children.push("team");
	const sdk = [...new Set([...text.matchAll(/env\(\s*["'`](OMO_[A-Z0-9_]+)["'`]\s*\)/g)].map((match) => match[1] ?? ""))].sort()
		.map((root) => ({ root, approved: APPROVED_SDK_ROOTS.includes(root) }));
	const known = SKILL_ENTRIES[name];
	return { id: known?.id ?? null, resources: resources > 0 ? "package" : "body", tools, outputs: known?.outputs ?? ["none"], children: children.sort(), sdk,
		runtime: sdk.some((root) => root.approved) ? "sdk" : scripts > 0 ? "script" : "none" };
}
