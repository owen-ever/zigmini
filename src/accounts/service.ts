// Web onboarding todo 2 (plan web-onboarding-login): model accounts and sign-in through the engine's own auth RPC, from a
// dedicated engine session under <home>/run/accounts<slot suffix>/. The session carries no zgw_conv, so the bridge never tags
// it main and the hub drops its frames (no inbox card); src/main.ts hands its frames here before any other consumer.
// The session is open only while an operation or a login runs: an open session not owned by main or an agent makes
// nativeMaintenanceBlocker answer native_owner_unverified (src/maintenance.ts, todo 1 fact 1d), so bridge maintenance and
// updates would wait on it.
// Secrets: keys and pasted codes pass through to the engine and never into the view, logs, errors or the settings store;
// account rows lose e-mail addresses and organization names; auth.json is only compared, for improvement 1061 (successor.ts).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { OmoEvent } from "../omo/client.ts";
import { whileAttached } from "../omo/generations.ts";
import type { HelperJob } from "../update/state.ts";
import {
	CHATGPT_PROVIDER, CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX, CLAUDE_LOGIN_METHODS, CLAUDE_PROVIDER, type ClaudeLoginMethod, NEWER_WAY_OPEN, newerWayFor,
	ownAnswer, PRIMARY_PROVIDERS,
} from "./engine-methods.ts";
import { chatgptAccounts, isNewer, type NewerWayAccounts, planOf, type Replaced, replaced, successor } from "./successor.ts";
import {
	AccountsError, type AccountRow, type AccountsStatus, type AuthProvider, type LoginAnswer, type LoginOwner, type LoginPhase,
	type LoginPrompt, type LoginView, type ProviderState,
} from "./types.ts";

/**
 * A login still running this long after its start is cancelled. Cause: an abandoned prompt keeps its dialog retained in the
 * bridge, and a retained dialog blocks bridge maintenance (host/omo-bridge/bridge.ts:197, idle transport needs no UI frame).
 * 15 minutes equals the longest engine login deadline (pi-ai auth/oauth/chatgpt-subscription.js:31).
 */
export const LOGIN_DEADLINE_MS = 15 * 60 * 1000;
/** Who started the running login, kept across a gateway restart so the next gateway can end it and tell its starter. */
const LOGIN_SETTING = "accounts.login";
const RUNNING: ReadonlySet<LoginPhase> = new Set(["starting", "url", "prompt"]);
const DIALOGS: ReadonlySet<unknown> = new Set(["select", "input", "confirm", "editor"]);

export type AccountsEvent = OmoEvent;

export interface AccountsHolds {
	readonly maintenance: () => boolean;
	/** The update has no result yet (src/update/state.ts updateRunning). */
	readonly updating: () => boolean;
	readonly draining: () => boolean;
	readonly helper: () => Promise<HelperJob>;
}

/** The `busy` reason of AccountsDeps. The holds are read again after the helper's answer, because one can start while it is asked. */
export async function accountsBusy(holds: AccountsHolds): Promise<string | null> {
	const held = () => holds.maintenance() ? "maintenance" : holds.updating() ? "update" : holds.draining() ? "handoff" : null;
	return held() ?? (await holds.helper() === "stopped" ? held() : "handoff");
}

export interface AccountsRpc {
	command<T = unknown>(type: string, params?: Record<string, unknown>): Promise<T>;
}

export interface AccountsDeps {
	readonly rpc: AccountsRpc;
	/** <home>/run/accounts<slot suffix> (src/runtime/paths.ts slot suffix rule). */
	readonly dir: string;
	readonly settings: { get(key: string): string | null; set(key: string, value: string): void; delete(key: string): void };
	/** A reason while bridge maintenance, an update or a generation handoff runs; account writes then answer 409 accounts_busy. */
	readonly busy: () => Promise<string | null>;
	readonly log: (line: string) => void;
	readonly sanitize: (text: string) => string | null;
	/** Runs `run` after `ms`; returns a cancel. Injected so tests drive the login deadline with a fake clock. */
	readonly schedule: (ms: number, run: () => void) => () => void;
	readonly onChange?: () => void;
	/**
	 * Todo 16: an account change this gateway made succeeded (key, logout, pin, remove, order, reset, test). The engine announces
	 * some of these with auth_accounts_changed but not a key set (connection-handler.js login_api_key), so the re-login notice
	 * re-reads from here.
	 */
	readonly onAccountsChanged?: () => void;
	/**
	 * Follow-up 20: every status this service read, explicit or background, so the re-login notice and /api/health show it without
	 * reading again (a read of their own would open the accounts session).
	 */
	readonly onStatus?: (status: AccountsStatus) => void;
	/** The gateway's saved model choice (settings key omo.model), the model hub and work sessions open with. */
	readonly savedModel?: () => string | null;
	/** The engine's auth.json, or null (src/usage.ts readAuth). Improvement 1061 compares the accounts before and after a ChatGPT sign-in with it. */
	readonly readAuth?: () => unknown;
	/** Improvement 1061: the newer-way ChatGPT accounts that stay with that way. */
	readonly newerWay?: Pick<NewerWayAccounts, "has" | "add">;
}

interface Model {
	readonly provider: string;
	readonly modelId: string;
}

