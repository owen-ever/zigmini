import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 10, senpi part: a managed agent's MCP code tool (_ast_grep) runs only through the gateway's code execution
// in its restricted executor, a named `path:` grant covers the files inside its folder, a registered agent's active tool set is the
// one the gateway names, and the gateway can resolve a registered tool to its dispatch identity without importing engine modules.
// The guards run the patched dispatch.ts and dispatch-metadata.ts. expose/call.ts and agent-session.ts import the patched
// dispatch.ts from another folder, which the one-folder placement of test/fixtures/engine-source.ts cannot provide, so GUARDS
// checks their wiring in the patched text. The omo-ai half of todo 10 (omo.js, the LSP daemon and ast-grep CLIs) is the omo lane's.
const NAME = "agent-isolation-t10";
const PERMISSION = "packages/coding-agent/src/core/extensions/builtin/permission-system";
const DISPATCH = `${PERMISSION}/dispatch.ts`;
const METADATA = `${PERMISSION}/dispatch-metadata.ts`;
const CALL = "packages/coding-agent/src/core/extensions/builtin/mcp/expose/call.ts";
const SESSION = "packages/coding-agent/src/core/agent-session.ts";
const TARGETS = [DISPATCH, METADATA, CALL, SESSION];
const LOOKUPS = Symbol.for("zgw.toolDispatchIdentity");

type Loose = Record<string, unknown>;
type Decision = { readonly action: string; readonly reason?: string };
interface Start {
	readonly path: string;
	readonly toolName: string;
	readonly toolCallId: string;
	readonly input: unknown;
	readonly identity?: { readonly owner: unknown; readonly operation: string | undefined };
}
interface Dispatch {
	createPolicyPermissionAuthority(policy: unknown): { checkResource(call: Start, resource: string): Decision };
}
type IdentityLookup = (parameters: object, input: Record<string, unknown>) => unknown;
interface Metadata {
	registerDispatchIdentity(parameters: object, identity: (input: Record<string, unknown>) => unknown): void;
	getDispatchIdentity: IdentityLookup;
}
export interface Modules {
	readonly dispatch: Loose;
	/** What this instance of dispatch.ts published for the whole process; a later instance replaces it. */
	readonly published: Loose | undefined;
	readonly metadata: Loose;
	/** A second, separately loaded instance of dispatch-metadata.ts (the engine can load it more than once). */
	readonly metadataAgain: Loose;
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const placed = await importPlaced(source, [DISPATCH, METADATA]);
	const published = Reflect.get(globalThis, Symbol.for("zgw.agentCodeAuthority")) as Loose | undefined;
	const again = await importPlaced(source, [METADATA]);
	return { dispatch: placed[DISPATCH]!, published, metadata: placed[METADATA]!, metadataAgain: again[METADATA]!, read: source.read, targets: source.targets };
}

