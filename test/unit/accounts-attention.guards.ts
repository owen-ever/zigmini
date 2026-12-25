// Web onboarding todo 8 (improvement 423 candidates 2 and 3): sign-in problems become one re-login notice. A real Hub and Store;
// only the RPC transport and the accounts status source are replaced. Shared by the unit test and the mutation sentinels.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AccountsStatus } from "../../src/accounts/types.ts";
import { INSTRUCTIONS_MISSING } from "../../src/agent-request-rules.ts";
import type { Envelope } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly protocol: typeof import("../../src/protocol.ts");
	readonly text: typeof import("../../src/server-text.ts");
}

/** The engine's own turn error for a Claude CLI login that expired (engine anthropic-subscription/sign-in-again.js:11,58). */
export const ENGINE_SIGN_IN_ERROR = "authentication_failed: Claude sign-in expired. Sign in again with Claude to keep using: default. Run /login anthropic-subscription.";
const UNRELATED_ERROR = "No API key found for the selected model.";
const CLAUDE = { id: "anthropic-subscription", name: "Anthropic Subscription" } as const;
const NEEDS: AccountsStatus = { ready: false, unsupported: false, providers: [{ ...CLAUDE, state: "needs_attention" }, { id: "chatgpt-subscription", name: "ChatGPT Subscription", state: "none" }] };
const OK: AccountsStatus = { ready: true, unsupported: false, providers: [{ ...CLAUDE, state: "ok" }] };
const NOTICE = { providers: [{ ...CLAUDE, state: "needs_attention" }] };

class FakeAccounts {
	reads = 0;
	/** null: the gateway's background source found no open accounts session to read on (follow-up 20). */
	next: AccountsStatus | Error | null = OK;
	async status(): Promise<AccountsStatus | null> {
		this.reads += 1;
		if (this.next instanceof Error) throw this.next;
		return this.next;
	}
}

type HubOf<M extends Modules> = InstanceType<M["hub"]["Hub"]>;

interface Rig {
	readonly hub: HubOf<Modules>;
	readonly events: Envelope[];
	readonly accounts: FakeAccounts;
	/** `refusal` answers every open while it is set; `prompts` holds what reached the engine. */
	readonly engine: { refusal: Error | null; readonly prompts: string[] };
	notices(): Envelope[];
	errors(): Record<string, unknown>[];
}

function data(event: Envelope | undefined): Record<string, unknown> {
	if (!event || typeof event.data !== "object" || event.data === null) throw new Error("fixture_event_data_missing");
	return event.data as Record<string, unknown>;
}

