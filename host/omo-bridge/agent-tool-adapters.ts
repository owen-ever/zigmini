/**
 * 294 item 8: resource scope checks for the remaining tool classes (plan C1/C6/C8/C10, interfaces I04-I12).
 *
 * The catalog (src/agent/tool-catalog.ts) decides whether a tool and operation are granted at all. This module adds the
 * resource half at the real adapter boundary: each restriction adapter turns the call arguments into exact resources
 * (`path:`, `origin:`, `provider:`, `mcp:`, `session:`, `child:`, `exec:`, `schedule:`, `memory:`, `args:`) and an active
 * grant must cover every one of them. `run` executes the real tool only after the check and hands it a guard that
 * re-checks redirects, resolved paths and nested tool calls with the same grants.
 *
 * Order (C10): access state -> lifecycle/authority epoch -> exact permission source and resources -> fence at execution.
 * No source overrides an earlier deny. A granted tool runs every allowed operation on the same grant (BC4): there is no
 * per-action ticket, and arguments outside an exact opaque scope deny instead of asking again. Protected targets (gateway origins, loopback,
 * the permission ledger and runtime/settings roots) are refused before any grant is looked at.
 *
 * Indirect execution (exec tool proxy, MCP proxy, child, scheduled run) uses `ceiling`: the effective grants are the
 * intersection of the agent's own grants and the ceiling, never more than either side.
 */
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { isIP } from "node:net";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { authorizeTool, describeTool } from "../../src/agent/tool-catalog.ts";
import type { AgentAccessView, DenyReason, RegisteredToolMeta, ToolDescriptor, ToolGrant } from "../../src/agent/tool-permission-types.ts";
import { isProtectedUrl, originOf } from "../../src/agent/aside-targets.ts";
import { AgentContentError, AgentContentFiles, type ContentVersion } from "../../src/agent/file-core.ts";

/** A grant with the resources the operator confirmed. `path:` entries cover their subtree; every other entry is exact. */
export interface ScopedGrant extends ToolGrant {
	readonly resources: readonly string[];
}

/**
 * The adapter grants from the real ledger rows (AgentToolPermissionStore.policyGrants). A legacy row without stored
 * resources (null) gets none: it still covers resource-free classes as before, and a scoped class denies it unless the class
 * says what a grant naming nothing covers (AgentToolAdapters unnamedCovers: web, document MCP, MCP resources).
 */
export function ledgerGrants(rows: readonly (ToolGrant & { readonly resources?: readonly string[] | null })[]): ScopedGrant[] {
	return rows.map((row) => ({
		id: row.id, agentId: row.agentId, incarnation: row.incarnation, authorityEpoch: row.authorityEpoch, toolKey: row.toolKey,
		operations: row.operations, state: row.state, revision: row.revision, resources: row.resources ?? [],
	}));
}

/** A 293 selected attachment copy (I04/X1/X9). Its own authority, not a persistent tool grant. */
export interface SelectedAttachment {
	readonly attachmentId: string;
	readonly recipientAgentId: string;
	readonly authorityEpoch: number;
}

/**
 * Agent isolation todo 13: a terminal handle (a shell, a command, file or rpc watch) and the owner that started it: the durable session,
 * incarnation and gateway generation of the binding then active (execOwnerKey), as the engine records it (permission-system/dispatch.js).
 */
export interface ExecHandle {
	readonly id: string;
	readonly owner: string;
}
export const execOwnerKey = (binding: { readonly durableSessionId: string; readonly sessionIncarnation: string; readonly gatewayGeneration: string }) =>
	JSON.stringify([binding.durableSessionId, binding.sessionIncarnation, binding.gatewayGeneration]);

export interface AdapterContext {
	readonly view: AgentAccessView;
	readonly role: "agent" | "work";
	readonly grants: readonly ScopedGrant[];
	/** Indirect execution: effective grants are the intersection with these. null for a direct call. */
	readonly ceiling: readonly ScopedGrant[] | null;
	/** The agent's work root; relative paths resolve against it. */
	readonly root: string;
	/** The agent's own memory folder. Memory tools write only below it. */
	readonly memoryRoot: string;
	readonly sessionId: string;
	/** `execOwner`: the current binding's execOwnerKey; without one no handle is owned. */
	readonly owned: { readonly children: readonly string[]; readonly sessions: readonly string[]; readonly execs: readonly ExecHandle[]; readonly execOwner?: string };
	/**
	 * Todo 16: the agent's own model and allowed fallbacks ("provider/id", the engine's agentAllowedModels). thread_set_model and a
	 * thread_create model must be one of them; without the list no model change is allowed.
	 */
	readonly models?: readonly string[];
	readonly attachments: readonly SelectedAttachment[];
	/** Resolves the inner tool and arguments of an MCP proxy call. null when it cannot be resolved. */
	readonly resolveProxy: (args: Record<string, unknown>) => { tool: RegisteredToolMeta; args: Record<string, unknown> } | null;
}

export interface AdapterDeps {
	readonly gatewayOrigins: readonly string[];
	/** Ledger, runtime home, secrets and engine settings. Never readable or writable through any adapter. */
	readonly protectedRoots: readonly string[];
	readonly realpath?: (path: string) => string;
}

export interface ToolCall {
	readonly tool: RegisteredToolMeta;
	readonly operation: string;
	readonly args: Record<string, unknown>;
}

export type AdapterDeny = DenyReason | "scope_not_granted" | "protected_path" | "protected_origin" | "invalid_target" | "not_owned"
	| "full_access_child" | "user_answer_proxy" | "adapter_elsewhere" | "nesting_too_deep" | "model_outside_ceiling" | "self_refused";

