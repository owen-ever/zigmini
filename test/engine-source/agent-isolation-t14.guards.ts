import { AssertionError, deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import { type Guard, type MutationOperator, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP } from "../fixtures/mutation.ts";

// Agent isolation todo 14: a session the engine opens for a task of a session the gateway governs holds that parent's CURRENT
// authority, in the same process or over a channel from another one: tool starts, resources, file rule, restricted launches, terminal
// owner, skills and models. A grandchild is bounded the same way, and a child whose parent is gone starts nothing. The guards run the
// patched dispatch.ts, the channel included (a Unix socket in a temporary folder; no process is started). agent-session.ts, main.ts
// and bootstrap.ts load the whole engine, so GUARDS checks their wiring in the patched text.
const NAME = "agent-isolation-t14";
const DISPATCH = "packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts";
const SESSION = "packages/coding-agent/src/core/agent-session.ts";
const BOOTSTRAP = "packages/coding-agent/src/core/runtime/bootstrap.ts";
const MAIN = "packages/coding-agent/src/main.ts";

/** Temporary folders of the guards; the test file removes them at its end (a mutant's go with its own TMPDIR). */
export const GUARD_TEMPS: string[] = [];
function temp(prefix: string): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	GUARD_TEMPS.push(dir);
	return dir;
}

type Loose = Record<string, unknown>;
type Decision = { action: string; reason?: string };
type Model = { provider: string; id: string };
type FsDecision = { allow: boolean; reason?: string };
type FsRequest = { operation: string; canonicalPath: string; toolName: string };
type Exclusion = (path: string, tool: string) => boolean;
type FsPolicy = ((request: FsRequest) => Promise<FsDecision>) & { entryExclusionBelow?: (root: string, tool: string) => Exclusion | undefined };
type Binding = { sessionId: string; skills: Map<string, { filePath: string; digest: string; sidecar: null }> };
type View = { models: () => Model[]; skillBinding: () => Binding | undefined };
interface Transfer { readonly context: string; confirmed(ms?: number): Promise<boolean>; close(): void }
interface Launch { shell: string; args: string[]; cwd: string; env: Record<string, string>; release(outcome: unknown): Promise<unknown> }
interface Executor { prepare(request: { kind: string; signal?: AbortSignal }): Promise<Launch> }
interface Authority { describe(): unknown; request(call: unknown): unknown }
interface Lineage {
	governed(sessionId: string): boolean;
	transfer(sessionId: string, taskId: string): Promise<Transfer>;
	skillRefusal(sessionId: string, skills: unknown[]): string | undefined;
}
interface Dispatch {
	requireExternalPermissionAuthority(session: object, constraint: unknown): void;
	requiredExternalPermissionAuthority(session: object): unknown;
	registerExternalPermissionAuthority(session: object, authority: unknown): () => void;
	createPolicyPermissionAuthority(policy: unknown): unknown;
	checkExternalToolStart(session: object, call: unknown): Decision | undefined;
	checkExternalToolResource(session: object, call: unknown, resource: string): Decision | undefined;
	requestExternalToolStart(session: object, call: unknown): unknown;
	registerAgentLineage(session: object, view: View): () => void;
	inheritAgentAuthority(session: object, parentId: unknown): boolean;
	agentParentView(session: object): View | null | undefined;
	agentAllowedModels(session: object): Model[];
	assertAgentChildModel(session: object, model: Model | undefined): void;
	agentInheritedFilesystemPolicy(session: object | undefined, own: FsPolicy | undefined): FsPolicy | undefined;
	agentInheritedExecOwner(session: object): unknown;
	agentAuthorityChanged(): void;
	agentAuthoritySnapshot(session: object): Loose;
	openAgentChildTransfer(parentId: string, taskId: string): Promise<Transfer>;
	connectAgentChildAuthority(session: object, context: string): Promise<void>;
	agentConfirmStart(session: object, call: unknown): Promise<void>;
	agentRefresh(session: object): Promise<void>;
	agentChildTransferred(session: object): boolean;
}
export interface Modules {
	readonly dispatch: Loose;
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	return { dispatch: (await importPlaced(source, [DISPATCH]))[DISPATCH]!, read: source.read, targets: source.targets };
}

const ADDED = ["checkExternalToolResource", "registerAgentLineage", "inheritAgentAuthority", "agentParentView", "agentAllowedModels", "assertAgentChildModel",
	"agentInheritedFilesystemPolicy", "agentInheritedExecOwner", "agentAuthorityChanged", "agentAuthoritySnapshot", "openAgentChildTransfer",
	"connectAgentChildAuthority", "agentConfirmStart", "agentRefresh", "agentChildTransferred"];
/** The patched exports; the engine without the patch has none of the todo 14 functions. */
function engine(m: Modules): Dispatch {
	for (const name of ADDED) ok(typeof m.dispatch[name] === "function", `engine source export missing: ${name}`);
	// The parent's channel folder. Set at use, so only a run of these guards changes it.
	process.env.SENPI_AGENT_AUTHORITY_DIR ??= temp("z14-");
	return m.dispatch as unknown as Dispatch;
}

const registry = (name: string) => Reflect.get(globalThis, Symbol.for(name)) as unknown;
const lineage = () => registry("senpi.agentLineage") as Lineage;
const executors = () => registry("senpi.restrictedExecution") as WeakMap<object, Executor>;
const authorityOf = (session: object) => (registry("senpi.externalPermissionAuthority") as WeakMap<object, { authority: Authority }>).get(session)!.authority;
/** The registry todo 13 keeps terminal owners in. */
function owners(): WeakMap<object, unknown> {
	const key = Symbol.for("senpi.agentExecOwnership");
	const existing = Reflect.get(globalThis, key) as { owners: WeakMap<object, unknown> } | undefined;
	if (existing !== undefined) return existing.owners;
	const created = { owners: new WeakMap<object, unknown>(), waiters: new WeakMap(), handles: new WeakMap(), filesystem: new WeakMap() };
	Reflect.set(globalThis, key, created);
	return created.owners;
}

const MANAGED = { role: "agent", agentId: "agent-t14", convId: "conv-t14" };
const MODEL: Model = { provider: "openai", id: "fixture" };
const FALLBACK: Model = { provider: "openai", id: "fixture-fallback" };
const OWNER = { durableSessionId: "d", sessionIncarnation: "i", gatewayGeneration: "g" };
const GONE = { action: "deny", reason: "agent_parent_session_gone" };
const NO_GRANT = { action: "deny", reason: "agent_child_no_grant:no_grant" };
const NO_FILE_RULE = { allow: false, reason: "agent_parent_path_policy_unavailable" };
const READ: FsRequest = { operation: "read", canonicalPath: "/k/a", toolName: "read" };
let sequence = 0;
const manager = (header?: unknown) => {
	const id = `t14-${++sequence}-${crypto.randomUUID()}`;
	return { id, getSessionId: () => id, getHeader: () => header ?? null };
};
type Session = ReturnType<typeof manager>;
const call = (toolName: string, toolCallId = `c-${toolName}`) => ({ path: "direct", toolName, toolCallId, input: {} });
const policy = (e: Dispatch, tools: string[]) => e.createPolicyPermissionAuthority({ revision: ++sequence, grants: tools.map((toolName) => ({ toolName })), missing: "hold" });
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

