import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ApprovalsModule from "../../src/approvals.ts";
import type * as GuardModule from "../../src/security/git-guard.ts";
import type * as HubModule from "../../src/hub.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 5e22b96e mutation guards, the gateway's part of "allow and proceed" on a git security card: the hub removes the
// card's allow line before it shows the card, keeps the values only when the user picks that option (before the answer
// goes to the engine), and the store keeps them for the repository check as well as for messages.
export interface Modules {
	readonly hub: typeof HubModule;
	readonly store: typeof StoreModule;
	readonly approvals: typeof ApprovalsModule;
	readonly guard: typeof GuardModule;
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	// Bug 599: bug 591 (e2ccad82) also takes the guard flag on this line.
	{ file: "src/hub.ts", anchor: "\t\tconst { title: rawTitle, allow, guard } = takeGuardAllow(", lines: 1 },
	{ file: "src/hub.ts", anchor: "(resolution) => this.onDialogResolved(owner, requestId, resolution, method === \"select\" ? allow : null),", lines: 1 },
	{ file: "src/hub.ts", anchor: "\t\tif (allow !== null && resolution.by === \"user\"", lines: 3 },
	{ file: "src/hub.ts", anchor: "\tprivate keepAllowed(" },
	{ file: "src/store.ts", anchor: "\taddSecurityRepoValues(" },
];

type Hub = InstanceType<Modules["hub"]["Hub"]>;
type Sent = Record<string, unknown>;
type Event = { type: string; data: Record<string, unknown> };
type Kept = { values: GuardModule.GuardAllow["values"]; actionId: string; answered: boolean };

class Native {
	readonly sent: Sent[] = [];
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		if (type === "extension_ui_response") this.sent.push({ type, ...params });
		return {};
	}
	send(record: Sent): void {
		this.sent.push(record);
	}
}

const MAIN = { conv: "main", scope: "conv:main", sessionId: "rpc-main", sessionPath: "/sessions/main.jsonl" } as const;
const OPTIONS = ["Fix and try again", "Proceed this time", "Allow and proceed"];
const VALUE = ["dev", "corp-fixture.io"].join("@");
const ALLOW = { option: "Allow and proceed", values: [{ value: VALUE, rule: "email" }] };