interface Login {
	readonly provider: string;
	readonly owner: LoginOwner;
	readonly slotId?: string;
	/** Improvement 1061: the one more sign-in of a ChatGPT Free or Go account, which goes the newer way. */
	readonly oneMore?: boolean;
	/** Improvement 1061: the ChatGPT account this sign-in takes the place of when it succeeds. */
	replaces?: Replaced;
	phase: LoginPhase;
	url?: string;
	progress?: string;
	prompt?: LoginPrompt;
	method?: ClaudeLoginMethod;
	opened?: true;
	seen?: true;
	error?: string;
	message?: string;
	stopDeadline?: () => void;
	readonly ended: ReturnType<typeof Promise.withResolvers<void>>;
	/** The engine reported success; the login no longer needs its session while the gateway finishes it. */
	ending?: boolean;
}

interface ProviderRow {
	readonly id: string;
	readonly name: string;
	readonly authType: string;
	readonly status?: { readonly configured?: boolean };
	readonly keyHint?: unknown;
}

type Row = Record<string, unknown>;

/** Bug 620: the Claude login method a select answer picked (the engine's option labels); undefined for any other answer. */
function claudeMethod(provider: string, label: string): ClaudeLoginMethod | undefined {
	if (provider !== CLAUDE_PROVIDER) return undefined;
	return Object.values(CLAUDE_LOGIN_METHODS).find((method) => method.label === label)?.id;
}

function sameOwner(a: LoginOwner, b: LoginOwner): boolean {
	return a.surface === b.surface && a.deviceId === b.deviceId;
}

/** Only an https sign-in address reaches a surface (plan todo 2); anything else ends the login with unsafe_url. */
function httpsUrl(value: unknown): string | null {
	if (typeof value !== "string" || !URL.canParse(value)) return null;
	return new URL(value).protocol === "https:" ? value : null;
}

/** Plan G21, all providers: an account the user has to sign in again (engine core/credential-accounts.js:24-31,83). */
function accountNeedsUser(account: Row): boolean {
	return account.signIn === "needs_sign_in" || account.signedOut === true ||
		(account.blocked === true && (account.blockedReason === "auth_error" || account.blockedReason === "disabled"));
}

/**
 * An account the engine can route a request to now: no block of any reason, signed in, and of the provider's own credential kind
 * (engine credential-accounts.js accountCanServe; `unused` is a slot of the other kind the pool never picks).
 */
function accountServes(account: Row): boolean {
	return account.blocked !== true && account.signedOut !== true && account.signIn !== "needs_sign_in" && account.unused !== true;
}

/**
 * Bug 609: a provider needs the user only when one of its accounts must sign in again and no other account can serve. One account
 * sitting out the engine's 15-minute auth re-probe beside a serving one is not a provider-wide re-login: the other account keeps the
 * chat going, and the blocked account shows its block on its own row of the settings.
 */
export function needsAttention(accounts: readonly Row[]): boolean {
	return accounts.some(accountNeedsUser) && !accounts.some(accountServes);
}

/**
 * G24: the accounts the engine can test, by provider. The Claude test runs Claude Code itself, so it takes only an account whose sign-in
 * Claude Code holds. Improvement 889: of ChatGPT the engine marks the accounts it takes, so an engine before 0.0.5-beta offers none.
 * Improvement 903: this is the only place that says so; the web and the app draw their button from the listing's `canTest`.
 */
function accountCanTest(provider: string, account: Row): boolean {
	return provider === CLAUDE_PROVIDER ? account.store === "claude-cli" : account.testable === true;
}

/**
 * Improvement 913: the engine removes every account it stores. One from an environment variable belongs to that variable, and the engine
 * refuses it (removeCredentialAccount, env_account). The app draws its button from the listing's `canRemove`.
 */
function accountCanRemove(account: Row): boolean {
	return account.source !== "env";
}

/** The listing fields a surface may show; e-mail, organization, display name and check messages stay in the engine. */
export function accountView(provider: string, row: Row): AccountRow {
	const view: Record<string, unknown> = {
		name: String(row.name), pinned: row.pinned === true, canTest: accountCanTest(provider, row), canRemove: accountCanRemove(row),
	};
	for (const key of ["source", "blockedReason", "signIn", "store", "route"]) if (typeof row[key] === "string") view[key] = row[key];
	for (const key of ["blocked", "signedOut", "unused"]) if (typeof row[key] === "boolean") view[key] = row[key];
	return view as unknown as AccountRow;
}

function rank(id: string): number {
	const at = PRIMARY_PROVIDERS.indexOf(id);
	return at < 0 ? PRIMARY_PROVIDERS.length : at;
}

function ordered(rows: readonly ProviderRow[]): ProviderRow[] {
	return [...rows].sort((a, b) => rank(a.id) - rank(b.id));
}

/** A session's engine model, or null for none: a session opened before any account has `unknown/unknown` (todo 1 fact 4). */
function modelOf(value: unknown): Model | null {
	if (typeof value !== "object" || value === null) return null;
	const { provider, id } = value as Row;
	return typeof provider === "string" && provider !== "unknown" && typeof id === "string" ? { provider, modelId: id } : null;
}

function parseModel(raw: string | null): Model | null {
	try {
		const { provider, modelId } = (JSON.parse(raw ?? "null") ?? {}) as Row;
		return typeof provider === "string" && typeof modelId === "string" ? { provider, modelId } : null;
	} catch {
		return null;
	}
}

