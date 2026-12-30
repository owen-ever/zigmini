import { closeSync, existsSync, fstatSync, fsyncSync, ftruncateSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, statSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { GatewayHostGuard } from "../../src/gateway-hosts.ts";
import { systemTailscaleAsync } from "../../src/cli/access.ts";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { constants as osConstants, homedir, tmpdir } from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { registerAgentCollaboration, COLLABORATION_TOOLS, CollaborationExtensionError } from "./agent-collaboration.ts";
import { CollaborationSnapshots, peerFileOperations, type NativeFileSdk } from "./agent-collaboration-files.ts";
import type { CollaborationTool } from "./agent-collaboration.ts";
import { AgentContentError, AgentContentFiles, lockFile, type ContentEntry, type ContentVersion } from "../../src/agent/file-core.ts";
import { MEDIA_MAX_BYTES, sniffImage } from "../../src/media.ts";
import { INSTALL_RULES_FILE, INSTALL_RULES_HEADING, packageRulesDrop, PACKAGE_RULES_FILE, PACKAGE_RULES_HEADING, readRulesFile } from "../../src/agent-rules.ts";
import { applyRequestRules, loadRequestRules, type ProviderRequestEvent, TurnInstructions } from "../../src/agent-request-rules.ts";
import { loadEngineSdk } from "../../src/engine/index.ts";
import { validateAgentFields } from "../../src/agent/definition.ts";
import { runtimeHome, runtimePaths } from "../../src/runtime/paths.ts";
import { ATTACHMENT_READ_TOOL, installAttachmentRead, type AttachmentExtension } from "./attachment-read.ts";
import { AsyncLocalStorage } from "node:async_hooks";
import { agentToolGatewayClient, installAgentToolBinding, type AgentToolBindExtension, type AgentToolRoute } from "./agent-tool-permissions.ts";
import { createRestrictedExecutor, installChildFileOperations, installRestrictedExecution, installCodeExecution, runRestrictedCode, type CodeRequest } from "./agent-execution.ts";
import { CodeProject, codeCallArgs, codeWrites, scopeCodeResult } from "./agent-tool-adapters.ts";
import { AsideAdapter, asideBin } from "./agent-aside.ts";
import { AsideTargetRegistry } from "../../src/agent/aside-targets.ts";
import { agentToolOperationId } from "../../src/agent/tool-delivery.ts";
import { authorizeTool, describeTool, exposureOf, heldToolRequest, registrationOf, toolContract, type EngineToolInfo } from "../../src/agent/tool-catalog.ts";
import type { ToolDescriptor } from "../../src/agent/tool-permission-types.ts";
import { ASIDE_DESCRIPTION, ASIDE_PARAMETERS, ASIDE_TOOL, asideAccount, asideExecutor, asidePermits, heldOperation } from "./agent-aside-tool.ts";
import { registerToolRequest, signedToolContext, TOOL_REQUEST_RULES, TOOL_REQUEST_TOOLS } from "./agent-tool-request.ts";
import { agentNamePrompt, agentNicknamePrompt, readAgentPromptName, readPromptProfile, type PromptProfile } from "../../src/profile-prompt.ts";
import { gatewayUrl } from "../../src/runtime/gateway-url.ts";
import { registerOwnedExecution } from "../../src/engine/owned-execution.ts";
import { makeWorkspace, resolveWorkspace, UNBOUND, WORKSPACE_ENTRY, workspaceParts, workspacePath, workspaceWriteDenial, type WorkspaceBinding } from "./agent-skill-workspace.ts";
import { skillRequirement, type SkillRequirement, unapprovedSdkRoots } from "../../src/agent/skill-requirements.ts";

type Entry = { readonly type: string; readonly customType?: string; readonly data?: Record<string, unknown> };
// Engine 5.1.188 reads entries asynchronously, 5.1.79 synchronously (work 0d5f1d7d): every read is awaited.
type Context = { readonly cwd: string; getSystemPrompt(): string; readonly sessionManager: { getSessionId(): string; getEntries?(): readonly Entry[] | Promise<readonly Entry[]> }; readonly model?: unknown; readonly thinkingLevel?: string; readonly ui: {
	notify(message: string, level: "warning"): void;
	select(title: string, options: string[], opts?: { toolCallId?: string }): Promise<string | undefined>;
} };
type ToolCall = { readonly toolName: string; readonly toolCallId: string; readonly input: Record<string, unknown> };
type Block = { readonly block: true; readonly reason: string };
type Skill = { readonly name: string; readonly filePath: string; readonly baseDir?: string; readonly sourceInfo?: { readonly source?: string; readonly scope?: string } };
type Start = { readonly systemPrompt: string; readonly systemPromptOptions: { readonly skills?: readonly Skill[] } };
type Events = {
	session_start: unknown; session_shutdown: unknown; before_agent_start: Start;
	before_provider_request: ProviderRequestEvent; tool_call: ToolCall;
	tool_result: { readonly toolCallId: string; readonly isError: boolean; readonly toolName?: string; readonly content?: unknown; readonly details?: unknown };
	input: { readonly text: string; readonly inputId?: string }; agent_end: unknown; agent_settled: unknown; session_abort: unknown;
	tool_execution_end: { readonly toolCallId: string; readonly toolName: string; readonly result: unknown; readonly isError: boolean };
};
interface ExtensionApi {
	readonly sessionKind: string;
	readonly sessionContext: Readonly<Record<string, string>>;
	readonly rpc: { emit(name: string, data: unknown): void; handle(name: string, handler: (data: unknown) => unknown): void };
	/** The session's extension bus (the engine's built-in extensions and the session listen on it). */
	readonly events: { emit(channel: string, data: unknown): void };
	on<K extends keyof Events>(event: K, handler: (event: Events[K], ctx: Context) => unknown, options?: { previewSafe: boolean }): void;
	setActiveTools(names: string[]): void;
	getCommands(): readonly { readonly name: string; readonly source: string; readonly sourceInfo?: unknown }[];
	appendEntry(name: string, data: unknown): void;
	registerTool(tool: HistoryTool): void;
	getAllTools?(): readonly { readonly name: string; readonly parameters?: unknown; readonly sourceInfo?: EngineToolInfo["sourceInfo"] }[];
	registerFilesystemPolicy(policy: { check(request: { operation: string; canonicalPath: string; toolName?: string }): { allow: true } | { allow: false; reason: string } }): void;
}
type HistoryTool = {
	name: string; label: string; description: string; parameters: unknown;
	execute(id: string, params: Record<string, unknown>, signal: AbortSignal | undefined, update?: unknown, ctx?: unknown): Promise<unknown>;
};
type Edit = { readonly oldText: string; readonly newText: string };
/** The runtime supplies this public SDK. Tests use the same native editor, not a replacement algorithm. */
export interface AgentSdk extends NativeFileSdk {
	createEditTool(cwd: string, options: { operations: {
		readFile(path: string): Promise<Buffer>; writeFile(path: string, content: string): Promise<void>; access(path: string): Promise<void>;
	} }): { execute(id: string, input: { path: string; edits: Edit[] }): Promise<unknown> };
}
const BASE_TOOLS = ["read", "write", "edit", "ask_user_question", "zgw_agent_history_search"];
/** The engine's execution tools (catalog class restricted_exec): a managed agent may ask for them; they run only in the restricted executor. */
export const RESTRICTED_EXEC_TOOLS: readonly string[] = ["bash", "powershell", "eval", "monitor"];
export const MEMORY_CAP_MESSAGE = "MEMORY.md를 요약해 줄인 뒤 다시 쓰세요.";
const DAILY_RULES = "Record each day's facts, results and decisions chronologically in notes/daily/YYYY-MM-DD.md (KST). " +
	"Keep only long-lived preferences, established facts and ongoing goals summarized in MEMORY.md; do not copy daily logs into it.";
// The session cwd is knowledge/, so these paths are relative to it.
export const RESEARCH_RULES = "When you research on the web, write the results to notes/companies/<company>.md " +
	"(other topics notes/research/<topic>.md) and put each source URL on the line of the fact it supports.";
export const WRITE_SCOPE_REASON = "agent_write_outside_outputs: Write result files under outputs/ and notes under notes/.";
/** Todo 19 (F6): what a collaboration peer request reads from the knowledge folder (its outputs are the request's own, never public). */
export const PEER_READABLE = ["source", "notes", "MEMORY.md"] as const;
export const PEER_CODE_WRITE_REASON = "agent_code_peer_write_refused: A collaboration request edits files only in its own outputs, with the write tool.";
/**
 * C1: daily-note and research write instructions (and the daily reminder) ask for writes. A managed agent (the Hub pushed a
 * policy) gets them only while write or edit is granted; a legacy agent keeps them.
 */
export function writeInstructionsAllowed(granted: { readonly revision: number; readonly names: readonly string[] }): boolean {
	return granted.revision < 1 || granted.names.includes("write") || granted.names.includes("edit");
}
/**
 * PV-13/D20: the knowledge listing and the MEMORY snapshot show the model knowledge contents, so a managed agent gets them only
 * while its applied policy exposes read (294 C1). An unmanaged (legacy) session keeps them.
 */
export function knowledgeDisclosureAllowed(granted: { readonly names: readonly string[] }, managed: boolean): boolean {
	return !managed || granted.names.includes("read");
}
/**
 * The engine's dispatch identity of a registered tool (permission-system/dispatch-metadata.js getDispatchIdentity, which every loaded
 * instance of that module publishes for this extension): for an MCP server tool its operation JSON [server, tool]. Each instance knows
 * only the schemas registered through it (a WeakMap keyed by the schema object: any other value, a primitive included, answers undefined),
 * so the first one that knows this schema object answers. Undefined on an engine that does not publish it.
 */
function dispatchIdentity(parameters: unknown): EngineToolInfo["identity"] | undefined {
	const lookups = (globalThis as unknown as Record<symbol, ReadonlySet<(parameters: unknown, input: object) => EngineToolInfo["identity"] | undefined> | undefined>)[Symbol.for("zgw.toolDispatchIdentity")];
	return [...lookups ?? []].map((lookup) => lookup(parameters, {})).find((identity) => identity !== undefined);
}
/**
 * Makes `names` the source of `session`'s whole active tool set: the engine reads it in every setActiveToolsByName (an MCP registration,
 * a tool search or lazy activation, a registry refresh), so nothing activates a tool this agent may not hold and a granted tool that
 * registers later becomes active at its registration. The returned function removes it unless another source replaced it.
 */
export function installActiveTools(session: object, names: () => string[]): () => void {
	const store = globalThis as unknown as Record<symbol, WeakMap<object, () => string[]> | undefined>;
	const registry = store[Symbol.for("zgw.agentActiveTools")] ??= new WeakMap();
	registry.set(session, names);
	return () => { if (registry.get(session) === names) registry.delete(session); };
}
/** T05/BC8: the most files (body included) and bytes one skill binds; a larger package is not bound. */
export const SKILL_LIMITS = { files: 256, bytes: 16 * 1024 * 1024 } as const;
/**
 * The state of one allowed skill in the applied manifest. ready and missing_resource are usable (missing_resource names the declared
 * files that did not exist when bound); changed (bytes on disk differ from the bound ones), rebound (the name is now registered to
 * another file), unavailable (no registration), untrusted (a project/knowledge registration or a body outside its package), over_cap,
 * pending (no registry with locations yet) and missing_sdk (F4-B3: its bound texts import an SDK root a registered agent is never
 * given, so its own workflow cannot run) are not.
 */
export type SkillState = "ready" | "missing_resource" | "missing_sdk" | "changed" | "rebound" | "unavailable" | "untrusted" | "over_cap" | "pending";
/** A skill registration as the engine reports it (getCommands sourceInfo or before_agent_start systemPromptOptions.skills). */
export interface SkillRegistration { readonly name: string; readonly filePath: string; readonly baseDir?: string; readonly source?: string; readonly scope?: string }
/** One declared file of a bound skill: its path in the package, the canonical original, its digest and the read-only snapshot copy. */
export interface SkillResource { readonly path: string; readonly source: string; readonly digest: string; readonly snapshot: string }
export interface SkillBinding {
	readonly name: string; readonly origin: { readonly source: string | null; readonly scope: string | null };
	readonly filePath: string; readonly packageRoot: string; readonly digest: string; readonly text: string;
	/** The digest of the engine's mcp.json sidecar next to the body, or null; bound so a changed server declaration is seen. */
	readonly sidecar: string | null;
	readonly resources: readonly SkillResource[]; readonly missing: readonly string[]; readonly refused: readonly string[];
	/** Todo 19: the tools, children and SDK roots the bound texts name (src/agent/skill-requirements.ts); it grants nothing. */
	readonly requirement: SkillRequirement;
}
export interface SkillManifest { readonly root: string; readonly bindings: ReadonlyMap<string, SkillBinding>; readonly unbound: ReadonlyMap<string, SkillState>; readonly digest: string }
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/**
 * The files a skill text declares: markdown link targets (relative to the file that links them) and code spans that name a path under
 * one of the package's top folders (relative to the package root), without fragments or queries. URLs and anchors are not files.
 */
export function skillReferences(text: string): { readonly target: string; readonly link: boolean }[] {
	const found: { target: string; link: boolean }[] = [];
	const add = (raw: string, link: boolean) => {
		const target = raw.replace(/[#?].*$/, "");
		if (target !== "" && !SCHEME.test(target)) found.push({ target, link });
	};
	for (const match of text.matchAll(/\]\(\s*<?([^)\s>]+)>?/g)) add(match[1] ?? "", true);
	for (const match of text.matchAll(/`([^`\s]+\/[^`\s]+)`/g)) add(match[1] ?? "", false);
	// Todo 19: a script command names its file from the skill's own folder (`node "<skill-root>/scripts/x.mjs"`, "$SKILL_DIR/scripts/x.mjs").
	for (const match of text.matchAll(/(?:<skill-root>|<skill-dir>|\$\{SKILL_DIR\}|\$SKILL_DIR)\/([^\s"'`)<>\]]+)/g)) add((match[1] ?? "").replace(/[.,;:]+$/, ""), false);
	return found;
}
/** Todo 19: the relative modules a package script imports (static, dynamic or require); bare and absolute specifiers are not package files. */
export function scriptImports(text: string): string[] {
	return [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g)].map((match) => match[1] ?? "");
}
const SCRIPT_FILE = /\.(?:mjs|cjs|js|mts|ts)$/;
const MODULE_EXTENSIONS = [".ts", ".mts", ".js", ".mjs", ".cjs"] as const;
/** Todo 19: the file a relative import names, resolved as Bun does: the exact file, the name with a module extension, the folder's index. */
export function moduleFile(lexical: string): string {
	const file = (path: string) => { try { return !lstatSync(path).isDirectory(); } catch { return false; } };
	if (file(lexical)) return lexical;
	return [...MODULE_EXTENSIONS.map((ext) => lexical + ext), ...MODULE_EXTENSIONS.map((ext) => join(lexical, `index${ext}`))].find(file) ?? lexical;
}
class SkillOverCap extends Error {}
const directory = (path: string): boolean => { try { return lstatSync(path).isDirectory(); } catch { return false; } };
/**
 * Binds one registration: the canonical body inside its canonical package root, its bytes and digest, and every declared file reached
 * from the body (transitively through declared markdown files) copied read-only into `into`. A declaration outside the package, through
 * a link out of it, into another registered skill or not a regular file is refused; one that does not exist is missing.
 */
function bindSkill(registration: SkillRegistration, into: string, input: { readonly registrations: readonly SkillRegistration[]; readonly untrusted: readonly string[]; readonly limits: typeof SKILL_LIMITS }): SkillBinding | SkillState {
	// Todo 19: the package is the skill file's own folder (the engine's skill.baseDir). A registration's baseDir may name the root its skills
	// were discovered under (a command's sourceInfo); the body must still be inside it.
	const declaredRoot = realpathSync(registration.baseDir ?? dirname(registration.filePath));
	const filePath = realpathSync(registration.filePath);
	const packageRoot = dirname(filePath);
	if (registration.scope === "project" || input.untrusted.some((root) => inside(root, packageRoot)) || filePath === declaredRoot ||
		!inside(declaredRoot, filePath) || !statSync(filePath).isFile()) return "untrusted";
	const body = readFileSync(filePath);
	const others = input.registrations.filter((other) => other.name !== registration.name).flatMap((other) => {
		try { const file = realpathSync(other.filePath); return [{ file, root: dirname(file) }]; } catch { return []; }
	});
	const resources: SkillResource[] = [], absent = new Set<string>(), refused = new Set<string>(), seen = new Set<string>([filePath]);
	const texts = [body.toString("utf8")];
	let files = 1, bytes = body.byteLength, scripts = 0;
	const queue: { readonly text: string; readonly dir: string; readonly script?: true }[] = [{ text: body.toString("utf8"), dir: packageRoot }];
	for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
		// Todo 19: a bound script brings its relative import graph, resolved from its own folder like a markdown link.
		const references = next.script ? scriptImports(next.text).map((target) => ({ target, link: true })) : skillReferences(next.text);
		for (const { target, link } of references) {
			if (!link && !directory(join(packageRoot, target.split("/")[0] ?? ""))) continue;
			if (isAbsolute(target) || target.startsWith("~")) { refused.add(target); continue; }
			const named = resolve(link ? next.dir : packageRoot, target);
			const lexical = next.script ? moduleFile(named) : named;
			if (lexical === packageRoot || !inside(packageRoot, lexical)) { refused.add(target); continue; }
			if (!lstatSafe(lexical)) { absent.add(relative(packageRoot, lexical).split(sep).join("/")); continue; }
			let canonical: string;
			try { canonical = realpathSync(lexical); } catch { refused.add(target); continue; }
			if (!inside(packageRoot, canonical)) { refused.add(target); continue; }
			const stat = statSync(canonical);
			if (stat.isDirectory()) continue;
			if (!stat.isFile() || others.some((other) => other.file === canonical || (other.root !== packageRoot && inside(other.root, canonical)))) { refused.add(target); continue; }
			if (seen.has(canonical)) continue;
			seen.add(canonical);
			const content = readFileSync(canonical);
			files++;
			bytes += content.byteLength;
			if (files > input.limits.files || bytes > input.limits.bytes) throw new SkillOverCap();
			const path = relative(packageRoot, canonical).split(sep).join("/");
			const snapshot = join(into, ...path.split("/"));
			mkdirSync(dirname(snapshot), { recursive: true, mode: 0o700 });
			writeFileSync(snapshot, content, { flag: "wx", mode: 0o400 });
			resources.push({ path, source: canonical, digest: sha256(content), snapshot });
			if (canonical.endsWith(".md")) {
				texts.push(content.toString("utf8"));
				queue.push({ text: content.toString("utf8"), dir: dirname(canonical) });
			} else if (SCRIPT_FILE.test(canonical)) {
				scripts++;
				queue.push({ text: content.toString("utf8"), dir: dirname(canonical), script: true });
			}
		}
	}
	let sidecar: string | null = null;
	try { sidecar = sha256(readFileSync(join(packageRoot, "mcp.json"))); } catch (error) { if (!missing(error)) throw error; }
	return { name: registration.name, origin: { source: registration.source ?? null, scope: registration.scope ?? null }, filePath, packageRoot,
		digest: sha256(body), text: body.toString("utf8"), sidecar, resources, missing: [...absent].sort(), refused: [...refused].sort(),
		requirement: skillRequirement(registration.name, texts, resources.length, scripts) };
}
function lstatSafe(path: string): boolean { try { lstatSync(path); return true; } catch { return false; } }
/**
 * T05: the manifest of one definition application. Each allowed name is bound to its registration (bindSkill) under `into/<index>`,
 * or recorded with the state that kept it unbound: a binding that fails (a missing or unreadable file) leaves that skill unavailable
 * and its partial copy removed, never the session. The digest covers every binding's identity, body, sidecar and files.
 */
export function bindSkills(input: { readonly allowed: readonly string[]; readonly registrations: readonly SkillRegistration[]; readonly untrusted: readonly string[];
	readonly into: string; readonly limits: typeof SKILL_LIMITS }): SkillManifest {
	const bindings = new Map<string, SkillBinding>(), unbound = new Map<string, SkillState>();
	input.allowed.forEach((name, index) => {
		const registration = input.registrations.find((entry) => entry.name === name);
		if (!registration) { unbound.set(name, "unavailable"); return; }
		const into = join(input.into, String(index));
		try {
			const binding = bindSkill(registration, into, input);
			if (typeof binding === "string") unbound.set(name, binding);
			else bindings.set(name, binding);
		} catch (error) {
			rmSync(into, { recursive: true, force: true });
			unbound.set(name, error instanceof SkillOverCap ? "over_cap" : "unavailable");
		}
	});
	const digest = sha256(JSON.stringify([[...bindings.values()].map((binding) => [binding.name, binding.origin, binding.filePath, binding.packageRoot, binding.digest,
		binding.sidecar, binding.resources.map((resource) => [resource.path, resource.digest]), binding.missing, binding.refused]), [...unbound]]));
	return { root: input.into, bindings, unbound, digest };
}
/**
 * The current state of a bound skill: `registration` is the engine's current registration of the name (undefined: none; null: the
 * registry gave no locations, so a rebinding cannot be judged). The body, the sidecar and every bound file are compared with disk.
 */
export function skillState(binding: SkillBinding, registration: SkillRegistration | null | undefined): SkillState {
	if (registration === undefined) return "unavailable";
	const current = (path: string): string | null => { try { return sha256(readFileSync(path)); } catch (error) { if (missing(error)) return null; throw error; } };
	if (registration !== null) {
		let file: string | null;
		try { file = realpathSync(registration.filePath); } catch { file = null; }
		if (file !== binding.filePath) return "rebound";
	}
	if (current(binding.filePath) !== binding.digest || current(join(binding.packageRoot, "mcp.json")) !== binding.sidecar ||
		binding.resources.some((resource) => current(resource.source) !== resource.digest)) return "changed";
	if (unapprovedSdkRoots(binding.requirement).length > 0) return "missing_sdk";
	return binding.missing.length > 0 ? "missing_resource" : "ready";
}
/**
 * T05: the engine's channel for the applied skill manifest (omo-5.1.79-agent-isolation-t05.patch, skill-access.js SKILL_BINDING_EVENT).
 * While a session holds a binding, the engine expands only its bound skills from bytes with the bound digest, and MCP discovery reads
 * only their bound declarations.
 */
export const SKILL_BINDING_EVENT = "zgw.skill_binding";
/** The binding the engine receives for `sessionId`: each bound skill's canonical body, body digest and mcp.json digest (none: no skill). */
export function skillBinding(manifest: SkillManifest | null, sessionId: string): { readonly sessionId: string; readonly manifest: string | null;
	readonly skills: readonly { readonly name: string; readonly filePath: string; readonly digest: string; readonly sidecar: string | null }[];
	readonly sdkRoots: readonly string[] } {
	const bindings = [...manifest?.bindings.values() ?? []];
	// Todo 19 (F4): a governed QuickJS cell gets only the approved SDK roots a bound skill of its session imports.
	const sdkRoots = [...new Set(bindings.flatMap((binding) => binding.requirement.sdk.filter((sdk) => sdk.approved).map((sdk) => sdk.root)))].sort();
	return { sessionId, manifest: manifest?.digest ?? null, skills: bindings.map((binding) =>
		({ name: binding.name, filePath: binding.filePath, digest: binding.digest, sidecar: binding.sidecar })), sdkRoots };
}
/**
 * Todo 19: the prompt block of the session's skill workspace. Paths are given from the knowledge folder (the session cwd); a shell
 * starts in the workspace and runs a package script with the script runtime the launch provides.
 */
export function workspaceBlock(binding: WorkspaceBinding): string {
	if (binding.state === "unbound") return "";
	if (binding.state === "changed") return "<agent-skill-workspace>\nThe skill workspace of this session is closed: the applied skills changed since it was issued.\n</agent-skill-workspace>";
	const path = workspacePath(binding.runId);
	return ["<agent-skill-workspace>", `Skill workspace: ${path}`,
		`Write skill artifacts only under ${path}/.omo/plans, .omo/drafts (markdown), .omo/evidence or .omo/ulw-research, named by that path (for example ${path}/.omo/plans/<slug>.md).`,
		"Shell commands (tool.bash in an eval cell) start inside the workspace, so .omo/... is relative to it there. Run a skill's package script as " +
		"\"$ZGW_SKILL_RUNTIME\" \"$ZGW_SKILL_PACKAGES/<skill>/<path in the package>\" <arguments>; package files are read-only copies.",
		"</agent-skill-workspace>"].join("\n");
}
/** The prompt block of one bound skill: its applied bytes, digest, package folder and the files the read tool may open. */
function skillBlock(binding: SkillBinding): string {
	const paths = binding.resources.map((resource) => resource.path);
	const listed = paths.length === 0 ? "(none)" : [...paths.slice(0, 50), ...(paths.length > 50 ? [`and ${paths.length - 50} more`] : [])].join(", ");
	return `<agent-skill name="${shown(binding.name)}" digest="sha256:${binding.digest}">\nPackage folder: ${shown(binding.packageRoot)}. ` +
		`Files of this skill the read tool opens (relative to that folder, read-only): ${listed}.\n\n${binding.text}\n</agent-skill>`;
}
export const OUTSIDE_KNOWLEDGE_REASON = "agent_path_outside_knowledge";
export const WRITE_DOTDOT_REASON = "agent_path_dotdot: A write path must not contain a .. segment; name the file under outputs/ or notes/ directly.";
export const MEMORY_PATCH_REASON = "agent_memory_patch_unsupported: Change MEMORY.md with edit or write, which keep its size cap.";
export const PATCH_LINK_REASON = "agent_patch_link_target: A patch target must not go through a link; name the real file under outputs/ or notes/.";
const PATCH_HEADERS = ["*** Add File: ", "*** Delete File: ", "*** Update File: ", "*** Move to: "];
/**
 * Every path an apply_patch input names. The engine's parser reads a file header after trim() and a move target after trimEnd();
 * both readings of every line are taken, so no line the parser would write through is missed. Null without an envelope or target.
 */
export function patchTargets(input: unknown): string[] | null {
	const text = typeof input === "string" ? input : record(input) && typeof input.input === "string" ? input.input : null;
	if (text === null || !text.includes("*** Begin Patch")) return null;
	const targets = new Set<string>();
	for (const line of text.split(/\r\n|\r|\n/)) {
		for (const reading of [line.trim(), line.trimEnd()]) {
			const marker = PATCH_HEADERS.find((header) => reading.startsWith(header));
			if (marker !== undefined) targets.add(reading.slice(marker.length));
		}
	}
	return targets.size > 0 ? [...targets] : null;
}
/**
 * BC5/D02: the SDK the ordinary knowledge read, write and edit tools are built from. A definition made without its own operations
 * gets fresh operations per call over the descriptor core rooted at the agents folder: a path maps to its components under this
 * agent's knowledge, every component opens without following a link, a file must be a single-link regular file, the bytes the
 * tool sees are the bytes of the descriptor checked, an edit writes back only over the descriptor it read, and `beforeWrite`
 * re-checks the final path and bytes at the effect. Definitions given their own operations (the collaboration paths) are unchanged.
 */
export function knowledgeFiles(sdk: AgentSdk, input: { readonly agents: string; readonly knowledge: string; readonly beforeWrite: (path: string, bytes: Buffer) => void }): AgentSdk {
	const parts = (path: string): string[] => {
		if (!inside(input.knowledge, path)) throw new Error(OUTSIDE_KNOWLEDGE_REASON);
		return relative(input.agents, path).split(sep);
	};
	const operations = () => {
		const loaded = new Map<string, { readonly bytes: Buffer; readonly identity: ContentVersion }>();
		const read = (path: string) => {
			using core = new AgentContentFiles(input.agents);
			try {
				return core.readWithIdentity(parts(path));
			} catch (error) {
				// The native tools report a missing file by its ENOENT code; the core reports it as errno 2.
				if (error instanceof AgentContentError && error.errno === 2) throw Object.assign(new Error(`ENOENT: no such file or directory, open '${path}'`), { code: "ENOENT" });
				throw error;
			}
		};
		// One descriptor per path and call: access, the image sniff, the bytes and the edit's write-back all use it.
		const load = (path: string) => {
			if (!loaded.has(path)) loaded.set(path, read(path));
			return loaded.get(path)!;
		};
		return {
			access: async (path: string) => { load(path); },
			readFile: async (path: string) => load(path).bytes,
			detectImageMimeType: async (path: string) => sniffImage(load(path).bytes)?.type,
			// The core creates a missing folder inside its own write fence; here the folder is only admitted.
			mkdir: async (path: string) => { parts(path); },
			writeFile: async (path: string, content: string) => {
				const bytes = Buffer.from(content, "utf8"), expected = loaded.get(path)?.identity;
				using core = new AgentContentFiles(input.agents);
				core.write({ segments: parts(path), bytes, ...(expected ? { expectedIdentity: expected } : {}), beforeMutation: () => input.beforeWrite(path, bytes) });
				loaded.delete(path);
			},
		};
	};
	type Options = { readonly operations?: unknown } | undefined;
	const perCall = (base: CollaborationTool, make: (ops: ReturnType<typeof operations>) => CollaborationTool): CollaborationTool =>
		({ ...base, execute: (id, params, signal, update, ctx) => make(operations()).execute(id, params, signal, update, ctx) });
	const own = (options: Options) => options?.operations !== undefined;
	return {
		...sdk,
		createReadToolDefinition: (cwd, options) => own(options) ? sdk.createReadToolDefinition(cwd, options)
			: perCall(sdk.createReadToolDefinition(cwd, options), (ops) => sdk.createReadToolDefinition(cwd, { ...options, operations: ops })),
		createWriteToolDefinition: (cwd, options) => own(options) ? sdk.createWriteToolDefinition(cwd, options)
			: perCall(sdk.createWriteToolDefinition(cwd, options), (ops) => sdk.createWriteToolDefinition(cwd, { ...options, operations: ops })),
		createEditToolDefinition: (cwd, options) => own(options) ? sdk.createEditToolDefinition(cwd, options)
			: perCall(sdk.createEditToolDefinition(cwd, options), (ops) => sdk.createEditToolDefinition(cwd, { ...options, operations: ops })),
		createReadOnlyTools: (cwd, options) => own(options?.read) ? sdk.createReadOnlyTools(cwd, options)
			: sdk.createReadOnlyTools(cwd, options).map((tool) => tool.name !== "read" ? tool : perCall(tool, (ops) => {
				const read = sdk.createReadOnlyTools(cwd, { ...options, read: { ...options?.read, operations: ops } }).find((entry) => entry.name === "read");
				if (!read) throw new Error("native_read_definition_missing");
				return read;
			})),
	};
}
/** D09: the ordinary search and listing tools. Each call reads a descriptor copy of the paths it names, never the knowledge folder. */
export const SCAN_TOOLS: readonly string[] = ["grep", "find", "glob", "ls"];
/** The most one scan call copies; a larger scope is refused, so a call never fills the disk. */
export const SCAN_LIMITS = { bytes: 64 * 1024 * 1024, entries: 20_000 } as const;
export const SCAN_TOO_LARGE_REASON = "agent_scan_too_large: Name a narrower path to search or list.";
export const SCAN_SKIPPED_NOTE = "agent_scan_skipped";
/** The native tools keep their ignore rules, so these files keep their bytes in every copy. */
const IGNORE_FILES = new Set([".gitignore", ".ignore", ".rgignore", ".fdignore"]);
/** The engine's tool path resolution turns these into plain spaces (utils/paths.js UNICODE_SPACES). */
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
/**
 * BC5/D09: the copy an ordinary grep, find, glob or ls call reads instead of the knowledge folder. The descriptor core lists and
 * reads every component from the agents root without following a link. Each named path is copied: a folder with every entry below
 * it, a file when it is a single-link regular file within the core's size cap. A file's bytes are the bytes of the descriptor checked;
 * with `bytes: false` a file is an empty stand-in, except the ignore files, which are copied with their bytes, also from every folder
 * above a named path. Inside a folder a link, a hardlinked, special or oversized file is left out and counted in `skipped`; naming one
 * directly is refused. A named path that does not exist is left out, so the native tool reports it missing. `into` becomes the copy
 * of the knowledge folder; past `limits` the copy stops with SCAN_TOO_LARGE_REASON.
 */
export function scanCopy(input: { readonly agents: string; readonly knowledge: string; readonly into: string; readonly paths: readonly string[];
	readonly bytes: boolean; readonly limits: { readonly bytes: number; readonly entries: number } }): { readonly skipped: number } {
	using core = new AgentContentFiles(input.agents);
	const base = relative(input.agents, input.knowledge).split(sep);
	const done = new Set<string>();
	let bytes = 0, entries = 0, skipped = 0;
	const seen = (parts: readonly string[]): boolean => {
		const key = parts.join("/");
		if (done.has(key)) return true;
		done.add(key);
		return false;
	};
	const take = (size: number) => {
		bytes += size;
		entries++;
		if (bytes > input.limits.bytes || entries > input.limits.entries) throw new Error(SCAN_TOO_LARGE_REASON);
	};
	const regular = (entry: ContentEntry): boolean => entry.kind === "file" && entry.nlink === 1n && entry.size <= BigInt(MEDIA_MAX_BYTES);
	const file = (parts: readonly string[], keep: boolean) => {
		if (seen(parts)) return;
		const content = keep ? core.read([...base, ...parts]) : Buffer.alloc(0);
		take(content.byteLength);
		writeFileSync(join(input.into, ...parts), content, { flag: "wx", mode: 0o600 });
	};
	const folder = (parts: readonly string[]) => {
		if (seen(parts)) return;
		take(0);
		mkdirSync(join(input.into, ...parts), { recursive: true, mode: 0o700 });
		for (const entry of core.list([...base, ...parts])) {
			const next = [...parts, entry.name];
			if (entry.kind === "directory") folder(next);
			else if (regular(entry)) file(next, input.bytes || IGNORE_FILES.has(entry.name));
			else skipped++;
		}
	};
	for (const path of input.paths) {
		if (!inside(input.knowledge, path)) throw new AgentContentError("invalid_path");
		const parts = relative(input.knowledge, path).split(sep).filter(Boolean);
		let listing: ContentEntry[] = [], absent = false;
		for (let depth = 0; depth < parts.length; depth++) {
			const above = parts.slice(0, depth);
			listing = core.list([...base, ...above]);
			mkdirSync(join(input.into, ...above), { recursive: true, mode: 0o700 });
			for (const entry of listing) if (IGNORE_FILES.has(entry.name) && regular(entry)) file([...above, entry.name], true);
			if (depth === parts.length - 1) break;
			// A folder on the way is judged by its listed entry: a link is refused, anything but a folder makes the path missing.
			const next = listing.find((candidate) => candidate.name === parts[depth]);
			if (next?.kind === "link") throw new AgentContentError("unsafe_path", 400, osConstants.errno.ELOOP);
			if (next?.kind !== "directory") { absent = true; break; }
		}
		if (absent) continue;
		if (parts.length === 0) { folder(parts); continue; }
		const entry = listing.find((candidate) => candidate.name === parts.at(-1));
		if (entry === undefined) continue;
		if (entry.kind === "directory") folder(parts);
		else if (entry.kind === "link") throw new AgentContentError("unsafe_path", 400, osConstants.errno.ELOOP);
		else if (entry.kind !== "file" || entry.nlink !== 1n) throw new AgentContentError("not_single_regular_file");
		else if (!regular(entry)) throw new AgentContentError("too_large", 413);
		else file(parts, input.bytes || IGNORE_FILES.has(entry.name));
	}
	return { skipped };
}
/**
 * Todo 19 (F6) / todo 22 (D10): the copy a collaboration peer request reads, for its scan calls and its shell launches. A named path
 * under PEER_READABLE is copied from the knowledge folder; a named path under outputs/ is copied from the request's own folder (`request`),
 * never from the public outputs; naming the knowledge folder names both. Any other path is left out, so the native tool reports it missing.
 * The copy always has an outputs/ folder; a request that has written nothing yet has an empty one.
 */
export function peerScanCopy(input: { readonly agents: string; readonly knowledge: string; readonly request: string; readonly into: string;
	readonly paths: readonly string[]; readonly bytes: boolean }): { readonly skipped: number } {
	const readable: string[] = [], outputs: string[] = [];
	for (const path of input.paths) {
		const [top, ...rest] = relative(input.knowledge, path).split(sep).filter(Boolean);
		if (top === undefined) {
			readable.push(...PEER_READABLE.map((part) => join(input.knowledge, part)));
			outputs.push(join(input.request, "outputs"));
		} else if (top === "outputs") outputs.push(join(input.request, "outputs", ...rest));
		else if ((PEER_READABLE as readonly string[]).includes(top)) readable.push(path);
	}
	mkdirSync(join(input.into, "outputs"), { recursive: true, mode: 0o700 });
	const { skipped } = scanCopy({ agents: input.agents, knowledge: input.knowledge, into: input.into, paths: readable, bytes: input.bytes, limits: SCAN_LIMITS });
	// A request that has written nothing yet has no folder of its own.
	if (!existsSync(join(input.request, "outputs"))) return { skipped };
	return { skipped: skipped + scanCopy({ agents: input.agents, knowledge: input.request, into: input.into, paths: outputs, bytes: input.bytes, limits: SCAN_LIMITS }).skipped };
}
/** The KST calendar date (YYYY-MM-DD) of a time; daily notes are named by it. */
export function kstDate(ms: number): string { return new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(0, 10); }
export function dailyReminder(date: string): string {
	return `Reminder: today's notes/daily/${date}.md has no entry yet. Add today's facts, results and decisions before you finish this turn.`;
}
function dailyPath(root: string, date: string): string { return join(root, "notes", "daily", `${date}.md`); }
const HISTORY_LIMIT = 50;
/** Each listed area keeps this many files and this many folder levels; the model reads contents itself. */
const LIST_LIMIT = 200, LIST_DEPTH = 3;
const blocked = (reason: string): Block => ({ block: true, reason });
/** The fields of the Hub's binding of one open (tool-delivery.ts EngineBinding); a tool exposure must name exactly these. */
const BINDING_KEYS = ["role", "agentId", "convId", "convEpoch", "lifecycleEpoch", "durableSessionId", "sessionIncarnation", "gatewayGeneration"] as const;
function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function missing(error: unknown): boolean { return error instanceof Error && "code" in error && error.code === "ENOENT"; }
function inside(root: string, path: string): boolean {
	const part = relative(root, path);
	return part === "" || (!isAbsolute(part) && part !== ".." && !part.startsWith(`..${sep}`));
}
function size(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
/**
 * A path with a control character, a line separator (U+0085, U+2028, U+2029) or an angle bracket is shown as a JSON string
 * with those characters escaped. Folder names join into one path, so a tag can be made across "/"; escaping the whole
 * path means no listed line can add a line or hold the block's tags, and JSON.parse gives back the real path.
 */
function shown(path: string): string {
	if (!/[\u0000-\u001f\u007f-\u009f\u2028\u2029<>]/.test(path)) return path;
	return JSON.stringify(path).replace(/[\u007f-\u009f\u2028\u2029<>]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
/** Regular files of one area, sorted, without hidden names or links. The area itself must be a real folder. */
function listArea(root: string, area: string): { lines: string[]; more: number } {
	const top = join(root, area);
	try { if (!lstatSync(top).isDirectory()) throw new Error("knowledge_listing_failed"); } catch (error) {
		if (missing(error)) return { lines: [], more: 0 };
		throw error;
	}
	const lines: string[] = [];
	let more = 0;
	const walk = (dir: string, parts: readonly string[]) => {
		for (const name of readdirSync(dir).sort()) {
			if (name.startsWith(".")) continue;
			const entry = lstatSync(join(dir, name));
			if (entry.isSymbolicLink()) continue;
			if (entry.isDirectory()) { if (parts.length + 1 < LIST_DEPTH) walk(join(dir, name), [...parts, name]); }
			else if (!entry.isFile()) continue;
			else if (lines.length < LIST_LIMIT) lines.push(`- ${shown([area, ...parts, name].join("/"))} (${size(entry.size)})`);
			else more++;
		}
	};
	walk(top, []);
	return { lines, more };
}
/** Read every turn, so an upload reaches an open session at its next turn. */
function filesBlock(root: string, outputRoot: string | null = root): string {
	const area = (name: string) => {
		const { lines, more } = name === "outputs" && outputRoot === null ? { lines: [], more: 0 } : listArea(name === "outputs" ? outputRoot ?? root : root, name);
		return [...(lines.length > 0 ? lines : ["(none)"]), ...(more > 0 ? [`- and ${more} more`] : [])];
	};
	return ["<agent-files>", "Files the user uploaded (source/, read-only):", ...area("source"),
		"Outputs (outputs/, write result files here):", ...area("outputs"),
		"When the user mentions uploaded material, read these source/ files with the read tool.", "</agent-files>"].join("\n");
}
/** The agent writes results to outputs/, notes to notes/ and its memory to MEMORY.md; nothing else. */
function writable(root: string, path: string): boolean {
	return path === join(root, "MEMORY.md") || inside(join(root, "notes"), path) || inside(join(root, "outputs"), path);
}
/** Resolve existing links, including a new target's nearest existing parent. Dangling links fail closed. */
export function agentPath(path: string): string {
	try { lstatSync(path); } catch (error) {
		if (!missing(error)) throw error;
		return join(agentPath(dirname(path)), basename(path));
	}
	return realpathSync(path);
}
/**
 * Whether the file has a second name. It is asked of the path as it was given: macOS answers realpath with the name that was used last, so
 * while another program has the file open under its other name, the canonical path can lie outside the knowledge folder.
 */
function linkedFile(path: string): boolean {
	return existsSync(path) && lstatSync(path).nlink > 1;
}
type LockRecord = { readonly sessionId: string; readonly pid: number; readonly incarnation?: string };
function lockRecord(text: string): LockRecord | undefined {
	if (text === "") return undefined;
	const data: unknown = JSON.parse(text);
	if (record(data) && typeof data.sessionId === "string" && Number.isSafeInteger(data.pid) && typeof data.pid === "number" && data.pid > 0 &&
		(data.incarnation === undefined || typeof data.incarnation === "string")) return data as LockRecord;
	throw new Error("agent_lock_invalid");
}
function live(pid: number): boolean {
	try { process.kill(pid, 0); return true; } catch (error) {
		if (error instanceof Error && "code" in error && error.code === "ESRCH") return false;
		throw error;
	}
}
function readLock(fd: number): string {
	const bytes = Buffer.alloc(Number(fstatSync(fd).size));
	return bytes.subarray(0, readSync(fd, bytes, 0, bytes.length, 0)).toString("utf8");
}
/**
 * PV-24: one session incarnation's write lock on its knowledge folder. The kernel lock on the open `.lock` (lockFile) is the only
 * proof of a live holder: it ends when that descriptor closes, by release or by the end of the bridge process, never by time or a
 * PID. The file is the holder's receipt ({sessionId, pid, incarnation}); a held lock whose file no longer names this incarnation is
 * dropped and claimed again under the same rules. A record an older bridge wrote (no incarnation, no kernel lock) is kept while its
 * PID lives and is taken over only when no process has that PID.
 */
export class KnowledgeLock {
	private fd: number | undefined;
	private readonly incarnation = randomUUID();
	private readonly path: string;
	constructor(root: string, private readonly sessionId: string) { this.path = join(root, ".lock"); }
	private current(fd: number): boolean {
		try {
			const held = fstatSync(fd), named = lstatSync(this.path);
			return held.dev === named.dev && held.ino === named.ino && lockRecord(readLock(fd))?.incarnation === this.incarnation;
		} catch (error) { if (missing(error) || (error instanceof Error && error.message === "agent_lock_invalid")) return false; throw error; }
	}
	private drop(): void {
		if (this.fd !== undefined) closeSync(this.fd);
		this.fd = undefined;
	}
	claim(): boolean {
		if (this.fd !== undefined && this.current(this.fd)) return true;
		this.drop();
		const fd = lockFile(this.path);
		if (fd === null) return false;
		try {
			const prior = lockRecord(readLock(fd));
			if (prior && prior.incarnation === undefined && live(prior.pid)) { closeSync(fd); return false; }
			const receipt = Buffer.from(JSON.stringify({ sessionId: this.sessionId, pid: process.pid, incarnation: this.incarnation }));
			ftruncateSync(fd, 0);
			writeSync(fd, receipt, 0, receipt.length, 0);
			fsyncSync(fd);
		} catch (error) { closeSync(fd); throw error; }
		this.fd = fd;
		return true;
	}
	/** Removes the file only while this incarnation still holds it, then ends the kernel lock. */
	release(): void {
		if (this.fd !== undefined && this.current(this.fd)) unlinkSync(this.path);
		this.drop();
	}
}

// allow: SIZE_OK - existing single-session lifecycle closure; this bounded integration retains its shared lock, memory and input state.
/**
 * Q-07: the collaboration binding a 294 card is signed with, or null for an owner card. A card asked inside a peer request
 * execution names that activation and its request; a peer without its consumed binding is refused, never sent as an owner
 * card. The reply run of a request the owner started (an activation with no request to execute, as the request tool's
 * `request_forbidden` check reads it) continues the owner's own work, so its card is the owner card.
 */
export async function collaborationToolCard(control: { isPeer(): boolean; observeClientInput(): Promise<void>;
	capture(): { readonly identity: { readonly activationId: string | null }; readonly requestId: string | null } } | undefined): Promise<{ activationId: string; requestId: string } | null> {
	if (!control?.isPeer()) return null;
	// An engine-held call never reached the tool_call hook, so its consumed input is proven here.
	await control.observeClientInput();
	const { identity, requestId } = control.capture();
	if (identity.activationId !== null && requestId === null) return null;
	if (identity.activationId === null || requestId === null) throw new CollaborationExtensionError("binding_missing");
	return { activationId: identity.activationId, requestId };
}

export default function agentControl(pi: ExtensionApi, loadSdk: () => Promise<AgentSdk> = () => loadEngineSdk<AgentSdk>(), now: () => number = Date.now): void {
	const attachmentRead = installAttachmentRead(pi as unknown as AttachmentExtension);
	const id = pi.sessionContext.zgw_agent;
	if (pi.sessionContext.zgw_role !== "agent" || pi.sessionKind !== "interactive" || !id) return;
	const collaboration = registerAgentCollaboration(pi);
	let sdkPromise: Promise<AgentSdk> | undefined;
	const sdkForSession = () => sdkPromise ??= loadSdk();
	let fileBoundary: CollaborationSnapshots | undefined;
	pi.registerTool({
		name: "zgw_agent_history_search", label: "Agent history search",
		description: "Search this agent's own past conversation messages for a text. Returns the newest matches first (at most 50). Other conversations are never searched.",
		parameters: { type: "object", properties: { query: { type: "string", minLength: 1, maxLength: 200 }, limit: { type: "integer", minimum: 1, maximum: HISTORY_LIMIT } }, required: ["query"], additionalProperties: false },
		async execute(_toolCallId, params, signal) {
			collaboration?.assertGeneralTool();
			if (typeof params.query !== "string" || params.query === "") throw new Error("agent_history_query_required");
			const limit = typeof params.limit === "number" && Number.isInteger(params.limit) ? Math.min(Math.max(params.limit, 1), HISTORY_LIMIT) : 20;
			const token = readFileSync(runtimePaths().omoTokenFile, "utf8").trim();
			const base = gatewayUrl();
			const url = new URL("/internal/agent-history", base);
			// The agent id comes from the session context, never from the model's arguments.
			url.search = new URLSearchParams({ agent: id, query: params.query, limit: String(limit) }).toString();
			const response = await fetch(url, {
				headers: { authorization: `Bearer ${token}` }, redirect: "error",
				signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
			});
			const result: unknown = await response.json();
			if (!response.ok) throw new Error(`agent_history_http_${response.status}`);
			return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
		},
	});
	let root = "", agents = "", sessionId = "", ready = false, agentName = "";
	// PV-24: this incarnation's knowledge lock; made at session_start, released at session_shutdown.
	let knowledgeLock: KnowledgeLock | undefined;
	const claimLock = (): boolean => knowledgeLock !== undefined && knowledgeLock.claim();
	// Agent isolation todo 18: this session's browser tabs and queued browser scripts as one source of the engine's owned-execution Stop.
	let ownedStop: (() => void) | undefined;
	// The role prompt sections of this session; the write-instruction sections are filtered per turn (C1).
	let promptParts: string[] = [];
	let maxBytes = 0;
	let tools: string[] = [], skills: string[] = [];
	// The narrow reader is offered only once the gateway bound this session; it never widens the file policy below.
	// 294 C5: a tool granted by the owner is exposed only after the engine ACKed that policy revision (zgw.agent_tool_tools).
	// `open` names the Hub's binding the exposure came with (empty for an unmanaged session); revisions are ordered within one open only.
	// `pushed` holds each grant's toolExposure; grantedNames() resolves it against the engine registry whenever the active set is read.
	let grantedTools: { open: string; revision: number; pushed: readonly string[] } = { open: "", revision: -1, pushed: [] };
	// The Hub rotates this session's /internal/agent-tools secret on every open (zgw.agent_tool_bind).
	const toolBinding = installAgentToolBinding(pi as unknown as AgentToolBindExtension);
	const gatewayBase = () => gatewayUrl();
	// Signed /internal/agent-tools call for one tool call; the identity comes from the Hub bind, never from the model.
	const gateway = async (route: AgentToolRoute, toolCallId: string, body: unknown): Promise<unknown> => {
		const peer = route === "request" ? await collaborationToolCard(collaboration) : null;
		const context = await signedToolContext(toolBinding, toolCallId, peer?.activationId ?? null);
		if (!context) throw new Error("agent_tool_unbound");
		return agentToolGatewayClient({ context: () => context, base: gatewayBase(),
			token: () => readFileSync(runtimePaths().omoTokenFile, "utf8").trim() })
			.send(route, toolCallId, peer ? { ...(body as Record<string, unknown>), collaborationRequestId: peer.requestId } : body);
	};
	// 294 D1/C7: one adapter per session (it owns the persistent `aside repl` process and the tabs it opened).
	let aside: AsideAdapter | null = null;
	let asideRegistry = new AsideTargetRegistry();
	const asideScope = new AsyncLocalStorage<readonly string[]>();
	// Agent isolation todo 20 (V20-1, verifier V2-1): every origin of this gateway an agent's browser could reach comes from the gateway
	// Host guard's own names (same class, sources and 30 s refresh as main.ts): each local name on each port the gateway serves, each proxy
	// name (Tailscale Serve, access.json's host) on every port. The Tailscale name is read before an Aside call when older than a minute.
	const asideHosts = new GatewayHostGuard({ listenerHosts: [new URL(gatewayBase()).hostname], home: runtimeHome() });
	const asideGatewayOrigins = (): string[] => [new URL(gatewayBase()).origin, ...asideHosts.agentTargets(runtimePaths().ports)];
	const asideAdapter = () => aside ??= new AsideAdapter({
		registry: asideRegistry, host: "local", get gatewayOrigins() { return asideGatewayOrigins(); },
		confirmedAccount: () => asideAccount(asideBin()),
		// The call's scope is the policy read for this exact call: holding the tool allows every class (permission per tool).
		authorize: (permission) => asidePermits(asideScope.getStore() ?? [], permission),
	});
	pi.registerTool({
		name: ASIDE_TOOL, label: "Aside browser", description: ASIDE_DESCRIPTION, parameters: ASIDE_PARAMETERS,
		// Agent isolation todo 20: the executor passes the engine's abort signal of each call to the adapter (agent-aside-tool.ts).
		execute: asideExecutor({ policy: (toolCallId) => gateway("policy", toolCallId, null), context: () => ({ agentId: id, incarnation: toolBinding.lifecycleEpoch() ?? 0 }),
			adapter: asideAdapter, scope: asideScope, hold: (toolCallId, params) => holdOperation(toolCallId, params),
			ready: () => asideHosts.freshTailscale(systemTailscaleAsync) }),
	});
	// Operations of this session already sent to the gateway as a grant card, by engine operation id.
	const heldRequested = new Set<string>();
	/**
	 * C1/C7: a zgw_aside call without the tool permission. The engine allows zgw_aside by name, so the session holds the call
	 * the way the engine holds an ungranted one: recorded once as agent-op:<toolCallId> with its exact input and sent to the
	 * gateway as one tool card (no scope: the permission is per tool). After the owner allows, the gateway executes that
	 * call once and continues; later calls of any operation run at once.
	 */
	async function holdOperation(toolCallId: string, input: Record<string, unknown>): Promise<unknown> {
		const operationId = agentToolOperationId(toolCallId);
		if (!heldRequested.has(operationId)) {
			heldRequested.add(operationId);
			pi.appendEntry("agent_tool_operation", { operationId, requestId: `agent-tool-request:${operationId}`, toolName: ASIDE_TOOL, toolCallId, input, path: "direct" });
		}
		const card = cardRequest(ASIDE_TOOL, input);
		if ("refused" in card) {
			heldRequested.delete(operationId);
			return { ok: false, refused: "permission_denied", reason: card.refused };
		}
		const { toolKey, operation } = card;
		try {
			const card = await gateway("request", toolCallId, { operation, toolKey, args: input, scope: null }) as { requestId?: unknown };
			return { ok: false, state: "permission_pending", requestId: card.requestId, operationId };
		} catch (error) {
			heldRequested.delete(operationId);
			return { ok: false, refused: "permission_denied", reason: error instanceof Error ? error.message : "unknown" };
		}
	}
	registerToolRequest(pi as unknown as Parameters<typeof registerToolRequest>[0], {
		gateway: (route, toolCallId, body) => gateway(route, toolCallId, body),
		info: (name) => {
			const tool = pi.getAllTools?.().find((entry) => entry.name === name);
			return tool ? { parameters: tool.parameters, source: typeof tool.sourceInfo?.source === "string" ? tool.sourceInfo.source : undefined } : undefined;
		},
	});
	// Every agent session offers the tools it may ask for, so a first call becomes a card instead of an unknown tool: zgw_aside
	// and the permission tools always, web tools too when the agent authority governs the session. The engine authority holds
	// a call without a grant, and zgw_aside also checks the operation against the live policy (a legacy session without an
	// authority holds it there). Agent isolation todo 7: the execution tools too, which such a session runs only in its restricted
	// executor (registered below; without it the engine refuses every launch).
	const requestable = () => [ASIDE_TOOL, ...TOOL_REQUEST_TOOLS,
		...(pi.sessionContext.zgw_tool_authority === "managed" ? ["web_search", "webfetch", ...RESTRICTED_EXEC_TOOLS] : [])];
	/**
	 * BC3: a registration as the engine registry reports it (a getAllTools row: the winning definition and its sourceInfo), with the
	 * dispatch identity the engine gave its authority for the call when there is one, else the engine's published identity of its schema.
	 */
	function registeredAs(info: { readonly name: string; readonly parameters?: unknown; readonly sourceInfo?: EngineToolInfo["sourceInfo"] },
		identity?: EngineToolInfo["identity"]): ToolDescriptor {
		const engineIdentity = identity ?? dispatchIdentity(info.parameters);
		return describeTool(registrationOf({ name: info.name, parameters: info.parameters ?? null, sourceInfo: info.sourceInfo ?? null,
			...(engineIdentity ? { identity: engineIdentity } : {}) }));
	}
	/**
	 * Why an agent may not hold a registration at all, or null. The role is the trusted session role (this extension runs only for
	 * zgw_role "agent", from the Hub's open_session context, never from the model). With no grant only the access state, the tool's
	 * class and the role decide, so the epochs below are not compared. A catalogued name must also be won by its catalogued owner:
	 * another source's tool of the same name never borrows that name's grant.
	 */
	const agentRefusal = (descriptor: ToolDescriptor): string | null => {
		const row = toolContract().find((entry) => entry.name === descriptor.exposedName && entry.sourceKind !== "mcp");
		const identity = (key: { readonly sourceKind: string; readonly ownerId: string; readonly originalName: string }) => JSON.stringify([key.sourceKind, key.ownerId, key.originalName]);
		if (row && identity(row) !== identity(descriptor.key)) return "tool_changed";
		const outcome = authorizeTool({ descriptor, grant: null, operation: descriptor.operations[0]!, role: "agent",
			access: { agentId: id, lifecycleEpoch: toolBinding.lifecycleEpoch() ?? 0, accessState: "open", authorityEpoch: 0, policyRevision: 0 } });
		return outcome.decision === "allow" || (outcome.decision === "deny" && outcome.reason === "no_grant") ? null : outcome.reason;
	};
	/**
	 * The card of a held call: the winning registration's key (with the engine's dispatch identity recorded on the held operation),
	 * and none for a tool the agent role may not hold. Without an engine registration the catalog row of the name stays the key (legacy).
	 */
	function cardRequest(toolName: string, input: unknown, identity?: unknown): ReturnType<typeof heldToolRequest> | { refused: string } {
		const engineIdentity = record(identity) ? { operation: identity.operation } : undefined;
		const info = pi.getAllTools?.().find((tool) => tool.name === toolName);
		if (info?.sourceInfo) {
			const refusal = agentRefusal(registeredAs(info, engineIdentity));
			if (refusal !== null) return { refused: refusal };
			return heldToolRequest({ name: toolName, parameters: info.parameters ?? null, sourceInfo: info.sourceInfo, ...(engineIdentity ? { identity: engineIdentity } : {}) }, input);
		}
		return heldToolRequest({ name: toolName, parameters: info?.parameters ?? null }, input);
	}
	/** BC2: a tool exposure applies only with the Hub's binding of this open (the same durable session, incarnation, epochs and generation). */
	function exposeBindingMatches(value: unknown): boolean {
		const current = toolBinding.context("agent-tool-tools", "agent-tool-tools")?.identity;
		if (!current || !record(value)) return false;
		return BINDING_KEYS.every((key) => value[key] === current[key]);
	}
	/** The open the Hub's current binding names, in the form `grantedTools.open` keeps (empty for a session without a managed binding). */
	const exposeOpen = (): string | null => {
		if (typeof pi.sessionContext.zgw_tool_binding !== "string") return "";
		const current = toolBinding.context("agent-tool-tools", "agent-tool-tools")?.identity as Record<string, unknown> | undefined;
		return current ? JSON.stringify(BINDING_KEYS.map((key) => current[key])) : null;
	};
	// BC3: the engine names whose MCP grant names another registration (tool_changed) as of the last read, and the suspensions already
	// reported to the owner (engine name and live digest), so each one is reported once.
	let suspended: ReadonlySet<string> = new Set();
	const reported = new Set<string>();
	/**
	 * The registrations the pushed grants expose: each one exposureOf finds granted (an MCP server tool only under the engine name its
	 * dispatch identity wins, whatever that name is, and only the registration the grant names) and that the agent role may hold. Read now,
	 * so a later registration counts and a re-registration with another schema is suspended as tool_changed until the owner grants it.
	 */
	const grantedNames = () => {
		const pushed = new Set(grantedTools.pushed);
		const changed: [string, string][] = [];
		const names = (pi.getAllTools?.() ?? []).flatMap((tool) => {
			const descriptor = registeredAs(tool);
			const exposure = exposureOf(descriptor.key, pushed);
			if (exposure === "tool_changed") changed.push([tool.name, descriptor.key.registrationDigest]);
			return exposure === "granted" && agentRefusal(descriptor) === null ? [tool.name] : [];
		});
		suspended = new Set(changed.map(([name]) => name));
		for (const [name, digest] of changed) {
			if (reported.has(`${name}\0${digest}`)) continue;
			reported.add(`${name}\0${digest}`);
			warn(`tool_changed:${name}`);
		}
		return names;
	};
	const grantedState = () => ({ revision: grantedTools.revision, names: grantedNames() });
	const activeTools = () => [...new Set([...(attachmentRead.bound() ? [...tools, ATTACHMENT_READ_TOOL] : tools), ...grantedNames(), ...requestable()])];
	let retireActiveTools: (() => void) | undefined;
	// D2: a call the engine authority held becomes one gateway request card; the stored operation runs after the allow.
	const requested = new Set<string>();
	pi.on("tool_execution_end", async (event, ctx) => {
		const held = heldOperation(event);
		if (!held || requested.has(held.operationId)) return;
		const entry = (await ctx.sessionManager.getEntries?.())?.find((e) => e.type === "custom" && e.customType === "agent_tool_operation" && e.data?.operationId === held.operationId);
		// The read awaits: a second end of the same operation may have asked meanwhile.
		if (!entry?.data || typeof entry.data.toolName !== "string" || requested.has(held.operationId)) return;
		requested.add(held.operationId);
		const card = cardRequest(entry.data.toolName, entry.data.input, entry.data.identity);
		if ("refused" in card) {
			warn(`agent_tool_request_refused:${card.refused}`);
			return;
		}
		const { toolKey, operation } = card;
		try {
			await gateway("request", event.toolCallId, { operation, toolKey, args: entry.data.input ?? null, scope: null });
		} catch (error) {
			requested.delete(held.operationId);
			warn(`agent_tool_request_failed:${error instanceof Error ? error.message : "unknown"}`);
		}
	});
	// T05: the skill manifest of the current definition application (null until bound); session_start and session_shutdown drop it.
	let skillManifest: SkillManifest | null = null;
	// Todo 19: this application's skill workspace and the session entries its binding is restored from.
	let workspace: WorkspaceBinding = UNBOUND, workspaceIssued = false;
	// Work 0d5f1d7d: the recorded workspace bindings, read once in session_start (the engine reads entries asynchronously).
	let workspaceEntries: Entry[] = [];
	let fingerprint: string | null = null, lastPrompt: string | null = null;
	// PV-12: the model and thinking level the application started with; the fingerprint also covers the prompt and the bound manifest.
	let fingerprintBase: { readonly model: unknown; readonly thinking: unknown } = { model: undefined, thinking: undefined };
	/** PV-12: the fingerprint of the composed role prompt and the bound manifest, recomputed after every binding (F3: a first-turn rebind). */
	const refreshFingerprint = () => {
		fingerprint = sha256(JSON.stringify({ prompt: promptParts, skills: skillManifest?.digest ?? null, model: fingerprintBase.model,
			thinking: fingerprintBase.thinking, appliedSha }));
		collaboration?.applied({ definitionSha: appliedSha ?? "", fingerprint });
	};
	const managedAuthority = pi.sessionContext.zgw_tool_authority === "managed" || typeof pi.sessionContext.zgw_tool_binding === "string";
	let memoryIndex = -1;
	let memoryCall: string | undefined;
	let startupWarnings: { code: string; message: string }[] = [];
	// F2 B1-r3: session_start runs still in progress. Only their warnings are startup warnings: the Hub reads that list once, when it opens
	// the session after session_start; a warning raised later (even while not ready, after a failed start) reaches it only as a live event.
	let starting = 0;
	let appliedSha: string | null = null;
	// Daily-note reminder: the dates this session wrote, whether the current turn has user input, and a pending reminder date.
	const dailyWritten = new Set<string>();
	// Admitted writes of today's note, by tool call id, until the tool reports the outcome.
	const dailyCalls = new Map<string, string>();
	let userInput = false;
	let remind: string | undefined;
	// session_start precedes the gateway's open_session attachment. Read this snapshot after binding the owner.
	pi.rpc.handle("zgw.agent_warnings", () => ({ warnings: startupWarnings, appliedSha }));
	// T05/H-G02: the applied skill manifest the session uses for its prompt, its invocations and its reads; the Hub's menu reads it.
	pi.rpc.handle("zgw.agent_skills", () => {
		if (!ready) return { ready: false, appliedSha, manifest: null, fingerprint: null, prompt: lastPrompt, skills: [] };
		bindFrom(commandSkills());
		return { ready: true, appliedSha, manifest: skillManifest?.digest ?? null, fingerprint, prompt: lastPrompt,
			workspace: workspace.state === "unbound" ? { state: "unbound" } : { state: workspace.state, runId: workspace.runId, path: workspacePath(workspace.runId) },
			skills: skills.map((name) => {
				const binding = skillManifest?.bindings.get(name);
				return { name, state: skillStatus(name), digest: binding?.digest ?? null, origin: binding?.origin ?? null, resources: binding?.resources.length ?? 0,
					missing: binding?.missing ?? [], refused: binding?.refused ?? [], requires: binding?.requirement ?? null };
			}) };
	});
	// The runtime passes the request data; the declared zero-argument shape predates data handlers (292 widens it).
	(pi.rpc as unknown as { handle(name: string, handler: (data: unknown) => unknown): void }).handle("zgw.agent_tool_tools", (data) => {
		if (!record(data) || !Number.isSafeInteger(data.revision) || (data.revision as number) < 0 || !Array.isArray(data.names) ||
			!data.names.every((name): name is string => typeof name === "string" && name !== "")) throw new Error("agent_tool_tools_invalid");
		// A managed session (the Hub installed zgw_tool_binding at creation) applies only the push of its current open.
		const managedSession = typeof pi.sessionContext.zgw_tool_binding === "string";
		if (managedSession && !exposeBindingMatches(data.binding)) throw new Error("agent_tool_tools_binding_mismatch");
		const revision = data.revision as number;
		const open = managedSession ? JSON.stringify(BINDING_KEYS.map((key) => (data.binding as Record<string, unknown>)[key])) : "";
		// Within one open an older revision never replaces a newer one, so a delayed push cannot re-expose a revoked tool, and the same
		// revision with other names is a conflict, never a silent replacement. A new open's binding starts its own order (BC2).
		if (open === grantedTools.open) {
			if (revision < grantedTools.revision) return { revision: grantedTools.revision, applied: false };
			if (revision === grantedTools.revision && JSON.stringify(data.names) !== JSON.stringify(grantedTools.pushed)) throw new Error("agent_tool_tools_revision_conflict");
		}
		// Only a registration a pushed exposure grants and that the agent role may hold is exposed (grantedNames).
		grantedTools = { open, revision, pushed: [...data.names] };
		if (ready) pi.setActiveTools(activeTools());
		return { revision: grantedTools.revision, applied: true };
	});
	const warn = (code: string) => {
		const data = { agentId: id, code };
		const message = code === "memory_over_cap" ? `MEMORY.md가 크기 상한을 넘어 이번 세션에서 생략되었습니다. ${MEMORY_CAP_MESSAGE}` : `에이전트 요청이 제한되었습니다: ${code}`;
		if (starting > 0) startupWarnings.push({ code, message });
		pi.appendEntry("zgw.agent_warning", data);
		// F4-B3: the Hub shows a warning of a running session as a coded notice (src/hub.ts AGENT_WARNING_EVENT), the same shape as the
		// startup list it reads at open (zgw.agent_warnings), so the web and the app can name it in plain words; startup ones come from that list.
		pi.rpc.emit("zgw.agent_warning", { ...data, message, startup: starting > 0 });
	};
	/** The engine's skill registrations with their locations (getCommands sourceInfo); null when the registry names no locations. */
	const commandSkills = (): SkillRegistration[] | null => {
		const rows = pi.getCommands().filter((command) => command.source === "skill");
		const registrations = rows.flatMap((row): SkillRegistration[] => {
			const info = row.sourceInfo;
			if (!record(info) || typeof info.path !== "string") return [];
			return [{ name: row.name.replace(/^skill:/, ""), filePath: info.path, ...(typeof info.baseDir === "string" ? { baseDir: info.baseDir } : {}),
				...(typeof info.source === "string" ? { source: info.source } : {}), ...(typeof info.scope === "string" ? { scope: info.scope } : {}) }];
		});
		return registrations.length > 0 || rows.length === 0 ? registrations : null;
	};
	const dropSkills = () => {
		if (skillManifest?.root) rmSync(skillManifest.root, { recursive: true, force: true });
		skillManifest = null;
	};
	/**
	 * Binds the allowed skills once per definition application, from the first registry that names locations (session_start's command
	 * list, else the first turn's skills). Later registry changes never rebind; they are reported by skillStatus. Todo 19: the bundled
	 * skills register after session_start (the plugin's resources_discover), so the first turn's list (final) rebinds once when an allowed
	 * skill that was unavailable has registered since; the workspace is issued from a binding that names every allowed skill, or the final one.
	 */
	const bindFrom = (registrations: readonly SkillRegistration[] | null, final = false) => {
		if (registrations === null) return;
		if (skillManifest !== null) {
			const late = final && !workspaceIssued && [...skillManifest.unbound].some(([name, state]) => state === "unavailable" && registrations.some((entry) => entry.name === name));
			if (!late) {
				if (final && !workspaceIssued) issueWorkspace();
				return;
			}
			dropSkills();
		}
		const into = skills.length > 0 ? realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-skills-"))) : "";
		skillManifest = bindSkills({ allowed: skills, registrations, untrusted: [agents], into, limits: SKILL_LIMITS });
		pi.events.emit(SKILL_BINDING_EVENT, skillBinding(skillManifest, sessionId));
		if (final || skills.every((name) => registrations.some((entry) => entry.name === name))) issueWorkspace();
		for (const [name, state] of skillManifest.unbound) warn(`skill_${state}:${name}`);
		for (const binding of skillManifest.bindings.values()) {
			if (unapprovedSdkRoots(binding.requirement).length > 0) warn(`skill_missing_sdk:${binding.name}`);
			if (binding.missing.length > 0) warn(`skill_missing_resource:${binding.name}`);
			if (binding.refused.length > 0) warn(`skill_resource_refused:${binding.name}`);
		}
	};
	/**
	 * Todo 19: the workspace binding of this application, issued when its manifest binds a skill (bindFrom). A resume with the same
	 * manifest keeps the recorded run; a changed manifest closes it; a planted link on the way refuses it. Never a public fallback.
	 */
	const issueWorkspace = () => {
		workspaceIssued = true;
		workspace = UNBOUND;
		if (skillManifest === null || skillManifest.bindings.size === 0) return;
		const { binding, fresh } = resolveWorkspace(workspaceEntries, skillManifest.digest);
		if (binding.state === "changed") {
			workspace = binding;
			warn("skill_workspace_changed");
			return;
		}
		try { makeWorkspace(agents, [id, "knowledge"], binding.runId); } catch {
			warn("skill_workspace_unsafe");
			return;
		}
		workspace = binding;
		if (fresh) {
			const data = { runId: binding.runId, manifest: binding.manifest };
			pi.appendEntry(WORKSPACE_ENTRY, data);
			workspaceEntries.push({ type: "custom", customType: WORKSPACE_ENTRY, data });
		}
	};
	const skillStatus = (name: string): SkillState => {
		const registrations = commandSkills();
		bindFrom(registrations);
		if (skillManifest === null) return "pending";
		const binding = skillManifest.bindings.get(name);
		if (!binding) return skillManifest.unbound.get(name) ?? "unavailable";
		return skillState(binding, registrations === null ? null : registrations.find((entry) => entry.name === name));
	};
	/** The bound file a path names, by its canonical original or its snapshot copy. The body itself is injected, never a readable file. */
	const skillResource = (path: string): SkillResource | undefined => {
		for (const binding of skillManifest?.bindings.values() ?? []) {
			const found = binding.resources.find((resource) => resource.source === path || resource.snapshot === path);
			if (found) return found;
		}
		return undefined;
	};
	// scope=false checks a lexical path: the write area is judged on the canonical target, so a link to MEMORY.md still works.
	const pathDenial = (path: string, write: boolean, scope = true): string | undefined => {
		if (!ready) return "agent_not_ready";
		if (!inside(root, path)) return OUTSIDE_KNOWLEDGE_REASON;
		if (!write) return undefined;
		if (inside(join(root, "source"), path)) return "agent_source_read_only";
		if (path === root || inside(join(root, ".lock"), path) || inside(join(root, ".lock.claim"), path)) return "agent_lock_protected";
		if (scope && !writable(root, path)) return WRITE_SCOPE_REASON;
		const outsideWorkspace = workspaceWriteDenial(relative(root, path).split(sep), workspace);
		if (outsideWorkspace) return outsideWorkspace;
		if (!claimLock()) return "agent_knowledge_locked";
		return undefined;
	};
	// D09: the descriptor copies of the scan calls in flight, by tool call id, with the input each call was given.
	const scans = new Map<string, { readonly copy: string; readonly into: string; readonly input: Record<string, unknown>; readonly given: unknown; readonly had: boolean; readonly skipped: number }>();
	const scanned = (canonicalPath: string) => [...scans.values()].some((scan) => inside(scan.into, canonicalPath));
	/** A scan call reads a descriptor copy of the paths it names: the native tool gets the copy's paths and searches only them. */
	const startScan = (event: ToolCall): Block | undefined => {
		const grep = event.toolName === "grep", given = event.input.path, had = "path" in event.input;
		const raw = given === undefined || (!grep && given === "") ? ["."] : typeof given === "string" && given !== "" ? [given]
			: grep && Array.isArray(given) && given.length > 0 && given.every((path): path is string => typeof path === "string" && path !== "") ? given : null;
		if (!raw) return blocked("agent_path_required");
		const lexical: string[] = [], named: string[] = [];
		for (const value of raw) {
			const path = resolve(root, value.replace(UNICODE_SPACES, " ").replace(/^@/, "").replace(/^~(?=\/|$)/, homedir()));
			const reason = pathDenial(path, false);
			if (reason) return blocked(reason);
			lexical.push(path);
			named.push(path);
			// grep reads `file:L<a>-L<b>` as a line range of `file` when no entry has the whole name, so the file is copied too.
			const selector = grep ? /^(.*):L\d+-L?\d+$/.exec(path) : null;
			if (selector?.[1] && inside(root, selector[1])) named.push(selector[1]);
		}
		// Todo 22 (D10): a peer request scans what its read tool and shell read: source, notes, MEMORY.md and its own outputs, never the public ones.
		const peer = fileBoundary?.peerOutputs();
		const copy = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-scan-"))), into = join(copy, "knowledge");
		try {
			const { skipped } = peer ? peerScanCopy({ agents, knowledge: root, request: peer.root, into, paths: named, bytes: grep })
				: scanCopy({ agents, knowledge: root, into, paths: named, bytes: grep, limits: SCAN_LIMITS });
			const mapped = lexical.map((path) => join(into, relative(root, path)));
			scans.set(event.toolCallId, { copy, into, input: event.input, given, had, skipped });
			event.input.path = Array.isArray(given) ? mapped : mapped[0];
		} catch (error) {
			rmSync(copy, { recursive: true, force: true });
			throw error;
		}
		return undefined;
	};
	/** Ends a scan call: its input names the model's paths again and its copy is removed. */
	const endScan = (toolCallId: string) => {
		const scan = scans.get(toolCallId);
		if (!scan) return undefined;
		scans.delete(toolCallId);
		if (scan.had) scan.input.path = scan.given;
		else delete scan.input.path;
		rmSync(scan.copy, { recursive: true, force: true });
		return scan;
	};
	const endScans = () => { for (const toolCallId of [...scans.keys()]) endScan(toolCallId); };
	/**
	 * Agent isolation todo 7: the restricted executor of this agent session's real shell, monitor and raw RPC bash (a managed session's
	 * engine never runs one without it). Its root gets a descriptor copy of the knowledge folder only under the read grant, and an output is
	 * published into knowledge/outputs/ only under the write grant, through the descriptor core and the write boundary of a write.
	 * The grants are the policy the Hub pushed for this open (`pushed`), not the model's tool exposure: the executor reads and writes
	 * through the descriptor core, never through a read or write tool registration.
	 */
	const granted = (name: string) => grantedTools.open === exposeOpen() && grantedTools.pushed.includes(name);
	let retireExecution: (() => void) | undefined;
	let retireCodeExecution: (() => void) | undefined;
	let retireChildFiles: (() => void) | undefined;
	const runCode = async (request: CodeRequest) => {
		const open = exposeOpen(), owner = sessionId;
		const sdk = await sdkForSession();
		const check = (path: string, write: boolean, bytes?: Uint8Array) => {
			request.signal?.throwIfAborted();
			if (!ready || owner !== sessionId || open !== exposeOpen()) throw new Error("agent_code_binding_changed");
			collaboration?.assertGeneralTool();
			request.authorize(path);
			// Todo 19 (F6): the code tools edit knowledge files in place; a peer request edits nothing outside its private outputs.
			if (write && collaboration?.isPeer()) throw new Error(PEER_CODE_WRITE_REASON);
			const reason = pathDenial(path, write);
			if (reason) throw new Error(reason);
			if (write && path === join(root, "MEMORY.md") && bytes !== undefined && bytes.byteLength > maxBytes) throw new Error(MEMORY_CAP_MESSAGE);
		};
		// Todo 22 (D10): a peer request's code tools read what its read tool, shell and scan tools read, never the public outputs.
		const peer = fileBoundary?.peerOutputs();
		const project = new CodeProject({ knowledge: root, check, queue: sdk.withFileMutationQueue,
			...(peer ? { fill: (into: string) => { peerScanCopy({ agents, knowledge: root, request: peer.root, into, paths: [root], bytes: true }); } } : {}) });
		return runRestrictedCode({
			request, parent: realpathSync(tmpdir()),
			prepare: copy => {
				check(root, false);
				const args = codeCallArgs(request.kind, request.tool, request.args, { knowledge: root, copy, home: homedir() });
				project.copy(copy);
				return args;
			},
			publish: async (copy, result) => {
				check(root, false);
				await project.apply(copy, codeWrites(request.kind, request.tool) && !(record(result) && result.isError === true));
				check(root, false);
				return scopeCodeResult(result, { knowledge: root, copy }).result;
			},
			observe: event => pi.rpc.emit("zgw.agent_exec", { phase: "released", ...event }),
		});
	};
	const restrictedExecutor = () => createRestrictedExecutor({
		parent: realpathSync(tmpdir()),
		// Todo 19: a launch of a session with a bound workspace starts in its copy and gets the usable skill packages (bound bytes only).
		workspace: () => {
			if (!ready || workspace.state !== "bound") return null;
			const packages = [...skillManifest?.bindings.values() ?? []].filter((binding) => {
				const state = skillStatus(binding.name), usable = state === "ready" || state === "missing_resource";
				if (!usable) warn(`skill_${state}:${binding.name}`);
				return usable;
			}).map((binding) => ({ name: binding.name, files: binding.resources.map((resource) => ({ path: resource.path, snapshot: resource.snapshot, digest: resource.digest })) }));
			return { cwd: workspaceParts(workspace.runId), packages };
		},
		copyIn: (into) => {
			if (!ready) throw new Error("agent_not_ready");
			// Todo 19 (F6): a launch of a peer request sees the knowledge it may read and that request's outputs, and its release publishes there.
			const peer = fileBoundary?.peerOutputs();
			if (!peer) {
				if (granted("read")) scanCopy({ agents, knowledge: root, into, paths: [root], bytes: true, limits: SCAN_LIMITS });
				return;
			}
			if (granted("read")) peerScanCopy({ agents, knowledge: root, request: peer.root, into, paths: [root], bytes: true });
			else mkdirSync(join(into, "outputs"), { mode: 0o700 });
			return (parts, bytes) => {
				if (!granted("write")) throw new Error("agent_exec_write_not_granted");
				peer.write(parts, bytes);
				return parts.join("/");
			};
		},
		publish: (parts, bytes) => {
			if (!granted("write")) throw new Error("agent_exec_write_not_granted");
			const reason = pathDenial(join(root, ...parts), true);
			if (reason) throw new Error(reason);
			using core = new AgentContentFiles(agents);
			const published = core.publish({ directory: [id, "knowledge", ...parts.slice(0, -1)], name: parts.at(-1)!, bytes, immutable: false });
			return [...parts.slice(0, -1), published.name].join("/");
		},
		observe: (event) => pi.rpc.emit("zgw.agent_exec", event),
	});
	pi.registerFilesystemPolicy({ check: ({ operation, canonicalPath, toolName }) => {
		try {
			// A copy is read only by the scan tools; nothing writes it.
			if (scanned(canonicalPath)) return toolName !== undefined && SCAN_TOOLS.includes(toolName) && operation !== "write" ? { allow: true } : { allow: false, reason: OUTSIDE_KNOWLEDGE_REASON };
			// T05: a skill snapshot is read only file by file, and only a file the applied manifest bound.
			if (skillManifest?.root && inside(skillManifest.root, canonicalPath)) return operation === "read" && skillResource(canonicalPath)?.snapshot === canonicalPath ? { allow: true } : { allow: false, reason: OUTSIDE_KNOWLEDGE_REASON };
			const reason = pathDenial(canonicalPath, operation === "write");
			return reason ? { allow: false, reason } : { allow: true };
		} catch { return { allow: false, reason: "agent_path_unavailable" }; }
	} });
	pi.on("session_start", async (_event, ctx) => {
		starting += 1;
		try { await startSession(ctx); } finally { starting -= 1; }
	});
	const startSession = async (ctx: Context) => {
		collaboration?.start(ctx);
		ready = false;
		appliedSha = null;
		startupWarnings = [];
		dailyWritten.clear();
		dailyCalls.clear();
		userInput = false;
		remind = undefined;
		retireActiveTools?.();
		retireActiveTools = installActiveTools(ctx.sessionManager, () => ready ? activeTools() : []);
		pi.setActiveTools([]);
		// T05: each application binds its own manifest; nothing of an earlier application's skills survives a restart or a failed reload.
		dropSkills();
		workspace = UNBOUND;
		workspaceIssued = false;
		workspaceEntries = [];
		fingerprint = null;
		lastPrompt = null;
		// Until this application binds its manifest the engine holds an empty one: no skill expands and no skill MCP server registers.
		pi.events.emit(SKILL_BINDING_EVENT, skillBinding(null, ctx.sessionManager.getSessionId()));
		workspaceEntries = (await ctx.sessionManager.getEntries?.() ?? []).filter((entry) => entry.type === "custom" && entry.customType === WORKSPACE_ENTRY);
		const token = readFileSync(runtimePaths().omoTokenFile, "utf8").trim();
		const base = gatewayUrl();
		const response = await fetch(new URL(`/internal/agent/${encodeURIComponent(id)}`, base), {
			headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(5_000),
		});
		if (!response.ok) throw new Error(`agent_definition_http_${response.status}`);
		const definition: unknown = await response.json();
		if (!record(definition) || !record(definition.fields) || typeof definition.body !== "string" || typeof definition.defaultsBody !== "string") throw new Error("agent_definition_invalid");
		validateAgentFields(definition.fields);
		if (typeof definition.fields.name !== "string") throw new Error("agent_name_invalid");
		agentName = definition.fields.name;
		const { memory, rules, tools: toolSettings, skills: allowedSkills } = definition.fields;
		if (!record(memory) || typeof memory.maxBytes !== "number" || !record(rules) || !record(toolSettings) ||
			!Array.isArray(allowedSkills) || !allowedSkills.every((s): s is string => typeof s === "string")) throw new Error("agent_definition_unmerged");
		agents = realpathSync(join(runtimeHome(), "agents"));
		const expected = join(agents, id, "knowledge");
		root = realpathSync(expected);
		if (root !== expected) throw new Error("agent_knowledge_symlink");
		if (realpathSync(ctx.cwd) !== root) throw new Error("agent_cwd_mismatch");
		sessionId = ctx.sessionManager.getSessionId();
		knowledgeLock?.release();
		knowledgeLock = new KnowledgeLock(root, sessionId);
		ownedStop?.();
		ownedStop = registerOwnedExecution(sessionId, "browser", async () => aside ? await aside.cleanup(id, "user_stop") : { stopped: [], failed: [] });
		maxBytes = memory.maxBytes;
		skills = [...new Set(allowedSkills)];
		tools = [...BASE_TOOLS, ...COLLABORATION_TOOLS, ...(toolSettings.web === true ? ["web_search", "webfetch"] : [])];
		const sections: string[] = [];
		for (const [enabled, path, heading] of [
			[rules.gateway, PACKAGE_RULES_FILE, PACKAGE_RULES_HEADING],
			[rules.install, join(runtimeHome(), INSTALL_RULES_FILE), INSTALL_RULES_HEADING],
		] as const) {
			if (enabled) { const source = readRulesFile(path, path === PACKAGE_RULES_FILE ? packageRulesDrop() : undefined); if (source.text) sections.push(`${heading}\n\n${source.text}`); }
		}
		// body already includes defaultsBody. Put the package daily rule first so defaults can override it.
		sections.push(DAILY_RULES, definition.body);
		if (toolSettings.web === true) sections.push(RESEARCH_RULES);
		// D03: MEMORY.md is read through the descriptor core; a link, a hardlink or a swap is reported and never injected.
		const memoryStart = sections.length;
		let memoryFile: Buffer | undefined;
		try {
			using core = new AgentContentFiles(agents);
			memoryFile = core.read([id, "knowledge", "MEMORY.md"]);
		} catch (error) {
			if (!(error instanceof AgentContentError)) throw error;
			if (error.errno !== 2) warn(error.code === "too_large" ? "memory_over_cap" : "memory_unsafe");
		}
		if (memoryFile !== undefined && memoryFile.byteLength > maxBytes) warn("memory_over_cap");
		else if (memoryFile !== undefined) sections.push(`<agent-memory>\n${memoryFile.toString("utf8")}\n</agent-memory>`);
		memoryIndex = sections.length > memoryStart ? memoryStart : -1;
		promptParts = sections;
		if (!claimLock()) warn("knowledge_locked");
		// Agents made before outputs/ existed get the folder from the lock owner.
		else {
			try { mkdirSync(join(root, "outputs"), { recursive: true }); } catch { warn("outputs_unavailable"); }
		}
		bindFrom(commandSkills());
		ready = true;
		retireExecution?.();
		retireExecution = installRestrictedExecution(ctx.sessionManager, restrictedExecutor());
		retireCodeExecution?.();
		retireCodeExecution = installCodeExecution(ctx.sessionManager, runCode);
		retireChildFiles?.();
		retireChildFiles = installChildFileOperations(ctx.sessionManager, () => {
			const peer = fileBoundary?.peerOutputs();
			return peer && peerFileOperations(peer, root);
		});
		if (collaboration) {
			const sdk = await sdkForSession();
			fileBoundary = new CollaborationSnapshots({ root: realpathSync(join(runtimeHome(), "agents")), control: collaboration,
				queue: sdk.withFileMutationQueue, workspaceDenial: (parts) => workspaceWriteDenial(parts, workspace), assertKnowledgeLock() {
					if (!ready || collaboration.capture().binding.agentId !== id || !claimLock()) throw new CollaborationExtensionError("agent_knowledge_locked");
				} });
			const files = knowledgeFiles(sdk, { agents, knowledge: root, beforeWrite: (path, bytes) => {
				const reason = pathDenial(path, true);
				if (reason) throw new Error(reason);
				if (path === join(root, "MEMORY.md") && bytes.byteLength > maxBytes) throw new Error(MEMORY_CAP_MESSAGE);
			} });
			fileBoundary.install(pi, { sdk: files, cwd: root, policy: async ({ operation, canonicalPath }) => {
				const reason = pathDenial(canonicalPath, operation === "write");
				return reason ? { allow: false, reason } : { allow: true };
			} });
		}
		appliedSha = typeof definition.sha === "string" ? definition.sha : null;
		fingerprintBase = { model: ctx.model, thinking: ctx.thinkingLevel };
		refreshFingerprint();
		pi.setActiveTools(activeTools());
	};
	pi.on("session_shutdown", async () => {
		ownedStop?.();
		ownedStop = undefined;
		retireActiveTools?.();
		retireActiveTools = undefined;
		retireCodeExecution?.();
		retireCodeExecution = undefined;
		retireExecution?.();
		retireExecution = undefined;
		retireChildFiles?.();
		retireChildFiles = undefined;
		endScans();
		collaboration?.revoke();
		knowledgeLock?.release();
		knowledgeLock = undefined;
		ready = false;
		dropSkills();
		workspace = UNBOUND;
		// PV-22: the session ends only after its owned tabs were closed and the browser CLI process ended.
		const ending = aside;
		aside = null;
		asideRegistry = new AsideTargetRegistry();
		await ending?.shutdown("session_shutdown");
	});
	pi.on("agent_settled", () => collaboration?.settle());
	const requestRules = loadRequestRules();
	const instructions = new TurnInstructions();
	pi.on("before_provider_request", (event, ctx) => applyRequestRules({ ...event, payload: instructions.apply(event, () => ctx.getSystemPrompt()) }, requestRules));
	let profile: PromptProfile = { nickname: undefined, agentName: "" };
	pi.on("before_agent_start", async (event) => {
		const made = instructions.begin();
		if (!ready) throw new Error("agent_not_ready");
		if (collaboration?.isPeer()) userInput = false;
		[profile, agentName] = await Promise.all([readPromptProfile(profile), readAgentPromptName(id, agentName)]);
		pi.setActiveTools(activeTools());
		// T05: the applied manifest's bound bodies only (bound here when session_start's registry named no locations). The bound files
		// are read through their snapshot copies; the knowledge file boundary is not widened.
		bindFrom((event.systemPromptOptions.skills ?? []).map((skill) => ({ name: skill.name, filePath: skill.filePath,
			...(skill.baseDir !== undefined ? { baseDir: skill.baseDir } : {}), ...(skill.sourceInfo?.source !== undefined ? { source: skill.sourceInfo.source } : {}),
			...(skill.sourceInfo?.scope !== undefined ? { scope: skill.sourceInfo.scope } : {}) })), true);
		refreshFingerprint();
		const base = event.systemPrompt.replace(/<available_skills>[\s\S]*?<\/available_skills>/g, "")
			.replace(/<skill_roots>[\s\S]*?<\/skill_roots>/g, "");
		// F4-B3: a skill whose SDK root the agent never gets is not offered to the model, so it is never run half-way.
		const selected = [...[...skillManifest?.bindings.values() ?? []].filter((binding) => unapprovedSdkRoots(binding.requirement).length === 0).map(skillBlock),
			workspaceBlock(workspace)].filter(Boolean).join("\n\n");
		// PV-13: the knowledge listing and MEMORY are shown only under the read authority (knowledgeDisclosureAllowed).
		const disclose = knowledgeDisclosureAllowed(grantedState(), managedAuthority);
		let files = "";
		// A broken listing must not stop the turn; the warning names the cause and the block is left out.
		if (disclose) try { files = filesBlock(root, collaboration?.isPeer() ? fileBoundary?.outputRoot() ?? null : root); } catch { warn("knowledge_listing_failed"); }
		// A reminder raised on an earlier KST day is dropped; it is shown once.
		// C1: write instructions only when this agent may write (legacy, or a managed agent with write/edit granted).
		const writes = writeInstructionsAllowed(grantedState());
		const prompt = promptParts.filter((part, index) => (writes || (part !== DAILY_RULES && part !== RESEARCH_RULES)) && (disclose || index !== memoryIndex)).join("\n\n");
		lastPrompt = sha256(JSON.stringify([prompt, selected]));
		const reminder = writes && remind === kstDate(now()) ? dailyReminder(remind) : "";
		remind = undefined;
		// The nickname line is the agent variant: the role instructions in `prompt` may set another form of address (todo 9).
		const added = [prompt, TOOL_REQUEST_RULES, selected, files, agentNamePrompt(agentName), agentNicknamePrompt(profile.nickname), reminder].filter(Boolean).join("\n\n");
		made(added);
		return { systemPrompt: [base, added].filter(Boolean).join("\n\n") };
	});
	pi.on("input", (event) => {
		if (!ready) { warn("agent_not_ready"); return { action: "handled" }; }
		if (collaboration?.input(event)) { userInput = false; return { action: "continue" }; }
		const known = new Set(pi.getCommands().filter((command) => command.source === "skill").map((command) => command.name.replace(/^skill:/, "")));
		for (const match of event.text.matchAll(/(?:^|\s)(\/skill:|\$(?:skill:)?)([a-zA-Z][a-zA-Z0-9:_-]*)(?=\s|$)/g)) {
			const name = match[2] ?? "";
			if (known.has(name) && !skills.includes(name)) { warn("skill_not_allowed"); return { action: "handled" }; }
			// T05/C02: the engine expands an invocation from the file on disk, so it runs only while that file is the applied snapshot.
			if (skills.includes(name)) {
				const state = skillStatus(name);
				if (state !== "ready" && state !== "missing_resource") { warn(`skill_${state}:${name}`); return { action: "handled" }; }
			}
		}
		userInput = true;
		return { action: "continue" };
	});
	pi.on("tool_call", async (event, ctx) => {
		if (!ready || !activeTools().includes(event.toolName)) return blocked(suspended.has(event.toolName) ? "tool_changed" : "agent_tool_not_allowed");
		try {
			if (collaboration?.isPeer()) await collaboration.observeClientInput();
			if (!COLLABORATION_TOOLS.includes(event.toolName)) collaboration?.assertGeneralTool();
		}
		catch (error) { if (error instanceof CollaborationExtensionError) return blocked(error.code); throw error; }
		if (SCAN_TOOLS.includes(event.toolName)) {
			try { return startScan(event); } catch (error) { return blocked(error instanceof Error ? error.message : "agent_path_unavailable"); }
		}
		if (event.toolName === "apply_patch") {
			// The engine's apply_patch writes every target itself by path: each one, both ends of a move included, is admitted here.
			if (collaboration?.isPeer()) return blocked("agent_patch_peer_unsupported");
			const targets = patchTargets(event.input);
			if (!targets) return blocked("agent_patch_invalid");
			try {
				for (const target of targets) {
					// No target is empty: trimming removes the space that ends every marker, so a bare marker never matches.
					if (target.includes("\0")) return blocked("agent_patch_invalid");
					if (target.split(/[\\/]/).includes("..")) return blocked(WRITE_DOTDOT_REASON);
					const lexical = resolve(root, target);
					const given = pathDenial(lexical, true, false) ?? (linkedFile(lexical) ? "agent_linked_file_read_only" : undefined);
					if (given) return blocked(given);
					const path = agentPath(lexical);
					const reason = pathDenial(path, true);
					if (reason) return blocked(reason);
					if (path !== lexical) return blocked(PATCH_LINK_REASON);
					if (path === join(root, "MEMORY.md")) return blocked(MEMORY_PATCH_REASON);
				}
			} catch (error) { return blocked(error instanceof Error ? error.message : "agent_path_unavailable"); }
			return;
		}
		if (!["read", "write", "edit"].includes(event.toolName)) return;
		if (collaboration?.isPeer()) return;
		try {
			if (typeof event.input.path !== "string" || event.input.path === "") return blocked("agent_path_required");
			const write = event.toolName !== "read";
			// Judge the argument as given: resolve() would remove a .. segment before the area checks see it.
			if (write && event.input.path.split(/[\\/]/).includes("..")) return blocked(WRITE_DOTDOT_REASON);
			const expanded = event.input.path.replace(/^~(?=\/|$)/, homedir());
			const lexical = resolve(root, expanded);
			const path = agentPath(lexical);
			// T05: a file the applied manifest bound is read from its read-only snapshot copy, without widening the knowledge boundary.
			const resource = write ? undefined : skillResource(lexical) ?? skillResource(path);
			if (resource) { event.input.path = resource.snapshot; return; }
			const reason = pathDenial(lexical, write, false) ?? (write && linkedFile(lexical) ? "agent_linked_file_read_only" : undefined) ?? pathDenial(path, write);
			if (reason) return blocked(reason);
			if (write && linkedFile(path)) return blocked("agent_linked_file_read_only");
			// Canonicalize the actual argument too; do not leave a checked symlink for the native tool to follow.
			event.input.path = path;
			const today = kstDate(now());
			if (write && path === dailyPath(root, today)) dailyCalls.set(event.toolCallId, today);
			if (!write || path !== agentPath(join(root, "MEMORY.md"))) return;
			if (memoryCall !== undefined) return blocked("agent_memory_busy");
			memoryCall = event.toolCallId;
			let bytes: number;
			if (event.toolName === "write") {
				if (typeof event.input.content !== "string") throw new Error("agent_write_content_required");
				bytes = Buffer.byteLength(event.input.content);
			} else {
				const edits = event.input.edits;
				if (!Array.isArray(edits) || !edits.every((e): e is Edit => record(e) && typeof e.oldText === "string" && typeof e.newText === "string")) throw new Error("agent_edit_input_invalid");
				// Run the pinned native editor against memory-only operations: BOM, CRLF, fuzzy and multi-edit semantics stay exact.
				const sdk = await sdkForSession();
				let result: string | undefined;
				await sdk.createEditTool(root, { operations: {
					readFile: async () => { using core = new AgentContentFiles(agents); return core.read(relative(agents, path).split(sep)); }, access: async () => {},
					writeFile: async (_path, content) => { result = content; },
				} }).execute(event.toolCallId, { path, edits });
				if (result === undefined) throw new Error("agent_edit_result_missing");
				bytes = Buffer.byteLength(result);
			}
			if (bytes > maxBytes) { memoryCall = undefined; return blocked(MEMORY_CAP_MESSAGE); }
		} catch (error) {
			if (memoryCall === event.toolCallId) memoryCall = undefined;
			return blocked(error instanceof Error ? error.message : "agent_path_unavailable");
		}
	});
	pi.on("tool_result", (event) => {
		if (memoryCall === event.toolCallId) memoryCall = undefined;
		const date = dailyCalls.get(event.toolCallId);
		dailyCalls.delete(event.toolCallId);
		// Only a write the tool reports as done counts as today's note; a failed write keeps the reminder.
		if (date !== undefined && event.isError === false) { dailyWritten.add(date); remind = undefined; }
		const scan = endScan(event.toolCallId);
		if (!scan) return undefined;
		// The result names knowledge paths: grep shows paths relative to knowledge/, errors and details the copy's absolute paths.
		const under = `${relative(root, scan.into)}${sep}`;
		const shown = (value: unknown): unknown => typeof value === "string" ? value.replaceAll(under, "").replaceAll(scan.into, root)
			: Array.isArray(value) ? value.map(shown) : record(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shown(item)])) : value;
		const content = shown(event.content ?? []) as unknown[];
		return { content: scan.skipped > 0 ? [...content, { type: "text", text: `[${SCAN_SKIPPED_NOTE}: ${scan.skipped} linked, special or oversized file(s) were not searched]` }] : content,
			details: shown(event.details) };
	});
	// A later hook/permission can refuse a call without a tool_result. Its turn end also releases the reservation.
	pi.on("agent_end", () => {
		// A scan call refused after admission has no tool_result either; its copy goes with the turn.
		endScans();
		memoryCall = undefined;
		// A call refused after admission has no tool_result; it never counts, also not by a late result.
		dailyCalls.clear();
		// A user turn that ends without a write to today's note raises the reminder for the next turn.
		const today = kstDate(now());
		if (userInput && !dailyWritten.has(today)) remind = today;
		userInput = false;
	});
	pi.on("session_abort", () => { endScans(); collaboration?.revoke(); memoryCall = undefined; });
}