async function rig(m: Modules, run: (t: { hub: Hub; native: Native; events: Event[]; kept: Kept[] }) => Promise<void> | void, fail = false) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-guard-allow-"));
	const store = new m.store.Store(dir);
	const native = new Native();
	const events: Event[] = [];
	const kept: Kept[] = [];
	const gate = new m.approvals.DialogGate(60_000);
	const hub = new m.hub.Hub(store, gate, { name: "fake", transcribe: async () => "" },
		{ cwd: dir, sessionDir: dir, permissionPreset: "read-only", sttLanguage: "ko",
			gitGuardAllow: (values, actionId) => {
				if (fail) throw new Error("store down");
				kept.push({ values, actionId, answered: native.sent.some((s) => s.type === "extension_ui_response") });
			} }, (event) => events.push(event as Event));
	hub.attachOmo(native as never);
	await hub.onOmoStatus("ready");
	try {
		await run({ hub, native, events, kept });
	} finally {
		for (const dialog of gate.list()) gate.cancel(dialog.actionId, "guard_done");
		await hub.onOmoStatus("disconnected");
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const card = (m: Modules, id: string, extra: Record<string, unknown> = {}) => ({ type: "extension_ui_request", id, method: "select",
	title: m.guard.withGuardAllow(`Git security check: commit refused\nRepository: r\n\n- \`${VALUE}\` (email)`, ALLOW), options: OPTIONS, sessionId: MAIN.sessionId, ...extra });
const answer = (m: Modules, t: { hub: Hub }, id: string, value: string) => t.hub.answerAction({ actionId: m.approvals.scopedActionId(MAIN.scope, id), value });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the card shows no allow line and its allow answer keeps the values before the engine gets the answer", run: (m) => rig(m, (t) => {
		ok(t.hub.bindScopedUiOwner(MAIN));
		t.hub.handleScopedUiRequest(MAIN, card(m, "g1"));
		const shown = t.events.find((e) => e.type === "action.request")!.data;
		strictEqual(shown.title, "Git security check: commit refused");
		strictEqual(shown.detail, `Repository: r\n\n- \`${VALUE}\` (email)`);
		ok(answer(m, t, "g1", "Allow and proceed"));
		deepStrictEqual(t.kept, [{ values: ALLOW.values, actionId: m.approvals.scopedActionId(MAIN.scope, "g1"), answered: false }]);
		deepStrictEqual(t.native.sent.map((s) => [s.type, s.uiRequestId, s.value]), [["extension_ui_response", "g1", "Allow and proceed"]]);
	}) },
	{ name: "other answers, a cancel and a card without the option keep nothing", run: (m) => rig(m, (t) => {
		ok(t.hub.bindScopedUiOwner(MAIN));
		t.hub.handleScopedUiRequest(MAIN, card(m, "p"));
		t.hub.handleScopedUiRequest(MAIN, card(m, "f"));
		t.hub.handleScopedUiRequest(MAIN, card(m, "c"));
		t.hub.handleScopedUiRequest(MAIN, card(m, "n", { options: OPTIONS.slice(0, 2) }));
		t.hub.handleScopedUiRequest(MAIN, card(m, "x", { method: "confirm" }));
		t.hub.handleScopedUiRequest(MAIN, card(m, "i", { method: "input" }));
		t.hub.handleScopedUiRequest(MAIN, { ...card(m, "plain"), title: "Pick one\nPlain select" });
		ok(answer(m, t, "p", "Proceed this time"));
		ok(answer(m, t, "f", "Fix and try again"));
		ok(answer(m, t, "i", "Allow and proceed"), "an input dialog takes free text, so its answer can spell the option");
		ok(answer(m, t, "plain", "Allow and proceed"));
		ok(t.hub.answerAction({ actionId: m.approvals.scopedActionId(MAIN.scope, "x"), confirmed: true }));
		t.hub.cancelScopedDialogs(MAIN);
		deepStrictEqual(t.kept, []);
		const confirm = t.events.find((e) => e.type === "action.request" && e.data.sourceRequestId === "x")!.data;
		strictEqual(confirm.detail, `Repository: r\n\n- \`${VALUE}\` (email)`, "an allow line is never shown, whatever the card");
		const plain = t.events.find((e) => e.type === "action.request" && e.data.sourceRequestId === "plain")!.data;
		deepStrictEqual([plain.title, plain.detail], ["Pick one", "Plain select"]);
	}) },
	{ name: "a card the engine sends again keeps its allow, and an answer after the card ended keeps nothing", run: (m) => rig(m, (t) => {
		ok(t.hub.bindScopedUiOwner(MAIN));
		t.hub.handleScopedUiRequest(MAIN, card(m, "again"));
		t.hub.handleScopedUiRequest(MAIN, card(m, "again"));
		ok(answer(m, t, "again", "Allow and proceed"));
		strictEqual(t.kept.length, 1);
		ok(!answer(m, t, "again", "Allow and proceed"));
		strictEqual(t.kept.length, 1);
	}) },
	{ name: "a failed keep is a notice and the answer still reaches the engine", run: (m) => rig(m, (t) => {
		ok(t.hub.bindScopedUiOwner(MAIN));
		t.hub.handleScopedUiRequest(MAIN, card(m, "down"));
		ok(answer(m, t, "down", "Allow and proceed"));
		const notice = t.events.find((e) => e.type === "notice");
		strictEqual(notice?.data.level, "error");
		ok(String(notice?.data.message).length > 0 && !String(notice?.data.message).includes(VALUE));
		deepStrictEqual(t.native.sent.map((s) => s.value), ["Allow and proceed"]);
	}, true) },
	{ name: "the store keeps allowed values for messages and the repository, once each, in one revision", run: (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-guard-allow-store-"));
		const store = new m.store.Store(dir);
		try {
			const approver = { client: "web" as const, deviceId: null };
			const entry = (value: string) => ({ value, kind: "email", label: "Email address" });
			deepStrictEqual(store.addSecurityRepoValues([], approver, "s"), { revision: 0, changed: 0 });
			deepStrictEqual(store.addSecurityRepoValues([entry("a"), entry("a"), entry("b")], approver, "git-guard:1"), { revision: 1, changed: 2 });
			const a = store.securityAllowedValues().values.find((v) => v.value === "a");
			deepStrictEqual({ value: a?.value, scopes: a?.scopes, heldId: a?.heldId, kind: a?.kind, approvedBy: a?.approvedBy },
				{ value: "a", scopes: ["transport", "repo"], heldId: "git-guard:1", kind: "email", approvedBy: approver });
			deepStrictEqual(store.addSecurityRepoValues([entry("a")], approver, "s"), { revision: 1, changed: 0 }, "already kept for the repository");
			store.setSecurityAllowScopes(a!.id, ["transport"]);
			deepStrictEqual(store.addSecurityRepoValues([entry("a"), entry("c")], approver, "s"), { revision: 3, changed: 2 });
			const values = store.securityAllowedValues().values;
			// The list sorts by approval time, then by a random id; entries of one millisecond have no fixed order.
			deepStrictEqual(values.map((v) => [v.value, v.scopes]).sort(), [["a", ["transport", "repo"]], ["b", ["transport", "repo"]], ["c", ["transport", "repo"]]]);
			strictEqual(values.find((v) => v.value === "a")?.id, a!.id, "a value kept for messages gains the repository scope in its own entry");
		} finally {
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const load = async (src: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")),
	store: await import(join(src, "store.ts")),
	approvals: await import(join(src, "approvals.ts")),
	guard: await import(join(src, "security/git-guard.ts")),
}) as Modules;
