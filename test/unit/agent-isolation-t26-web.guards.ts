import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for agent isolation todo 26 (web side, web/agents.js): the editor shows what the gateway answered.
// A saved grant is "applied" only on the API's applied ACK state; every page of the list is read with its cursor at one policy
// revision; revoke-all needs only open access, not a grant; the can/cannot box takes the tool lines from the permission list,
// not from the definition text. The modules are parameters so the mutation run can execute them against a mutated copy.

export interface WebModules {
	readonly agents: typeof import("../../web/agents.js");
	readonly i18n: { setLanguage(lang: string): void; t(key: string, params?: Record<string, unknown>): string };
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/agents.js", anchor: "export function grantState(" },
	{ file: "web/agents.js", anchor: "export function applicationLine(" },
	{ file: "web/agents.js", anchor: "export function collectToolPage(" },
	{ file: "web/agents.js", anchor: "export function revokeAllAvailable(" },
	{ file: "web/agents.js", anchor: "export function toolAccess(" },
	{ file: "web/agents.js", anchor: "const toolItem = (key, tools) => {", lines: 8 },
	{ file: "web/agents.js", anchor: "export function toolGrantMark(" },
	{ file: "web/agents.js", anchor: "export function skillsRuntime(" },
	{ file: "web/agents.js", anchor: "export function newAgentToolAccess(" },
	{ file: "web/agents.js", anchor: "const skillItems = () => {", lines: 15 },
	{ file: "web/agents.js", anchor: "export function agentWarningText(" },
];

const AGENT = "agent-t26";
const policy = (patch: Record<string, unknown> = {}) => ({ agentId: AGENT, lifecycleEpoch: 1, accessState: "open", authorityEpoch: 1, policyRevision: 4, appliedRevision: null, ...patch });
const key = (name: string) => ({ sourceKind: "builtin", ownerId: "engine", originalName: name, registrationDigest: "legacy:unbound" });
const grant = (id: string, name = "read", state = "active") => ({ id, agentId: AGENT, toolKey: key(name), operations: ["read"], scope: null, state, revision: 1, originDecisionId: "d" });
const application = (state: string, appliedRevision: number | null = state === "applied" ? 4 : null) => ({ policyRevision: 4, state, appliedRevision, sessions: [] });
const page = (patch: Record<string, unknown> = {}) => ({ agentId: AGENT, items: [grant("g1")], pending: [], policy: policy(), nextCursor: null, mode: "managed", baseline: [],
	application: application("applied"), ...patch });

export const GUARDS: readonly Guard<WebModules>[] = [
	{ name: "a saved grant is allowed only on the applied ACK; pending, no session and unknown each show their own state", run: ({ agents: m }) => {
		const states = ["applied", "pending", "no_session", "unknown"].map((state) => m.grantState(grant("g1"), policy(), application(state)));
		deepStrictEqual(states, ["allowed", "applying", "saved", "unknown"]);
		deepStrictEqual([m.grantState(grant("g1", "read", "revoked"), policy(), application("applied")), m.grantState(grant("g1"), policy({ accessState: "blocked" }), application("applied")),
			m.grantState(grant("g1", "read", "suspended"), policy(), application("applied"))], ["revoked", "blocked", "suspended"]);
		// An older answer without `application`: only a numeric appliedRevision decides; none is unknown, never applied.
		deepStrictEqual([m.grantState(grant("g1"), policy({ appliedRevision: 3 }), null), m.grantState(grant("g1"), policy({ appliedRevision: 4 }), null),
			m.grantState(grant("g1"), policy(), null), m.grantState(grant("g1"), policy(), { state: "other" })], ["applying", "allowed", "unknown", "unknown"]);
		const rows = m.toolGrantRows(page({ application: application("pending") }));
		deepStrictEqual(rows.map((row) => row.state), ["applying"]);
	} },
	{ name: "the application line names the ACK state with its revisions; a page without one says it cannot be checked", run: ({ agents: m, i18n }) => {
		strictEqual(m.applicationLine(page()), i18n.t("agents.tool.applied.applied", { revision: 4, applied: 4 }));
		strictEqual(m.applicationLine(page({ application: application("pending") })), i18n.t("agents.tool.applied.pending", { revision: 4, applied: "" }));
		strictEqual(m.applicationLine(page({ application: application("no_session") })), i18n.t("agents.tool.applied.no_session", { revision: 4, applied: "" }));
		strictEqual(m.applicationLine(page({ application: undefined })), i18n.t("agents.tool.applied.unknown", { revision: 4, applied: "" }));
		strictEqual(m.applicationLine(null), "");
		deepStrictEqual([m.applicationLine(page({ policy: policy({ policyRevision: "4" }) })), m.applicationLine(page({ policy: null }))], ["", ""]);
		ok(new Set(["applied", "pending", "no_session", "unknown"].map((state) => m.applicationLine(page({ application: application(state) })))).size === 4);
	} },
	{ name: "every page is collected at one policy revision; a moved revision is stale and another agent's page is foreign", run: ({ agents: m }) => {
		const one = page({ items: [grant("g1")], nextCursor: "c1" });
		const first = m.collectToolPage(null, one, AGENT);
		deepStrictEqual([first.kind, first.cursor, first.page?.items.map((item) => item.id)], ["more", "c1", ["g1"]]);
		const second = m.collectToolPage(first.page, page({ items: [grant("g2")], nextCursor: null, pending: [{ id: "r1" }] }), AGENT);
		deepStrictEqual([second.kind, second.page?.items.map((item) => item.id), second.page?.nextCursor, second.page?.pending.length], ["done", ["g1", "g2"], null, 1]);
		strictEqual(m.collectToolPage(first.page, page({ items: [grant("g3")], policy: policy({ policyRevision: 5 }) }), AGENT).kind, "stale");
		strictEqual(m.collectToolPage(first.page, page({ policy: policy({ authorityEpoch: 2 }) }), AGENT).kind, "stale");
		strictEqual(m.collectToolPage(null, page({ policy: policy({ agentId: "agent-other" }) }), AGENT).kind, "foreign");
		strictEqual(m.collectToolPage(null, { items: "x" }, AGENT).kind, "invalid");
		strictEqual(m.collectToolPage(null, page({ items: "x" }), AGENT).kind, "invalid");
		strictEqual(m.collectToolPage(null, page({ policy: null }), AGENT).kind, "invalid");
		strictEqual(m.collectToolPage(null, page({ nextCursor: "" }), AGENT).kind, "done");
		deepStrictEqual([m.collectToolPage(null, page({ nextCursor: 5 }), AGENT).kind, m.collectToolPage(null, page({ nextCursor: undefined }), AGENT).kind], ["done", "done"]);
	} },
	{ name: "revoke-all needs open access only: an empty list and a pending-only list can block; blocked or unknown cannot", run: ({ agents: m }) => {
		deepStrictEqual([m.revokeAllAvailable(page({ items: [] })), m.revokeAllAvailable(page({ items: [], pending: [{ id: "r1" }] })), m.revokeAllAvailable(page())], [true, true, true]);
		deepStrictEqual([m.revokeAllAvailable(page({ items: [], policy: policy({ accessState: "blocked" }) })), m.revokeAllAvailable(page({ policy: null })), m.revokeAllAvailable(null)],
			[false, false, false]);
	} },
	{ name: "the tool access of a page: active grants hold a tool, suspended or revoked ones do not; the legacy baseline is kept apart", run: ({ agents: m }) => {
		deepStrictEqual(m.toolAccess(page({ items: [grant("g1"), grant("g2", "webfetch", "suspended"), grant("g3", "edit", "revoked"), grant("g4", "zgw_agent_history_search")] })),
			{ mode: "managed", blocked: false, granted: ["read", "zgw_agent_history_search"], waiting: [], baseline: [] });
		deepStrictEqual(m.toolAccess(page({ items: [], mode: "legacy", baseline: ["read", "write"] })), { mode: "legacy", blocked: false, granted: [], waiting: [], baseline: ["read", "write"] });
		deepStrictEqual(m.toolAccess(page({ policy: policy({ accessState: "blocked" }), baseline: ["read"] })), { mode: "managed", blocked: true, granted: [], waiting: ["read"], baseline: [] });
		deepStrictEqual([m.toolAccess(null), m.toolAccess(page({ policy: null })), m.toolAccess(page({ items: null }))], [null, null, null]);
	} },
	{ name: "the can/cannot box takes the tool lines from the permission list; the definition's web switch grants nothing", run: ({ agents: m, i18n }) => {
		const keys = (merged: Record<string, unknown>, access: unknown) => { const result = m.capabilities(merged, access); return [result.can.map((item) => item.key), result.cannot.map((item) => item.key)]; };
		const none = { mode: "managed", blocked: false, granted: [] as string[], waiting: [] as string[], baseline: [] as string[] };
		const legacy = { mode: "legacy", blocked: false, granted: [] as string[], waiting: [] as string[], baseline: ["read", "write", "edit", "zgw_agent_history_search", "web_search", "webfetch"] };
		deepStrictEqual(keys({ tools: { web: true } }, none), [["ask"], ["shell", "source", "outside", "works", "others", "read", "write", "history", "web", "skills"]]);
		deepStrictEqual(keys({}, { ...none, granted: ["read", "edit", "webfetch"] }), [["read", "write", "ask", "web"], ["shell", "source", "outside", "works", "others", "history", "skills"]]);
		deepStrictEqual(keys({}, { ...none, granted: ["zgw_agent_history_search", "web_search"] })[0], ["history", "ask", "web"]);
		deepStrictEqual(keys({}, { ...none, blocked: true, granted: ["read"] })[0], ["ask"]);
		deepStrictEqual(keys({ tools: { web: true } }, null), [["ask"], ["shell", "source", "outside", "works", "others", "skills"]]);
		// A legacy session exposes its web tools only with the web switch on (host/omo-bridge/agent-control.ts); a grant exposes them too.
		deepStrictEqual(keys({ tools: { web: false } }, legacy), [["read", "write", "history", "ask"], ["shell", "source", "outside", "works", "others", "web", "skills"]]);
		deepStrictEqual(keys({ tools: { web: true } }, { ...legacy, blocked: true })[0], ["read", "write", "history", "ask", "web"]);
		deepStrictEqual(keys({ tools: { web: false } }, { ...legacy, granted: ["webfetch"] })[0], ["read", "write", "history", "ask", "web"]);
		const tip = (access: unknown, key: string, merged: Record<string, unknown> = {}) => {
			const result = m.capabilities(merged, access);
			return [...result.can, ...result.cannot].find((item) => item.key === key)!.tip;
		};
		deepStrictEqual([tip({ ...none, blocked: true, granted: ["read"] }, "read"), tip(none, "read"), tip({ ...none, granted: ["read"] }, "read"), tip(legacy, "read"),
			tip(legacy, "web", { tools: { web: false } }), tip(none, "web", { tools: { web: false } }), tip({ ...legacy, baseline: [] }, "read")],
			[i18n.t("agents.cap.tool.blocked.tip"), i18n.t("agents.cap.tool.missing.tip"),
			`${i18n.t("agents.cap.read.tip")} ${i18n.t("agents.cap.tool.granted.tip")}`, `${i18n.t("agents.cap.read.tip")} ${i18n.t("agents.cap.tool.legacy.tip")}`,
			i18n.t("agents.cap.web.off.tip"), i18n.t("agents.cap.tool.missing.tip"), i18n.t("agents.cap.tool.missing.tip")]);
	} },
	{ name: "a grant counts as usable only when the sessions applied it: applying, saved-only and refused grants wait (attempt 2, N3)", run: ({ agents: m, i18n }) => {
		const items = [grant("g1"), grant("g2", "webfetch")];
		deepStrictEqual(["applied", "pending", "no_session", "unknown"].map((state) => { const a = m.toolAccess(page({ items, application: application(state) }))!; return [a.granted, a.waiting]; }),
			[[["read", "webfetch"], []], [[], ["read", "webfetch"]], [[], ["read", "webfetch"]], [[], ["read", "webfetch"]]]);
		const odd = { ...grant("g5", "read"), toolKey: { ...key("read"), originalName: 5 } };
		deepStrictEqual(m.toolAccess(page({ items: [odd, grant("g6", "edit")] }))!.granted, ["edit"]);
		const older = m.toolAccess(page({ items, application: undefined, policy: policy({ appliedRevision: 3 }) }))!;
		deepStrictEqual([older.granted, older.waiting], [[], ["read", "webfetch"]]);
		const waiting = { mode: "managed", blocked: false, granted: [] as string[], waiting: ["read", "web_search"], baseline: [] as string[] };
		const result = m.capabilities({}, waiting);
		deepStrictEqual([result.can.map((item) => item.key), result.cannot.filter((item) => ["read", "web"].includes(item.key)).map((item) => item.tip)],
			[["ask"], [i18n.t("agents.cap.tool.waiting.tip"), i18n.t("agents.cap.tool.waiting.tip")]]);
		strictEqual(m.capabilities({}, { ...waiting, blocked: true }).cannot.find((item) => item.key === "read")!.tip, i18n.t("agents.cap.tool.blocked.tip"));
	} },
	{ name: "the search mark of a granted tool is the state of its grant row, never a fixed allowed (attempt 2, N2)", run: ({ agents: m }) => {
		const items = [grant("g1"), grant("g9", "read", "revoked"), grant("g2", "webfetch", "suspended")];
		deepStrictEqual(["applied", "pending", "no_session", "unknown"].map((state) => m.toolGrantMark(page({ items, application: application(state) }), "read")?.state),
			["allowed", "applying", "saved", "unknown"]);
		deepStrictEqual(m.toolGrantMark(page({ items, application: application("pending") }), "read")!.label, m.grantStateLabel("applying"));
		deepStrictEqual([m.toolGrantMark(page({ items }), "webfetch")?.state, m.toolGrantMark(page({ items }), "edit"), m.toolGrantMark(null, "read"),
			m.toolGrantMark(page({ items: [grant("g9", "read", "revoked")] }), "read")], ["suspended", null, null, null]);
		deepStrictEqual(m.toolGrantMark(page({ items, policy: policy({ accessState: "blocked" }) }), "read")?.state, "blocked");
	} },
	{ name: "a fresh policy (revision 0) says nothing is saved yet instead of a saved revision (attempt 2, V2)", run: ({ agents: m, i18n }) => {
		const fresh = page({ items: [], policy: policy({ policyRevision: 0 }), application: { policyRevision: 0, state: "no_session", appliedRevision: null, sessions: [] } });
		strictEqual(m.applicationLine(fresh), i18n.t("agents.tool.applied.none"));
		strictEqual(m.applicationLine(page({ items: [], policy: policy({ policyRevision: 1 }), application: application("no_session") })), i18n.t("agents.tool.applied.no_session", { revision: 1, applied: "" }));
	} },
	{ name: "the skills line shows saved vs applied skills from GET /api/agents/:id/runtime and never claims an unapplied skill is in the / menu (attempt 2, N1)", run: ({ agents: m, i18n }) => {
		// skills.menu is the hub's own / menu list (src/hub.ts menuSkillNames); the editor shows it as is.
		const open = (state: string, items: { name: string; state: string }[] = [], menu: unknown = state === "applied" ? items.map((item) => item.name) : []) =>
			({ convId: "c", definitionSha: "d", recordedSha: "d", session: "open", skills: { state, appliedSha: "d", manifest: null, items, menu } });
		deepStrictEqual(m.skillsRuntime(open("applied", [{ name: "alpha", state: "ready" }, { name: "beta", state: "missing_resource" }])), { session: "open", state: "applied", applied: ["alpha", "beta"], missingSdk: [] });
		// The list is the hub's menu list, not a rule of its own over the items; an applied answer without that list cannot be read.
		deepStrictEqual([m.skillsRuntime(open("applied", [{ name: "alpha", state: "ready" }], ["beta"])), m.skillsRuntime(open("applied", [{ name: "alpha", state: "ready" }], null)),
			m.skillsRuntime(open("applied", [{ name: "alpha", state: "ready" }], ["alpha", 5]))],
			[{ session: "open", state: "applied", applied: ["beta"], missingSdk: [] }, { session: "unknown", state: "unknown", applied: [] }, { session: "unknown", state: "unknown", applied: [] }]);
		deepStrictEqual([m.skillsRuntime({ session: "none", skills: null }), m.skillsRuntime(open("not_ready")), m.skillsRuntime(open("unknown")), m.skillsRuntime(null), m.skillsRuntime({ session: "open", skills: { state: "applied", items: "x" } })],
			[{ session: "none", state: "none", applied: [] }, { session: "open", state: "not_ready", applied: [] }, { session: "open", state: "unknown", applied: [] },
				{ session: "unknown", state: "unknown", applied: [] }, { session: "unknown", state: "unknown", applied: [] }]);
		deepStrictEqual([m.skillsRuntime({ session: "open", skills: null }), m.skillsRuntime({ session: "open", skills: { state: "other", items: [] } })],
			[{ session: "unknown", state: "unknown", applied: [] }, { session: "unknown", state: "unknown", applied: [] }]);
		const lines = (runtime: unknown, saved = ["alpha", "beta"]) => {
			const result = m.capabilities({ skills: saved }, null, runtime);
			return [result.can.filter((item) => item.key.startsWith("skills")).map((item) => [item.key, item.text, item.tip]),
				result.cannot.filter((item) => item.key.startsWith("skills")).map((item) => [item.key, item.text, item.tip])];
		};
		const applied = (names: string[]) => m.skillsRuntime(open("applied", names.map((name) => ({ name, state: "ready" }))));
		deepStrictEqual(lines(applied(["alpha"])), [[["skills", i18n.t("agents.cap.skills.menu", { count: 1, names: "alpha" }), i18n.t("agents.cap.skills.menu.tip")]],
			[["skills.waiting", i18n.t("agents.cap.skills.waiting", { count: 1, names: "beta" }), i18n.t("agents.cap.skills.waiting.tip")]]]);
		deepStrictEqual(lines(applied(["alpha", "beta"])), [[["skills", i18n.t("agents.cap.skills.menu", { count: 2, names: "alpha, beta" }), i18n.t("agents.cap.skills.menu.tip")]], []]);
		// The session applied one more skill than is saved: the menu line names what the session uses, and nothing waits.
		deepStrictEqual(lines(applied(["alpha", "beta", "gamma"])), [[["skills", i18n.t("agents.cap.skills.menu", { count: 3, names: "alpha, beta, gamma" }), i18n.t("agents.cap.skills.menu.tip")]], []]);
		deepStrictEqual(lines(applied([])), [[], [["skills.waiting", i18n.t("agents.cap.skills.waiting", { count: 2, names: "alpha, beta" }), i18n.t("agents.cap.skills.waiting.tip")]]]);
		deepStrictEqual(lines(m.skillsRuntime({ session: "none", skills: null })), [[["skills", i18n.t("agents.cap.skills.next", { count: 2, names: "alpha, beta" }), i18n.t("agents.cap.skills.next.tip")]], []]);
		for (const [state, key] of [["not_ready", "agents.cap.skills.notready"], ["unknown", "agents.cap.skills.unknown"]] as const) {
			deepStrictEqual(lines(m.skillsRuntime(open(state))), [[], [["skills", i18n.t(key, { count: 2, names: "alpha, beta" }), i18n.t(`${key}.tip`)]]]);
		}
		deepStrictEqual(lines(undefined), [[["skills", i18n.t("agents.cap.skills.saved", { count: 2, names: "alpha, beta" }), i18n.t("agents.cap.skills.saved.tip")]], []]);
		deepStrictEqual(lines(applied(["alpha"]), []), [[], [["skills", i18n.t("agents.cap.skills.none"), i18n.t("agents.cap.skills.tip")]]]);
		// The menu line never names a saved skill the session did not apply.
		ok(!lines(applied(["alpha"]))[0]!.flat().join(" ").includes("beta"));
	} },
	{ name: "F4-B3 a skill the session reports missing_sdk is said to be unable to run for an agent, never left waiting for a next session; its warning notice reads in plain words", run: ({ agents: m, i18n }) => {
		const open = (items: { name: string; state: string }[], menu: string[]) => m.skillsRuntime({ convId: "c", definitionSha: "d", recordedSha: "d", session: "open",
			skills: { state: "applied", appliedSha: "d", manifest: null, items, menu } });
		const runtime = open([{ name: "ulw-loop", state: "missing_sdk" }, { name: "alpha", state: "ready" }, { name: "beta", state: "changed" }, "x" as never], ["alpha"]);
		deepStrictEqual(runtime, { session: "open", state: "applied", applied: ["alpha"], missingSdk: ["ulw-loop"] });
		const result = m.capabilities({ skills: ["ulw-loop", "alpha", "beta"] }, null, runtime);
		const of = (items: { key: string; text: string; tip: string }[]) => items.filter((item) => item.key.startsWith("skills")).map((item) => [item.key, item.text, item.tip]);
		deepStrictEqual(of(result.can), [["skills", i18n.t("agents.cap.skills.menu", { count: 1, names: "alpha" }), i18n.t("agents.cap.skills.menu.tip")]]);
		deepStrictEqual(of(result.cannot), [["skills.sdk", i18n.t("agents.cap.skills.sdk", { count: 1, names: "ulw-loop" }), i18n.t("agents.cap.skills.sdk.tip")],
			["skills.waiting", i18n.t("agents.cap.skills.waiting", { count: 1, names: "beta" }), i18n.t("agents.cap.skills.waiting.tip")]]);
		// A saved list without such a skill shows no sdk line; a missing_sdk skill that is not saved is not named.
		deepStrictEqual(of(m.capabilities({ skills: ["alpha"] }, null, runtime).cannot), []);
		// Only a missing_sdk skill saved: no menu line, only the can't-run line.
		const only = open([{ name: "ulw-loop", state: "missing_sdk" }], []);
		const alone = m.capabilities({ skills: ["ulw-loop"] }, null, only);
		deepStrictEqual([of(alone.can), of(alone.cannot).map(([key]) => key)], [[], ["skills.sdk"]]);
		// An applied answer without the hub's menu list still cannot be read.
		deepStrictEqual(m.skillsRuntime({ session: "open", skills: { state: "applied", items: [{ name: "ulw-loop", state: "missing_sdk" }] } }),
			{ session: "unknown", state: "unknown", applied: [] });
		for (const lang of ["en", "ko"]) {
			i18n.setLanguage(lang);
			strictEqual(m.agentWarningText({ kind: "agent-warning", level: "warning", code: "skill_missing_sdk:ulw-loop", message: "M" }),
				i18n.t("agents.warning.skillMissingSdk", { name: "ulw-loop" }));
			ok(m.agentWarningText({ kind: "agent-warning", code: "skill_missing_sdk:ulw-loop", message: "M" })!.includes("ulw-loop"));
		}
		i18n.setLanguage("en");
		ok(i18n.t("agents.warning.skillMissingSdk", { name: "ulw-loop" }).startsWith("The ulw-loop skill can't run"));
		// Any other notice keeps its own message.
		deepStrictEqual([m.agentWarningText({ kind: "agent-warning", code: "skill_changed:ulw-loop", message: "M" }), m.agentWarningText({ code: "skill_missing_sdk:x", message: "M" }),
			m.agentWarningText({ kind: "agent-warning", code: 5 }), m.agentWarningText(null), m.agentWarningText({ kind: "agent-warning", code: "skill_missing_sdk:" })], [null, null, null, null, null]);
	} },
	{ name: "the visible skills line itself says whether the skills are saved, waiting for a session, loading, unconfirmed or in the / menu; the tooltip is not needed (F3-N8)", run: ({ agents: m, i18n }) => {
		// A touch screen shows no tooltip, so each runtime state needs its own words on the line (final review F3-N8, todo 26).
		const open = (state: string, names: string[] = []) => m.skillsRuntime({ convId: "c", definitionSha: "d", recordedSha: "d", session: "open",
			skills: { state, appliedSha: "d", manifest: null, items: names.map((name) => ({ name, state: "ready" })), menu: names } });
		const runtimes = { saved: undefined, next: m.skillsRuntime({ session: "none", skills: null }), notready: open("not_ready"), unknown: open("unknown"), menu: open("applied", ["ulw-plan"]) };
		try {
			for (const language of ["en", "ko"]) {
				i18n.setLanguage(language);
				const text = Object.fromEntries(Object.entries(runtimes).map(([state, runtime]) => {
					const result = m.capabilities({ skills: ["ulw-plan"] }, null, runtime);
					return [state, [...result.can, ...result.cannot].filter((item) => item.key.startsWith("skills")).map((item) => item.text)];
				}));
				deepStrictEqual(Object.values(text).map((lines) => lines.length), [1, 1, 1, 1, 1], language);
				strictEqual(new Set(Object.values(text).map((lines) => lines[0])).size, 5, `${language}: ${JSON.stringify(text)}`);
				for (const [state, lines] of Object.entries(text)) strictEqual(lines[0], i18n.t(`agents.cap.skills.${state}`, { count: 1, names: "ulw-plan" }), `${language} ${state}`);
			}
		} finally {
			i18n.setLanguage("ko");
		}
	} },
	{ name: "a new agent's tool access has a saved agent's shape and the box draws for it (attempt 3, F1)", run: ({ agents: m, i18n }) => {
		const fresh = m.newAgentToolAccess();
		deepStrictEqual(Object.keys(fresh).sort(), Object.keys(m.toolAccess(page())!).sort());
		deepStrictEqual(fresh, { mode: "managed", blocked: false, granted: [], waiting: [], baseline: [] });
		const result = m.capabilities({ tools: { web: true } }, fresh);
		deepStrictEqual([result.can.map((item) => item.key), result.cannot.filter((item) => ["read", "write", "history", "web"].includes(item.key)).map((item) => item.tip)],
			[["ask"], ["read", "write", "history", "web"].map(() => i18n.t("agents.cap.tool.missing.tip"))]);
	} },
];

const ROOT = join(import.meta.dir, "../..");

/**
 * Imports web/agents.js from a mutant tree the suite prepared (`<root>/agents.js`, or a copy of the repository's `web/` folder at
 * `<root>/web/agents.js` as the F4-B3 run makes), else the repository's.
 */
export const load = async (_src: string, root: string): Promise<WebModules> => {
	const web = existsSync(join(root, "agents.js")) ? root : existsSync(join(root, "web", "agents.js")) ? join(root, "web") : join(ROOT, "web");
	const i18n = await import(join(web, "i18n.js"));
	i18n.setLanguage("ko");
	return { agents: await import(join(web, "agents.js")), i18n };
};