function savedLogin(raw: string): { provider: string; owner: LoginOwner } | null {
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		return null;
	}
	if (typeof value !== "object" || value === null) return null;
	const { provider, surface, deviceId } = value as Row;
	if (typeof provider !== "string" || (surface !== "mac" && surface !== "device") || (deviceId !== null && typeof deviceId !== "string")) return null;
	return { provider, owner: { surface, deviceId } };
}

export class AccountsService {
	private sessionId: string | null = null;
	private opening: Promise<string> | null = null;
	private closing: Promise<void> | null = null;
	/** Attachments this gateway holds on the session: one per open, plus the one a gateway before a restart left on its link. */
	private held = 0;
	private users = 0;
	private login: Login | null = null;
	/** The model the engine gave the accounts session when it was opened: its own pick for a new session. */
	private openedModel: Model | null = null;
	private handoffs: Promise<void> = Promise.resolve();
	/** Improvement 1061: the newer-way account whose sign-in again showed a plan that needs one more sign-in. After a restart its Sign in again goes that way by itself. */
	private asked: string | null = null;
	/** A model pick that waited for a running login (verifier finding 1); release() or engine ready runs it. */
	private pickDeferred = false;

	constructor(private readonly deps: AccountsDeps) {}

	/** True until a close has finished in the engine: a closing session still blocks native maintenance. */
	get sessionOpen(): boolean {
		return this.sessionId !== null || this.closing !== null;
	}

	async providers(): Promise<AuthProvider[]> {
		return this.use(async (sessionId) => ordered(await this.rows(sessionId)).map((row) => ({
			id: row.id, name: row.name, authType: row.authType, configured: row.status?.configured === true,
			...(typeof row.keyHint === "string" ? { keyHint: row.keyHint } : {}),
		})));
	}

	async accounts(provider: string): Promise<AccountRow[]> {
		return this.use(async (sessionId) => (await this.accountRows(sessionId, provider)).map((row) =>
			({ ...accountView(provider, row), ...(this.offersOneMore(provider, row.name) ? { oneMoreSignIn: true } : {}) })));
	}

	/**
	 * Improvement 1061: whether the account is offered one more sign-in, the newer way: an older-way ChatGPT account whose own token names
	 * a plan that needs it, or a newer-way one that was found to have such a plan when its owner signed in again.
	 */
	offersOneMore(provider: string, name: unknown): boolean {
		if (provider !== CHATGPT_PROVIDER) return false;
		const account = chatgptAccounts(this.deps.readAuth?.()).find((candidate) => candidate.name === name);
		return account !== undefined && (isNewer(account) ? name === this.asked : newerWayFor(planOf(account)));
	}

	/** Plan G32: ready when one provider is configured and does not need the user (needsAttention). Opens the session when needed. */
	async status(): Promise<AccountsStatus> {
		const status = await this.readStatus();
		this.deps.onStatus?.(status);
		return status;
	}

	/**
	 * Follow-up 20 (C3, operator decision R): a background read (engine ready, auth_accounts_changed, a sign-in turn error). It reads
	 * only on the session an operation or a login already holds open, else answers null: an accounts session opened for it would count
	 * as an engine session nobody asked for and block bridge maintenance (native_owner_unverified).
	 */
	async statusIfOpen(): Promise<AccountsStatus | null> {
		return this.sessionId === null ? null : this.status();
	}

	private async readStatus(): Promise<AccountsStatus> {
		try {
			return await this.use(async (sessionId) => {
				const merged = new Map<string, { name: string; configured: boolean }>();
				for (const row of ordered(await this.rows(sessionId))) {
					const seen = merged.get(row.id);
					merged.set(row.id, { name: seen?.name ?? row.name, configured: seen?.configured === true || row.status?.configured === true });
				}
				const providers: { id: string; name: string; state: ProviderState }[] = [];
				for (const [id, { name, configured }] of merged) {
					const state: ProviderState = !configured ? "none" : needsAttention(await this.accountRows(sessionId, id)) ? "needs_attention" : "ok";
					providers.push({ id, name, state });
				}
				return { ready: providers.some((provider) => provider.state === "ok"), unsupported: false, providers };
			});
		} catch (error) {
			// Plan G17: an engine without the auth RPC answers "Unknown command" (connection-handler.js default case).
			if (error instanceof AccountsError && error.detail?.includes("Unknown command") === true) return { ready: false, unsupported: true, providers: [] };
			throw error;
		}
	}

