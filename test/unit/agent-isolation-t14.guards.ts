import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { GUARD_TEMPS, load, type Modules } from "./agent-isolation-t13.guards.ts";

// Guards for plan agent-isolation-review-20261114 todo 14 (native children, resumes and grandchildren under the parent's current ceiling).
// They reuse the todo 13 loader: E2 permission-system/dispatch.js with every candidate patch's dispatch section applied in the manifest's
// order (the t14 section included), and the gateway adapters of the tree. No guard starts a process.
export { GUARD_TEMPS, load };

// The parent's transfer channel lives in a folder the engine removes on process exit; bun test runs no exit handlers, so the guards put
// that folder inside one of their own temporary folders.
const AUTHORITY_DIR = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t14-authority-")));
GUARD_TEMPS.push(AUTHORITY_DIR);
process.env.SENPI_AGENT_AUTHORITY_DIR ??= AUTHORITY_DIR;

const ADAPTERS = "host/omo-bridge/agent-tool-adapters.ts";
const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t14.patch";

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: ADAPTERS, anchor: "export function intersectGrants(" },
];
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+    const own = restrictedExecutors.get(session);", lines: 8 },
	{ file: PATCH, anchor: "+    governed: (sessionId) => {" },
	{ file: PATCH, anchor: "+function liveAgentParent(session) {" },
	{ file: PATCH, anchor: "+export function agentParentView(session) {" },
	{ file: PATCH, anchor: "+function inheritedPermissionAuthority(session) {" },
	{ file: PATCH, anchor: "+export function inheritAgentAuthority(session, parentId) {" },
	{ file: PATCH, anchor: "+export function agentAllowedModels(session) {" },
	{ file: PATCH, anchor: "+function assertAgentChildModel(session, model) {" },
	{ file: PATCH, anchor: "+function agentSkillRefusal(parent, skills) {" },
	{ file: PATCH, anchor: "+export function agentInheritedFilesystemPolicy(session, own) {" },
	{ file: PATCH, anchor: "+    // Todo 14: a child's handles belong to its live parent's current owner", lines: 8 },
	{ file: PATCH, anchor: "+export function agentAuthoritySnapshot(session) {" },
	{ file: PATCH, anchor: "+function liveTransferParent(entry) {" },
	{ file: PATCH, anchor: "+function pushTransfer(entry) {" },
	{ file: PATCH, anchor: "+function closeTransfer(entry) {" },
	{ file: PATCH, anchor: "+export async function openAgentChildTransfer(parentId, taskId) {" },
	{ file: PATCH, anchor: "+function serveTransfer(socket) {" },
	{ file: PATCH, anchor: "+async function answerTransfer(entry, message) {" },
	{ file: PATCH, anchor: "+async function agentFilesystemDecision(session, request) {" },
	{ file: PATCH, anchor: "+function setLinkSnapshot(link, snapshot) {" },
	{ file: PATCH, anchor: "+function askAgentLink(link, payload) {" },
	{ file: PATCH, anchor: "+function transferDenial(link) {" },
	{ file: PATCH, anchor: "+function transferredAuthority(link) {" },
	{ file: PATCH, anchor: "+function transferredExecutor(link) {" },
	{ file: PATCH, anchor: "+export async function connectAgentChildAuthority(session, text) {" },
	{ file: PATCH, anchor: "+export async function agentConfirmStart(session, call) {" },
	{ file: PATCH, anchor: "+export async function agentRefresh(session) {" },
];

type Decision = { action: string; reason?: string };
type Model = { provider: string; id: string };
type FsDecision = { allow: boolean; reason?: string };
type FsPolicy = (request: { operation: string; canonicalPath: string; toolName?: string }) => Promise<FsDecision>;
type Binding = { sessionId: string; skills: Map<string, { filePath: string; digest: string; sidecar: null }> };
interface Lineage {
	governed(sessionId: string): boolean;
	transfer(sessionId: string, taskId: string): Promise<Transfer>;
	skillRefusal(sessionId: string, skills: unknown[]): string | undefined;
}
interface EngineT14 {
	requireExternalPermissionAuthority(session: object, constraint: unknown): void;
	requiredExternalPermissionAuthority(session: object): unknown;
	registerExternalPermissionAuthority(session: object, authority: unknown): () => void;
	createPolicyPermissionAuthority(policy: unknown): unknown;
	checkExternalToolStart(session: object, call: unknown): Decision | undefined;
	checkExternalToolResource(session: object, call: unknown, resource: string): Decision | undefined;
	restrictedExecutor(session: object): { prepare: (request: unknown) => Promise<unknown> } | undefined;
	agentExecOwner(session: object): unknown;
	noteAgentExecOwner(session: object, binding: unknown): void;
	bindAgentFilesystemPolicy(session: object, policy: unknown): void;
	assertAgentProviderModel(session: object, model: Model): void;
	registerAgentLineage(session: object, view: { models: () => Model[]; skillBinding: () => Binding | undefined }): () => void;
	inheritAgentAuthority(session: object, parentId: unknown): boolean;
	agentParentView(session: object): unknown;
	agentAllowedModels(session: object): Model[];
	agentInheritedFilesystemPolicy(session: object | undefined, own: FsPolicy | undefined): FsPolicy | undefined;
	openAgentChildTransfer(parentId: string, taskId: string): Promise<Transfer>;
	connectAgentChildAuthority(session: object, context: string): Promise<void>;
	agentConfirmStart(session: object, call: unknown): Promise<void>;
	agentRefresh(session: object): Promise<void>;
	agentChildTransferred(session: object): boolean;
	agentAuthoritySnapshot(session: object): Record<string, unknown>;
	requestExternalToolStart(session: object, call: unknown): unknown;
}
interface Transfer { readonly context: string; confirmed(ms?: number): Promise<boolean>; close(): void }