export type AdapterOutcome =
	| { readonly decision: "allow"; readonly grantId: string | null; readonly resources: readonly string[]; readonly descriptor: ToolDescriptor }
	| { readonly decision: "deny"; readonly reason: AdapterDeny }
	| { readonly decision: "hold"; readonly reason: "tool_changed" };

export class AdapterDenied extends Error {
	constructor(readonly reason: AdapterDeny) {
		super(`agent_tool_denied:${reason}`);
	}
}

const MAX_DEPTH = 4;
const SPAWN = new Set(["task", "task_create", "workflow", "workpool", "team_create"]);
const SCHEDULE = new Set(["schedule_wakeup", "schedule_prompt"]);
/** owned_session thread controls whose omitted target is the calling session itself (the engine's schema: thread optional, "Omit or pass self"). */
const THREAD_SELF_DEFAULT = new Set(["thread_rename"]);

function canonical(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonical);
	if (value && typeof value === "object")
		return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]));
	return value;
}

export const argsDigest = (args: unknown) => createHash("sha256").update(JSON.stringify(canonical(args ?? null))).digest("hex");

/** Real path of a file that may not exist yet: the nearest existing parent is resolved and the rest appended. */
export function realTarget(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		const parent = dirname(path);
		if (parent === path) return path;
		return resolve(realTarget(parent), basename(path));
	}
}

const within = (path: string, root: string) => path === root || path.startsWith(root.endsWith("/") ? root : `${root}/`);

/** True when `have` covers `want`: a `path:` entry covers its subtree, every other kind must match exactly. */
export function covers(have: string, want: string): boolean {
	if (have.startsWith("path:") && want.startsWith("path:")) return within(want.slice(5), have.slice(5));
	return have === want;
}

const sameKey = (a: ToolGrant, b: ToolGrant) =>
	a.toolKey.sourceKind === b.toolKey.sourceKind && a.toolKey.ownerId === b.toolKey.ownerId
	&& a.toolKey.originalName === b.toolKey.originalName && a.toolKey.registrationDigest === b.toolKey.registrationDigest;

/**
 * Only what both sides allow: same tool registration, shared operations, and the narrower of each resource pair. Two grants that name no
 * resource (a resource-free tool, or a class whose unnamed grant has its own cover) intersect to one naming none; a pair where only one
 * side names resources, or whose resources do not meet, is an empty intersection and is dropped (todo 14).
 */
export function intersectGrants(own: readonly ScopedGrant[], ceiling: readonly ScopedGrant[]): ScopedGrant[] {
	const out: ScopedGrant[] = [];
	for (const grant of own) {
		for (const limit of ceiling) {
			if (!sameKey(grant, limit)) continue;
			const operations = grant.operations.filter((operation) => limit.operations.includes(operation));
			const resources = [...new Set([
				...grant.resources.filter((r) => limit.resources.some((l) => covers(l, r))),
				...limit.resources.filter((l) => grant.resources.some((r) => covers(r, l))),
			])];
			const unnamed = grant.resources.length === 0 && limit.resources.length === 0;
			if (operations.length > 0 && (resources.length > 0 || unnamed)) out.push({ ...grant, operations, resources });
		}
	}
	return out;
}

/** Child grants (C1 sub-task row): the parent's current effective grants limited to the requested tool names. */
export function childGrants(parent: readonly ScopedGrant[], requestedTools: readonly string[]): ScopedGrant[] {
	return parent.filter((grant) => requestedTools.includes(grant.toolKey.originalName));
}

const str = (value: unknown) => (typeof value === "string" && value.length > 0 && !value.includes("\0") ? value : null);
const list = (value: unknown) => (Array.isArray(value) ? value : value === undefined ? [] : [value]);

/** Every target path of an apply_patch body. */
export function patchPaths(input: string): string[] {
	const out: string[] = [];
	for (const line of input.split("\n")) {
		const match = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/.exec(line) ?? /^\*\*\* Move to: (.+)$/.exec(line);
		if (match?.[1]) out.push(match[1].trim());
	}
	return out;
}

/**
 * Local file paths a show_html_page document loads, as the engine's html-render reads them (todo 12): an absolute path (never a
 * protocol-relative `//` URL) in a src, poster, href, data or background attribute, each srcset candidate, and a CSS url().
 */