	/**
	 * One login at a time gateway-wide: dialogs carry no provider, so two logins could not be told apart. The starter may
	 * switch provider; the running login is then cancelled explicitly first, because the engine aborts only a login of the
	 * same provider (connection-handler.js:942). A re-login always passes `slotId`: without it the engine adds an account.
	 */
	async startLogin(provider: string, options: LoginOwner & { readonly slotId?: string; readonly oneMore?: boolean }): Promise<LoginView> {
		await this.refuseBusy();
		const owner: LoginOwner = { surface: options.surface, deviceId: options.deviceId };
		this.users += 1;
		try {
			const running = this.running();
			if (running !== null) {
				if (!sameOwner(running.owner, owner)) throw new AccountsError("login_in_progress", 409);
				await this.cancelRunning(running);
			}
			const login: Login = {
				provider, owner, ...(options.slotId === undefined ? {} : { slotId: options.slotId }), ...(options.oneMore === true ? { oneMore: true } : {}),
				phase: "starting", ended: Promise.withResolvers<void>(),
			};
			this.login = login;
			this.deps.settings.set(LOGIN_SETTING, JSON.stringify({ provider, surface: owner.surface, deviceId: owner.deviceId }));
			login.stopDeadline = this.deps.schedule(LOGIN_DEADLINE_MS, () => this.expire(login));
			this.changed();
			try {
				const sessionId = await this.session();
				const slotId = await this.signInSlot(login, sessionId);
				await this.deps.rpc.command("login_start", { sessionId, provider, ...(slotId === undefined ? {} : { slotId }) });
			} catch (error) {
				const failure = this.engineError(error, false);
				this.finish(login, { phase: "failed", error: failure.code });
				throw failure;
			}
			return this.snapshot(login);
		} finally {
			this.users -= 1;
			await this.release();
		}
	}

	/**
	 * The `slotId` the engine gets. The engine signs a ChatGPT account in again the way it was signed in before, and refuses another way
	 * in its place (pi-ai auth/pool/slots.js assertSameReauthorizedAccount). Improvement 1061: an account that has to change its way gets
	 * the new sign-in beside it, which takes its place at the end (takePlace). A newer-way account known to need that way keeps it.
	 */
	private async signInSlot(login: Login, sessionId: string): Promise<string | undefined> {
		const { provider, slotId } = login;
		if (NEWER_WAY_OPEN || provider !== CHATGPT_PROVIDER) return slotId;
		const accounts = await this.accountRows(sessionId, provider);
		const before = slotId === undefined ? undefined : replaced(this.deps.readAuth?.(), slotId);
		const newer = accounts.filter(isNewer).map((account) => account.name);
		const again = newer.includes(slotId);
		if (again && this.deps.newerWay?.has(before?.account.clientId) === true) return slotId;
		// With every account signed out, the engine writes the new tokens over the fields of the old account and keeps its `route`
		// (appendLoginSlot), so it would send them the newer way and every turn would fail. Those accounts hold no tokens: they go first.
		if (accounts.every((account) => account.signedOut === true)) {
			for (const name of newer) await this.deps.rpc.command("account_remove", { sessionId, provider, name });
			return again ? undefined : slotId;
		}
		if (again || login.oneMore === true) {
			login.replaces = before;
			return undefined;
		}
		return slotId;
	}

	/** The running or last login, only for the surface and device that started it. */
	view(owner: LoginOwner): LoginView | null {
		const login = this.login;
		return login !== null && sameOwner(login.owner, owner) ? this.snapshot(login) : null;
	}

	async answer(owner: LoginOwner, dialogId: string, answer: LoginAnswer): Promise<LoginView> {
		await this.refuseBusy();
		const login = this.running();
		const prompt = login?.prompt;
		if (login === null || prompt === undefined || !sameOwner(login.owner, owner) || prompt.dialogId !== dialogId) throw new AccountsError("prompt_gone", 409);
		if (typeof answer === "string" && prompt.options !== undefined && !prompt.options.includes(answer)) throw new AccountsError("invalid_answer", 400);
		login.prompt = undefined;
		login.phase = login.url === undefined ? "starting" : "url";
		const method = typeof answer === "string" && prompt.method === "select" ? claudeMethod(login.provider, answer) : undefined;
		if (method !== undefined) login.method = method;
		await this.respond(dialogId, typeof answer === "string" ? { value: answer } : { cancelled: true });
		this.changed();
		return this.snapshot(login);
	}

	/**
	 * Work 47ca2c5d: the starter pressed what opens the sign-in address (types.ts LoginView.opened). Only a running login that
	 * has an address takes the mark; the engine hears nothing of it.
	 */
	markOpened(owner: LoginOwner): LoginView | null {
		const login = this.running();
		if (login !== null && sameOwner(login.owner, owner) && login.url !== undefined) login.opened = true;
		return this.view(owner);
	}

	/** Work 47ca2c5d: the starter's page showed how the login ended (types.ts LoginView.seen). A running login has no end to mark. */
	markSeen(owner: LoginOwner): LoginView | null {
		const login = this.login;
		if (login !== null && sameOwner(login.owner, owner) && !RUNNING.has(login.phase)) login.seen = true;
		return this.view(owner);
	}

	/** Ends the running login (D6: only its starter). Its end event then marks it failed/cancelled. */
	async cancelLogin(owner: LoginOwner): Promise<void> {
		const login = this.running();
		if (login === null) return;
		if (!sameOwner(login.owner, owner)) throw new AccountsError("login_in_progress", 409);
		await this.sendCancel(login.provider);
	}

	/** Plan todo 2: `verify_api_key` first, then `login_api_key`; only the engine's `keyHint` comes back. */
	async setApiKey(owner: LoginOwner, provider: string, key: string, region?: string): Promise<{ keyHint: string | null }> {
		const stored = await this.change(owner, provider, "key", async (sessionId) => {
			const params = { sessionId, provider, key, ...(region === undefined ? {} : { region }) };
			const verdict = await this.deps.rpc.command<{ ok?: unknown } | undefined>("verify_api_key", params);
			if (verdict?.ok !== true) throw new AccountsError("key_rejected", 400);
			await this.deps.rpc.command("login_api_key", params);
			const row = (await this.rows(sessionId)).find((candidate) => candidate.id === provider && candidate.authType === "api_key");
			return { keyHint: typeof row?.keyHint === "string" ? row.keyHint : null };
		}, true);
		await this.handOff();
		return stored;
	}