const engine = async (m: Modules) => await m.engine() as unknown as EngineT14;
const lineage = () => (globalThis as unknown as Record<symbol, Lineage>)[Symbol.for("senpi.agentLineage")]!;
const executors = () => (globalThis as unknown as Record<symbol, WeakMap<object, unknown>>)[Symbol.for("senpi.restrictedExecution")]!;
const registered = (session: object) => (globalThis as unknown as Record<symbol, WeakMap<object, { authority: { describe(): unknown; request(call: unknown): unknown } }>>)[
	Symbol.for("senpi.externalPermissionAuthority")]!.get(session)!.authority;
let sequence = 0;
const manager = () => { const id = `t14-guard-${++sequence}-${crypto.randomUUID()}`; return { id, getSessionId: () => id }; };
const MANAGED = { role: "agent", agentId: "agent-t14", convId: "conv-t14" };
const MODEL: Model = { provider: "openai", id: "fixture" };
const call = (toolName: string) => ({ path: "tool", toolName, toolCallId: `c-${toolName}`, input: {} });
const policy = (e: EngineT14, grants: unknown[]) => e.createPolicyPermissionAuthority({ revision: ++sequence, grants, missing: "hold" });
function governedParent(e: EngineT14, grants: unknown[], view: { models?: Model[]; binding?: Binding } = {}) {
	const parent = manager();
	e.requireExternalPermissionAuthority(parent, MANAGED);
	e.registerExternalPermissionAuthority(parent, policy(e, grants));
	const lineageView = { models: () => view.models ?? [MODEL], skillBinding: () => view.binding };
	const release = e.registerAgentLineage(parent, lineageView);
	return { parent, release, lineageView };
}
/** A session object of another process's child: its header names `parentId` as spawnedBy (the same object shape the engine reads). */
const remoteManager = (parentId: string) => { const m = manager(); return { ...m, getHeader: () => ({ spawnedBy: { parentSessionId: parentId, rootSessionId: parentId, taskId: "t" } }) }; };
async function transferred(e: EngineT14, parent: { id: string }, task = "task-1") {
	const transfer = await e.openAgentChildTransfer(parent.id, task);
	const child = remoteManager(parent.id);
	await e.connectAgentChildAuthority(child, transfer.context);
	strictEqual(await transfer.confirmed(5_000), true);
	return { child, transfer };
}
/** A raw client of a parent's channel (the child's side of the wire): what it sends, every line it receives in order, and its close. */
async function rawChannel(context: string) {
	const { socket: path, token } = JSON.parse(context) as { socket: string; token: string };
	const socket = connect(path);
	const lines: Record<string, unknown>[] = [];
	let arrived = Promise.withResolvers<void>();
	let buffer = "";
	const closed = new Promise<void>((done) => socket.once("close", () => done()));
	socket.on("error", () => {});
	socket.on("data", (chunk) => {
		buffer += chunk.toString();
		for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
			lines.push(JSON.parse(buffer.slice(0, at)) as Record<string, unknown>);
			buffer = buffer.slice(at + 1);
		}
		arrived.resolve();
	});
	await new Promise<void>((done) => socket.once("connect", () => done()));
	let read = 0;
	const next = async () => {
		while (read >= lines.length) {
			await Promise.race([arrived.promise, closed.then(() => { throw new Error("channel_closed"); })]);
			arrived = Promise.withResolvers<void>();
		}
		return lines[read++]!;
	};
	return { send: (value: unknown) => socket.write(`${JSON.stringify(value)}\n`), next, closed, socket, token, lines };
}
/** `promise`, or a failure named `label` when it does not settle within 5 s (a launch that is never released). */
const within = <T>(promise: Promise<T>, label: string) => Promise.race([promise,
	new Promise<never>((_, fail) => setTimeout(() => fail(new Error(`${label}_not_settled`)), 5_000).unref())]);
const launchIn = (dir: string, released?: (outcome: unknown) => void) => ({ shell: "/bin/sh", args: [], cwd: dir, env: {},
	release: async (outcome: unknown) => { released?.(outcome); return {}; } });