export function htmlPaths(html: string): string[] {
	const attributes = [...html.matchAll(/\b(?:src|poster|href|xlink:href|data|background)\s*=\s*["']?(\/(?!\/)[^"'\s>]+)/gi)].map((match) => match[1] as string);
	const srcset = [...html.matchAll(/\bsrcset\s*=\s*["']([^"']*)["']/gi)]
		.flatMap((match) => (match[1] as string).split(",").map((candidate) => candidate.trim().split(/\s+/)[0] ?? ""))
		.filter((path) => path.startsWith("/") && !path.startsWith("//"));
	const css = [...html.matchAll(/url\(\s*["']?(\/(?!\/)[^"')\s]+)["']?\s*\)/gi)].map((match) => match[1] as string);
	return [...new Set([...attributes, ...srcset, ...css])];
}

/** Protected IPv4 ranges as numeric octets of the base address and the prefix length (compared as numbers, like src/enroll.ts). */
const IPV4_PROTECTED: readonly (readonly [readonly number[], number])[] = [
	[[0, 0, 0, 0], 8], [[10, 0, 0, 0], 8], [[100, 64, 0, 0], 10], [[127, 0, 0, 0], 8], [[169, 254, 0, 0], 16], [[172, 16, 0, 0], 12], [[192, 0, 0, 0], 24],
	[[192, 0, 2, 0], 24], [[192, 88, 99, 0], 24], [[192, 168, 0, 0], 16], [[198, 18, 0, 0], 15], [[198, 51, 100, 0], 24], [[203, 0, 113, 0], 24],
	[[224, 0, 0, 0], 4], [[240, 0, 0, 0], 4],
];
const octetsNumber = (octets: readonly number[]) => octets.reduce((value, octet) => value * 256 + octet, 0);
const ipv4Number = (address: string) => octetsNumber(address.split(".").map(Number));
const ipv4Prefix = (value: number, bits: number) => Math.floor(value / 2 ** (32 - bits));
const ipv4Protected = (address: string) => IPV4_PROTECTED.some(([base, bits]) => ipv4Prefix(ipv4Number(address), bits) === ipv4Prefix(octetsNumber(base), bits));
const embeddedIpv4 = (high: number, low: number) => `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
function ipv6Protected(address: string): boolean {
	let text = address;
	const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
	if (dotted) {
		const value = ipv4Number(dotted[1] as string);
		text = `${text.slice(0, -(dotted[1] as string).length)}${Math.floor(value / 65536).toString(16)}:${(value % 65536).toString(16)}`;
	}
	const [head = "", tail] = text.split("::");
	const left = head === "" ? [] : head.split(":");
	const right = tail === undefined || tail === "" ? [] : tail.split(":");
	const g = [...left, ...(tail === undefined ? [] : Array<string>(8 - left.length - right.length).fill("0")), ...right].map((group) => Number.parseInt(group, 16));
	const at = (i: number) => g[i] ?? 0;
	if (g.slice(0, 6).every((group) => group === 0)) return true;
	if (g.slice(0, 5).every((group) => group === 0) && at(5) === 0xffff) return ipv4Protected(embeddedIpv4(at(6), at(7)));
	if (at(0) === 0x64 && at(1) === 0xff9b && g.slice(2, 6).every((group) => group === 0)) return ipv4Protected(embeddedIpv4(at(6), at(7)));
	if (at(0) === 0x2002) return ipv4Protected(embeddedIpv4(at(1), at(2)));
	if (at(0) === 0x2001 && (at(1) === 0 || at(1) === 0xdb8)) return true;
	return (at(0) & 0xfe00) === 0xfc00 || (at(0) & 0xffc0) === 0xfe80 || (at(0) & 0xffc0) === 0xfec0 || (at(0) & 0xff00) === 0xff00;
}

/**
 * A host no web tool may reach, whatever the grant (todo 8, the same table as the engine's network fence): local names, and literal
 * addresses that are not public internet addresses (loopback, private, shared, link-local, reserved, IPv4-mapped or embedded forms).
 * The URL parser has already turned numeric and hex IPv4 forms into dotted ones.
 */
export function protectedHost(hostname: string): boolean {
	const host = hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
	if (host === "localhost" || [".localhost", ".local", ".internal"].some((suffix) => host.endsWith(suffix))) return true;
	const family = isIP(host.split("%")[0] as string);
	if (family === 4) return ipv4Protected(host);
	return family === 6 && ipv6Protected(host.split("%")[0] as string);
}

/** The credential pages of src/agent/aside-targets.ts, matched on the decoded path so `%6Cogin` and `%256Cogin` are `login` too. */
const CREDENTIAL_PATH = /\/(login|signin|sign-in|logout|password|passwords|oauth|authorize|2fa|mfa|security|credentials?)(\/|$|\?)/i;
function decodedPath(pathname: string): string {
	let path = pathname;
	for (let round = 0; round < 3; round++) {
		try { path = decodeURIComponent(path); } catch { break; }
	}
	return path;
}

type Resolved = { readonly resources: string[] } | { readonly deny: AdapterDeny };

/** The engine web tools whose grant naming no site covers every public target (operator decision 2026-11-21). */
const WHOLE_WEB_TOOLS: readonly string[] = ["webfetch", "web_search"];

export class AgentToolAdapters {
	private readonly realpath: (path: string) => string;

	constructor(private readonly deps: AdapterDeps) {
		this.realpath = deps.realpath ?? realTarget;
	}

	/** One canonical `path:` resource, or a deny for protected or malformed targets. Checked lexically and after symlinks. */
	path(ctx: AdapterContext, raw: unknown): Resolved {
		const value = str(raw);
		if (value === null) return { deny: "invalid_target" };
		const lexical = isAbsolute(value) ? resolve(value) : resolve(ctx.root, value);
		const real = this.realpath(lexical);
		const roots = this.deps.protectedRoots.flatMap((root) => [root, this.realpath(root)]);
		if (roots.some((root) => within(lexical, root) || within(real, root))) return { deny: "protected_path" };
		return { resources: [`path:${real}`] };
	}

	private paths(ctx: AdapterContext, raws: readonly unknown[]): Resolved {
		if (raws.length === 0) return { deny: "invalid_target" };
		const resources: string[] = [];
		for (const raw of raws) {
			const one = this.path(ctx, raw);
			if ("deny" in one) return one;
			resources.push(...one.resources);
		}
		return { resources };
	}

	url(raw: unknown): Resolved {
		const value = str(raw);
		if (value === null || originOf(value) === null) return { deny: "invalid_target" };
		const target = new URL(value);
		if (target.username !== "" || target.password !== "") return { deny: "invalid_target" };
		if (isProtectedUrl(value, this.deps.gatewayOrigins) || protectedHost(target.hostname) || CREDENTIAL_PATH.test(decodedPath(target.pathname))) {
			return { deny: "protected_origin" };
		}
		return { resources: [`origin:${target.origin}`] };
	}

	/**
	 * The `mcp:` servers this tool's effective grants allow: what mcp_list_resources without a server may list (never every server).
	 * A grant naming servers allows those; a grant naming none allows the servers of the agent's MCP tool grants (mcpToolServers).
	 */
	private mcpServers(ctx: AdapterContext, d: ToolDescriptor): string[] {
		const effective = ctx.ceiling === null ? ctx.grants : intersectGrants(ctx.grants, ctx.ceiling);
		const own = effective.filter((g) => g.toolKey.sourceKind === d.key.sourceKind && g.toolKey.ownerId === d.key.ownerId
			&& g.toolKey.originalName === d.key.originalName);
		return [...new Set(own.flatMap((g) => (g.resources.length > 0 ? g.resources.filter((resource) => resource.startsWith("mcp:")) : this.mcpToolServers(ctx))))].sort();
	}

	/**
	 * The servers whose MCP tools the agent holds now (an active grant of this agent, lifecycle and authority epoch, within the
	 * ceiling): the "allowed servers" of an MCP resource grant that names none, as the engine derives them from the pushed policy.
	 */
	private mcpToolServers(ctx: AdapterContext): string[] {
		const { view } = ctx;
		const effective = ctx.ceiling === null ? ctx.grants : intersectGrants(ctx.grants, ctx.ceiling);
		return effective.filter((g) => g.toolKey.sourceKind === "mcp" && g.state === "active" && g.agentId === view.agentId
			&& g.incarnation === view.lifecycleEpoch && g.authorityEpoch === view.authorityEpoch).map((g) => `mcp:${g.toolKey.ownerId}`);
	}

	/**
	 * What a grant that names no resource covers (operator decision 2026-11-21, plan BC3), checked after resources() refused the
	 * protected targets: webfetch and web_search every public target, a document MCP tool its own provider, an MCP resource tool the
	 * servers of the agent's MCP tool grants. Every other scoped class: nothing (empty intersection).
	 */
	private unnamedCovers(ctx: AdapterContext, d: ToolDescriptor, wants: readonly string[]): boolean {
		if (d.restrictionAdapter === "web_origin") {
			return d.key.sourceKind === "mcp" || (d.key.sourceKind === "builtin" && d.key.ownerId === "engine" && WHOLE_WEB_TOOLS.includes(d.key.originalName));
		}
		// Todo 16: a thread control's `session:` resource is the agent itself or a session it owns (ownedSession checked it); the grant names none.
		if (d.restrictionAdapter === "owned_session" || d.restrictionAdapter === "owned_thread") return wants.every((want) => want.startsWith("session:"));
		const servers = this.mcpToolServers(ctx);
		return d.restrictionAdapter === "mcp_resource" && wants.every((want) => servers.includes(want));
	}

	/**
	 * A grant naming resources covers exactly what it names; one naming none covers what unnamedCovers gives its class. A call that
	 * touches no resource (a resource-free class) is covered by its grant either way.
	 */
	private grantCovers(ctx: AdapterContext, d: ToolDescriptor, grant: ScopedGrant, wants: readonly string[]): boolean {
		return grant.resources.length > 0 || wants.length === 0 ? this.covered(grant, wants) : this.unnamedCovers(ctx, d, wants);
	}

	/** Resources one call touches, by the descriptor's restriction adapter. */
	resources(ctx: AdapterContext, d: ToolDescriptor, call: ToolCall): Resolved {
		const a = call.args;
		const name = d.key.originalName;
		switch (d.restrictionAdapter) {
			case "path_scope": {
				if (name === "apply_patch") return this.paths(ctx, patchPaths(String(a.input ?? a.patch ?? "")));
				const raws = [...list(a.path), ...list(a.paths), ...list(a.file_path), ...list(a.filePath)];
				return this.paths(ctx, raws.length > 0 ? raws : [ctx.root]);
			}
			case "web_origin": {
				if (a.url !== undefined) return this.url(a.url);
				if (str(a.query ?? a.libraryName ?? a.libraryId) === null) return { deny: "invalid_target" };
				return { resources: [`provider:${d.key.ownerId}/${name}`] };
			}
			case "media_io": {
				const resources: string[] = [];
				// The engine's argument names too (todo 12): look_at file_paths, generate_image reference_image_paths, mask_image_path, output_path.
				for (const raw of [...list(a.path), ...list(a.paths), ...list(a.image), ...list(a.images), ...list(a.file_path), ...list(a.file_paths),
					...list(a.reference_image_paths), ...list(a.mask_image_path)]) {
					const one = typeof raw === "string" && /^https?:/i.test(raw) ? this.url(raw) : this.path(ctx, raw);
					if ("deny" in one) return one;
					resources.push(...one.resources);
				}
				if ((a.output ?? a.output_path) !== undefined) {
					const out = this.path(ctx, a.output ?? a.output_path);
					if ("deny" in out) return out;
					resources.push(...out.resources);
				}
				resources.push(`provider:${d.key.ownerId}/${name}`);
				return { resources };
			}
			case "display_surface": {
				const embedded = htmlPaths(String(a.html ?? ""));
				const files = embedded.length > 0 ? this.paths(ctx, embedded) : { resources: [] as string[] };
				return "deny" in files ? files : { resources: [...files.resources, "display:self"] };
			}
			case "mcp_resource": {
				if (a.server === undefined && name === "mcp_list_resources") {
					const servers = this.mcpServers(ctx, d);
					return servers.length === 0 ? { deny: "scope_not_granted" } : { resources: servers };
				}
				const server = str(a.server);
				return server === null ? { deny: "invalid_target" } : { resources: [`mcp:${server}`] };
			}
			case "self_identity": {
				if (call.operation === "read_self") return { resources: [`memory:${ctx.view.agentId}`] };
				const target = this.path(ctx, a.file_path ?? a.path ?? ctx.memoryRoot);
				if ("deny" in target) return target;
				const memory = this.realpath(resolve(ctx.memoryRoot));
				if (!within((target.resources[0] as string).slice(5), memory)) return { deny: "not_owned" };
				return { resources: [`memory:${ctx.view.agentId}`] };
			}
			case "owned_session": {
				if (name === "thread_answer") return { deny: "user_answer_proxy" };
				if (name === "thread_create") {
					// Todo 16: opening an existing thread needs one the agent owns; a new thread starts on one of the agent's own models.
					if (a.thread !== undefined || a.fork_from !== undefined) return this.ownedSession(ctx, a.thread ?? a.fork_from);
					return a.model === undefined ? { resources: [`session:${name}`] } : this.modelCeiling(ctx, a.model, [`session:${name}`]);
				}
				if (name === "thread_list" || name === "thread_bindings") return { resources: [`session:${name}`] };
				const target = a.thread ?? a.thread_id ?? a.threadId ?? a.session_id ?? a.target;
				const owned = this.ownedSession(ctx, target === undefined && THREAD_SELF_DEFAULT.has(name) ? "self" : target);
				return name === "thread_set_model" && "resources" in owned ? this.modelCeiling(ctx, a.model, owned.resources) : owned;
			}
			case "owned_child": {
				if (SPAWN.has(name)) {
					if (a.preset === "full-access" || a.fullAccess === true || a.permission === "full-access") return { deny: "full_access_child" };
					return { resources: ["child:new"] };
				}
				const id = str(a.task_id ?? a.taskId ?? a.name ?? a.team);
				if (id === null) return { deny: "invalid_target" };
				return ctx.owned.children.includes(id) ? { resources: [`child:${id}`] } : { deny: "not_owned" };
			}
			case "self_state": {
				if (!SCHEDULE.has(name)) return { resources: [`self:${ctx.sessionId}`] };
				const target = a.target ?? a.session ?? ctx.sessionId;
				return target === ctx.sessionId ? { resources: [`schedule:${ctx.sessionId}`] } : { deny: "not_owned" };
			}
			case "restricted_exec": {
				if (name === "monitor" && a.action === "rearm") return a.bash_id === undefined ? this.ownedHandles(ctx) : this.ownedHandle(ctx, a.bash_id);
				if (name === "monitor" && a.path !== undefined) return this.path(ctx, a.path);
				if (name === "monitor" && a.target !== undefined) return this.rpcTarget(ctx, a.target);
				return { resources: [`exec:${ctx.root}`] };
			}
			case "owned_exec_handle":
				return name === "kill_bash" && a.all === true ? this.ownedHandles(ctx) : this.ownedHandle(ctx, a.bash_id ?? a.id);
			case "exact_args":
				return { resources: [`args:${argsDigest(a)}`] };
			case "metadata_only":
			case "own_history":
			case "role_only":
				return { resources: [] };
			case "browser_target":
				// zgw_aside has its own C7 adapter (host/omo-bridge/agent-control.ts); the other browser tools have none yet.
				return { deny: d.adapterReady ? "adapter_elsewhere" : "adapter_not_ready" };
			case "owned_thread":
				// thread_close and thread_archive (todo 16, operator decision 3755c9bf): only a thread the agent owns, never its own session
				// (an omitted thread means itself), as the engine's agentSelfThreadOwned decides. Like the engine, only `thread` names the target.
				return this.ownedThread(ctx, a.thread ?? "self");
			case "relocation_target":
				// Todo 16: listing reaches only the offering app; a move needs a grant naming that destination (unnamed covers nothing).
				if (name === "list_relocation_targets") return { resources: [] };
				return str(a.target) === null ? { deny: "invalid_target" } : { resources: [`relocation:${a.target}`] };
			default:
				return { deny: "not_grantable" };
		}
	}

	/** Todo 16: "self" or the agent's own session id is the agent itself; any other id must be a session it owns. A name or link is never one. */
	private ownedSession(ctx: AdapterContext, raw: unknown): Resolved {
		const id = str(raw);
		if (id === null) return { deny: "invalid_target" };
		if (id === "self" || id === ctx.sessionId) return { resources: [`session:${ctx.sessionId}`] };
		return ctx.owned.sessions.includes(id) ? { resources: [`session:${id}`] } : { deny: "not_owned" };
	}

	/** Todo 16: close or archive reaches a session the agent owns; the agent itself ("self" or its own id) is refused. */
	private ownedThread(ctx: AdapterContext, raw: unknown): Resolved {
		return raw === "self" || raw === ctx.sessionId ? { deny: "self_refused" } : this.ownedSession(ctx, raw);
	}

	/** Todo 16: a model a thread is put on must be one of the agent's own models and allowed fallbacks ("provider/id"). */
	private modelCeiling(ctx: AdapterContext, raw: unknown, resources: string[]): Resolved {
		const model = str(raw);
		return model !== null && ctx.models !== undefined && ctx.models.includes(model) ? { resources } : { deny: "model_outside_ceiling" };
	}

	/** Todo 13: a handle the current binding started (same id and owner key), or not_owned; a handle of an earlier binding is never one. */
	private ownedHandle(ctx: AdapterContext, raw: unknown): Resolved {
		const id = str(raw);
		if (id === null) return { deny: "invalid_target" };
		const owner = ctx.owned.execOwner;
		return owner !== undefined && ctx.owned.execs.some((handle) => handle.id === id && handle.owner === owner) ? { resources: [`exec-handle:${id}`] } : { deny: "not_owned" };
	}

	/** Todo 13: every handle of the current binding (kill_bash all, a rearm of all paused watches); none without a binding. */
	private ownedHandles(ctx: AdapterContext): Resolved {
		const owner = ctx.owned.execOwner;
		return { resources: owner === undefined ? [] : ctx.owned.execs.filter((handle) => handle.owner === owner).map((handle) => `exec-handle:${handle.id}`) };
	}

	/**
	 * Todo 13: an rpc monitor target, resolved before anything subscribes: the agent's own session, its children, an owned child or session, or
	 * one other session id a grant must name. "all", a task id (st_) and a remote session (<device>/<session>) are never an agent's target.
	 */
	private rpcTarget(ctx: AdapterContext, raw: unknown): Resolved {
		const target = str(raw);
		if (target === null) return { deny: "invalid_target" };
		if (target === "children") return { resources: [`children:${ctx.sessionId}`] };
		if (target === ctx.sessionId || ctx.owned.sessions.includes(target)) return { resources: [`session:${target}`] };
		if (ctx.owned.children.includes(target)) return { resources: [`child:${target}`] };
		if (target === "all" || target.startsWith("st_") || target.includes("/")) return { deny: "not_owned" };
		return { resources: [`session:${target}`] };
	}

	/** The full check for one call. Never executes anything. */
	authorize(ctx: AdapterContext, call: ToolCall, depth = 0): AdapterOutcome {
		if (depth > MAX_DEPTH) return { decision: "deny", reason: "nesting_too_deep" };
		const { view } = ctx;
		if (view.accessState !== "open") return { decision: "deny", reason: "agent_access_blocked" };
		const descriptor = describeTool(call.tool);
		if (descriptor.restrictionAdapter === "mcp_proxy") {
			const inner = ctx.resolveProxy(call.args);
			if (inner === null) return { decision: "deny", reason: "proxy_target_unresolved" };
			return this.authorize(ctx, { tool: inner.tool, operation: call.operation, args: inner.args }, depth + 1);
		}
		if (descriptor.restrictionAdapter === "attachment_selection") return this.attachment(ctx, call, descriptor);
		const resolved = this.resources(ctx, descriptor, call);
		if ("deny" in resolved) return { decision: "deny", reason: resolved.deny };
		const effective = ctx.ceiling === null ? ctx.grants : intersectGrants(ctx.grants, ctx.ceiling);
		const candidates = effective.filter((g) => g.toolKey.sourceKind === descriptor.key.sourceKind && g.toolKey.ownerId === descriptor.key.ownerId
			&& g.toolKey.originalName === descriptor.key.originalName);
		let last: AdapterOutcome = { decision: "deny", reason: "no_grant" };
		if (candidates.length === 0) {
			const base = authorizeTool({ descriptor, grant: null, access: view, operation: call.operation, role: ctx.role });
			if (base.decision !== "allow") return base;
			return { decision: "allow", grantId: null, resources: resolved.resources, descriptor };
		}
		for (const grant of candidates) {
			const base = authorizeTool({ descriptor, grant, access: view, operation: call.operation, role: ctx.role });
			if (base.decision !== "allow") {
				last = base;
				continue;
			}
			if (!this.grantCovers(ctx, descriptor, grant, resolved.resources)) {
				last = { decision: "deny", reason: "scope_not_granted" };
				continue;
			}
			return { decision: "allow", grantId: grant.id, resources: resolved.resources, descriptor };
		}
		return last;
	}

	/** Grant `path:` entries are compared by their real path too, like the requested targets. */
	private covered(grant: ScopedGrant, wants: readonly string[]): boolean {
		const haves = grant.resources.map((have) => (have.startsWith("path:") ? `path:${this.realpath(have.slice(5))}` : have));
		return wants.every((want) => haves.some((have) => covers(have, want)));
	}

	private attachment(ctx: AdapterContext, call: ToolCall, descriptor: ToolDescriptor): AdapterOutcome {
		const id = str(call.args.attachmentId ?? call.args.attachment_id);
		if (id === null) return { decision: "deny", reason: "invalid_target" };
		const ok = ctx.attachments.some((s) => s.attachmentId === id && s.recipientAgentId === ctx.view.agentId && s.authorityEpoch === ctx.view.authorityEpoch);
		return ok ? { decision: "allow", grantId: null, resources: [`attachment:${id}`], descriptor } : { decision: "deny", reason: "no_grant" };
	}

	/**
	 * Authorize, then run the real tool once. The guard re-checks every later target with the same context: redirect
	 * hops, resolved paths, nested tool calls (intersected with the effective grants), and child grant sets. A call allowed
	 * without a grant (bootstrap, selected attachment) has no scope, so the guard refuses every later path or URL.
	 */
	async run<T>(ctx: AdapterContext, call: ToolCall, execute: (args: Record<string, unknown>, guard: AdapterGuard) => Promise<T>, depth = 0): Promise<T> {
		const outcome = this.authorize(ctx, call, depth);
		if (outcome.decision === "hold") throw new AdapterDenied("grant_not_active");
		if (outcome.decision === "deny") throw new AdapterDenied(outcome.reason);
		const effective = ctx.ceiling === null ? ctx.grants : intersectGrants(ctx.grants, ctx.ceiling);
		const scope = outcome.grantId === null ? null : effective.find((g) => g.id === outcome.grantId) ?? null;
		const { descriptor } = outcome;
		const guard: AdapterGuard = {
			url: (url) => {
				const one = this.url(url);
				if ("deny" in one) throw new AdapterDenied(one.deny);
				if (scope === null || !this.grantCovers(ctx, descriptor, scope, one.resources)) throw new AdapterDenied("scope_not_granted");
			},
			path: (path) => {
				const one = this.path(ctx, path);
				if ("deny" in one) throw new AdapterDenied(one.deny);
				if (scope === null || !this.grantCovers(ctx, descriptor, scope, one.resources)) throw new AdapterDenied("scope_not_granted");
			},
			nested: (inner, innerExecute) => this.run({ ...ctx, ceiling: effective }, inner, innerExecute, depth + 1),
			child: (requestedTools) => childGrants(effective, requestedTools),
		};
		return execute(call.args, guard);
	}
}

export interface AdapterGuard {
	readonly url: (url: string) => void;
	readonly path: (path: string) => void;
	readonly nested: <U>(call: ToolCall, execute: (args: Record<string, unknown>, guard: AdapterGuard) => Promise<U>) => Promise<U>;
	readonly child: (requestedTools: readonly string[]) => ScopedGrant[];
}

/**
 * Agent isolation todo 10 (plan BC3/BC5, GAP-2/GAP-6): the LSP and AST tools of a registered agent. Each call runs in its own restricted
 * launch (host/omo-bridge/agent-execution.ts createCodeRunner) over a descriptor copy of the agent's knowledge folder, the approved
 * project root. These are the scope halves of that launch: the call's paths moved into the copy (codeCallArgs), every path or file URI a
 * result names moved back or withheld (scopeCodeResult), and the files the call changed in the copy (codeChanges), which the agent's
 * write boundary then admits all or none.
 */
export type CodeKind = "lsp" | "ast";
/** The tool names of each kind as the engine's runtime serves them (the LSP daemon's tool names, the ast-grep server's tools). */
export const CODE_TOOLS: Readonly<Record<CodeKind, readonly string[]>> = {
	lsp: ["diagnostics", "goto_definition", "find_references", "symbols", "prepare_rename", "rename"],
	ast: ["search", "rewrite", "scan"],
};
/** The calls whose changes are published (the catalog's local_write rows lsp_rename and mcp__ast_grep_rewrite); every other call is read only. */
export const codeWrites = (kind: CodeKind, tool: string) => (kind === "lsp" && tool === "rename") || (kind === "ast" && tool === "rewrite");
export const OUTSIDE_SCOPE = "[outside-scope]";

export class CodeScopeError extends Error {
	constructor(readonly reason: string) { super(reason); }
}

const insidePath = (root: string, path: string) => {
	const part = relative(root, path);
	return part === "" || (!isAbsolute(part) && part !== ".." && !part.startsWith(`..${sep}`));
};

/**
 * The knowledge path a call names, moved into the copy. `~` is the agent's runtime home as the native tools expand it; a relative
 * path is relative to `base` (the knowledge folder, or the call's mapped working folder). A path outside the knowledge folder, empty
 * or with a NUL byte is refused before anything runs.
 */
function intoCopy(raw: unknown, base: string, scope: { readonly knowledge: string; readonly copy: string; readonly home: string }): string {
	if (typeof raw !== "string" || raw === "" || raw.includes("\0")) throw new CodeScopeError("agent_code_path_invalid");
	const lexical = resolve(base, raw.replace(/^~(?=\/|$)/, scope.home));
	if (!insidePath(scope.knowledge, lexical)) throw new CodeScopeError("agent_path_outside_knowledge");
	return join(scope.copy, relative(scope.knowledge, lexical));
}

/**
 * The arguments of one LSP or AST call with every path moved from the knowledge folder into its copy. LSP: `filePath`. AST: `workdir`
 * (default: the knowledge folder), every entry of `paths` (relative to the working folder) and a scan's `ruleFile`. Any path outside the
 * knowledge folder refuses the whole call; an unknown tool is refused too.
 */
export function codeCallArgs(kind: CodeKind, tool: string, args: Record<string, unknown>,
	scope: { readonly knowledge: string; readonly copy: string; readonly home: string }): Record<string, unknown> {
	if (!CODE_TOOLS[kind]?.includes(tool)) throw new CodeScopeError("agent_code_tool_unknown");
	if (kind === "lsp") return { ...args, filePath: intoCopy(args.filePath, scope.knowledge, scope) };
	const workdir = args.workdir === undefined ? scope.copy : intoCopy(args.workdir, scope.knowledge, scope);
	const knowledgeWorkdir = join(scope.knowledge, relative(scope.copy, workdir));
	const out: Record<string, unknown> = { ...args, workdir };
	if (args.paths !== undefined) {
		if (!Array.isArray(args.paths)) throw new CodeScopeError("agent_code_path_invalid");
		out.paths = args.paths.map((path) => intoCopy(path, knowledgeWorkdir, scope));
	}
	if (args.ruleFile !== undefined) out.ruleFile = intoCopy(args.ruleFile, knowledgeWorkdir, scope);
	return out;
}

/** An absolute path in text: not after a word, a dot, a slash, a colon, `~`, `-` or `<`, up to a space, a quote, a bracket or a colon. */
const ABSOLUTE_PATH = /(?<![\w.~/:<-])\/[^\s"'`<>()[\]{},;:]+/g;
const FILE_URI = /file:\/\/[^\s"'`<>()[\]{},;]+/g;

/**
 * A result of the launch as the model may see it: every path and file URI of the copy names the knowledge folder instead, and every
 * other absolute path or file URI (a system file, the runtime, a target the sandbox refused) is withheld as OUTSIDE_SCOPE and counted.
 * A text part that holds JSON (the ast-grep server's payload) is mapped value by value, and object keys (an LSP workspace edit is keyed
 * by file URI) are mapped like text. Nothing else of the result changes.
 */
export function scopeCodeResult<T>(result: T, scope: { readonly knowledge: string; readonly copy: string }): { readonly result: T; readonly withheld: number } {
	let withheld = 0;
	const forms: [string, string][] = [[pathToFileURL(scope.copy).href, pathToFileURL(scope.knowledge).href], [scope.copy, scope.knowledge]];
	if (scope.copy.startsWith("/private/")) forms.push([scope.copy.slice("/private".length), scope.knowledge]);
	const text = (value: string): string => {
		let out = value;
		for (const [from, to] of forms) out = out.split(from).join(to);
		out = out.replace(FILE_URI, (uri) => {
			let path: string;
			try { path = fileURLToPath(uri); } catch { withheld++; return `file://${OUTSIDE_SCOPE}`; }
			if (insidePath(scope.knowledge, path)) return uri;
			withheld++;
			return `file://${OUTSIDE_SCOPE}`;
		});
		return out.replace(ABSOLUTE_PATH, (path) => {
			if (path === "/" || insidePath(scope.knowledge, path)) return path;
			withheld++;
			return OUTSIDE_SCOPE;
		});
	};
	const walk = (value: unknown): unknown => {
		if (typeof value === "string") {
			const trimmed = value.trim();
			if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
				try { return JSON.stringify(walk(JSON.parse(value))); } catch { /* not JSON: mapped as text */ }
			}
			return text(value);
		}
		if (Array.isArray(value)) return value.map(walk);
		if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [text(key), walk(item)]));
		return value;
	};
	return { result: walk(result) as T, withheld };
}