const op = (server: string, tool: string) => JSON.stringify([server, tool]);
const AST_GREP = { toolName: "search", owner: "_ast_grep", operation: op("_ast_grep", "search") };
const astCall: Start = { path: "mcp", toolName: "mcp__ast_grep_search", toolCallId: "c1", input: {}, identity: { owner: {}, operation: op("_ast_grep", "search") } };
const lookups = (): Set<IdentityLookup> | undefined => {
	const set: unknown = Reflect.get(globalThis, LOOKUPS);
	return set instanceof Set ? (set as Set<IdentityLookup>) : undefined;
};

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "omo's own MCP servers find the session's rules in the published object",
		run({ dispatch, published }) {
			for (const name of ["restrictedExecutor", "checkExternalToolStart", "checkExternalToolResource"]) {
				ok(typeof dispatch[name] === "function", name);
				strictEqual(published?.[name], dispatch[name], name);
			}
		},
	},
	{
		name: "a named path: grant covers its folder and every file inside it, never a sibling or a path that leaves it",
		run(m) {
			const create = m.dispatch.createPolicyPermissionAuthority as Dispatch["createPolicyPermissionAuthority"];
			const covers = (resources: readonly string[], resource: string) =>
				create({ revision: 1, missing: "deny", grants: [{ ...AST_GREP, resources }] }).checkResource(astCall, resource).action;
			strictEqual(covers(["path:/work/proj"], "path:/work/proj"), "allow");
			strictEqual(covers(["path:/work/proj"], "path:/work/proj/src/a.ts"), "allow");
			strictEqual(covers(["path:/work/proj/"], "path:/work/proj/src/a.ts"), "allow");
			strictEqual(covers(["path:/work/proj"], "path:/work/proj/./src/../b.ts"), "allow");
			strictEqual(covers(["path:/work/proj"], "path:/work/proj-other/a.ts"), "deny");
			strictEqual(covers(["path:/work/proj"], "path:/work/proj/../secret.txt"), "deny");
			strictEqual(covers(["path:/work/proj"], "path:/work"), "deny");
			strictEqual(covers(["path:/work/proj/src"], "path:/work/proj/a.ts"), "deny");
			strictEqual(covers(["path:/"], "path:/etc/hosts"), "allow");
			// Other named resources still match exactly, and a path never matches a resource of another kind.
			strictEqual(covers(["origin:https://docs.example"], "origin:https://docs.example"), "allow");
			strictEqual(covers(["origin:https://docs.example"], "origin:https://docs.example/a"), "deny");
			strictEqual(covers(["path:/work/proj"], "origin:https://docs.example"), "deny");
			strictEqual(covers(["origin:/work/proj"], "path:/work/proj/a.ts"), "deny");
			// The widest folder covers paths only: read as a path, a resource of another kind would lie inside it.
			for (const other of ["origin:https://docs.example", "mcp:docs"]) strictEqual(covers(["path:/"], other), "deny", other);
			strictEqual(covers(["path:/work/a", "path:/work/proj"], "path:/work/proj/x"), "allow");
		},
	},
	{
		name: "every loaded dispatch-metadata instance adds its identity lookup to one shared set the gateway reads",
		run(m) {
			const first = m.metadata as unknown as Metadata;
			const second = m.metadataAgain as unknown as Metadata;
			ok(first.getDispatchIdentity !== second.getDispatchIdentity);
			const set = lookups();
			ok(set !== undefined, "dispatch identity lookups missing");
			deepStrictEqual([set.has(first.getDispatchIdentity), set.has(second.getDispatchIdentity)], [true, true]);
			const parameters = {};
			const identity = { owner: {}, operation: op("docs", "query"), metadata: "m" };
			first.registerDispatchIdentity(parameters, () => identity);
			// The gateway asks every instance; only the one the tool registered with answers.
			deepStrictEqual([...set].map((lookup) => lookup(parameters, {})).filter((found) => found !== undefined), [identity]);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a dispatch identity is found for its registered parameters only",
		run(m) {
			const metadata = m.metadata as unknown as Metadata;
			const parameters = {};
			const identity = { owner: {}, operation: "describe", metadata: "m" };
			metadata.registerDispatchIdentity(parameters, () => identity);
			strictEqual(metadata.getDispatchIdentity(parameters, {}), identity);
			strictEqual(metadata.getDispatchIdentity({}, {}), undefined);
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
const before = (text: string, first: string, second: string) => {
	ok(text.includes(first), `missing: ${first}`);
	ok(text.includes(second), `missing: ${second}`);
	ok(text.indexOf(first) < text.indexOf(second), `${first} must come before ${second}`);
};

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the four senpi files of the old patch",
		run({ targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
		},
	},
	{
		name: "a managed agent's _ast_grep call is handed to the gateway's code execution before the server is asked, and refused without it",
		run({ read }) {
			const call = read(CALL);
			const attempt = between(call, "const current = prepared?.entry ?? entry;", "return { kind: \"called\" as const, entry: current, result };\n\t\t\t\t\t\t} finally {");
			before(attempt, "const restricted = await callRestrictedAstGrep(current, args, signal, invocation, prepared?.isCurrent);", "callMcpToolRequest(");
			ok(attempt.includes('if (restricted !== undefined) return { kind: "called" as const, entry: current, result: restricted };'));
			const restricted = between(call, "async function callRestrictedAstGrep(", "function formatProgress(");
			ok(restricted.includes('if (current.server !== "_ast_grep" || session === undefined || restrictedExecutor(session) === undefined) return undefined;'));
			ok(restricted.includes('if (run === undefined) throw new Error("agent_code_restricted_unavailable");'));
			ok(restricted.includes('path: "mcp",'));
			// Not from this file's place: the bundle moves the code, and the engine runs from a copy in the agent folder.
			ok(restricted.includes('entry: join(getInstallPackageDir(), "../../omo-ai/plugin/runtime/ast-grep-mcp/cli.js"),'));
			before(restricted, 'if (isCurrent !== undefined && !isCurrent()) throw new Error("agent_code_registration_changed");', "checkExternalToolStart(session, call)?.action !== \"allow\" ||");
			ok(restricted.includes("checkExternalToolResource(session, call, `path:${path}`)?.action !== \"allow\""));
			ok(call.includes('const AGENT_CODE_EXECUTION = Symbol.for("zgw.agentCodeExecution");'));
		},
	},
	{
		name: "a registered agent's active tools are the set the gateway names, under upstream's ceiling and without the default-tools filter",
		run({ read }) {
			const session = read(SESSION);
			ok(session.includes('const AGENT_ACTIVE_TOOLS = Symbol.for("zgw.agentActiveTools");'));
			const helper = between(session, "function agentActiveToolNames(sessionManager: object): string[] | undefined {", "\n}\n");
			ok(helper.includes('if (typeof tools !== "function") return undefined;'));
			ok(helper.includes('return Array.isArray(names) && names.every((name) => typeof name === "string") ? names : [];'));
			ok(helper.includes("} catch {\n\t\treturn [];"));
			const method = between(session, "\tsetActiveToolsByName(requestedToolNames: string[], options?: { respectDefaultTools?: boolean }): void {", "const previousToolNames");
			before(method, "const agentTools = agentActiveToolNames(this.sessionManager);",
				"const toolNames = withinToolCeiling(agentTools ?? requestedToolNames, this._allowedToolNames, this._excludedToolNames);");
			ok(method.includes("const defaultToolNames = agentTools !== undefined || !options?.respectDefaultTools"));
		},
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines only, so every mutant still applies; the behavior guards run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function namedResourceCovers(" },
	{ file: PATCH, anchor: "+\t\t\t? named.some((have) => namedResourceCovers(have, resource))", lines: 1 },
	{ file: PATCH, anchor: "+function dispatchIdentityLookups(" },
	{ file: PATCH, anchor: "+dispatchIdentityLookups().add(getDispatchIdentity);", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "prefix-to-suffix", pattern: /\.startsWith\(/g, replace: () => ".endsWith(" },
	{ name: "separator-dropped", pattern: /`\$\{root\}\/`/g, replace: () => "root" },
	{ name: "slice-shift", pattern: /\.slice\(5\)/g, replace: () => ".slice(4)" },
	{ name: "some-to-every", pattern: /named\.some\(/g, replace: () => "named.every(" },
];