	async logout(owner: LoginOwner, provider: string, slotId?: string): Promise<void> {
		await this.change(owner, provider, "logout", (sessionId) =>
			this.deps.rpc.command("logout", { sessionId, provider, ...(slotId === undefined ? {} : { slotId }) }));
	}

	async pin(owner: LoginOwner, provider: string, name: string | null): Promise<void> {
		await this.change(owner, provider, "pin", (sessionId) => this.deps.rpc.command("account_pin", { sessionId, provider, name }));
	}

	async remove(owner: LoginOwner, provider: string, name: string): Promise<void> {
		await this.change(owner, provider, "remove", (sessionId) => this.deps.rpc.command("account_remove", { sessionId, provider, name }));
	}

	async reset(owner: LoginOwner, provider: string, name: string): Promise<void> {
		await this.change(owner, provider, "reset", (sessionId) => this.deps.rpc.command("account_reset", { sessionId, provider, name }));
	}

	async order(owner: LoginOwner, provider: string, names: readonly string[] | null): Promise<void> {
		await this.change(owner, provider, "order", (sessionId) => this.deps.rpc.command("account_order", { sessionId, provider, names }));
	}

	/** G24: the test spends one short request of the account, so it runs only for an account the engine can test. */
	async test(owner: LoginOwner, provider: string, name: string): Promise<unknown> {
		return this.change(owner, provider, "test", async (sessionId) => {
			if (!(await this.accountRows(sessionId, provider)).some((row) => row.name === name && accountCanTest(provider, row))) throw new AccountsError("test_unsupported", 409);
			return (await this.deps.rpc.command<{ check?: unknown }>("test_provider_account", { sessionId, provider, name })).check;
		});
	}

	/** Frames of the accounts session; true when consumed (src/main.ts then gives them to no one else). */
	onEvent(event: AccountsEvent): boolean {
		if (event.type === "auth_accounts_changed") {
			void this.handOff();
			return false;
		}
		if (this.sessionId === null || event.sessionId !== this.sessionId) return false;
		const login = this.running();
		if (login !== null && (event.provider === undefined || event.provider === login.provider)) this.loginEvent(login, event);
		return true;
	}

	/** A lost engine link interrupts the login; on ready a login saved by this or an earlier gateway is ended and reconciled. */
	onStatus(status: string): void {
		if (status === "ready") {
			void this.reconcile().then(() => this.runDeferredPick());
			return;
		}
		this.sessionId = null;
		this.opening = null;
		const login = this.running();
		if (login !== null) this.finish(login, { phase: "interrupted", error: "engine_disconnected" }, true);
	}

	/**
	 * Todo 15 (verifier v2c-1): a maintenance hold, an update or a generation handoff that ends without an engine restart brings no
	 * engine ready, so the gateway calls this when it ends; the model pick that a login or the hold deferred runs now. While still
	 * busy it stays deferred: the accounts session is never reopened during a hold. Bug 835: nothing reports the end of the update
	 * helper, so the gateway also calls this every minute, and without a deferred pick nothing is asked.
	 */
	async resume(): Promise<void> {
		if (!this.pickDeferred || await this.deps.busy() !== null) return;
		this.runDeferredPick();
	}

	/** Before bridge maintenance, an update start and a generation handoff: no login and no open accounts session remain. */
	async quiesce(reason: string): Promise<void> {
		const login = this.running();
		if (login !== null) {
			this.finish(login, { phase: "interrupted", error: reason });
			await this.sendCancel(login.provider);
		}
		await this.close();
	}

	private loginEvent(login: Login, event: AccountsEvent): void {
		switch (event.type) {
			case "auth_login_url": {
				const url = httpsUrl(event.url);
				if (url === null) {
					this.finish(login, { phase: "failed", error: "unsafe_url" });
					void this.sendCancel(login.provider).then(() => this.release());
					return;
				}
				login.url = url;
				if (login.phase === "starting") login.phase = "url";
				break;
			}
			case "auth_login_progress": {
				const text = typeof event.text === "string" ? this.deps.sanitize(event.text) : null;
				if (text) login.progress = text;
				break;
			}
			case "extension_ui_request":
				this.dialog(login, event);
				return;
			case "auth_login_end": {
				if (event.success === true) {
					void this.completeLogin(login);
					return;
				}
				if (event.error === "Login cancelled") this.finish(login, { phase: "failed", error: "cancelled" });
				else this.finish(login, { phase: "failed", error: "login_failed", message: this.deps.sanitize(String(event.error ?? "")) ?? undefined });
				void this.release();
				return;
			}
			default:
				return;
		}
		this.changed();
	}

	/** A login shows done only after the open sessions got a model, so its next turn already answers (todo 14). */
	private async completeLogin(login: Login): Promise<void> {
		login.ending = true;
		// Verifier finding 2 (v2b-2): the login succeeded; its deadline must not fail it while the handoff below runs.
		login.stopDeadline?.();
		await this.takePlace(login);
		await this.handOff();
		if (this.login === login && RUNNING.has(login.phase)) this.finish(login, { phase: "done" });
		await this.release();
	}