/** One file of the copy, by its path relative to the copy and the sha256 of its bytes; a link or special entry has the digest null. */
export type CodeSnapshot = ReadonlyMap<string, string | null>;
export interface CodeChange { readonly path: string; readonly kind: "changed" | "created" | "deleted" | "special" }

/** What a launch changed in its copy: every path whose digest differs, appeared or disappeared, in path order. */
export function codeChanges(before: CodeSnapshot, after: CodeSnapshot): CodeChange[] {
	const out: CodeChange[] = [];
	for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
		const was = before.get(path), now = after.get(path);
		if (!after.has(path)) out.push({ path, kind: "deleted" });
		else if (now === null) out.push({ path, kind: "special" });
		else if (!before.has(path)) out.push({ path, kind: "created" });
		else if (was !== now) out.push({ path, kind: "changed" });
	}
	return out;
}

/** A code server sees descriptor copies, never the live knowledge tree. Publication uses the same SDK file queues as native edits. */
export interface CodeProjectDeps {
	readonly knowledge: string;
	readonly check: (path: string, write: boolean, bytes?: Uint8Array) => void;
	readonly queue: <T>(path: string, action: () => Promise<T>) => Promise<T>;
}
type CodeFile = { readonly bytes: Buffer; readonly identity: ContentVersion };
const CODE_LIMITS = { files: 4096, bytes: 64 * 1024 * 1024 } as const;
const codeDigest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const sameVersion = (a: ContentVersion, b: ContentVersion) =>
	a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs && a.ancestry === b.ancestry;

