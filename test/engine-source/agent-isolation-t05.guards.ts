import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as Control from "../../host/omo-bridge/agent-control.ts";
import { definition, type FakeExtension, withAgent } from "../fixtures/agent-control.ts";
import { type Agent, AGENT_ENTRIES, type OpenOptions, withAgentDir, withAgents } from "../fixtures/engine-source-agent-session.ts";
import { call, connect, type Fn, fn, loadConnection, type Loose, type Modules as Connected } from "../fixtures/engine-source-connection.ts";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 5: a managed agent session uses only the skills of the manifest the gateway applied (name, canonical file,
// sha256 of the bound bytes), and only with those bytes: an invocation of another skill or of changed bytes is refused, and skill
// MCP discovery reads only a bound declaration whose digest still matches. The guards run the patched skill-access.ts on real
// files, a real session that expands skills, and the engine's MCP extension over a service that records and starts nothing. In
// CONTROL_GUARDS the manifests come from the gateway's own agent-control, over the engine's event channel.
const NAME = "agent-isolation-t05";
const SKILL_ACCESS = "packages/coding-agent/src/core/skill-access.ts";
const MCP = "packages/coding-agent/src/core/extensions/builtin/mcp";
const SKILLS = `${MCP}/skills.ts`;
const REVEAL = `${MCP}/skill-reveal.ts`;
const MCP_INDEX = `${MCP}/index.ts`;
const SESSION = "packages/coding-agent/src/core/agent-session.ts";
const TARGETS = [SESSION, MCP_INDEX, REVEAL, SKILLS, SKILL_ACCESS];
const MCP_EXTENSION = "core/extensions/builtin/mcp/index.ts";
const MCP_SKILLS = "core/extensions/builtin/mcp/skills.ts";
const BINDING_EVENT = "zgw.skill_binding";

interface BoundEntry {
	readonly filePath: string;
	readonly digest: string;
	readonly sidecar: string | null;
}
interface Binding {
	readonly sessionId: string;
	readonly skills: ReadonlyMap<string, BoundEntry>;
}
interface SkillAccess {
	skillBindingOf(value: unknown): Binding | undefined;
	boundSkill(binding: Binding, skill: { readonly name: string; readonly filePath: string }): BoundEntry | undefined;
	skillTextDigest(text: string): string;
	readSkillFileChecked(path: string, provenance?: unknown, allowed?: unknown): Promise<string>;
}
export interface Modules extends Connected {
	readonly access: Loose;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const access = (await importPlaced(source, [SKILL_ACCESS]))[SKILL_ACCESS]!;
	return { ...await loadConnection(src, root, NAME, [...AGENT_ENTRIES, MCP_EXTENSION, MCP_SKILLS], options), access };
}

/** The patched exports; a missing one fails the guard (the engine without the patch has none of them). */
function accessOf(m: Modules): SkillAccess {
	for (const name of ["skillBindingOf", "boundSkill", "skillTextDigest", "SkillBindingError"])
		ok(typeof m.access[name] === "function", `engine source export missing: ${name}`);
	return m.access as unknown as SkillAccess;
}

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const DIGEST = sha("---\nname: coach\n---\nbody");
const SIDECAR = sha("{}");

/** A temp folder with one skill file and a link to it; removed after `run`, whatever it does. */
async function withSkillFiles(run: (files: { readonly file: string; readonly link: string; readonly other: string }) => Promise<void> | void) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t05-source-")));
	try {
		const file = join(dir, "SKILL.md");
		const other = join(dir, "OTHER.md");
		const link = join(dir, "linked.md");
		writeFileSync(file, "---\nname: coach\n---\nbody");
		writeFileSync(other, "other");
		symlinkSync(file, link);
		await run({ file, link, other });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

interface Skill { readonly name: string; readonly filePath: string; readonly baseDir: string; readonly text: string; readonly sidecar: string | null }
const server = (name: string): string => JSON.stringify({ mcpServers: { [name]: { command: `${name}-server` } } });
/** An installed user skill: its SKILL.md, and an mcp.json when `sidecar` is given. */
function install(dir: string, name: string, body: string, options: { readonly sidecar?: string; readonly mcp?: string } = {}): Skill {
	const baseDir = join(dir, "skills", name);
	mkdirSync(baseDir, { recursive: true });
	const filePath = join(baseDir, "SKILL.md");
	const mcp = options.mcp === undefined ? "" : `mcp:\n  ${options.mcp}: { command: ${options.mcp}-server }\n`;
	const text = `---\nname: ${name}\ndescription: fixture\n${mcp}---\n${body}\n`;
	writeFileSync(filePath, text);
	if (options.sidecar !== undefined) writeFileSync(join(baseDir, "mcp.json"), options.sidecar);
	return { name, filePath, baseDir, text, sidecar: options.sidecar ?? null };
}
const registered = (skills: readonly Skill[]): Loose[] => skills.map(({ name, filePath, baseDir }) =>
	({ name, description: "fixture", filePath, baseDir, disableModelInvocation: false, sourceInfo: { path: filePath, source: "local", scope: "user", baseDir } }));
/** The manifest the gateway's extension emits for the skills it applied. */
const manifest = (sessionId: string, skills: readonly Skill[]): Loose =>
	({ sessionId, skills: skills.map(({ name, filePath, text, sidecar }) => ({ name, filePath, digest: sha(text), sidecar: sidecar === null ? null : sha(sidecar) })) });

/** A real session with `skills` installed; `invoke` answers the error of one input, or null, and what the model read. */
async function skilled(open: (options?: OpenOptions) => Promise<Agent>, options: OpenOptions = {}) {
	const a = await open(options);
	const dir = call(a.manager, "getCwd") as string;
	const invoked: string[] = [];
	a.c.session.subscribe((event) => { if (event.type === "skill_invocation") invoked.push(...(event.skills as Loose[]).map(({ name }) => String(name))); });
	return {
		a, dir, invoked,
		register(skills: readonly Skill[]): void {
			(a.session.resourceLoader as Loose).getSkills = () => ({ skills: registered(skills), diagnostics: [] });
		},
		bind: (skills: readonly Skill[], sessionId = a.sessionId): void => a.emit(BINDING_EVENT, manifest(sessionId, skills)),
		async invoke(text: string): Promise<{ readonly refused: string | null; readonly read: string }> {
			const before = a.c.faux.getCallLog().length;
			a.c.faux.setResponses([a.c.say("ok")]);
			const refused = await (call(a.session, "prompt", text) as Promise<unknown>).then(() => null, (error: unknown) => error instanceof Error ? error.message : String(error));
			await a.idle();
			return { refused, read: a.c.faux.getCallLog().length === before ? "" : JSON.stringify(a.lastRequest().at(-1)) };
		},
	};
}

/** The engine's MCP extension on a bus of its own; the service records what the extension asks for and starts no server. */
function mcpExtension(m: Connected) {
	const attached: string[][] = [];
	const revealed: string[][] = [];
	const listeners = new Map<string, Set<(data: unknown) => void>>();
	const on = (channel: string, handler: (data: unknown) => void) => {
		const set = listeners.get(channel) ?? new Set();
		listeners.set(channel, set.add(handler));
		return () => { set.delete(handler); };
	};
	const emit = (channel: string, data: unknown) => { for (const handler of listeners.get(channel) ?? []) handler(data); };
	const noop = () => undefined;
	const tools = ["alpha", "beta", "delta", "gamma"].map((name) => ({ server: name, toolName: "t", name: `mcp_${name}_t` }));
	const service = {
		attachSkillMcpServers: async (declared: Map<string, unknown>) => { attached.push([...declared.keys()].sort()); return []; },
		activateSkillMcpTools: (targets: string[]) => { revealed.push([...targets]); },
		getTierBSearchable: () => tools, onWireStatusChanged: () => noop, onMcpRegistrationChanged: () => noop, getNativeToolSearchSetting: () => false,
		attachSession: async () => {}, getServerSnapshots: () => [], getMcpInstructions: () => "", getMcpPromptServers: () => [], getMcpResourceServers: () => [],
		setMcpInstructions: noop, setMcpElicitationUiProvider: noop, bindMcpMrtrPresentation: noop, noteMcpTurnStart: noop, refreshWireStatusSnapshot: noop,
		getConnection: noop, getCachedInstructions: noop, handleSessionShutdown: async () => {},
	};
	const handlers = new Map<string, Fn[]>();
	(fn(m.at(MCP_EXTENSION), "createMcpExtension")(service, true) as Fn)({
		events: { on, emit }, registerCommand: noop, registerEntryRenderer: noop,
		on(event: string, handler: Fn) {
			handlers.set(event, [...handlers.get(event) ?? [], handler]);
			return () => { handlers.set(event, (handlers.get(event) ?? []).filter((entry) => entry !== handler)); };
		},
	});
	// The extension keeps its reveal state per session manager object, so each session has one.
	const managers = new Map<string, object>();
	const run = async (event: string, data: Loose, sessionId: string) => {
		const sessionManager = managers.get(sessionId) ?? { getSessionId: () => sessionId };
		managers.set(sessionId, sessionManager);
		for (const handler of handlers.get(event) ?? []) await handler(data, { hasUI: false, ui: undefined, sessionManager });
	};
	return {
		attached, revealed, bus: { emit },
		bind: (skills: readonly Skill[], sessionId = "managed") => emit(BINDING_EVENT, manifest(sessionId, skills)),
		turn: (skills: readonly Skill[], sessionId = "managed") => run("before_agent_start", { systemPrompt: "BASE", systemPromptOptions: { skills: registered(skills) } }, sessionId),
		load: (skill: string, sessionId = "managed") => run("input", { text: `/skill:${skill}` }, sessionId),
		shutdown: () => run("session_shutdown", { type: "session_shutdown", reason: "quit" }, "managed"),
		subscribed: () => listeners.get(BINDING_EVENT)?.size ?? 0,
	};
}
const withMcp = (run: (mcp: ReturnType<typeof mcpExtension>, dir: string) => Promise<void>) => (m: Connected): Promise<void> => withAgentDir(async (dir) => {
	const mcp = mcpExtension(m);
	try { await run(mcp, dir); } finally { await mcp.shutdown(); }
});

/** The patch in a real session and in the engine's MCP extension. */
const RUNNING_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session with an applied manifest expands a bound skill, refuses one outside it and one whose bytes changed, and asks the model nothing then",
		run: withAgents(async (open) => {
			const s = await skilled(open);
			const coach = install(s.dir, "coach", "COACH_BODY");
			const other = install(s.dir, "other", "OTHER_BODY");
			s.register([coach, other]);
			s.bind([coach]);
			const first = await s.invoke("/skill:coach go");
			deepStrictEqual([first.refused, first.read.includes("COACH_BODY")], [null, true]);
			deepStrictEqual(await s.invoke("/skill:other go"), { refused: "skill_not_applied: other", read: "" });
			deepStrictEqual(await s.invoke("please use $skill:other"), { refused: "skill_not_applied: other", read: "" });
			writeFileSync(coach.filePath, coach.text.replace("COACH_BODY", "CHANGED_BODY"));
			deepStrictEqual(await s.invoke("/skill:coach go"), { refused: "skill_changed: coach", read: "" });
			deepStrictEqual(s.invoked, ["coach"]);
		}),
	},
	{
		name: "a skill file that changes after the input hooks saw the message and before the engine reads it is refused",
		run: withAgents(async (open) => {
			let change = () => {};
			const s = await skilled(open, { onInput: () => change() });
			const coach = install(s.dir, "coach", "COACH_BODY");
			s.register([coach]);
			s.bind([coach]);
			strictEqual((await s.invoke("/skill:coach go")).refused, null);
			change = () => writeFileSync(coach.filePath, coach.text.replace("COACH_BODY", "CHANGED_BODY"));
			deepStrictEqual(await s.invoke("/skill:coach go"), { refused: "skill_changed: coach", read: "" });
		}),
	},
	{
		name: "a later manifest replaces the applied one, an empty one allows no skill, and one of another session or without a session changes nothing",
		run: withAgents(async (open) => {
			const s = await skilled(open);
			const coach = install(s.dir, "coach", "COACH_BODY");
			s.register([coach]);
			s.bind([]);
			strictEqual((await s.invoke("/skill:coach go")).refused, "skill_not_applied: coach");
			s.bind([coach], "another-session");
			s.a.emit(BINDING_EVENT, { skills: manifest(s.a.sessionId, [coach]).skills });
			strictEqual((await s.invoke("/skill:coach go")).refused, "skill_not_applied: coach");
			s.bind([coach]);
			strictEqual((await s.invoke("/skill:coach go")).refused, null);
		}),
	},
	{
		name: "skill server discovery registers only the bound skills' declarations with their bound bytes, and only a bound skill reveals its tools",
		run: withMcp(async (mcp, dir) => {
			const a = install(dir, "a", "A", { sidecar: server("alpha") });
			const b = install(dir, "b", "B", { sidecar: server("beta") });
			const d = install(dir, "d", "D", { mcp: "delta" });
			mcp.bind([a, d]);
			await mcp.turn([a, b, d]);
			deepStrictEqual(mcp.attached, [["alpha", "delta"]]);
			await mcp.load("a");
			await mcp.load("b");
			deepStrictEqual(mcp.revealed, [["mcp_alpha_t"]]);
			writeFileSync(join(a.baseDir, "mcp.json"), server("gamma"));
			writeFileSync(d.filePath, d.text.replaceAll("delta", "gamma"));
			await mcp.turn([a, b, d]);
			deepStrictEqual(mcp.attached, [["alpha", "delta"]]);
			await mcp.turn([a, b, d], "unmanaged");
			deepStrictEqual(mcp.attached.at(-1), ["beta", "gamma"]);
		}),
	},
	{
		name: "a turn without a bound skill leaves none of the managed session's earlier skills revealable, and an unmanaged session keeps its last ones",
		run: withMcp(async (mcp, dir) => {
			const a = install(dir, "a", "A", { sidecar: server("alpha") });
			mcp.bind([a]);
			for (const session of ["managed", "unmanaged"]) {
				await mcp.turn([a], session);
				await mcp.turn([], session);
				await mcp.load("a", session);
				deepStrictEqual(mcp.revealed, session === "managed" ? [] : [["mcp_alpha_t"]], session);
			}
			await mcp.turn([a]);
			await mcp.load("a");
			strictEqual(mcp.revealed.length, 2);
		}),
	},
	{
		name: "a sidecar that vanished or appeared since the binding declares nothing, nor does a skill outside the manifest",
		run: (m) => withAgentDir(async (dir) => {
			const access = accessOf(m);
			const had = install(dir, "had", "H", { sidecar: server("alpha"), mcp: "beta" });
			const none = install(dir, "none", "N", { mcp: "delta" });
			const outside = install(dir, "outside", "O", { sidecar: server("gamma") });
			const binding = access.skillBindingOf(manifest("managed", [had, none]));
			const declared = () => {
				const { servers, warnings } = fn(m.at(MCP_SKILLS), "parseSkillMcpDeclarations")(registered([had, none, outside]), binding) as { readonly servers: Map<string, unknown>; readonly warnings: readonly string[] };
				return [[...servers.keys()], warnings.length];
			};
			deepStrictEqual(declared(), [["alpha", "delta"], 0]);
			rmSync(join(had.baseDir, "mcp.json"));
			writeFileSync(join(none.baseDir, "mcp.json"), server("gamma"));
			deepStrictEqual(declared(), [[], 2]);
		}),
	},
	{
		name: "the MCP extension listens for manifests while its session lives and stops at its shutdown",
		run: withMcp(async (mcp) => {
			strictEqual(mcp.subscribed(), 1);
			await mcp.shutdown();
			strictEqual(mcp.subscribed(), 0);
		}),
	},
];