function childOf(e: EngineT14, parent: { id: string }) {
	const child = manager();
	strictEqual(e.inheritAgentAuthority(child, parent.id), true);
	e.registerAgentLineage(child, { models: () => [{ provider: "other", id: "own" }], skillBinding: () => undefined });
	return child;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T14 adapter: intersecting with a ceiling keeps a resource-free grant and refuses an empty intersection of scoped grants", run: (m) => {
		const key = { sourceKind: "builtin", ownerId: "engine", originalName: "task", registrationDigest: "d".repeat(64) };
		const grant = (operations: string[], resources: string[]) => ({ id: `g-${resources.join()}`, agentId: "a", incarnation: 1, authorityEpoch: 1, toolKey: key,
			operations, state: "active", revision: 1, resources }) as never;
		deepStrictEqual(m.adapters.intersectGrants([grant(["control_owned"], [])], [grant(["control_owned"], [])]).map((g) => g.resources), [[]]);
		deepStrictEqual(m.adapters.intersectGrants([grant(["control_owned"], [])], [grant(["other"], [])]), []);
		deepStrictEqual(m.adapters.intersectGrants([grant(["read"], ["path:/a"])], [grant(["read"], [])]), []);
		deepStrictEqual(m.adapters.intersectGrants([grant(["read"], ["path:/a"])], [grant(["read"], ["path:/b"])]), []);
		deepStrictEqual(m.adapters.intersectGrants([grant(["read"], ["path:/a"])], [grant(["read"], ["path:/a/x"])]).map((g) => g.resources), [["path:/a/x"]]);
	} },
];

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T14 engine: a child asks the parent's current authority; a grant revoked after the spawn is revoked for it, and a held call is refused", run: async (m) => {
		const e = await engine(m);
		const { parent } = governedParent(e, [{ toolName: "read" }]);
		const child = childOf(e, parent);
		deepStrictEqual(e.requiredExternalPermissionAuthority(child), MANAGED);
		strictEqual(lineage().governed(child.id), true);
		deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "allow" });
		deepStrictEqual(e.checkExternalToolStart(child, call("write")), { action: "deny", reason: "agent_child_no_grant:no_grant" });
		e.registerExternalPermissionAuthority(parent, policy(e, [{ toolName: "write" }]));
		deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "deny", reason: "agent_child_no_grant:no_grant" });
		deepStrictEqual(e.checkExternalToolStart(child, call("write")), { action: "allow" });
		const grandchild = childOf(e, child);
		deepStrictEqual(e.checkExternalToolStart(grandchild, call("write")), { action: "allow" });
		deepStrictEqual(e.checkExternalToolStart(grandchild, call("read")), { action: "deny", reason: "agent_child_no_grant:no_grant" });
		const described = registered(child).describe() as { state: string; parent: { grants: number; missing: string } };
		deepStrictEqual([described.state, described.parent.grants, described.parent.missing], ["inherited", 1, "hold"]);
		throws(() => registered(child).request(call("read")), /agent_child_hold_refused/);
	} },
	{ name: "T14 engine: a child's resources are the parent's; once the parent is gone the child starts nothing and runs no command", run: async (m) => {
		const e = await engine(m);
		const { parent, release, lineageView } = governedParent(e, [{ toolName: "read", resources: ["path:/k"] }]);
		const executor = { prepare: async () => ({}) };
		executors().set(parent, executor);
		e.noteAgentExecOwner(parent, { durableSessionId: "d", sessionIncarnation: "i", gatewayGeneration: "g" });
		const child = childOf(e, parent);
		deepStrictEqual(e.checkExternalToolResource(child, call("read"), "path:/k/x"), { action: "allow" });
		deepStrictEqual(e.checkExternalToolResource(child, call("read"), "path:/other"), { action: "deny", reason: "scope_not_granted" });
		strictEqual(e.restrictedExecutor(child), executor);
		strictEqual(e.agentParentView(child), lineageView);
		deepStrictEqual(e.agentExecOwner(child), { durableSessionId: "d", sessionIncarnation: "i", gatewayGeneration: "g" });
		e.noteAgentExecOwner(parent, undefined);
		strictEqual(e.agentExecOwner(child), null);
		release();
		deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "deny", reason: "agent_parent_session_gone" });
		deepStrictEqual(e.checkExternalToolResource(child, call("read"), "path:/k/x"), { action: "deny", reason: "agent_parent_session_gone" });
		strictEqual(e.agentParentView(child), null);
		deepStrictEqual(registered(child).describe(), { state: "inherited", parent: null });
		strictEqual(lineage().governed(parent.id), false);
		const refusing = e.restrictedExecutor(child);
		ok(refusing !== undefined && refusing !== executor);
		await rejects(refusing.prepare({}), /agent_exec_restricted_unavailable/);
	} },
	{ name: "T14 engine: nothing is inherited from an ungoverned, unknown or own parent, nor by a session that holds another managed identity", run: async (m) => {
		const e = await engine(m);
		const plain = manager();
		e.registerAgentLineage(plain, { models: () => [MODEL], skillBinding: () => undefined });
		const session = manager();
		strictEqual(e.inheritAgentAuthority(session, plain.id), false);
		strictEqual(e.inheritAgentAuthority(session, "t14-no-such-session"), false);
		strictEqual(e.inheritAgentAuthority(session, undefined), false);
		strictEqual(e.inheritAgentAuthority(session, session.getSessionId()), false);
		strictEqual(e.checkExternalToolStart(session, call("read")), undefined);
		strictEqual(e.agentParentView(session), undefined);
		strictEqual(e.restrictedExecutor(session), undefined);
		strictEqual(lineage().governed(plain.id), false);
		const { parent } = governedParent(e, [{ toolName: "read" }]);
		const peer = manager();
		e.requireExternalPermissionAuthority(peer, { ...MANAGED, agentId: "peer" });
		strictEqual(e.inheritAgentAuthority(peer, parent.id), false);
		deepStrictEqual(e.checkExternalToolStart(peer, call("read")), { action: "deny", reason: "agent_authority_pending" });
		await rejects(e.restrictedExecutor(peer)!.prepare({}), /agent_exec_restricted_unavailable/);
		const reopened = manager();
		e.requireExternalPermissionAuthority(reopened, MANAGED);
		strictEqual(e.inheritAgentAuthority(reopened, parent.id), true);
		const child = childOf(e, parent);
		strictEqual(e.inheritAgentAuthority(parent, child.id), false);
	} },
	{ name: "T14 engine: a child sends only to its root parent's model and allowed fallbacks; other sessions are not fenced by it", run: async (m) => {
		const e = await engine(m);
		const fallback = { provider: "openai", id: "fixture-fallback" };
		const { parent } = governedParent(e, [], { models: [MODEL, fallback] });
		const child = childOf(e, parent);
		const grandchild = childOf(e, child);
		deepStrictEqual(e.agentAllowedModels(grandchild), [MODEL, fallback]);
		e.assertAgentProviderModel(grandchild, MODEL);
		e.assertAgentProviderModel(child, fallback);
		throws(() => e.assertAgentProviderModel(child, { provider: "anthropic", id: "fixture" }), (error: Error & { code?: string }) =>
			error.code === "agent_child_model_outside_parent" && error.message.includes("agent_child_model_outside_parent:anthropic/fixture"));
		throws(() => e.assertAgentProviderModel(grandchild, { provider: "openai", id: "own" }), /agent_child_model_outside_parent/);
		e.assertAgentProviderModel(parent, { provider: "anthropic", id: "fixture" });
		deepStrictEqual(e.agentAllowedModels(parent), [MODEL, fallback]);
		e.assertAgentProviderModel(manager(), { provider: "anthropic", id: "fixture" });
	} },
	{ name: "T14 engine: a child's file tools also ask the parent's file policy, and allow nothing once the parent is gone", run: async (m) => {
		const e = await engine(m);
		const { parent, release } = governedParent(e, []);
		const parentPolicy: FsPolicy = async ({ canonicalPath }) => canonicalPath.startsWith("/k/") ? { allow: true } : { allow: false, reason: "agent_path_outside_knowledge" };
		e.bindAgentFilesystemPolicy(parent, parentPolicy);
		const own: FsPolicy = async ({ canonicalPath }) => canonicalPath.endsWith(".secret") ? { allow: false, reason: "own_rule" } : { allow: true };
		const plain = manager();
		strictEqual(e.agentInheritedFilesystemPolicy(plain, own), own);
		strictEqual(e.agentInheritedFilesystemPolicy(undefined, undefined), undefined);
		const child = childOf(e, parent);
		const inherited = e.agentInheritedFilesystemPolicy(child, own)!;
		const bare = e.agentInheritedFilesystemPolicy(child, undefined)!;
		const read = (policy: FsPolicy, canonicalPath: string) => policy({ operation: "read", canonicalPath, toolName: "read" });
		deepStrictEqual(await read(inherited, "/k/a"), { allow: true });
		deepStrictEqual(await read(inherited, "/x/a"), { allow: false, reason: "agent_path_outside_knowledge" });
		deepStrictEqual(await read(inherited, "/k/a.secret"), { allow: false, reason: "own_rule" });
		deepStrictEqual(await read(bare, "/k/a"), { allow: true });
		release();
		deepStrictEqual(await read(bare, "/k/a"), { allow: false, reason: "agent_parent_path_policy_unavailable" });
	} },
	{ name: "T14 engine: a task's prepended skills must be bound by the governed parent's applied manifest with the bound bytes", run: async (m) => {
		const e = await engine(m);
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t14-skill-")));
		GUARD_TEMPS.push(dir);
		const file = join(dir, "SKILL.md");
		const text = "---\nname: bound\n---\nBound body.\n";
		writeFileSync(file, text);
		const digest = createHash("sha256").update(text).digest("hex");
		const binding: Binding = { sessionId: "p", skills: new Map([["bound", { filePath: file, digest, sidecar: null }]]) };
		const { parent, release } = governedParent(e, [], { binding });
		const skill = (name: string, content = "Bound body.") => ({ name, location: file, content });
		strictEqual(lineage().skillRefusal(parent.id, [skill("bound")]), undefined);
		strictEqual(lineage().skillRefusal(parent.id, []), undefined);
		strictEqual(lineage().skillRefusal(parent.id, [skill("other")]), "skill_not_applied: other");
		strictEqual(lineage().skillRefusal(parent.id, [{ name: "bound", location: join(dir, "missing.md"), content: "x" }]), "skill_not_applied: bound");
		strictEqual(lineage().skillRefusal(parent.id, [skill("bound", "Swapped body.")]), "skill_changed: bound");
		const copy = join(dir, "COPY.md");
		writeFileSync(copy, text);
		strictEqual(lineage().skillRefusal(parent.id, [{ name: "bound", location: copy, content: "Bound body." }]), "skill_not_applied: bound");
		strictEqual(lineage().skillRefusal(parent.id, [{ name: "bound", location: pathToFileURL(file), content: "Bound body." }]), "skill_not_applied: bound");
		writeFileSync(file, `${text}changed\n`);
		strictEqual(lineage().skillRefusal(parent.id, [skill("bound")]), "skill_changed: bound");
		const { parent: unbound } = governedParent(e, []);
		strictEqual(lineage().skillRefusal(unbound.id, [skill("anything")]), undefined);
		release();
		strictEqual(lineage().skillRefusal(parent.id, [skill("bound")]), "agent_parent_session_gone");
	} },
	{ name: "T14 engine: a second session object holding the parent's own id never inherits from that parent", run: async (m) => {
		const e = await engine(m);
		const { parent } = governedParent(e, [{ toolName: "read" }]);
		const twin = { id: parent.id, getSessionId: () => parent.id };
		strictEqual(e.inheritAgentAuthority(twin, parent.id), false);
		strictEqual(e.checkExternalToolStart(twin, call("read")), undefined);
	} },
	{ name: "T14 transfer: a child in another process holds the parent's current policy; a change reaches it; the parent's live answer decides a start", run: async (m) => {
		const e = await engine(m);
		const { parent } = governedParent(e, [{ toolName: "read" }]);
		const { child } = await transferred(e, parent);
		strictEqual(e.agentChildTransferred(child), true);
		strictEqual(e.agentChildTransferred(parent), false);
		deepStrictEqual(e.requiredExternalPermissionAuthority(child), MANAGED);
		strictEqual(lineage().governed(child.id), false);
		deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "allow" });
		deepStrictEqual(e.checkExternalToolStart(child, call("write")), { action: "deny", reason: "agent_child_no_grant:no_grant" });
		deepStrictEqual(e.checkExternalToolResource(child, call("read"), "path:/x"), { action: "deny", reason: "scope_not_granted" });
		throws(() => e.requestExternalToolStart(child, call("write")), /agent_child_hold_refused/);
		const described = registered(child).describe() as { state: string; parent: string; revision: unknown };
		deepStrictEqual([described.state, described.parent, Number.isSafeInteger(described.revision)], ["transferred", "policy", true]);
		const live = policy(e, [{ toolName: "read" }, { toolName: "write" }]) as { checkStart(c: { toolCallId: string }): unknown };
		e.registerExternalPermissionAuthority(parent, { ...live, checkStart: (c: { toolCallId: string }) => c.toolCallId === "veto" ? { action: "deny", reason: "parent_veto" } : live.checkStart(c) });
		await e.agentRefresh(child);
		deepStrictEqual(e.checkExternalToolStart(child, call("write")), { action: "allow" });
		const veto = { ...call("write"), toolCallId: "veto" };
		deepStrictEqual(e.checkExternalToolStart(child, veto), { action: "allow" });
		await e.agentConfirmStart(child, veto);
		deepStrictEqual(e.checkExternalToolStart(child, veto), { action: "deny", reason: "parent_veto" });
		await e.agentConfirmStart(child, call("write"));
		deepStrictEqual(e.checkExternalToolStart(child, call("write")), { action: "allow" });
		e.registerExternalPermissionAuthority(parent, { describe: () => ({}), request: () => ({ requestId: "r" }), checkStart: () => ({ action: "allow" }), settle: () => undefined });
		await e.agentRefresh(child);
		deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "deny", reason: "agent_authority_pending" });
		strictEqual((e.agentAuthoritySnapshot(child) as { state: string }).state, "pending");
	} },
	{ name: "T14 transfer: the child's launches, file rule, models, owner and skills are the parent's", run: async (m) => {
		const e = await engine(m);
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t14-xfer-")));
		GUARD_TEMPS.push(dir);
		const text = "---\nname: bound\n---\nBody.\n";
		writeFileSync(join(dir, "SKILL.md"), text);
		const binding: Binding = { sessionId: "p", skills: new Map([["bound", { filePath: join(dir, "SKILL.md"), digest: createHash("sha256").update(text).digest("hex"), sidecar: null }]]) };
		const fallback = { provider: "openai", id: "fixture-fallback" };
		const { parent } = governedParent(e, [{ toolName: "read" }], { models: [MODEL, fallback], binding });
		const prepared: unknown[] = [];
		const released: unknown[] = [];
		executors().set(parent, { prepare: async (request: { kind: string }) => { prepared.push(request.kind); return { shell: "/bin/sh", args: ["-c", "true"], cwd: dir, env: { A: "1" },
			release: async (outcome: unknown) => { released.push(outcome); return { published: ["out.txt"], refused: [] }; } }; } });
		e.bindAgentFilesystemPolicy(parent, async ({ canonicalPath }: { canonicalPath: string }) => canonicalPath.startsWith("/k/") ? { allow: true } : { allow: false, reason: "agent_path_outside_knowledge" });
		const owner = { durableSessionId: "d", sessionIncarnation: "i", gatewayGeneration: "g" };
		e.noteAgentExecOwner(parent, owner);
		const { child } = await transferred(e, parent);
		const launch = await e.restrictedExecutor(child)!.prepare({ kind: "bash" }) as { shell: string; args: string[]; cwd: string; env: Record<string, string>; release(o: unknown): Promise<unknown> };
		deepStrictEqual([launch.shell, launch.args, launch.cwd, launch.env, prepared], ["/bin/sh", ["-c", "true"], dir, { A: "1" }, ["bash"]]);
		deepStrictEqual(await launch.release({ exitCode: 3 }), { published: ["out.txt"], refused: [] });
		deepStrictEqual(released, [{ exitCode: 3 }]);
		const files = e.agentInheritedFilesystemPolicy(child, undefined)!;
		deepStrictEqual(await files({ operation: "read", canonicalPath: "/k/a", toolName: "read" }), { allow: true });
		deepStrictEqual(await files({ operation: "read", canonicalPath: "/x/a", toolName: "read" }), { allow: false, reason: "agent_path_outside_knowledge" });
		const own = e.agentInheritedFilesystemPolicy(child, async () => ({ allow: false, reason: "own_rule" }))!;
		deepStrictEqual(await own({ operation: "read", canonicalPath: "/k/a", toolName: "read" }), { allow: false, reason: "own_rule" });
		deepStrictEqual(e.agentAllowedModels(child), [MODEL, fallback]);
		e.assertAgentProviderModel(child, fallback);
		throws(() => e.assertAgentProviderModel(child, { provider: "anthropic", id: "fixture" }), /agent_child_model_outside_parent/);
		deepStrictEqual(e.agentExecOwner(child), owner);
		const view = e.agentParentView(child) as { skillBinding(): Binding | undefined };
		deepStrictEqual([...view.skillBinding()!.skills], [...binding.skills]);
		e.noteAgentExecOwner(parent, undefined);
		await e.agentRefresh(child);
		strictEqual(e.agentExecOwner(child), null);
	} },
	{ name: "T14 transfer: the parent's end stops the child; an invalid, foreign, reused or unconfirmed transfer never opens one", run: async (m) => {
		const e = await engine(m);
		const { parent, release } = governedParent(e, [{ toolName: "read" }]);
		executors().set(parent, { prepare: async () => ({}) });
		const { child, transfer } = await transferred(e, parent);
		const again = await e.openAgentChildTransfer(parent.id, "task-1");
		strictEqual(await again.confirmed(50), true);
		const other = await e.openAgentChildTransfer(parent.id, "task-2");
		strictEqual(await other.confirmed(50), false);
		await rejects(e.connectAgentChildAuthority(remoteManager(parent.id), "not json"), /agent_child_authority_invalid/);
		await rejects(e.connectAgentChildAuthority(remoteManager("someone-else"), other.context), /agent_child_authority_parent_mismatch/);
		await rejects(e.connectAgentChildAuthority(remoteManager(parent.id), transfer.context), /agent_child_authority_unconfirmed/);
		const forged = { ...JSON.parse(other.context) as Record<string, unknown>, token: "f".repeat(48) };
		await rejects(e.connectAgentChildAuthority(remoteManager(parent.id), JSON.stringify(forged)), /agent_child_authority_unconfirmed/);
		await rejects(lineage().transfer("t14-no-such-parent", "t"), /agent_child_parent_unconfirmed/);
		const plain = manager();
		e.registerAgentLineage(plain, { models: () => [MODEL], skillBinding: () => undefined });
		await rejects(lineage().transfer(plain.id, "t"), /agent_child_parent_unconfirmed/);
		const blocked = join(realpathSync(mkdtempSync(join(tmpdir(), "zgw-t14-block-"))), "file");
		GUARD_TEMPS.push(dirname(blocked));
		writeFileSync(blocked, "x");
		const saved = process.env.SENPI_AGENT_AUTHORITY_DIR;
		process.env.SENPI_AGENT_AUTHORITY_DIR = blocked;
		try { await rejects(e.openAgentChildTransfer(parent.id, "t3")); } finally { if (saved === undefined) delete process.env.SENPI_AGENT_AUTHORITY_DIR; else process.env.SENPI_AGENT_AUTHORITY_DIR = saved; }
		deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "allow" });
		release();
		await e.agentRefresh(child);
		deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "deny", reason: "agent_parent_session_gone" });
		deepStrictEqual(e.checkExternalToolResource(child, call("read"), "path:/k"), { action: "deny", reason: "agent_parent_session_gone" });
		strictEqual(e.agentExecOwner(child), null);
		deepStrictEqual(e.agentAllowedModels(child), []);
		strictEqual(e.agentParentView(child), null);
		await rejects(e.restrictedExecutor(child)!.prepare({ kind: "bash" }), /agent_parent_session_gone/);
		await e.agentConfirmStart(child, call("read"));
		deepStrictEqual(e.checkExternalToolStart(child, call("read")), { action: "deny", reason: "agent_parent_session_gone" });
	} },
	{ name: "T14 transfer wire: only a hello with the token opens a channel; the parent answers asks only, reports a failed ask, sends a snapshot only when it changed, and releases a launch when the child goes", run: async (m) => {
		const e = await engine(m);
		const { parent } = governedParent(e, [{ toolName: "read" }]);
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t14-wire-")));
		GUARD_TEMPS.push(dir);
		const prepared: string[] = [];
		const released = Promise.withResolvers<unknown>();
		executors().set(parent, { prepare: async (request: { kind: string }) => { prepared.push(request.kind); return launchIn(dir, released.resolve); } });
		const wrong = await rawChannel((await e.openAgentChildTransfer(parent.id, "wire-1")).context);
		wrong.send({ t: "nothello", token: wrong.token });
		await Promise.race([wrong.closed, wrong.next().catch(() => undefined)]);
		deepStrictEqual(wrong.lines, []);
		const raw = await rawChannel((await e.openAgentChildTransfer(parent.id, "wire-2")).context);
		raw.send({ t: "hello", token: raw.token });
		strictEqual((await raw.next()).t, "state");
		raw.send({ t: "noise", id: 7, kind: "prepare", exec: "bash" });
		raw.send({ t: "ask", id: 8, kind: "nothing" });
		deepStrictEqual(await raw.next(), { t: "answer", id: 8, error: "agent_transfer_ask_invalid" });
		deepStrictEqual(prepared, []);
		e.noteAgentExecOwner(manager(), { durableSessionId: "x", sessionIncarnation: "x", gatewayGeneration: "x" });
		const owner = { durableSessionId: "d", sessionIncarnation: "i", gatewayGeneration: "g" };
		e.noteAgentExecOwner(parent, owner);
		const changed = await raw.next() as { t: string; snapshot: { owner: unknown } };
		deepStrictEqual([changed.t, changed.snapshot.owner], ["state", owner]);
		raw.send({ t: "ask", id: 9, kind: "prepare", exec: "bash" });
		strictEqual((await raw.next()).id, 9);
		raw.socket.destroy();
		deepStrictEqual(await within(released.promise, "launch_release"), { exitCode: null });
		const other = governedParent(e, [{ toolName: "read" }]);
		const replacedRelease = Promise.withResolvers<unknown>();
		executors().set(other.parent, { prepare: async () => launchIn(dir, replacedRelease.resolve) });
		const raw2 = await rawChannel((await e.openAgentChildTransfer(other.parent.id, "wire-3")).context);
		raw2.send({ t: "hello", token: raw2.token });
		strictEqual((await raw2.next()).t, "state");
		raw2.send({ t: "ask", id: 1, kind: "prepare", exec: "bash" });
		const prepared2 = await raw2.next() as { result: { id: number } };
		e.registerAgentLineage({ id: other.parent.id, getSessionId: () => other.parent.id }, other.lineageView);
		raw2.send({ t: "ask", id: 2, kind: "release", launch: prepared2.result.id, exitCode: 3 });
		deepStrictEqual(await within(replacedRelease.promise, "launch_release"), { exitCode: null });
	} },
	{ name: "T14 transfer: a child holds nothing its parent cannot give now: no file rule, no unreadable snapshot, no replaced parent, no later grant over a denied start, no launch after the channel closed", run: async (m) => {
		const e = await engine(m);
		const read = { operation: "read", canonicalPath: "/k/a", toolName: "read" };
		const unavailable = { allow: false, reason: "agent_parent_path_policy_unavailable" };
		const a = governedParent(e, [{ toolName: "read" }]);
		const { child: c1 } = await transferred(e, a.parent, "q-1");
		deepStrictEqual(await e.agentInheritedFilesystemPolicy(c1, undefined)!(read), unavailable);
		e.bindAgentFilesystemPolicy(a.parent, async () => ({ allow: true }));
		deepStrictEqual(await e.agentInheritedFilesystemPolicy(c1, undefined)!(read), { allow: true });
		e.registerExternalPermissionAuthority(a.parent, { describe: () => ({}), request: () => ({ requestId: "r" }), checkStart: () => ({ action: "allow" }),
			settle: () => undefined, [Symbol.for("senpi.agentPolicySource")]: { revision: -1, grants: [] } });
		await e.agentRefresh(c1);
		strictEqual((e.agentAuthoritySnapshot(c1) as { state: string }).state, "gone");
		deepStrictEqual(await e.agentInheritedFilesystemPolicy(c1, undefined)!(read), unavailable);
		deepStrictEqual(e.agentAllowedModels(c1), []);
		strictEqual(e.agentParentView(c1), null);
		const b = governedParent(e, [{ toolName: "read" }]);
		const { child: c2 } = await transferred(e, b.parent, "q-2");
		await e.agentConfirmStart(c2, call("read"));
		deepStrictEqual(e.checkExternalToolStart(c2, call("read")), { action: "allow" });
		e.registerAgentLineage({ id: b.parent.id, getSessionId: () => b.parent.id }, b.lineageView);
		const later = { ...call("read"), toolCallId: "after-replacement" };
		await e.agentConfirmStart(c2, later);
		deepStrictEqual(e.checkExternalToolStart(c2, later), { action: "deny", reason: "agent_parent_session_gone" });
		const c = governedParent(e, [{ toolName: "read" }]);
		const t3 = await e.openAgentChildTransfer(c.parent.id, "q-3");
		const held = remoteManager(c.parent.id);
		e.requireExternalPermissionAuthority(held, MANAGED);
		await e.connectAgentChildAuthority(held, t3.context);
		deepStrictEqual(e.requiredExternalPermissionAuthority(held), MANAGED);
		const spec = JSON.parse(t3.context) as Record<string, unknown>;
		for (const field of ["socket", "token", "parent"])
			await rejects(e.connectAgentChildAuthority(remoteManager(c.parent.id), JSON.stringify({ ...spec, [field]: undefined })), /agent_child_authority_invalid/);
		const d = governedParent(e, [{ toolName: "read" }]);
		const { child: c4 } = await transferred(e, d.parent, "q-4");
		const bash = (i: number) => ({ ...call("bash"), toolCallId: `bash-${i}` });
		for (let i = 1; i <= 257; i++) await e.agentConfirmStart(c4, bash(i));
		e.registerExternalPermissionAuthority(d.parent, policy(e, [{ toolName: "read" }, { toolName: "bash" }]));
		await e.agentRefresh(c4);
		deepStrictEqual(e.checkExternalToolStart(c4, bash(1)), { action: "allow" });
		deepStrictEqual([e.checkExternalToolStart(c4, bash(2))?.action, e.checkExternalToolStart(c4, bash(257))?.action], ["deny", "deny"]);
		const f = governedParent(e, [{ toolName: "read" }]);
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t14-late-")));
		GUARD_TEMPS.push(dir);
		const asked = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const first = Promise.withResolvers<unknown>();
		const late = Promise.withResolvers<unknown>();
		let launches = 0;
		executors().set(f.parent, { prepare: async () => {
			if (++launches === 1) return launchIn(dir, first.resolve);
			asked.resolve();
			await gate.promise;
			return launchIn(dir, late.resolve);
		} });
		const raw = await rawChannel((await e.openAgentChildTransfer(f.parent.id, "q-5")).context);
		raw.send({ t: "hello", token: raw.token });
		strictEqual((await raw.next()).t, "state");
		raw.send({ t: "ask", id: 1, kind: "prepare", exec: "bash" });
		strictEqual((await raw.next()).id, 1);
		raw.send({ t: "ask", id: 2, kind: "prepare", exec: "bash" });
		await asked.promise;
		raw.socket.destroy();
		deepStrictEqual(await within(first.promise, "launch_release"), { exitCode: null });
		gate.resolve();
		deepStrictEqual(await within(late.promise, "launch_release"), { exitCode: null });
	} },
	{ name: "T14 transfer: a refresh reaches through a child that is itself the child of a parent in another process", run: async (m) => {
		const e = await engine(m);
		let models: Model[] = [MODEL];
		const root = manager();
		e.requireExternalPermissionAuthority(root, MANAGED);
		e.registerExternalPermissionAuthority(root, policy(e, [{ toolName: "read" }]));
		e.registerAgentLineage(root, { models: () => models, skillBinding: () => undefined });
		const { child: mid } = await transferred(e, root, "r-1");
		e.registerAgentLineage(mid, { models: () => [{ provider: "other", id: "own" }], skillBinding: () => undefined });
		const { child: leaf } = await transferred(e, mid, "r-2");
		deepStrictEqual(e.agentAllowedModels(leaf), [MODEL]);
		const fallback = { provider: "openai", id: "fixture-fallback" };
		models = [MODEL, fallback];
		await e.agentRefresh(leaf);
		deepStrictEqual(e.agentAllowedModels(leaf), [MODEL, fallback]);
	} },
];