function codeFiles(root: string, check: (path: string) => void): Map<string, CodeFile> {
	const files = new Map<string, CodeFile>();
	let bytes = 0;
	using core = new AgentContentFiles(root);
	const walk = (parts: readonly string[]) => {
		for (const entry of core.list(parts)) {
			// Knowledge ownership metadata is neither project input nor a tool output.
			if (parts.length === 0 && [".lock", ".lock.claim", ".file-trash", ".trash"].includes(entry.name)) continue;
			const next = [...parts, entry.name], path = join(root, ...next);
			check(path);
			if (entry.kind === "directory") { walk(next); continue; }
			if (entry.kind !== "file" || entry.nlink !== 1n) throw new CodeScopeError("agent_code_not_regular");
			const file = core.readWithIdentity(next);
			bytes += file.bytes.byteLength;
			if (files.size >= CODE_LIMITS.files || bytes > CODE_LIMITS.bytes) throw new CodeScopeError("agent_code_project_limit");
			files.set(next.join("/"), file);
		}
	};
	check(root);
	walk([]);
	return files;
}

export class CodeProject {
	private before: ReadonlyMap<string, CodeFile> | undefined;
	constructor(private readonly deps: CodeProjectDeps) {}

	copy(into: string): void {
		const files = codeFiles(this.deps.knowledge, path => this.deps.check(path, false));
		using target = new AgentContentFiles(into);
		for (const [path, file] of files) {
			target.write({ segments: path.split("/"), bytes: file.bytes, beforeMutation: () => this.deps.check(join(this.deps.knowledge, path), false) });
		}
		this.before = files;
	}