/** Lists `skills` as the engine's command registry does for agent-control, then starts its session again, which applies the definition. */
async function apply(api: FakeExtension, skills: readonly Skill[]): Promise<void> {
	(api as unknown as { commands: unknown[] }).commands = skills.map(({ name, filePath, baseDir }) =>
		({ name: `skill:${name}`, source: "skill", sourceInfo: { path: filePath, source: "local", scope: "user", baseDir } }));
	await api.emit("session_shutdown");
	await api.emit("session_start");
}
const SESSION_A = "session-a";

/** A real session with an extension whose input handler rewrites each message, as the engine's own @mcp: expansion does. */
async function rewriting(m: Modules, rewrite: (text: string) => string, skills: readonly Skill[]) {
	const EXTENSION = "guard:rewrite";
	let bus: { emit(channel: string, data: unknown): void } | undefined;
	const extension = (pi: { readonly events: NonNullable<typeof bus>; on(event: string, handler: (event: { text: string }) => unknown): void }) => {
		bus = pi.events;
		pi.on("input", ({ text }) => ({ action: "transform", text: rewrite(text) }));
	};
	const c = await connect({ ...m, at: (path) => path === EXTENSION ? { default: extension } : m.at(path) }, { extensions: [EXTENSION] });
	const session = c.session as unknown as Loose;
	(session.resourceLoader as Loose).getSkills = () => ({ skills: registered(skills), diagnostics: [] });
	const invoked: string[] = [];
	c.session.subscribe((event) => { if (event.type === "skill_invocation") invoked.push(...(event.skills as Loose[]).map(({ name }) => String(name))); });
	return {
		bus: bus!, invoked, id: c.session.sessionId, close: () => c.close(),
		async prompt(text: string): Promise<Error | null> {
			c.faux.setResponses([c.say("ok")]);
			const refused = await (call(session, "prompt", text) as Promise<unknown>).then(() => null, (error: unknown) => error as Error);
			await c.session.waitForIdle();
			return refused;
		},
	};
}