/** A live governed session with `tools` granted. */
function governedParent(e: Dispatch, tools: string[], view: { models?: () => Model[]; binding?: Binding } = {}) {
	const parent = manager();
	e.requireExternalPermissionAuthority(parent, MANAGED);
	e.registerExternalPermissionAuthority(parent, policy(e, tools));
	const lineageView: View = { models: view.models ?? (() => [MODEL]), skillBinding: () => view.binding };
	return { parent, lineageView, release: e.registerAgentLineage(parent, lineageView) };
}
/** An in-process task child of `parent`, live itself. */
function childOf(e: Dispatch, parent: Session): Session {
	const child = manager();
	strictEqual(e.inheritAgentAuthority(child, parent.id), true);
	e.registerAgentLineage(child, { models: () => [{ provider: "other", id: "own" }], skillBinding: () => undefined });
	return child;
}
const remoteManager = (parentId: string) => manager({ spawnedBy: { parentSessionId: parentId, rootSessionId: parentId, taskId: "t" } });
/** A task child of `parent` that took its authority over the channel, as one in another process does. */
async function transferred(e: Dispatch, parent: Session, task = "task-1") {
	const transfer = await e.openAgentChildTransfer(parent.id, task);
	const child = remoteManager(parent.id);
	await e.connectAgentChildAuthority(child, transfer.context);
	strictEqual(await transfer.confirmed(), true);
	return { child, transfer };
}
/** `promise`, or a failed guard when its signal does not come within 5 s. */
async function within<T>(promise: Promise<T>, label: string): Promise<T> {
	const late = Promise.withResolvers<never>();
	const timer = setTimeout(() => late.reject(new AssertionError({ message: `${label} did not happen` })), 5_000);
	return await Promise.race([promise, late.promise]).finally(() => clearTimeout(timer));
}
/** The child's side of the wire, raw: what it sends, each line it receives in order, and its close. */
async function rawChannel(context: string) {
	const { socket: path, token } = JSON.parse(context) as { socket: string; token: string };
	const socket = connect(path);
	const lines: Loose[] = [];
	let arrived = Promise.withResolvers<void>();
	let buffer = "";
	const closed = new Promise<void>((done) => socket.once("close", () => done()));
	socket.on("error", () => undefined);
	socket.on("data", (chunk) => {
		buffer += chunk.toString();
		for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
			lines.push(JSON.parse(buffer.slice(0, at)) as Loose);
			buffer = buffer.slice(at + 1);
		}
		arrived.resolve();
	});
	await within(new Promise<void>((done) => socket.once("connect", () => done())), "the channel's connect");
	let read = 0;
	const next = async () => {
		while (read >= lines.length) {
			await within(arrived.promise, "the next channel line");
			arrived = Promise.withResolvers<void>();
		}
		return lines[read++]!;
	};
	return { send: (value: unknown) => socket.write(`${JSON.stringify(value)}\n`), next, closed, socket, token, lines };
}
const launchIn = (cwd: string, released: (outcome: unknown) => void): Launch => ({ shell: "/bin/sh", args: [], cwd, env: {},
	release: async (outcome) => { released(outcome); return {}; } });