	/**
	 * Improvement 1061: the new sign-in gets the pin and the place of the account it was started for, which then goes. On any doubt or error
	 * both stay. When the older way shows that a newer-way account has a plan that needs the newer one, the account before was the right
	 * one: it stays, is offered one more sign-in, and the sign-in that only told the plan goes.
	 */
	private async takePlace(login: Login): Promise<void> {
		const { provider, replaces } = login;
		// Its Sign in again ends the offer too: the account is known by then, so that button goes the newer way as well.
		if (provider === CHATGPT_PROVIDER && login.slotId === this.asked) this.asked = null;
		if (replaces === undefined) return;
		const name = String(replaces.account.name);
		try {
			const next = successor(this.deps.readAuth?.(), replaces);
			if (next === null) return this.record(login.owner, provider, "replace", "kept_both");
			const sessionId = await this.session();
			if (newerWayFor(planOf(next.account))) {
				this.deps.newerWay?.add(replaces.account.clientId);
				this.asked = name;
				if (next.added) await this.deps.rpc.command("account_remove", { sessionId, provider, name: next.name });
				return this.record(login.owner, provider, "replace", "one_more");
			}
			if (isNewer(next.account)) this.deps.newerWay?.add(next.account.clientId);
			if (next.pinned) await this.deps.rpc.command("account_pin", { sessionId, provider, name: next.name });
			if (next.order !== null) await this.deps.rpc.command("account_order", { sessionId, provider, names: next.order });
			await this.deps.rpc.command("account_remove", { sessionId, provider, name });
			this.record(login.owner, provider, "replace", "ok");
		} catch (error) {
			this.deps.log(`accounts replace failed: ${this.text(error)}`);
		}
	}

	/**
	 * Todo 14 (main decision, option A): the engine picks a session's model only when the session is created
	 * (senpi core/sdk.js findInitialModel), so main and work sessions opened before the first account keep no model and
	 * refuse every turn. After an account change they get one through the gateway's own zgw.set_model: the saved gateway
	 * choice where the session offers it, else the model the engine picks for a new session. Sessions that have a model,
	 * and agent sessions, are left alone. One handoff runs at a time.
	 */
	private handOff(): Promise<void> {
		const run = this.handoffs.then(() => this.giveModels()).catch((error: unknown) => this.deps.log(`accounts model handoff failed: ${this.text(error)}`));
		this.handoffs = run;
		return run;
	}

	private async giveModels(): Promise<void> {
		// Todo 15: during maintenance, an update or a handoff nothing is sent and the accounts session stays closed; resume() runs it.
		const busy = await this.deps.busy();
		if (busy !== null) {
			this.pickDeferred = true;
			this.deps.log(`accounts model handoff deferred: accounts busy (${busy})`);
			return;
		}
		this.pickDeferred = false;
		const listed = await this.deps.rpc.command<{ sessions?: Row[] }>("list_sessions", { include_workers: true });
		const waiting: { session: { sessionId: string; durableSessionId: unknown }; role: string }[] = [];
		for (const row of listed.sessions ?? []) {
			const role = (row.context as Row | undefined)?.zgw_role;
			if (row.status !== "open" || (role !== "main" && role !== "work") || typeof row.sessionId !== "string") continue;
			const state = await this.deps.rpc.command<{ model?: unknown } | undefined>("get_state", { sessionId: row.sessionId });
			if (modelOf(state?.model) === null) waiting.push({ session: { sessionId: row.sessionId, durableSessionId: row.durableSessionId }, role });
		}
		const saved = parseModel(this.deps.savedModel?.() ?? null);
		let pick: Model | null | undefined;
		for (const { session, role } of waiting) {
			const { sessionId } = session;
			let wanted = saved !== null && await this.offers(sessionId, saved) ? saved : null;
			// Verifier finding 1: the engine's pick needs a reopened accounts session, and closing it under a running login would send
			// that login's later answers and cancel to a session that does not run it. completeLogin hands off again at the login's end.
			if (wanted === null && pick === undefined && this.loginHoldsSession()) {
				this.pickDeferred = true;
				this.deps.log("accounts model handoff deferred: a login is running");
				return;
			}
			wanted ??= pick === undefined ? (pick = await this.enginePick()) : pick;
			if (wanted === null) {
				this.deps.log(`accounts model handoff: no usable model for ${role}`);
				continue;
			}
			await whileAttached(this.deps.rpc, session, () => this.deps.rpc.command("extension_request", { sessionId, name: "zgw.set_model", data: wanted }));
			this.deps.log(`accounts_model_set ${JSON.stringify({ role, provider: wanted.provider, model: wanted.modelId })}`);
		}
	}

	private async offers(sessionId: string, model: Model): Promise<boolean> {
		const available = await this.deps.rpc.command<{ models?: Row[] }>("get_available_models", { sessionId });
		return available.models?.some((row) => row.provider === model.provider && row.id === model.modelId) === true;
	}

	/** A freshly opened accounts session shows the engine's own pick with today's accounts (contract run 3 observed it). */
	private async enginePick(): Promise<Model | null> {
		if (this.users === 0) await this.close();
		return this.use(async () => this.openedModel);
	}

