/**
 * 294 item 8: resource scope checks for the remaining tool classes (plan C1/C6/C8/C10, interfaces I04-I12).
 *
 * The catalog (src/agent/tool-catalog.ts) decides whether a tool and operation are granted at all. This module adds the
 * resource half at the real adapter boundary: each restriction adapter turns the call arguments into exact resources
 * (`path:`, `origin:`, `provider:`, `mcp:`, `session:`, `child:`, `exec:`, `schedule:`, `memory:`, `args:`) and an active
 * grant must cover every one of them. `run` executes the real tool only after the check and hands it a guard that
 * re-checks redirects, resolved paths and nested tool calls with the same grants.
 *
 * Order (C10): access state -> lifecycle/authority epoch -> exact permission source and resources -> external action
 * ticket -> fence at execution. No source overrides an earlier deny. Protected targets (gateway origins, loopback,
 * the permission ledger and runtime/settings roots) are refused before any grant is looked at.
 *
 * Indirect execution (exec tool proxy, MCP proxy, child, scheduled run) uses `ceiling`: the effective grants are the
 * intersection of the agent's own grants and the ceiling, never more than either side.
 */
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import { authorizeTool, describeTool } from "../../src/agent/tool-catalog.ts";
import type { AgentAccessView, DenyReason, RegisteredToolMeta, ToolDescriptor, ToolGrant } from "../../src/agent/tool-permission-types.ts";
import { isProtectedUrl, originOf } from "../../src/agent/aside-targets.ts";

/** A grant with the resources the operator confirmed. `path:` entries cover their subtree; every other entry is exact. */
export interface ScopedGrant extends ToolGrant {
	readonly resources: readonly string[];
}

/**
 * The adapter grants from the real ledger rows (AgentToolPermissionStore.policyGrants). A legacy row without stored
 * resources (null) gets none: it still covers resource-free classes as before, but every scoped class denies it.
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
	readonly owned: { readonly children: readonly string[]; readonly sessions: readonly string[]; readonly execs: readonly string[] };
	readonly attachments: readonly SelectedAttachment[];
	/** Resolves the inner tool and arguments of an MCP proxy call. null when it cannot be resolved. */
	readonly resolveProxy: (args: Record<string, unknown>) => { tool: RegisteredToolMeta; args: Record<string, unknown> } | null;
	/** Consumes the one-shot external action ticket for this exact argument digest (C8). */
	readonly consumeTicket: (agentId: string, argsDigest: string) => boolean;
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
	| "full_access_child" | "action_ticket_required" | "user_answer_proxy" | "adapter_elsewhere" | "nesting_too_deep";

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

/** Only what both sides allow: same tool registration, shared operations, and the narrower of each resource pair. */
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
			if (operations.length > 0 && resources.length > 0) out.push({ ...grant, operations, resources });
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

/** Local file paths a show_html_page document embeds. */
export function htmlPaths(html: string): string[] {
	return [...html.matchAll(/\bsrc\s*=\s*["'](\/[^"']+)["']/g)].map((match) => match[1] as string);
}

type Resolved = { readonly resources: string[] } | { readonly deny: AdapterDeny };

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
		if (isProtectedUrl(value, this.deps.gatewayOrigins)) return { deny: "protected_origin" };
		return { resources: [`origin:${originOf(value)}`] };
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
				for (const raw of [...list(a.path), ...list(a.paths), ...list(a.image), ...list(a.images), ...list(a.file_path)]) {
					const one = typeof raw === "string" && /^https?:/i.test(raw) ? this.url(raw) : this.path(ctx, raw);
					if ("deny" in one) return one;
					resources.push(...one.resources);
				}
				if (a.output !== undefined) {
					const out = this.path(ctx, a.output);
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
				if (name === "thread_create" || name === "thread_list" || name === "thread_bindings") return { resources: [`session:${name}`] };
				const id = str(a.thread_id ?? a.threadId ?? a.session_id ?? a.target);
				if (id === null) return { deny: "invalid_target" };
				return ctx.owned.sessions.includes(id) ? { resources: [`session:${id}`] } : { deny: "not_owned" };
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
				if (name === "monitor" && a.path !== undefined) return this.path(ctx, a.path);
				return { resources: [`exec:${ctx.root}`] };
			}
			case "owned_exec_handle": {
				const id = str(a.bash_id ?? a.id);
				if (id === null) return { deny: "invalid_target" };
				return ctx.owned.execs.includes(id) ? { resources: [`exec-handle:${id}`] } : { deny: "not_owned" };
			}
			case "exact_args":
				return { resources: [`args:${argsDigest(a)}`] };
			case "metadata_only":
			case "own_history":
			case "role_only":
				return { resources: [] };
			case "browser_target":
				return { deny: "adapter_elsewhere" };
			default:
				return { deny: "not_grantable" };
		}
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
			return this.ticket(ctx, call, { decision: "allow", grantId: null, resources: resolved.resources, descriptor });
		}
		for (const grant of candidates) {
			const base = authorizeTool({ descriptor, grant, access: view, operation: call.operation, role: ctx.role });
			if (base.decision !== "allow") {
				last = base;
				continue;
			}
			if (!this.covered(grant, resolved.resources)) {
				last = { decision: "deny", reason: "scope_not_granted" };
				continue;
			}
			return this.ticket(ctx, call, { decision: "allow", grantId: grant.id, resources: resolved.resources, descriptor });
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

	/** External effects need the one-shot ticket for the exact arguments, on top of the tool grant (C8). */
	private ticket(ctx: AdapterContext, call: ToolCall, allow: AdapterOutcome & { decision: "allow" }): AdapterOutcome {
		if (allow.descriptor.effect !== "external_write") return allow;
		return ctx.consumeTicket(ctx.view.agentId, argsDigest(call.args)) ? allow : { decision: "deny", reason: "action_ticket_required" };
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
		const guard: AdapterGuard = {
			url: (url) => {
				const one = this.url(url);
				if ("deny" in one) throw new AdapterDenied(one.deny);
				if (scope === null || !this.covered(scope, one.resources)) throw new AdapterDenied("scope_not_granted");
			},
			path: (path) => {
				const one = this.path(ctx, path);
				if ("deny" in one) throw new AdapterDenied(one.deny);
				if (scope === null || !this.covered(scope, one.resources)) throw new AdapterDenied("scope_not_granted");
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