async function withHub(m: Modules, run: (t: Rig) => Promise<void>, attach = true): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-attention-"));
	const store = new m.store.Store(dir);
	const events: Envelope[] = [];
	let sessionPath = "";
	const engine: Rig["engine"] = { refusal: null, prompts: [] };
	const rpc = Object.assign(new m.client.OmoClient("ws://127.0.0.1:1", "fixture", { onEvent() {}, onStatus() {} }), {
		async command(type: string, params: Record<string, unknown> = {}) {
			if (type === "list_sessions") return { sessions: [] };
			if (type === "open_session") {
				if (engine.refusal !== null) throw engine.refusal;
				sessionPath = String(params.sessionPath);
				return { sessionId: "rpc-attention", state: { sessionId: "native-attention", isStreaming: false, pendingQuestions: [] } };
			}
			if (type === "prompt") engine.prompts.push(String(params.message));
			if (type === "get_entries") return { entries: [], leafId: null };
			if (type === "get_commands") return { commands: [] };
			if (type === "get_available_models") return { models: [] };
			if (type === "get_state") return { sessionId: "native-attention", sessionFile: sessionPath, isStreaming: false, isCompacting: false,
				isBashRunning: false, pendingMessageCount: 0, pendingQuestions: [], retryAttempt: 0, autoCompactionEnabled: true };
			if (type === "extension_request") return { version: 1, status: "ready", reason: null, sessionId: "native-attention", sessionPath };
			return {};
		},
	});
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "en",
			rotation: { freshSessionCompactionFailures: Number.POSITIVE_INFINITY } },
		(event) => events.push(event));
	hub.attachOmo(rpc);
	const accounts = new FakeAccounts();
	if (attach) hub.attachAccounts(accounts);
	const rig: Rig = {
		hub, events, accounts, engine,
		notices: () => events.filter((event) => event.type === m.protocol.ACCOUNTS_ATTENTION),
		errors: () => events.filter((event) => event.type === "error").map(data),
	};
	try {
		await hub.onOmoStatus("ready");
		await hub.models();
		await hub.accountsAttention();
		await run(rig);
	} finally {
		await hub.onOmoStatus("disconnected");
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

async function turnError(hub: HubOf<Modules>, errorMessage: string): Promise<void> {
	await hub.onEvent({ type: "message_end", sessionId: "rpc-attention", message: { role: "assistant", content: [], stopReason: "error", errorMessage } });
	await hub.accountsAttention();
}

async function accountsChanged(hub: HubOf<Modules>): Promise<void> {
	await hub.onEvent({ type: "auth_accounts_changed", provider: CLAUDE.id });
	await hub.accountsAttention();
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the engine sign-in turn error shows gateway guidance and one notice", run: (m) => withHub(m, async (t) => {
		t.accounts.next = NEEDS;
		await turnError(t.hub, ENGINE_SIGN_IN_ERROR);
		deepStrictEqual(t.errors(), [{ kind: "sign-in-required", action: "login", message: m.text.say(m.hub.HUB_TEXT.signInAgain) }]);
		ok(!JSON.stringify(t.errors()).includes("/login"), "the terminal command text never reaches the chat");
		deepStrictEqual(t.notices().map((event) => [event.conv, event.data]), [["*", NOTICE]]);
		deepStrictEqual(t.hub.snapshot().accountsAttention, NOTICE);
	}) },
	{ name: "a turn refused for missing instructions says what happened and what to do", run: (m) => withHub(m, async (t) => {
		await turnError(t.hub, INSTRUCTIONS_MISSING);
		deepStrictEqual(t.errors(), [{ message: m.text.say(m.hub.HUB_TEXT.instructionsMissing) }]);
		strictEqual(t.notices().length, 0);
	}) },
	{ name: "a turn refused for a damaged summary names the way to go on, and another failed check does not", run: (m) => withHub(m, async (t) => {
		const failed = (detail: string) => `Compaction protected original check failed: ${detail}`;
		await turnError(t.hub, failed("protected_original_mismatch (checkpoint 12ab: digest)"));
		await turnError(t.hub, failed("protected_original_budget"));
		deepStrictEqual(t.errors(), [{ message: m.text.say(m.hub.HUB_TEXT.summaryDamaged) }, { message: failed("protected_original_budget") }]);
	}) },
	{ name: "a message whose conversation did not open in time says so in plain words and goes out once when the engine is back (bug 749)", run: (m) => withHub(m, async (t) => {
		const refuse = (action: string) => { t.engine.refusal = new m.client.OmoCommandError("open_session", "retirement_store_unavailable", { store: "s", action }); };
		const type = (text: string) => t.hub.sendText("main", text, { channel: "web", adapter: "test" }, "owner");
		await t.hub.onOmoStatus("disconnected");
		refuse("check_retirement_store_and_retry");
		await t.hub.onOmoStatus("ready");
		await type("first message");
		// A broken store is no slow open: its own error stays.
		refuse("repair_retirement_store");
		await type("second message");
		deepStrictEqual(t.errors(), [{ message: m.text.say(m.hub.HUB_TEXT.notOpened) }, { message: "open_session: retirement_store_unavailable" }]);
		deepStrictEqual(t.engine.prompts, []);
		t.engine.refusal = null;
		await t.hub.onOmoStatus("disconnected");
		await t.hub.onOmoStatus("ready");
		await t.hub.recover();
		deepStrictEqual(["first message", "second message"].map((text) => t.engine.prompts.filter((prompt) => prompt.includes(text)).length), [1, 1]);
	}) },
	{ name: "two failed turns publish exactly one notice", run: (m) => withHub(m, async (t) => {
		t.accounts.next = NEEDS;
		await turnError(t.hub, ENGINE_SIGN_IN_ERROR);
		await turnError(t.hub, `senpi:no-turn-retry:${ENGINE_SIGN_IN_ERROR}`);
		strictEqual(t.accounts.reads, 3, "the ready read plus one read per failed turn");
		strictEqual(t.errors().length, 2);
		strictEqual(t.notices().length, 1);
	}) },
	{ name: "a status that is ok again clears the notice once", run: (m) => withHub(m, async (t) => {
		t.accounts.next = NEEDS;
		await accountsChanged(t.hub);
		t.accounts.next = OK;
		await accountsChanged(t.hub);
		await accountsChanged(t.hub);
		strictEqual(t.accounts.reads, 4);
		deepStrictEqual(t.notices().map((event) => event.data), [NOTICE, { providers: [] }]);
		deepStrictEqual(t.hub.snapshot().accountsAttention, { providers: [] });
	}) },
	{ name: "every engine-ready transition re-reads the status; an ok status at ready publishes nothing", run: (m) => withHub(m, async (t) => {
		strictEqual(t.accounts.reads, 1);
		deepStrictEqual(t.notices(), []);
		t.accounts.next = NEEDS;
		await t.hub.onOmoStatus("disconnected");
		strictEqual(t.accounts.reads, 1, "a lost engine link reads nothing");
		await t.hub.onOmoStatus("ready");
		await t.hub.accountsAttention();
		strictEqual(t.accounts.reads, 2);
		deepStrictEqual(t.notices().map((event) => event.data), [NOTICE]);
	}) },
	{ name: "an unrelated provider error keeps its text and publishes nothing", run: (m) => withHub(m, async (t) => {
		t.accounts.next = NEEDS;
		await turnError(t.hub, UNRELATED_ERROR);
		deepStrictEqual(t.errors(), [{ message: UNRELATED_ERROR }]);
		strictEqual(t.accounts.reads, 1);
		deepStrictEqual(t.notices(), []);
	}) },
	{ name: "a compaction sign-in failure re-reads the status; a quota failure does not", run: (m) => withHub(m, async (t) => {
		t.accounts.next = NEEDS;
		const compaction = async (requestId: string, kind: string) => {
			const fields = { reason: "threshold", requestId };
			await t.hub.onEvent({ type: "compaction_start", sessionId: "rpc-attention", ...fields });
			await t.hub.onEvent({ type: "compaction_end", sessionId: "rpc-attention", ...fields, accepted: false, aborted: false, failure: { kind } });
			await t.hub.accountsAttention();
		};
		await compaction("compact-quota", "quota");
		strictEqual(t.accounts.reads, 1);
		await compaction("compact-auth", "auth_expired");
		strictEqual(t.accounts.reads, 2);
		deepStrictEqual(t.errors().map((error) => [error.failureKind, error.action]), [["quota", "quota"], ["auth_expired", "login"]]);
		deepStrictEqual(t.notices().map((event) => event.data), [NOTICE]);
	}) },
	{ name: "the notice names only id, name and state; a failed read keeps it; an unsupported engine clears it", run: (m) => withHub(m, async (t) => {
		t.accounts.next = { ready: false, unsupported: false, providers: [{ ...CLAUDE, state: "needs_attention", email: "someone@example.com", orgName: "Example Org" } as AccountsStatus["providers"][number]] };
		await accountsChanged(t.hub);
		deepStrictEqual(t.notices().map((event) => event.data), [NOTICE]);
		t.accounts.next = new Error("engine_error");
		await accountsChanged(t.hub);
		strictEqual(t.notices().length, 1);
		deepStrictEqual(t.hub.snapshot().accountsAttention, NOTICE);
		t.accounts.next = { ready: false, unsupported: true, providers: [] };
		await accountsChanged(t.hub);
		deepStrictEqual(t.notices().map((event) => event.data), [NOTICE, { providers: [] }]);
	}) },
	{ name: "without an accounts source the guidance still shows; attaching while ready reads at once", run: (m) => withHub(m, async (t) => {
		await turnError(t.hub, ENGINE_SIGN_IN_ERROR);
		strictEqual(t.errors()[0]?.kind, "sign-in-required");
		deepStrictEqual(t.notices(), []);
		deepStrictEqual(await t.hub.accountsAttention(), { providers: [] });
		t.accounts.next = NEEDS;
		t.hub.attachAccounts(t.accounts);
		await t.hub.accountsAttention();
		strictEqual(t.accounts.reads, 1);
		deepStrictEqual(t.notices().map((event) => event.data), [NOTICE]);
	}, false) },
	{ name: "a background read that finds no open accounts session keeps the notice and publishes nothing (follow-up 20)", run: (m) => withHub(m, async (t) => {
		t.accounts.next = NEEDS;
		await accountsChanged(t.hub);
		deepStrictEqual(t.notices().map((event) => event.data), [NOTICE]);
		t.accounts.next = null;
		await accountsChanged(t.hub);
		await turnError(t.hub, ENGINE_SIGN_IN_ERROR);
		await t.hub.onOmoStatus("disconnected");
		await t.hub.onOmoStatus("ready");
		await t.hub.accountsAttention();
		strictEqual(t.accounts.reads, 5);
		strictEqual(t.notices().length, 1);
		deepStrictEqual(t.hub.snapshot().accountsAttention, NOTICE);
	}) },
	{ name: "a status the gateway read explicitly is published once, after the reads already started (follow-up 20)", run: (m) => withHub(m, async (t) => {
		t.accounts.next = null;
		await accountsChanged(t.hub);
		deepStrictEqual(t.notices(), []);
		const reads = t.accounts.reads;
		t.hub.showAccountsStatus(NEEDS);
		t.hub.showAccountsStatus(NEEDS);
		deepStrictEqual(await t.hub.accountsAttention(), NOTICE);
		strictEqual(t.accounts.reads, reads, "showing a read status reads nothing");
		deepStrictEqual(t.notices().map((event) => [event.conv, event.data]), [["*", NOTICE]]);
		// A background read queued first answers before the shown status: the shown one is the last word.
		t.accounts.next = OK;
		await t.hub.onOmoStatus("disconnected");
		await t.hub.onOmoStatus("ready");
		t.hub.showAccountsStatus(NEEDS);
		deepStrictEqual(await t.hub.accountsAttention(), NOTICE);
		deepStrictEqual(t.notices().map((event) => event.data), [NOTICE, { providers: [] }, NOTICE]);
		t.hub.showAccountsStatus(OK);
		deepStrictEqual(await t.hub.accountsAttention(), { providers: [] });
		strictEqual(t.notices().length, 4);
	}) },
];

/** The changed hub code: each region is one mutation sentinel (test/mutation/accounts-attention.test.ts). */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "attachAccounts(accounts: AccountsStatusSource): void {" },
	{ file: "src/hub.ts", anchor: "private refreshAttention(): void {" },
	{ file: "src/hub.ts", anchor: "private publishAttention(status: AccountsStatus): void {" },
	{ file: "src/hub.ts", anchor: "private turnError(message: string)" },
	{ file: "src/hub.ts", anchor: "const notOpened = error instanceof OmoCommandError", lines: 3 },
	{ file: "src/hub.ts", anchor: "if (status === \"ready\") this.refreshAttention();", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (event.type === \"auth_accounts_changed\") this.refreshAttention();", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (recovery.action === \"login\") this.refreshAttention();", lines: 1 },
];

export const load = async (src: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")), store: await import(join(src, "store.ts")),
	approvals: await import(join(src, "approvals.ts")), client: await import(join(src, "omo/client.ts")),
	protocol: await import(join(src, "protocol.ts")), text: await import(join(src, "server-text.ts")),
});