	private dialog(login: Login, event: AccountsEvent): void {
		if (!DIALOGS.has(event.method) || typeof event.id !== "string") return;
		const method = event.method as LoginPrompt["method"];
		const title = typeof event.title === "string" ? event.title : "";
		// G23: a Claude re-login asks the account name; the gateway answers with the account being signed in again.
		if (login.slotId !== undefined && method === "input" && title.startsWith(CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX)) {
			void this.respond(event.id, { value: login.slotId }).catch((error: unknown) => this.deps.log(`accounts name answer failed: ${this.text(error)}`));
			return;
		}
		const options = method === "select" && Array.isArray(event.options) ? event.options.map(String) : undefined;
		const own = options === undefined ? undefined : ownAnswer(login.provider, options, login.oneMore === true);
		if (own !== undefined) {
			void this.respond(event.id, { value: own }).catch((error: unknown) => this.deps.log(`accounts method answer failed: ${this.text(error)}`));
			return;
		}
		login.prompt = {
			dialogId: event.id, method, title,
			...(typeof event.message === "string" ? { message: event.message } : {}),
			...(typeof event.placeholder === "string" ? { placeholder: event.placeholder } : {}),
			...(options === undefined ? {} : { options }),
			secret: method === "input" || method === "editor",
		};
		login.phase = "prompt";
		this.changed();
	}

	private finish(login: Login, outcome: { phase: LoginPhase; error?: string; message?: string }, keepRecord = false): void {
		login.phase = outcome.phase;
		login.prompt = undefined;
		if (outcome.error !== undefined) login.error = outcome.error;
		if (outcome.message) login.message = outcome.message;
		login.stopDeadline?.();
		login.ended.resolve();
		if (!keepRecord) this.deps.settings.delete(LOGIN_SETTING);
		this.record(login.owner, login.provider, "login", outcome.phase === "failed" ? outcome.error ?? "failed" : outcome.phase);
		this.changed();
	}

	private runDeferredPick(): void {
		if (!this.pickDeferred) return;
		this.pickDeferred = false;
		void this.handOff();
	}

	private expire(login: Login): void {
		if (this.login !== login || !RUNNING.has(login.phase)) return;
		this.finish(login, { phase: "failed", error: "deadline" });
		void this.sendCancel(login.provider).then(() => this.release());
	}

	private async cancelRunning(login: Login): Promise<void> {
		if (await this.sendCancel(login.provider)) await login.ended.promise;
		else this.finish(login, { phase: "failed", error: "cancelled" });
	}

	private async reconcile(): Promise<void> {
		const raw = this.deps.settings.get(LOGIN_SETTING);
		if (raw === null) return;
		const saved = savedLogin(raw);
		if (saved === null) {
			this.deps.settings.delete(LOGIN_SETTING);
			return;
		}
		if (this.login === null) {
			const ended = Promise.withResolvers<void>();
			ended.resolve();
			this.login = { provider: saved.provider, owner: saved.owner, phase: "interrupted", error: "gateway_restarted", ended };
			this.record(saved.owner, saved.provider, "login", "interrupted");
		}
		try {
			// Reopening the same session path takes back the dialogs the bridge kept for this gateway (bridge.ts:286-300);
			// the cancel releases them, and the provider list re-reads what the interrupted login left.
			await this.use(async (sessionId) => {
				await this.deps.rpc.command("login_cancel", { sessionId, provider: saved.provider });
				await this.rows(sessionId);
			});
			this.deps.settings.delete(LOGIN_SETTING);
		} catch (error) {
			this.deps.log(`accounts reconcile failed: ${this.text(error)}`);
		}
		this.changed();
	}

	private async change<T>(owner: LoginOwner, provider: string, action: string, run: (sessionId: string) => Promise<T>, secretInput = false): Promise<T> {
		await this.refuseBusy();
		try {
			const result = await this.use(run, secretInput);
			this.record(owner, provider, action, "ok");
			this.changed();
			this.deps.onAccountsChanged?.();
			return result;
		} catch (error) {
			const failure = error as AccountsError;
			this.record(owner, provider, action, failure.code);
			throw failure;
		}
	}

	private async session(): Promise<string> {
		if (this.sessionId !== null) return this.sessionId;
		this.opening ??= this.open().finally(() => { this.opening = null; });
		return this.opening;
	}

	private async open(): Promise<string> {
		// An open while the last close still finalizes would join the closing session and leave it half closed.
		await this.closing;
		// Follow-up 20: the accounts session is never opened during maintenance, an update or a handoff; it would block the hold.
		const busy = await this.deps.busy();
		if (busy !== null) throw new AccountsError("accounts_busy", 409, busy);
		mkdirSync(this.deps.dir, { recursive: true });
		const opened = await this.deps.rpc.command<{ sessionId: string; attached?: boolean; state?: { model?: unknown } }>("open_session", { cwd: this.deps.dir, sessionPath: join(this.deps.dir, "session.jsonl") });
		this.openedModel = modelOf(opened.state?.model);
		this.held = opened.attached === true ? await this.attachments(opened.sessionId) : 1;
		this.sessionId = opened.sessionId;
		return opened.sessionId;
	}