/** The gateway's agent-control in front of the engine: it checks an input and sends the manifests, and the engine enforces them. */
const CONTROL_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the manifest the gateway's agent-control applies decides which skill servers register and reveal; the next definition without skills leaves none",
		run: withMcp((mcp) => withAgent(Control, async (f) => {
			f.api.bus = mcp.bus;
			const a = install(f.home, "a", "A", { sidecar: server("alpha") });
			const b = install(f.home, "b", "B", { sidecar: server("beta") });
			const d = install(f.home, "d", "D", { mcp: "delta" });
			await apply(f.api, [a, b, d]);
			await mcp.turn([a, b, d], SESSION_A);
			deepStrictEqual(mcp.attached, [["alpha", "delta"]]);
			await mcp.load("a", SESSION_A);
			await mcp.load("b", SESSION_A);
			deepStrictEqual(mcp.revealed, [["mcp_alpha_t"]]);
			writeFileSync(join(a.baseDir, "mcp.json"), server("gamma"));
			writeFileSync(d.filePath, d.text.replaceAll("delta", "gamma"));
			await mcp.turn([a, b, d], SESSION_A);
			deepStrictEqual(mcp.attached, [["alpha", "delta"]]);
			await mcp.turn([a, b, d], "unmanaged");
			deepStrictEqual(mcp.attached.at(-1), ["beta", "gamma"]);
			await mcp.turn([], "unmanaged");
			await mcp.load("b", "unmanaged");
			f.settings.definition = definition("skills: []");
			await apply(f.api, [a, b, d]);
			await mcp.turn([a, b, d], SESSION_A);
			await mcp.load("d", SESSION_A);
			deepStrictEqual([mcp.attached.length, mcp.revealed], [2, [["mcp_alpha_t"], ["mcp_beta_t"]]]);
		}, { extra: "skills: [a, d]" })),
	},
	{
		name: "a skill file that changes after the gateway's agent-control passed the invocation is refused by the engine and expands nothing",
		run: withAgents((open) => withAgent(Control, async (f) => {
			let change = () => {};
			const s = await skilled(open, { onInput: () => change() });
			const a = install(f.home, "a", "A_BODY_V1");
			s.register([a]);
			const api = await f.start(s.a.sessionId);
			api.bus = { emit: s.a.emit };
			await apply(api, [a]);
			const passed = async () => deepStrictEqual(await api.emit("input", { text: "/skill:a go" }), { action: "continue" });
			await passed();
			strictEqual((await s.invoke("/skill:a go")).refused, null);
			await passed();
			change = () => writeFileSync(a.filePath, a.text.replace("A_BODY_V1", "A_BODY_V2"));
			deepStrictEqual(await s.invoke("/skill:a go"), { refused: "skill_changed: a", read: "" });
			deepStrictEqual(s.invoked, ["a"]);
		}, { extra: "skills: [a]" })),
	},
	{
		name: "an invocation that a later input transform adds behind the gateway's check is refused outside the applied manifest; without a manifest it expands",
		run: (m) => withAgentDir(() => withAgent(Control, async (f) => {
			accessOf(m);
			const a = install(f.home, "a", "A_BODY"), b = install(f.home, "b", "B_BODY");
			const s = await rewriting(m, (text) => `${text} $skill:b`, [a, b]);
			try {
				strictEqual(await s.prompt("summarize the resource"), null);
				deepStrictEqual(s.invoked, ["b"]);
				const api = await f.start(s.id);
				api.bus = s.bus;
				await apply(api, [a, b]);
				deepStrictEqual(await api.emit("input", { text: "summarize the resource" }), { action: "continue" });
				const refused = await s.prompt("summarize the resource");
				deepStrictEqual([refused?.name, refused?.message, s.invoked], ["SkillBindingError", "skill_not_applied: b", ["b"]]);
			} finally { await s.close(); }
		}, { extra: "skills: [a]" })),
	},
];

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	...RUNNING_GUARDS,
	...CONTROL_GUARDS,
	{
		name: "a binding names its session; a well-formed skill list binds each name to its file and digests, a malformed one binds nothing",
		run(m) {
			const a = accessOf(m);
			strictEqual(m.access.SKILL_BINDING_EVENT, "zgw.skill_binding");
			for (const value of [undefined, null, "s1", { skills: [] }, { sessionId: "", skills: [] }, { sessionId: 7, skills: [] }])
				strictEqual(a.skillBindingOf(value), undefined, JSON.stringify(value));
			const coach = { name: "coach", filePath: "/skills/coach/SKILL.md", digest: DIGEST, sidecar: null };
			const helper = { name: "helper", filePath: "/skills/helper/SKILL.md", digest: DIGEST, sidecar: SIDECAR };
			const bound = a.skillBindingOf({ sessionId: "s1", skills: [coach, helper] });
			strictEqual(bound?.sessionId, "s1");
			deepStrictEqual([...(bound?.skills ?? new Map()).entries()], [
				["coach", { filePath: coach.filePath, digest: DIGEST, sidecar: null }],
				["helper", { filePath: helper.filePath, digest: DIGEST, sidecar: SIDECAR }],
			]);
			deepStrictEqual(a.skillBindingOf({ sessionId: "s1", skills: [] })?.skills.size, 0);
			for (const skills of [undefined, "coach", { coach }, [coach, null], [coach, { ...helper, name: 7 }], [{ ...coach, filePath: undefined }],
				[{ ...coach, digest: DIGEST.toUpperCase() }], [{ ...coach, digest: `${DIGEST}0` }], [{ ...coach, digest: DIGEST.slice(1) }],
				[{ ...coach, sidecar: "x" }], [{ ...coach, sidecar: undefined }]])
				strictEqual(a.skillBindingOf({ sessionId: "s1", skills })?.skills.size, 0, JSON.stringify(skills));
		},
	},
	{
		name: "a registered skill is bound only by its own name and the same canonical file",
		async run(m) {
			const a = accessOf(m);
			await withSkillFiles(({ file, link, other }) => {
				const binding = a.skillBindingOf({ sessionId: "s1", skills: [{ name: "coach", filePath: file, digest: DIGEST, sidecar: null }] });
				ok(binding !== undefined);
				deepStrictEqual(a.boundSkill(binding, { name: "coach", filePath: file }), { filePath: file, digest: DIGEST, sidecar: null });
				deepStrictEqual(a.boundSkill(binding, { name: "coach", filePath: link }), { filePath: file, digest: DIGEST, sidecar: null });
				strictEqual(a.boundSkill(binding, { name: "coach", filePath: other }), undefined);
				strictEqual(a.boundSkill(binding, { name: "helper", filePath: file }), undefined);
				strictEqual(a.boundSkill(binding, { name: "coach", filePath: join(file, "..", "missing.md") }), undefined);
			});
		},
	},
	{
		name: "the bound digest is sha256 hex of the UTF-8 text, and a refused invocation says which skill and why",
		run(m) {
			const a = accessOf(m);
			for (const text of ["", "body", "---\nname: coach\n---\nbody", "\uCF54\uCE58 \u{1F600}"]) strictEqual(a.skillTextDigest(text), sha(text), text);
			const SkillBindingError = m.access.SkillBindingError as new (skill: string, reason: string) => Error & { skillName: string; reason: string };
			const refused = new SkillBindingError("coach", "changed");
			ok(refused instanceof Error);
			deepStrictEqual([refused.name, refused.message, refused.skillName, refused.reason], ["SkillBindingError", "skill_changed: coach", "coach", "changed"]);
			strictEqual(new SkillBindingError("helper", "not_applied").message, "skill_not_applied: helper");
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session without a manifest expands any installed skill with the bytes on disk, and its skill servers are all discovered",
		async run(m) {
			await withAgents(async (open) => {
				const s = await skilled(open);
				const coach = install(s.dir, "coach", "COACH_BODY");
				s.register([coach]);
				writeFileSync(coach.filePath, coach.text.replace("COACH_BODY", "CHANGED_BODY"));
				const { refused, read } = await s.invoke("/skill:coach go");
				deepStrictEqual([refused, read.includes("CHANGED_BODY"), s.invoked], [null, true, ["coach"]]);
			})(m);
			await withMcp(async (mcp, dir) => {
				await mcp.turn([install(dir, "a", "A", { sidecar: server("alpha") }), install(dir, "d", "D", { mcp: "delta" })]);
				deepStrictEqual(mcp.attached, [["alpha", "delta"]]);
			})(m);
		},
	},
	{
		name: "a user skill file is still read as it is on disk",
		async run(m) {
			const read = m.access.readSkillFileChecked as SkillAccess["readSkillFileChecked"];
			await withSkillFiles(async ({ file }) => strictEqual(await read(file, undefined, undefined), "---\nname: coach\n---\nbody"));
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the five files of the old patch",
		run: ({ targets }) => deepStrictEqual([...targets].sort(), [...TARGETS].sort()),
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines only, so every mutant still applies; the guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+const SKILL_DIGEST = ", lines: 1 },
	{ file: PATCH, anchor: "+const skillDigest = ", lines: 8 },
	{ file: PATCH, anchor: "+export function skillBindingOf(", lines: 11 },
	{ file: PATCH, anchor: "+export function boundSkill(", lines: 12 },
	{ file: PATCH, anchor: "+\t\t\tconst bound = binding === undefined ? undefined : boundSkill(binding, skill);", lines: 2 },
	{ file: PATCH, anchor: "+\t\t\t\tif (bound !== undefined && skillTextDigest(content) !== bound.digest)", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\tif (err instanceof SkillBindingError) throw err;", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tif (binding !== undefined) this._skillBindings.set(", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tif (binding !== undefined) skillBindings.set(", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\tconst binding = sessionId === undefined ? undefined : skillBindings.get(sessionId);", lines: 5 },
	{ file: PATCH, anchor: "+\t\t\tbinding === undefined ? readSkillServers(skill)", lines: 1 },
	{ file: PATCH, anchor: "+\tif (sidecar !== (entry.sidecar !== null)) return changed;", lines: 1 },
	{ file: PATCH, anchor: "+\tif (skillTextDigest(text) !== (sidecar ? entry.sidecar : entry.digest)) return changed;", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "digest-anchor-drop", pattern: /\/\^\[0-9a-f\]\{64\}\$\//g, replace: () => "/[0-9a-f]{64}/" },
	{ name: "digest-case-fold", pattern: /\/\^\[0-9a-f\]\{64\}\$\//g, replace: () => "/^[0-9a-f]{64}$/i" },
];