	async apply(from: string, write: boolean): Promise<string[]> {
		const before = this.before;
		if (before === undefined) throw new CodeScopeError("agent_code_copy_missing");
		this.deps.check(this.deps.knowledge, false);
		const after = codeFiles(from, () => {});
		const changes = codeChanges(new Map([...before].map(([path, file]) => [path, codeDigest(file.bytes)])),
			new Map([...after].map(([path, file]) => [path, codeDigest(file.bytes)])));
		if (!write && changes.length > 0) throw new CodeScopeError("agent_code_readonly_changed");
		// Symbol rename and AST text rewrites change existing files. Resource create/delete is never silently approximated.
		if (changes.some(change => change.kind !== "changed")) throw new CodeScopeError("agent_code_resource_operation");
		// Only changed files remain (in path order), so each one is in both snapshots.
		const targets = changes.map(change => ({ path: change.path, old: before.get(change.path)!, next: after.get(change.path)! }));
		const lock = (index: number): Promise<string[]> => {
			const target = targets[index];
			if (target !== undefined) return this.deps.queue(join(this.deps.knowledge, target.path), () => lock(index + 1));
			using core = new AgentContentFiles(this.deps.knowledge);
			const remaining = new Set(targets);
			const admitAll = () => {
				this.deps.check(this.deps.knowledge, false);
				for (const { path, old, next } of remaining) {
					this.deps.check(join(this.deps.knowledge, path), true, next.bytes);
					if (!sameVersion(old.identity, core.readWithIdentity(path.split("/")).identity)) throw new AgentContentError("file_changed", 409);
				}
			};
			// All targets, current authority and original descriptor versions pass before the first byte is changed.
			admitAll();
			for (const target of targets) {
				core.write({ segments: target.path.split("/"), bytes: target.next.bytes, expectedIdentity: target.old.identity, beforeMutation: admitAll });
				remaining.delete(target);
			}
			return Promise.resolve(targets.map(target => target.path));
		};
		return lock(0);
	}
}