const codeOf = (error: unknown) => error instanceof Error ? Reflect.get(error, "code") : undefined;

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the checks of todos 7, 9 and 13 ask a child's live parent: its models before every provider request, its terminal owner and its executor",
		async run(m) {
			const e = engine(m);
			const { agentExecOwner, assertAgentProviderModel, noteAgentExecOwner, prepareRestrictedLaunch, restrictedExecutor, scopeAgentModelRuntime } = m.dispatch as {
				agentExecOwner(session: object): unknown;
				assertAgentProviderModel(session: object, model: Model): void;
				noteAgentExecOwner(session: object, binding: unknown): void;
				prepareRestrictedLaunch(executor: Executor, request: { kind: string }): Promise<Launch>;
				restrictedExecutor(session: object): Executor;
				scopeAgentModelRuntime<T extends object>(runtime: T, session: object): T;
			};
			let models = [MODEL];
			const { parent } = governedParent(e, ["read"], { models: () => models });
			const child = childOf(e, parent);
			assertAgentProviderModel(child, MODEL);
			throws(() => assertAgentProviderModel(child, FALLBACK), /agent_child_model_outside_parent:openai\/fixture-fallback/);

			strictEqual(agentExecOwner(child), null);
			noteAgentExecOwner(parent, OWNER);
			deepStrictEqual(agentExecOwner(child), OWNER);
			noteAgentExecOwner(parent, undefined);
			strictEqual(agentExecOwner(child), null);

			const launch: Launch = { shell: "/bin/sh", args: ["-c"], cwd: "/scratch", env: {}, release: async () => undefined };
			executors().set(parent, { prepare: async () => launch });
			strictEqual((await prepareRestrictedLaunch(restrictedExecutor(child), { kind: "bash" })).cwd, "/scratch");

			// A parent in another process sends no change of its models: the child asks for them before each request.
			const { child: remote, transfer } = await transferred(e, parent);
			const runtime = scopeAgentModelRuntime({ prepareRequest: async () => { throw new Error("the request was prepared"); } }, remote) as { prepareRequest(model: Model, options: object): Promise<unknown> };
			await rejects(runtime.prepareRequest(MODEL, {}), /the request was prepared/);
			models = [FALLBACK];
			await rejects(runtime.prepareRequest(MODEL, {}), /agent_child_model_outside_parent:openai\/fixture$/);
			transfer.close();
		},
	},
	{
		name: "a child asks its parent's current authority; a grant revoked after the spawn is revoked for it and its own child, and a held call is refused",
		run(m) {
			const e = engine(m);
			const { parent } = governedParent(e, ["read"]);
			const child = childOf(e, parent);
			deepStrictEqual(e.requiredExternalPermissionAuthority(child), MANAGED);
			strictEqual(lineage().governed(child.id), true);
			deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "allow" });
			deepStrictEqual(e.checkExternalToolStart(child, call("write")), NO_GRANT);
			e.registerExternalPermissionAuthority(parent, policy(e, ["write"]));
			deepStrictEqual(e.checkExternalToolStart(child, call("read")), NO_GRANT);
			deepStrictEqual(e.checkExternalToolStart(child, call("write")), { action: "allow" });
			const grandchild = childOf(e, child);
			deepStrictEqual(e.checkExternalToolStart(grandchild, call("write")), { action: "allow" });
			deepStrictEqual(e.checkExternalToolStart(grandchild, call("read")), NO_GRANT);
			const described = authorityOf(child).describe() as { state: string; parent: { grants: number } };
			deepStrictEqual([described.state, described.parent.grants], ["inherited", 1]);
			throws(() => e.requestExternalToolStart(child, call("read")), /agent_child_hold_refused/);
		},
	},
	{
		name: "a child's resources, launches and terminal owner are its live parent's; once the parent is gone it starts nothing and launches nothing",
		async run(m) {
			const e = engine(m);
			const { parent, release, lineageView } = governedParent(e, []);
			e.registerExternalPermissionAuthority(parent, { describe: () => ({}), request: () => ({ requestId: "r" }), checkStart: () => ({ action: "allow" }), settle: () => undefined,
				checkResource: (_call: unknown, resource: string) => resource === "path:/k" ? { action: "allow" } : { action: "deny", reason: "scope_not_granted" } });
			const prepared: string[] = [];
			const launch = launchIn("/scratch", () => undefined);
			executors().set(parent, { prepare: async ({ kind }) => { prepared.push(kind); return launch; } });
			const child = childOf(e, parent);
			deepStrictEqual(e.checkExternalToolResource(child, call("read"), "path:/k"), { action: "allow" });
			deepStrictEqual(e.checkExternalToolResource(child, call("read"), "path:/other"), { action: "deny", reason: "scope_not_granted" });
			strictEqual(await executors().get(child)!.prepare({ kind: "bash" }), launch);
			deepStrictEqual(prepared, ["bash"]);
			strictEqual(e.agentParentView(child), lineageView);
			strictEqual(e.agentInheritedExecOwner(parent), undefined);
			strictEqual(e.agentInheritedExecOwner(child), null);
			owners().set(parent, OWNER);
			deepStrictEqual(e.agentInheritedExecOwner(child), OWNER);
			release();
			deepStrictEqual(e.checkExternalToolStart(child, call("read")), GONE);
			deepStrictEqual(e.checkExternalToolResource(child, call("read"), "path:/k"), GONE);
			await rejects(executors().get(child)!.prepare({ kind: "bash" }), /agent_exec_restricted_unavailable/);
			deepStrictEqual(prepared, ["bash"]);
			strictEqual(e.agentInheritedExecOwner(child), null);
			strictEqual(e.agentParentView(child), null);
			deepStrictEqual(authorityOf(child).describe(), { state: "inherited", parent: null });
			strictEqual(lineage().governed(parent.id), false);
		},
	},
	{
		name: "a managed parent without an executor gives its child none to run a command with",
		async run(m) {
			const e = engine(m);
			const child = childOf(e, governedParent(e, ["bash"]).parent);
			await rejects(executors().get(child)!.prepare({ kind: "bash" }), /agent_exec_restricted_unavailable/);
		},
	},
	{
		name: "a child keeps an executor of its own, and a parent that is neither managed nor has one gives it none",
		run(m) {
			const e = engine(m);
			const own: Executor = { prepare: async () => launchIn("/own", () => undefined) };
			const equipped = manager();
			executors().set(equipped, own);
			strictEqual(e.inheritAgentAuthority(equipped, governedParent(e, ["bash"]).parent.id), true);
			strictEqual(executors().get(equipped), own);
			const unmanaged = manager();
			e.registerExternalPermissionAuthority(unmanaged, policy(e, ["bash"]));
			e.registerAgentLineage(unmanaged, { models: () => [MODEL], skillBinding: () => undefined });
			strictEqual(executors().get(childOf(e, unmanaged)), undefined);
		},
	},
	{
		name: "nothing is inherited from an ungoverned, unknown or own parent, in a loop, or by a session with another managed identity",
		run(m) {
			const e = engine(m);
			const plain = manager();
			e.registerAgentLineage(plain, { models: () => [MODEL], skillBinding: () => undefined });
			const session = manager();
			for (const parentId of [plain.id, "t14-no-such-session", undefined, 7, session.id]) strictEqual(e.inheritAgentAuthority(session, parentId), false, String(parentId));
			strictEqual(e.checkExternalToolStart(session, call("read")), undefined);
			strictEqual(e.checkExternalToolResource(session, call("read"), "path:/k"), undefined);
			strictEqual(e.agentParentView(session), undefined);
			strictEqual(executors().get(session), undefined);
			strictEqual(lineage().governed(plain.id), false);
			const { parent } = governedParent(e, ["read"]);
			const peer = manager();
			e.requireExternalPermissionAuthority(peer, { ...MANAGED, agentId: "peer" });
			strictEqual(e.inheritAgentAuthority(peer, parent.id), false);
			deepStrictEqual(e.checkExternalToolStart(peer, call("read")), { action: "deny", reason: "agent_authority_pending" });
			const reopened = manager();
			e.requireExternalPermissionAuthority(reopened, MANAGED);
			strictEqual(e.inheritAgentAuthority(reopened, parent.id), true);
			strictEqual(e.inheritAgentAuthority(parent, childOf(e, parent).id), false);
			const twin = { getSessionId: () => parent.id };
			strictEqual(e.inheritAgentAuthority(twin, parent.id), false);
			strictEqual(e.checkExternalToolStart(twin, call("read")), undefined);
		},
	},
	{
		name: "a child sends only to its root parent's current model and allowed fallbacks; any other session is not fenced by it",
		run(m) {
			const e = engine(m);
			let models = [MODEL, FALLBACK];
			const { parent, release } = governedParent(e, [], { models: () => models });
			const child = childOf(e, parent);
			const grandchild = childOf(e, child);
			deepStrictEqual(e.agentAllowedModels(grandchild), [MODEL, FALLBACK]);
			e.assertAgentChildModel(grandchild, MODEL);
			e.assertAgentChildModel(child, FALLBACK);
			throws(() => e.assertAgentChildModel(child, { provider: "anthropic", id: "fixture" }), (error) =>
				codeOf(error) === "agent_child_model_outside_parent" && String(error).includes("senpi:no-turn-retry:agent_child_model_outside_parent:anthropic/fixture"));
			throws(() => e.assertAgentChildModel(grandchild, { provider: "openai", id: "own" }), /agent_child_model_outside_parent/);
			throws(() => e.assertAgentChildModel(child, undefined), /agent_child_model_outside_parent/);
			models = [MODEL];
			throws(() => e.assertAgentChildModel(child, FALLBACK), /agent_child_model_outside_parent/);
			e.assertAgentChildModel(parent, { provider: "anthropic", id: "fixture" });
			e.assertAgentChildModel(manager(), { provider: "anthropic", id: "fixture" });
			release();
			deepStrictEqual(e.agentAllowedModels(child), []);
			throws(() => e.assertAgentChildModel(child, MODEL), /agent_child_model_outside_parent/);
		},
	},
	{
		name: "a child's file tools also ask the parent's file rule and allow nothing once the parent is gone; another session keeps its own rule object",
		async run(m) {
			const e = engine(m);
			const { parent, release } = governedParent(e, []);
			const own: FsPolicy = async ({ canonicalPath }) => canonicalPath.endsWith(".secret") ? { allow: false, reason: "own_rule" } : { allow: true };
			strictEqual(e.agentInheritedFilesystemPolicy(manager(), own), own);
			strictEqual(e.agentInheritedFilesystemPolicy(undefined, own), own);
			strictEqual(e.agentInheritedFilesystemPolicy(manager(), undefined), undefined);
			const child = childOf(e, parent);
			const at = (canonicalPath: string) => ({ ...READ, canonicalPath });
			deepStrictEqual(await e.agentInheritedFilesystemPolicy(child, own)!(READ), NO_FILE_RULE);
			const parentRule: FsPolicy = async ({ canonicalPath }) => canonicalPath.startsWith("/k/") ? { allow: true } : { allow: false, reason: "agent_path_outside_knowledge" };
			strictEqual(e.agentInheritedFilesystemPolicy(parent, parentRule), parentRule);
			const both = e.agentInheritedFilesystemPolicy(child, own)!;
			const bare = e.agentInheritedFilesystemPolicy(child, undefined)!;
			deepStrictEqual(await both(at("/k/a")), { allow: true });
			deepStrictEqual(await both(at("/x/a")), { allow: false, reason: "agent_path_outside_knowledge" });
			deepStrictEqual(await both(at("/k/a.secret")), { allow: false, reason: "own_rule" });
			deepStrictEqual(await bare(at("/k/a")), { allow: true });
			strictEqual(bare.entryExclusionBelow?.("/k", "find"), undefined);
			// A rule is an extension's code: an answer that is no exact allow and names no reason is a plain refusal.
			for (const answer of [{ allow: false }, { allow: "yes", reason: 7 }, null]) {
				e.agentInheritedFilesystemPolicy(parent, async () => answer as FsDecision);
				deepStrictEqual(await bare(at("/k/a")), { allow: false, reason: "agent_path_denied" }, JSON.stringify(answer));
			}
			e.agentInheritedFilesystemPolicy(parent, async () => { throw new Error("rule_broken"); });
			deepStrictEqual(await bare(at("/k/a")), NO_FILE_RULE);
			release();
			deepStrictEqual(await bare(at("/k/a")), NO_FILE_RULE);
			strictEqual(bare.entryExclusionBelow?.("/k", "find")?.("/k/a", "find"), true);
		},
	},
	{
		name: "a folder walk of a child leaves out what its parent's rule or its own prunes; across processes a pruning parent leaves out every entry",
		async run(m) {
			const e = engine(m);
			const pruning = (suffix: string): FsPolicy => Object.assign(async () => ({ allow: true }), { entryExclusionBelow: () => (path: string) => path.endsWith(suffix) });
			const { parent } = governedParent(e, []);
			e.agentInheritedFilesystemPolicy(parent, pruning(".hidden"));
			const seen = (rule: FsPolicy | undefined) => ["/k/a", "/k/a.hidden", "/k/a.mine"].filter((path) => rule!.entryExclusionBelow?.("/k", "find")?.(path, "find") !== true);
			deepStrictEqual(seen(e.agentInheritedFilesystemPolicy(childOf(e, parent), undefined)), ["/k/a", "/k/a.mine"]);
			deepStrictEqual(seen(e.agentInheritedFilesystemPolicy(childOf(e, parent), pruning(".mine"))), ["/k/a"]);
			deepStrictEqual(seen(e.agentInheritedFilesystemPolicy((await transferred(e, parent, "walk-1")).child, undefined)), []);
			const open = governedParent(e, []).parent;
			e.agentInheritedFilesystemPolicy(open, async () => ({ allow: true }));
			deepStrictEqual(seen(e.agentInheritedFilesystemPolicy(childOf(e, open), pruning(".mine"))), ["/k/a", "/k/a.hidden"]);
			deepStrictEqual(seen(e.agentInheritedFilesystemPolicy((await transferred(e, open, "walk-2")).child, pruning(".mine"))), ["/k/a", "/k/a.hidden"]);
		},
	},
	{
		name: "a task's prepended skills must be bound by the governed parent's applied manifest, from the bound file and with the bound bytes",
		run(m) {
			const e = engine(m);
			const dir = temp("z14-skill-");
			const file = join(dir, "SKILL.md");
			const text = "---\nname: bound\n---\nBound body.\n";
			writeFileSync(file, text);
			const binding: Binding = { sessionId: "p", skills: new Map([["bound", { filePath: file, digest: sha(text), sidecar: null }]]) };
			const { parent, release } = governedParent(e, [], { binding });
			const refusal = (...skills: unknown[]) => lineage().skillRefusal(parent.id, skills);
			const skill = (name: string, content = "Bound body.", location = file) => ({ name, location, content });
			strictEqual(refusal(skill("bound")), undefined);
			strictEqual(refusal(), undefined);
			strictEqual(refusal(skill("other")), "skill_not_applied: other");
			strictEqual(refusal({ name: "bound" }), "skill_not_applied: bound");
			strictEqual(refusal(skill("bound", "x", join(dir, "missing.md"))), "skill_not_applied: bound");
			strictEqual(refusal(skill("bound", "Swapped body.")), "skill_changed: bound");
			strictEqual(refusal({ name: "bound", location: file }), "skill_changed: bound");
			writeFileSync(join(dir, "COPY.md"), text);
			strictEqual(refusal(skill("bound", "Bound body.", join(dir, "COPY.md"))), "skill_not_applied: bound");
			strictEqual(refusal({ name: "bound", location: pathToFileURL(file), content: "Bound body." }), "skill_not_applied: bound");
			writeFileSync(file, `${text}changed\n`);
			strictEqual(refusal(skill("bound")), "skill_changed: bound");
			strictEqual(lineage().skillRefusal(governedParent(e, []).parent.id, [skill("anything")]), undefined);
			release();
			strictEqual(refusal(skill("bound")), "agent_parent_session_gone");
		},
	},
	{
		name: "a child in another process holds the parent's current policy, gets every change, and the parent's live answer decides each start",
		async run(m) {
			const e = engine(m);
			const { parent } = governedParent(e, ["read"]);
			const { child } = await transferred(e, parent);
			deepStrictEqual([e.agentChildTransferred(child), e.agentChildTransferred(parent)], [true, false]);
			deepStrictEqual(e.requiredExternalPermissionAuthority(child), MANAGED);
			deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "allow" });
			deepStrictEqual(e.checkExternalToolStart(child, call("write")), NO_GRANT);
			strictEqual(e.checkExternalToolResource(child, call("read"), "path:/x")?.action, "deny");
			throws(() => e.requestExternalToolStart(child, call("write")), /agent_child_hold_refused/);
			const described = authorityOf(child).describe() as { state: string; parent: string; revision: unknown };
			deepStrictEqual([described.state, described.parent, Number.isSafeInteger(described.revision)], ["transferred", "policy", true]);
			const live = policy(e, ["read", "write"]) as { checkStart(c: { toolCallId: string }): unknown };
			e.registerExternalPermissionAuthority(parent, { ...live, checkStart: (c: { toolCallId: string }) => c.toolCallId === "veto" ? { action: "deny", reason: "parent_veto" } : live.checkStart(c) });
			await e.agentRefresh(child);
			deepStrictEqual(e.checkExternalToolStart(child, call("write", "veto")), { action: "allow" });
			await e.agentConfirmStart(child, call("write", "veto"));
			deepStrictEqual(e.checkExternalToolStart(child, call("write", "veto")), { action: "deny", reason: "parent_veto" });
			await e.agentConfirmStart(child, call("write"));
			deepStrictEqual(e.checkExternalToolStart(child, call("write")), { action: "allow" });
			e.registerExternalPermissionAuthority(parent, { describe: () => ({}), request: () => ({ requestId: "r" }), checkStart: () => ({ action: "allow" }), settle: () => undefined });
			await e.agentRefresh(child);
			deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "deny", reason: "agent_authority_pending" });
			strictEqual(e.agentAuthoritySnapshot(child).state, "pending");
		},
	},
	{
		name: "a child takes only an allow or a deny from a parent in another process; a held call, no answer or an unknown failure refuses the start",
		async run(m) {
			const e = engine(m);
			// The parent's side of the wire, raw: an engine of another version may answer what this one never sends.
			const answers: Loose[] = [{ result: { action: "hold", reason: "no_grant" } }, { result: null }, { error: "boom" }, { result: { action: "allow" } }];
			const snapshot = { state: "policy", policy: { revision: 1, grants: [{ toolName: "read" }], missing: "hold" }, required: null, owner: null, models: [], skills: null, prunes: false };
			const peers: Socket[] = [];
			const server = createServer((peer) => {
				peers.push(peer);
				let buffer = "";
				peer.on("data", (chunk) => {
					buffer += chunk.toString();
					for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
						const message = JSON.parse(buffer.slice(0, at)) as Loose;
						buffer = buffer.slice(at + 1);
						peer.write(`${JSON.stringify(message.t === "hello" ? { t: "state", snapshot } : { t: "answer", id: message.id, ...answers.shift() })}\n`);
					}
				});
			});
			const socket = join(temp("z14-"), "s");
			await new Promise<void>((done) => server.listen(socket, done));
			try {
				const child = remoteManager("t14-other-engine");
				await e.connectAgentChildAuthority(child, JSON.stringify({ v: 1, socket, token: "t", parent: "t14-other-engine", task: "t" }));
				const decisions: unknown[] = [];
				for (const id of ["held", "none", "failed", "allowed"]) {
					await e.agentConfirmStart(child, call("read", id));
					decisions.push(e.checkExternalToolStart(child, call("read", id)));
				}
				const invalid = { action: "deny", reason: "agent_authority_invalid_decision" };
				deepStrictEqual(decisions, [invalid, invalid, { action: "deny", reason: "agent_parent_unreachable" }, { action: "allow" }]);
			} finally {
				for (const peer of peers) peer.destroy();
				server.close();
			}
		},
	},
	{
		name: "an MCP call whose owner is an object of the child's process still reaches the parent, by its operation",
		async run(m) {
			const e = engine(m);
			const { parent } = governedParent(e, []);
			e.registerExternalPermissionAuthority(parent, e.createPolicyPermissionAuthority({ revision: ++sequence, grants: [{ toolName: "mcp_x", operation: "q" }] }));
			const { child } = await transferred(e, parent, "mcp-1");
			const owner: Loose = {};
			owner.self = owner;
			const mcp = (operation: string) => ({ ...call("mcp_x", `mcp-${operation}`), path: "mcp", identity: { owner, operation } });
			await e.agentConfirmStart(child, mcp("q"));
			await e.agentConfirmStart(child, mcp("other"));
			deepStrictEqual(e.checkExternalToolStart(child, mcp("q")), { action: "allow" });
			deepStrictEqual(e.checkExternalToolStart(child, mcp("other")), NO_GRANT);
		},
	},
	{
		name: "across processes the child's launches, file rule, models, terminal owner and skills are the parent's",
		async run(m) {
			const e = engine(m);
			const binding: Binding = { sessionId: "p", skills: new Map([["bound", { filePath: "/k/SKILL.md", digest: sha("x"), sidecar: null }]]) };
			const { parent } = governedParent(e, ["read"], { models: () => [MODEL, FALLBACK], binding });
			const prepared: string[] = [];
			const released: unknown[] = [];
			executors().set(parent, { prepare: async ({ kind }) => { prepared.push(kind); return { shell: "/bin/sh", args: ["-c", "true"], cwd: "/scratch", env: { A: "1" },
				release: async (outcome) => { released.push(outcome); return { published: ["out.txt"] }; } }; } });
			e.agentInheritedFilesystemPolicy(parent, async ({ canonicalPath }) => canonicalPath.startsWith("/k/") ? { allow: true } : { allow: false, reason: "agent_path_outside_knowledge" });
			owners().set(parent, OWNER);
			const { child } = await transferred(e, parent, "all-1");
			const launch = await executors().get(child)!.prepare({ kind: "bash" });
			deepStrictEqual([launch.shell, launch.args, launch.cwd, launch.env, prepared], ["/bin/sh", ["-c", "true"], "/scratch", { A: "1" }, ["bash"]]);
			deepStrictEqual(await launch.release({ exitCode: 3 }), { published: ["out.txt"] });
			deepStrictEqual(await launch.release({ exitCode: 4 }), { published: ["out.txt"] });
			deepStrictEqual(released, [{ exitCode: 3 }]);
			await rejects(executors().get(child)!.prepare({ kind: "bash", signal: AbortSignal.abort() }), /agent_exec_aborted/);
			deepStrictEqual(released, [{ exitCode: 3 }, { exitCode: null }]);
			const files = e.agentInheritedFilesystemPolicy(child, undefined)!;
			deepStrictEqual(await files(READ), { allow: true });
			deepStrictEqual(await files({ ...READ, canonicalPath: "/x" }), { allow: false, reason: "agent_path_outside_knowledge" });
			deepStrictEqual(await e.agentInheritedFilesystemPolicy(child, async () => ({ allow: false, reason: "own_rule" }))!(READ), { allow: false, reason: "own_rule" });
			deepStrictEqual(e.agentAllowedModels(child), [MODEL, FALLBACK]);
			e.assertAgentChildModel(child, FALLBACK);
			throws(() => e.assertAgentChildModel(child, { provider: "anthropic", id: "fixture" }), /agent_child_model_outside_parent/);
			deepStrictEqual(e.agentInheritedExecOwner(child), OWNER);
			deepStrictEqual([...e.agentParentView(child)!.skillBinding()!.skills], [...binding.skills]);
			owners().delete(parent);
			await e.agentRefresh(child);
			strictEqual(e.agentInheritedExecOwner(child), null);
		},
	},
	{
		name: "the parent's end stops the child; an invalid, foreign, reused, forged or unconfirmed channel never opens one",
		async run(m) {
			const e = engine(m);
			const { parent, release } = governedParent(e, ["read"]);
			executors().set(parent, { prepare: async () => launchIn("/scratch", () => undefined) });
			const { child, transfer } = await transferred(e, parent);
			strictEqual(await (await e.openAgentChildTransfer(parent.id, "task-1")).confirmed(1), true);
			const other = await e.openAgentChildTransfer(parent.id, "task-2");
			strictEqual(await other.confirmed(1), false);
			const connectWith = (parentId: string, context: string) => e.connectAgentChildAuthority(remoteManager(parentId), context);
			const spec = JSON.parse(other.context) as Loose;
			await rejects(connectWith(parent.id, "not json"), /agent_child_authority_invalid/);
			for (const field of ["v", "socket", "token", "parent"])
				await rejects(connectWith(parent.id, JSON.stringify({ ...spec, [field]: undefined })), /agent_child_authority_invalid/, field);
			for (const socket of ["", "a\0b"]) await rejects(connectWith(parent.id, JSON.stringify({ ...spec, socket })), /agent_child_authority_invalid/, JSON.stringify(socket));
			await rejects(connectWith("someone-else", other.context), /agent_child_authority_parent_mismatch/);
			await rejects(connectWith(parent.id, transfer.context), /agent_child_authority_unconfirmed/);
			await rejects(connectWith(parent.id, JSON.stringify({ ...spec, token: "f".repeat(48) })), /agent_child_authority_unconfirmed/);
			const peer = remoteManager(parent.id);
			e.requireExternalPermissionAuthority(peer, { ...MANAGED, agentId: "peer" });
			await rejects(e.connectAgentChildAuthority(peer, other.context), /agent_child_authority_identity_conflict/);
			await rejects(e.openAgentChildTransfer("t14-no-such-parent", "t"), /agent_child_parent_unconfirmed/);
			const plain = manager();
			e.registerAgentLineage(plain, { models: () => [MODEL], skillBinding: () => undefined });
			await rejects(e.openAgentChildTransfer(plain.id, "t"), /agent_child_parent_unconfirmed/);
			deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "allow" });
			release();
			await e.agentRefresh(child);
			deepStrictEqual(e.checkExternalToolStart(child, call("read")), GONE);
			deepStrictEqual(e.checkExternalToolResource(child, call("read"), "path:/k"), GONE);
			deepStrictEqual([e.agentInheritedExecOwner(child), e.agentAllowedModels(child), e.agentParentView(child)], [null, [], null]);
			await rejects(executors().get(child)!.prepare({ kind: "bash" }), /agent_parent_session_gone/);
			await e.agentConfirmStart(child, call("read"));
			deepStrictEqual(e.checkExternalToolStart(child, call("read")), GONE);
		},
	},
	{
		name: "on the wire only a hello with the token opens a channel; the parent answers asks only, sends a changed snapshot once, and releases a launch when the child goes",
		async run(m) {
			const e = engine(m);
			const { parent } = governedParent(e, ["read"]);
			const prepared: string[] = [];
			const released = Promise.withResolvers<unknown>();
			executors().set(parent, { prepare: async ({ kind }) => { prepared.push(kind); return launchIn("/scratch", released.resolve); } });
			const wrong = await rawChannel((await e.openAgentChildTransfer(parent.id, "wire-1")).context);
			wrong.send({ t: "nothello", token: wrong.token });
			await within(wrong.closed, "the close of a channel without a hello");
			deepStrictEqual(wrong.lines, []);
			const raw = await rawChannel((await e.openAgentChildTransfer(parent.id, "wire-2")).context);
			raw.send({ t: "hello", token: raw.token });
			strictEqual((await raw.next()).t, "state");
			raw.send({ t: "noise", id: 7, kind: "prepare", exec: "bash" });
			raw.send({ t: "ask", id: 8, kind: "nothing" });
			deepStrictEqual(await raw.next(), { t: "answer", id: 8, error: "agent_transfer_ask_invalid" });
			raw.send({ t: "ask", id: 9, kind: "start", call: { toolName: 7 } });
			deepStrictEqual(await raw.next(), { t: "answer", id: 9, error: "agent_transfer_ask_invalid" });
			raw.send({ t: "ask", id: 10, kind: "fs", request: { ...READ, operation: "other" } });
			deepStrictEqual(await raw.next(), { t: "answer", id: 10, error: "agent_transfer_ask_invalid" });
			raw.send({ t: "ask", id: 11, kind: "release", launch: 99 });
			deepStrictEqual(await raw.next(), { t: "answer", id: 11, error: "agent_exec_launch_unknown" });
			raw.send({ t: "ask", id: 12, kind: "prepare", exec: 7 });
			deepStrictEqual(await raw.next(), { t: "answer", id: 12, error: "agent_exec_restricted_unavailable" });
			deepStrictEqual(prepared, []);
			e.agentAuthorityChanged();
			owners().set(parent, OWNER);
			e.agentAuthorityChanged();
			const changed = await raw.next() as { t: string; snapshot: Loose };
			deepStrictEqual([changed.t, changed.snapshot.owner], ["state", OWNER]);
			raw.send({ t: "ask", id: 13, kind: "prepare", exec: "bash" });
			strictEqual((await raw.next()).id, 13);
			raw.socket.destroy();
			deepStrictEqual(await within(released.promise, "the release of the launch"), { exitCode: null });
			const late = await rawChannel((await e.openAgentChildTransfer(parent.id, "wire-3")).context);
			late.send({ t: "hello", token: late.token });
			strictEqual((await late.next()).t, "state");
			late.socket.write("not json\n");
			await within(late.closed, "the close of a channel that sent no JSON");
		},
	},
	{
		name: "a launch the parent finishes preparing after the child's channel closed is released, never handed out",
		async run(m) {
			const e = engine(m);
			const { parent } = governedParent(e, []);
			const asked = Promise.withResolvers<void>();
			const gate = Promise.withResolvers<void>();
			const first = Promise.withResolvers<unknown>();
			const second = Promise.withResolvers<unknown>();
			let launches = 0;
			executors().set(parent, { prepare: async () => {
				if (++launches === 1) return launchIn("/scratch", first.resolve);
				asked.resolve();
				await gate.promise;
				return launchIn("/scratch", second.resolve);
			} });
			const raw = await rawChannel((await e.openAgentChildTransfer(parent.id, "late-1")).context);
			raw.send({ t: "hello", token: raw.token });
			strictEqual((await raw.next()).t, "state");
			raw.send({ t: "ask", id: 1, kind: "prepare", exec: "bash" });
			strictEqual((await raw.next()).id, 1);
			raw.send({ t: "ask", id: 2, kind: "prepare", exec: "bash" });
			await within(asked.promise, "the second prepare");
			raw.socket.destroy();
			deepStrictEqual(await within(first.promise, "the release of the first launch"), { exitCode: null });
			gate.resolve();
			deepStrictEqual(await within(second.promise, "the release of the late launch"), { exitCode: null });
		},
	},
	{
		name: "a snapshot the child cannot read, and a parent replaced by another session of its id, leave the child with nothing",
		async run(m) {
			const e = engine(m);
			const a = governedParent(e, ["read"]);
			const { child: unreadable } = await transferred(e, a.parent, "q-1");
			e.registerExternalPermissionAuthority(a.parent, { describe: () => ({}), request: () => ({ requestId: "r" }), checkStart: () => ({ action: "allow" }),
				settle: () => undefined, [Symbol.for("senpi.agentPolicySource")]: { revision: -1, grants: [] } });
			await e.agentRefresh(unreadable);
			strictEqual(e.agentAuthoritySnapshot(unreadable).state, "gone");
			deepStrictEqual(await e.agentInheritedFilesystemPolicy(unreadable, undefined)!(READ), NO_FILE_RULE);
			deepStrictEqual([e.agentAllowedModels(unreadable), e.agentParentView(unreadable)], [[], null]);
			const b = governedParent(e, ["read"]);
			const { child: orphan } = await transferred(e, b.parent, "q-2");
			await e.agentConfirmStart(orphan, call("read"));
			deepStrictEqual(e.checkExternalToolStart(orphan, call("read")), { action: "allow" });
			e.registerAgentLineage({ getSessionId: () => b.parent.id }, b.lineageView);
			await e.agentConfirmStart(orphan, call("read", "after-replacement"));
			deepStrictEqual(e.checkExternalToolStart(orphan, call("read", "after-replacement")), GONE);
		},
	},
	{
		name: "a child's named resources and refusals are those of its parent's real policy, in the same process and across processes",
		async run(m) {
			const e = engine(m);
			const { parent } = governedParent(e, []);
			e.registerExternalPermissionAuthority(parent, e.createPolicyPermissionAuthority({ revision: ++sequence, missing: "hold", grants: [{ toolName: "read", resources: ["path:/k"] }] }));
			const local = childOf(e, parent);
			deepStrictEqual((authorityOf(local).describe() as { parent: { missing: string } }).parent.missing, "hold");
			const { child: remote } = await transferred(e, parent, "named-1");
			strictEqual(lineage().governed(remote.id), false);
			for (const child of [local, remote])
				deepStrictEqual([e.checkExternalToolResource(child, call("read"), "path:/k/x"), e.checkExternalToolResource(child, call("read"), "path:/other")],
					[{ action: "allow" }, { action: "deny", reason: "scope_not_granted" }]);
		},
	},
	{
		name: "a channel folder that cannot be made fails the transfer, no parent gives none, and a child that already holds the same identity takes the channel",
		async run(m) {
			const e = engine(m);
			const { parent } = governedParent(e, ["read"]);
			const blocked = join(temp("z14-block-"), "file");
			writeFileSync(blocked, "x");
			const saved = process.env.SENPI_AGENT_AUTHORITY_DIR;
			process.env.SENPI_AGENT_AUTHORITY_DIR = blocked;
			try { await rejects(e.openAgentChildTransfer(parent.id, "blocked-1"), /ENOTDIR/); } finally {
				if (saved === undefined) delete process.env.SENPI_AGENT_AUTHORITY_DIR; else process.env.SENPI_AGENT_AUTHORITY_DIR = saved;
			}
			const plain = manager();
			e.registerAgentLineage(plain, { models: () => [MODEL], skillBinding: () => undefined });
			for (const id of ["t14-no-such-parent", plain.id]) await rejects(lineage().transfer(id, "t"), /agent_child_parent_unconfirmed/);
			const reopened = remoteManager(parent.id);
			e.requireExternalPermissionAuthority(reopened, MANAGED);
			await e.connectAgentChildAuthority(reopened, (await lineage().transfer(parent.id, "reopened-1")).context);
			deepStrictEqual([e.requiredExternalPermissionAuthority(reopened), e.checkExternalToolStart(reopened, call("read"))], [MANAGED, { action: "allow" }]);
		},
	},
	{
		name: "across processes a parent without a file rule, or whose rule throws, allows its child no file; the rule counts from when it is there",
		async run(m) {
			const e = engine(m);
			const { parent } = governedParent(e, ["read"]);
			const { child } = await transferred(e, parent, "files-1");
			const files = e.agentInheritedFilesystemPolicy(child, undefined)!;
			deepStrictEqual(await files(READ), NO_FILE_RULE);
			e.agentInheritedFilesystemPolicy(parent, async () => ({ allow: true }));
			deepStrictEqual(await files(READ), { allow: true });
			e.agentInheritedFilesystemPolicy(parent, async () => { throw new Error("rule_broken"); });
			deepStrictEqual(await files(READ), NO_FILE_RULE);
		},
	},
	{
		name: "when another session takes the parent's id, the next ask releases the child's launch without an exit code",
		async run(m) {
			const e = engine(m);
			const { parent, lineageView } = governedParent(e, ["read"]);
			const released = Promise.withResolvers<unknown>();
			executors().set(parent, { prepare: async () => launchIn("/scratch", released.resolve) });
			const raw = await rawChannel((await e.openAgentChildTransfer(parent.id, "replaced-1")).context);
			raw.send({ t: "hello", token: raw.token });
			strictEqual((await raw.next()).t, "state");
			raw.send({ t: "ask", id: 1, kind: "prepare", exec: "bash" });
			const { result } = await raw.next() as { result: { id: number } };
			e.registerAgentLineage({ getSessionId: () => parent.id }, lineageView);
			raw.send({ t: "ask", id: 2, kind: "release", launch: result.id, exitCode: 3 });
			deepStrictEqual(await within(released.promise, "the release of the launch"), { exitCode: null });
		},
	},
	{
		name: "a denied start stays denied after a later grant; only the newest 256 answers are kept",
		async run(m) {
			const e = engine(m);
			const { parent } = governedParent(e, ["read"]);
			const { child } = await transferred(e, parent, "answers-1");
			for (let index = 1; index <= 257; index++) await e.agentConfirmStart(child, call("bash", `bash-${index}`));
			e.registerExternalPermissionAuthority(parent, policy(e, ["read", "bash"]));
			await e.agentRefresh(child);
			deepStrictEqual([1, 2, 257].map((index) => e.checkExternalToolStart(child, call("bash", `bash-${index}`))?.action), ["allow", "deny", "deny"]);
		},
	},
	{
		name: "a change and a start reach through a child that is itself the child of a parent in another process",
		async run(m) {
			const e = engine(m);
			let models = [MODEL];
			const { parent: root } = governedParent(e, ["read"], { models: () => models });
			const { child: mid } = await transferred(e, root, "r-1");
			e.registerAgentLineage(mid, { models: () => [{ provider: "other", id: "own" }], skillBinding: () => undefined });
			const { child: leaf } = await transferred(e, mid, "r-2");
			const local = childOf(e, mid);
			deepStrictEqual([e.agentAllowedModels(leaf), e.agentAllowedModels(local)], [[MODEL], [MODEL]]);
			models = [MODEL, FALLBACK];
			await e.agentRefresh(leaf);
			deepStrictEqual([e.agentAllowedModels(leaf), e.agentAllowedModels(local)], [[MODEL, FALLBACK], [MODEL, FALLBACK]]);
			e.registerExternalPermissionAuthority(root, policy(e, ["write"]));
			await e.agentConfirmStart(local, call("write"));
			deepStrictEqual(e.checkExternalToolStart(local, call("write")), { action: "allow" });
			await e.agentConfirmStart(leaf, call("read"));
			deepStrictEqual(e.checkExternalToolStart(leaf, call("read")), NO_GRANT);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session no authority governs is asked nothing, and a governed one without a parent holds a call for consent",
		run(m) {
			const e = m.dispatch as unknown as Dispatch;
			strictEqual(e.checkExternalToolStart(manager(), call("read")), undefined);
			const session = manager();
			e.registerExternalPermissionAuthority(session, policy(e, ["read"]));
			deepStrictEqual(e.checkExternalToolStart(session, call("read")), { action: "allow" });
			deepStrictEqual(e.checkExternalToolStart(session, call("write")), { action: "hold", reason: "no_grant" });
			strictEqual((e.requestExternalToolStart(session, call("write")) as { requestId: string }).requestId, "agent-tool-request:c-write");
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

/** The text between `from` and the next `until` after it; a missing marker fails. */
function between(text: string, from: string, until: string): string {
	const at = text.indexOf(from);
	ok(at >= 0, `missing: ${from}`);
	const end = text.indexOf(until, at + from.length);
	ok(end >= 0, `missing after ${from}: ${until}`);
	return text.slice(at, end);
}
/** Fails unless `parts` occur in `text` in this order. */
function inOrder(text: string, ...parts: string[]): void {
	let from = 0;
	for (const part of parts) {
		const at = text.indexOf(part, from);
		ok(at >= 0, `missing or out of order: ${part}`);
		from = at + part.length;
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "every session is created with its parent's authority and a managed marker in its file, and leaves the lineage when it ends",
		run({ read, targets }) {
			deepStrictEqual([...targets].sort(), [SESSION, DISPATCH, BOOTSTRAP, MAIN].sort());
			const session = read(SESSION);
			inOrder(between(session, "\tstatic async create(config: AgentSessionConfig)", "\n\t}"),
				"await primeAgentSessionHistory(config.sessionManager);", "await AgentSession._inheritAgentAuthority(config.sessionManager);", "return new AgentSession(config);");
			inOrder(between(session, "\tprivate static async _inheritAgentAuthority(", "\n\t}"),
				"managedAgentAuthority(undefined, await sessionManager.reduceHistory(AGENT_AUTHORITY_MARKERS))", "requireExternalPermissionAuthority(sessionManager, marked);",
				"inheritAgentAuthority(sessionManager, sessionManager.getHeader()?.spawnedBy?.parentSessionId) ||", "agentChildTransferred(sessionManager);",
				"sessionManager.appendCustomEntry(AGENT_TOOL_AUTHORITY_ENTRY, data);");
			ok(session.includes("this._releaseAgentLineage = registerAgentLineage(this.sessionManager, {"));
			ok(between(session, "\tdispose(): void {", "this.agent.abort();").includes("\t\tthis._releaseAgentLineage();\n"));
		},
	},
	{
		name: "a tool start asks a parent in another process before it is decided, and a skill expands only under the parent's current manifest",
		run({ read }) {
			const session = read(SESSION);
			inOrder(between(session, "\tasync _checkAgentToolStart(", "\n\t}\n"),
				"if (!hasExternalPermissionAuthority(this.sessionManager)) return undefined;", "await agentConfirmStart(this.sessionManager, call);", "checkExternalToolStart(this.sessionManager, call);");
			inOrder(between(session, "\tprivate async _expandSkillTokens(", "for (const token of invocationTokens)"), "await agentRefresh(this.sessionManager);", "const binding = this._agentSkillBinding();");
			ok(between(session, "\tprivate _agentSkillBinding()", "\n\t}\n").includes("parent === null ? { sessionId, skills: new Map() } : parent.skillBinding();"));
		},
	},
	{
		name: "a host takes the parent's channel before a child's services exist, and a session's file tools use the inherited rule",
		run({ read }) {
			inOrder(between(read(MAIN), "const createRuntime: CreateAgentSessionRuntimeFactory = async (", "const { services, projectTrustDiagnostics } = await createServices({"),
				"requireExternalPermissionAuthority(sessionManager, managedAuthority);", "sessionContext?.zgw_child_authority;", 'throw new Error("agent_child_authority_conflict");',
				"await connectAgentChildAuthority(sessionManager, childAuthority);");
			inOrder(between(read(BOOTSTRAP), "export function bootstrapRuntime(", "filesystemPoliciesComposed = true;"),
				"const filesystemPolicy = agentInheritedFilesystemPolicy(", "options.sessionManager,", "composeFilesystemPolicies(");
		},
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines of dispatch.ts, so every mutant still applies; the guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function authorityResource(" },
	{ file: PATCH, anchor: "+function isLiveAgentSession(" },
	{ file: PATCH, anchor: "+function liveAgentParent(" },
	{ file: PATCH, anchor: "+export function agentParentView(" },
	{ file: PATCH, anchor: "+function childDecision(" },
	{ file: PATCH, anchor: "+export function inheritAgentAuthority(" },
	{ file: PATCH, anchor: "+function filesystemDecision(" },
	{ file: PATCH, anchor: "+export function agentAllowedModels(" },
	{ file: PATCH, anchor: "+function agentModelAllowed(" },
	{ file: PATCH, anchor: "+export function assertAgentChildModel(" },
	{ file: PATCH, anchor: "+export function agentInheritedExecOwner(" },
	{ file: PATCH, anchor: "+function pushTransfer(" },
	{ file: PATCH, anchor: "+function closeTransfer(" },
	{ file: PATCH, anchor: "+function serveTransfer(" },
	{ file: PATCH, anchor: "+async function answerTransfer(" },
	{ file: PATCH, anchor: "+function transferContext(text: string)", lines: 12 },
	{ file: PATCH, anchor: "+export async function agentConfirmStart(" },
	{ file: PATCH, anchor: "+export async function agentRefresh(" },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, NUMBER_SHIFT];