	/**
	 * The bridge keeps a gateway's link, and so its attachment, across a gateway restart; reopening the same path on that link
	 * attaches again (`attached: true`). Only this gateway opens this path, so every attachment is its own to close.
	 */
	private async attachments(sessionId: string): Promise<number> {
		const listed = await this.deps.rpc.command<{ sessions?: Row[] }>("list_sessions", { include_workers: true });
		const count = listed.sessions?.find((row) => row.sessionId === sessionId)?.attachments;
		return typeof count === "number" ? Math.max(1, count) : 1;
	}

	private async use<T>(run: (sessionId: string) => Promise<T>, secretInput = false): Promise<T> {
		this.users += 1;
		try {
			return await run(await this.session());
		} catch (error) {
			throw error instanceof AccountsError ? error : this.engineError(error, secretInput);
		} finally {
			this.users -= 1;
			await this.release();
		}
	}

	/**
	 * Closes the session once no operation and no login uses it (todo 1 fact 1d). Every finished login ends here, so a model pick
	 * it deferred runs now that nothing holds the session (verifier finding 2). Quiesce closes without this (maintenance, an update
	 * or a handoff follows, and reopening the session would block it); a lost engine link runs it on engine ready.
	 */
	private async release(): Promise<void> {
		if (this.users > 0 || this.running() !== null) return;
		await this.close();
		this.runDeferredPick();
	}

	private async close(): Promise<void> {
		// Follow-up 20: a session still opening is closed once it is open; otherwise quiesce returned first and the session opened
		// under the maintenance hold that followed (gate 2, maintenance-guard: native_owner_unverified).
		await this.opening?.catch(() => undefined);
		const sessionId = this.sessionId;
		if (sessionId === null) {
			await this.closing;
			return;
		}
		this.sessionId = null;
		const held = this.held;
		const closing = (async () => {
			try {
				for (let released = 0; released < held; released++) await this.deps.rpc.command("close_session", { sessionId });
			} catch (error) {
				this.deps.log(`accounts session close failed: ${this.text(error)}`);
			}
		})();
		this.closing = closing;
		await closing;
		if (this.closing === closing) this.closing = null;
		this.changed();
	}

	private async sendCancel(provider: string): Promise<boolean> {
		const sessionId = this.sessionId;
		if (sessionId === null) return false;
		try {
			await this.deps.rpc.command("login_cancel", { sessionId, provider });
			return true;
		} catch (error) {
			this.deps.log(`accounts login cancel failed: ${this.text(error)}`);
			return false;
		}
	}

	private async respond(dialogId: string, answer: { value: string } | { cancelled: true }): Promise<void> {
		try {
			await this.deps.rpc.command("extension_ui_response", { uiRequestId: dialogId, sessionId: this.sessionId, ...answer });
		} catch (error) {
			throw this.engineError(error, true);
		}
	}

	private async rows(sessionId: string): Promise<ProviderRow[]> {
		return (await this.deps.rpc.command<{ providers?: ProviderRow[] }>("get_auth_providers", { sessionId })).providers ?? [];
	}

	private async accountRows(sessionId: string, provider: string): Promise<Row[]> {
		return (await this.deps.rpc.command<{ accounts?: Row[] }>("get_provider_accounts", { sessionId, provider })).accounts ?? [];
	}

	private loginHoldsSession(): boolean {
		const login = this.running();
		return login !== null && login.ending !== true;
	}

	private running(): Login | null {
		const login = this.login;
		return login !== null && RUNNING.has(login.phase) ? login : null;
	}

	private snapshot(login: Login): LoginView {
		return {
			provider: login.provider, phase: login.phase,
			...(login.slotId === undefined ? {} : { slotId: login.slotId }),
			...(login.url === undefined ? {} : { url: login.url }),
			...(login.progress === undefined ? {} : { progress: login.progress }),
			...(login.prompt === undefined ? {} : { prompt: { ...login.prompt } }),
			...(login.method === undefined ? {} : { method: login.method }),
			...(login.opened === undefined ? {} : { opened: login.opened }),
			...(login.seen === undefined ? {} : { seen: login.seen }),
			...(login.error === undefined ? {} : { error: login.error }),
			...(login.message === undefined ? {} : { message: login.message }),
		};
	}

	private async refuseBusy(): Promise<void> {
		const reason = await this.deps.busy();
		if (reason !== null) throw new AccountsError("accounts_busy", 409, reason);
	}

	private engineError(error: unknown, secretInput: boolean): AccountsError {
		return new AccountsError("engine_error", 502, secretInput ? undefined : this.deps.sanitize(this.rawText(error)) ?? undefined);
	}

	private rawText(error: unknown): string {
		return error instanceof Error ? error.message : String(error);
	}

	private text(error: unknown): string {
		if (error instanceof AccountsError) return error.detail ?? error.code;
		return this.deps.sanitize(this.rawText(error)) ?? "unknown";
	}

	/** IS-8 / G13: one non-secret gateway.log line per account change. */
	private record(owner: LoginOwner, provider: string, action: string, outcome: string): void {
		this.deps.log(`accounts_change ${JSON.stringify({ surface: owner.surface, ...(owner.deviceId === null ? {} : { device: owner.deviceId }), provider, action, outcome })}`);
	}

	private changed(): void {
		this.deps.onChange?.();
	}
}
