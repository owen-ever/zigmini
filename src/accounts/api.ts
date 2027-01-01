// Web onboarding todo 4 (plan web-onboarding-login): the HTTP routes over the accounts service (src/accounts/service.ts) for
// three caller classes. The Mac web (`macOnly`, src/owner-guard.ts) reads and changes everything; an approved phone on the app
// listener (the app gate, src/enroll.ts appPortGate) views, signs in with the methods that need no Mac-local browser callback
// (plan D6), pins an account (work d682191c), tests one (improvement 903) and removes one (improvement 913); everyone the host guard
// admits, the remote web front host included, reads only GET /api/accounts/status. A device-code-only provider is refused on every
// surface (plan D5: the engine does not send the user code over RPC).
// Every POST body is read once; every answer is no-store; a key is never echoed, only the engine's keyHint.
import type { AccessRecord } from "../cli/access.ts";
import { message } from "../cli/messages.ts";
import { type AccountsHealth, accountsHealth } from "../model-accounts.ts";
import { say, type Text } from "../server-text.ts";
import {
	CHATGPT_LOGIN_METHODS, CHATGPT_PROVIDER, CHATGPT_ROUTES, CLAUDE_LOGIN_METHODS, CLAUDE_PROVIDER, DEVICE_CODE_ONLY_PROVIDERS, NEWER_WAY_OPEN, newerWayRefused,
	terminalOnly,
} from "./engine-methods.ts";
import type { AccountsService } from "./service.ts";
import { AccountsError, type AccountsStatus, type LoginAnswer, type LoginOwner, type LoginView } from "./types.ts";

export const ACCOUNTS_PATH = "/api/accounts";
export const APP_ACCOUNTS_PATH = "/api/app/accounts";
export const ACCOUNTS_STATUS_PATH = "/api/accounts/status";

/**
 * Plan todo 4 / D6: per provider, the select labels a phone may answer, in preference order. Claude: copy code (the phone pastes
 * the code it is shown). ChatGPT: the browser method of the legacy route, which takes the pasted final browser address (todo 1
 * fact 5), and before it the newer route while the user picks the way. Every other provider needs the Mac.
 */
export const PHONE_METHODS: Readonly<Record<string, readonly string[]>> = {
	[CLAUDE_PROVIDER]: [CLAUDE_LOGIN_METHODS.copyCode.label],
	[CHATGPT_PROVIDER]: [...(NEWER_WAY_OPEN ? [CHATGPT_ROUTES.siwc.label] : []), CHATGPT_LOGIN_METHODS.browser.label],
};

const REFUSALS: Readonly<Record<string, Text>> = {
	// The phone's text: the Mac's one names the terminal command (deviceCodeRefusal), which holds folder paths of this Mac.
	device_code_unsupported: {
		en: "This sign-in needs a device code, which only the terminal on the Mac can finish for now. The gateway web page on the Mac shows how, under Settings > Model accounts.",
		ko: "이 로그인은 기기 코드가 필요해서 지금은 맥의 터미널에서만 끝낼 수 있습니다. 방법은 맥의 게이트웨이 웹 화면에서 설정 > 모델 계정에 나옵니다.",
		windows: {
			en: "This sign-in needs a device code, which only the terminal on the PC can finish for now. The gateway web page on the PC shows how, under Settings > Model accounts.",
			ko: "이 로그인은 기기 코드가 필요해서 지금은 PC의 터미널에서만 끝낼 수 있습니다. 방법은 PC의 게이트웨이 웹 화면에서 설정 > 모델 계정에 나옵니다.",
		},
	},
	mac_only_method: { en: "This sign-in method needs the gateway web page on the Mac", ko: "이 로그인 방식은 맥의 게이트웨이 웹 화면에서만 됩니다",
		windows: { en: "This sign-in method needs the gateway web page on the PC", ko: "이 로그인 방식은 PC의 게이트웨이 웹 화면에서만 됩니다" } },
	// Improvement 1061: the gateway picks the way by itself now, so a press on Sign in is all that is left to do.
	sign_in_way_off: {
		en: "ChatGPT sign-in works without this choice now. Load this screen again and press Sign in next to ChatGPT. The address to sign in at comes right away.",
		ko: "이제 ChatGPT 로그인에서는 이 방식을 고르지 않습니다. 화면을 새로 고친 뒤 ChatGPT의 로그인을 누르세요. 로그인할 주소가 바로 나옵니다.",
	},
	key_needs_secure_link: {
		en: "API keys are accepted from a phone over Tailscale or your own domain. With Home Wi-Fi only, enter the key on the Mac.",
		ko: "API 키는 폰이 Tailscale이나 자기 도메인으로 연결했을 때만 받습니다. 집 Wi-Fi만을 쓰면 맥에서 입력하세요.",
		windows: {
			en: "API keys are accepted from a phone over Tailscale or your own domain. With Home Wi-Fi only, enter the key on the PC.",
			ko: "API 키는 폰이 Tailscale이나 자기 도메인으로 연결했을 때만 받습니다. 집 Wi-Fi만을 쓰면 PC에서 입력하세요.",
		},
	},
};

export type AccountsApiService = Pick<AccountsService,
	"providers" | "accounts" | "offersOneMore" | "status" | "startLogin" | "view" | "answer" | "cancelLogin" | "markOpened" | "markSeen" | "setApiKey" | "logout" | "pin" | "remove" | "reset" | "order" | "test">;

export interface AccountsApiDeps {
	readonly service: AccountsApiService;
	/** The Mac-only rule for the trusted listener (src/owner-guard.ts macOnly). */
	readonly macOnly: (req: Request) => Promise<Response | null>;
	/** The device check of the app port the request came through (src/enroll.ts appPortGate). */
	readonly appGate: (headers: Headers, encrypted: boolean) => { readonly device: { readonly id: string } } | { readonly status: number; readonly error: string };
	/** The saved app access (src/cli/access.ts readAccess), read per request. */
	readonly access: () => AccessRecord | null | "invalid";
	/** The accounts service's busy reason (maintenance, update, handoff): reads then never reopen the accounts session. */
	readonly busy: () => Promise<string | null>;
	readonly ready: () => boolean;
	/** gateway.log: a failed status read (follow-up 20: the status route is the read that keeps the notice current). */
	readonly log: (line: string) => void;
	/** The terminal command that starts the engine on this Mac (src/cli/setup.ts loginCommand). It holds folder paths, so only the Mac gets it. */
	readonly loginCommand: () => Promise<string>;
	/** Tests add their fake provider; the gateway uses PHONE_METHODS. */
	readonly phoneMethods?: Readonly<Record<string, readonly string[]>>;
}

type Body = Record<string, unknown>;
type Handler = (owner: LoginOwner, body: Body) => Promise<unknown>;
interface Route { readonly GET?: Handler; readonly POST?: Handler }

const MAC: LoginOwner = { surface: "mac", deviceId: null };
const OK = { ok: true } as const;

function within(path: string, prefix: string): boolean {
	return path === prefix || path.startsWith(`${prefix}/`);
}

export function accountsRoute(path: string): boolean {
	return within(path, ACCOUNTS_PATH) || within(path, APP_ACCOUNTS_PATH);
}

/** Plan D6: a phone sends a key only over Tailscale or an https domain, never with home Wi-Fi, encrypted or not (src/cli/access.ts). */
function secureLink(access: AccessRecord | null | "invalid"): boolean {
	if (access === null || access === "invalid") return false;
	return access.choice === "tailscale" || (access.choice === "domain" && access.url.startsWith("https://"));
}

function reply(body: unknown, status = 200): Response {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function failure(error: AccountsError): Response {
	return reply({ ok: false, error: error.code, ...(error.detail === undefined ? {} : { message: error.detail }) }, error.status);
}

function refusal(code: keyof typeof REFUSALS): AccountsError {
	return new AccountsError(code, 409, say(REFUSALS[code]!));
}

async function readBody(req: Request): Promise<Body> {
	const raw = await req.text();
	let value: unknown;
	try {
		value = raw === "" ? {} : JSON.parse(raw);
	} catch {
		throw new AccountsError("invalid_json", 400);
	}
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new AccountsError("invalid_json", 400);
	return value as Body;
}

function text(body: Body, field: string): string {
	const value = body[field];
	if (typeof value !== "string" || value === "") throw new AccountsError("invalid_request", 400, field);
	return value;
}

function optionalText(body: Body, field: string): string | undefined {
	return body[field] === undefined ? undefined : text(body, field);
}

function nameOrNull(body: Body): string | null {
	return body.name === null ? null : text(body, "name");
}

function names(body: Body): readonly string[] | null {
	const value = body.names;
	if (value === null) return null;
	if (!Array.isArray(value) || !value.every((name) => typeof name === "string" && name !== "")) throw new AccountsError("invalid_request", 400, "names");
	return value as string[];
}

/** G24: the outcome of an account test; the engine's provider diagnostics (`message`, the provider's own words) stay out. */
function checkView(check: unknown): Record<string, unknown> | null {
	if (typeof check !== "object" || check === null) return null;
	const row = check as Record<string, unknown>;
	const view: Record<string, unknown> = {};
	for (const key of ["model", "outcome", "reason", "status", "at"]) if (row[key] !== undefined) view[key] = row[key];
	return view;
}

export class AccountsApi {
	private readonly phoneMethods: Readonly<Record<string, readonly string[]>>;
	private known: AccountsStatus | null = null;
	private stale = true;
	private reading: Promise<AccountsStatus | null> | null = null;

	constructor(private readonly deps: AccountsApiDeps) {
		this.phoneMethods = deps.phoneMethods ?? PHONE_METHODS;
	}

	/**
	 * Pin one account (`name`), or clear the pin (`name: null`): the engine's own account_pin, the same as `/claude-account pin|unpin`,
	 * `/gpt-account` and `/account <provider>`. Work d682191c: the phone pins too; the request carries only a provider and an account
	 * name, no secret, and the phone could already sign in and add accounts.
	 */
	private readonly pinRoute: Route = {
		POST: async (owner, body) => {
			await this.deps.service.pin(owner, text(body, "provider"), nameOrNull(body));
			return OK;
		},
	};

	/**
	 * Test one account with one short request of its allowance (`test_provider_account`). Improvement 903 (operator request): the phone
	 * tests too, as with the pin; the request carries only a provider and an account name, and the answer only what checkView lets out.
	 */
	private readonly testRoute: Route = {
		POST: async (owner, body) => ({ ok: true, check: checkView(await this.deps.service.test(owner, text(body, "provider"), text(body, "name"))) }),
	};

	/**
	 * Remove one signed-in account (`account_remove`). Improvement 913 (operator request): the phone removes too, as with the pin; the
	 * request carries only a provider and an account name. A provider's API key goes by /logout, which stays on the Mac.
	 */
	private readonly removeRoute: Route = {
		POST: async (owner, body) => {
			await this.deps.service.remove(owner, text(body, "provider"), text(body, "name"));
			return OK;
		},
	};

	private readonly macRoutes: Readonly<Record<string, Route>> = {
		"": { GET: (owner) => this.listing(owner, false) },
		"/login": { GET: async (owner) => ({ login: this.deps.service.view(owner) }), POST: (owner, body) => this.start(owner, body, false) },
		"/login/answer": { POST: (owner, body) => this.answerMac(owner, body) },
		"/login/cancel": { POST: (owner) => this.cancel(owner) },
		// Work 47ca2c5d: what the Mac's page did with its login, kept in the login view because the page may load again: it opened the
		// sign-in address, and it showed the end. Neither reaches the engine. A phone has no such route: the app keeps its own screen.
		"/login/opened": { POST: async (owner) => ({ login: this.deps.service.markOpened(owner) }) },
		"/login/seen": { POST: async (owner) => ({ login: this.deps.service.markSeen(owner) }) },
		// Bug 758: read when the page opens its terminal help. Not in the status or health, which other callers read too.
		"/terminal": { GET: async () => ({ command: await this.deps.loginCommand() }) },
		"/key": { POST: (owner, body) => this.key(owner, body) },
		"/logout": { POST: async (owner, body) => { await this.deps.service.logout(owner, text(body, "provider"), optionalText(body, "slotId")); return OK; } },
		"/pin": this.pinRoute,
		"/remove": this.removeRoute,
		"/reset": { POST: async (owner, body) => { await this.deps.service.reset(owner, text(body, "provider"), text(body, "name")); return OK; } },
		"/order": { POST: async (owner, body) => { await this.deps.service.order(owner, text(body, "provider"), names(body)); return OK; } },
		"/test": this.testRoute,
	};

	/**
	 * D6: view, sign in, sign in again, cancel the phone's own login, and a key on a secure link; no order, reset or logout.
	 * Operator requests: pin and unpin too (work d682191c), the account test (improvement 903) and the removal of an account
	 * (improvement 913). D6 kept these on the Mac only as an accepted default, with no reason of its own (plan draft
	 * web-onboarding-login D6), unlike the key, which must not cross a plain home Wi-Fi link.
	 */
	private readonly phoneRoutes: Readonly<Record<string, Route>> = {
		"": { GET: (owner) => this.listing(owner, true) },
		"/login": { GET: async (owner) => ({ login: await this.phoneView(owner) }), POST: (owner, body) => this.start(owner, body, true) },
		"/login/answer": { POST: (owner, body) => this.answerPhone(owner, body) },
		"/login/cancel": { POST: (owner) => this.cancel(owner) },
		"/pin": this.pinRoute,
		"/remove": this.removeRoute,
		"/test": this.testRoute,
		"/key": {
			POST: (owner, body) => {
				if (!secureLink(this.deps.access())) throw refusal("key_needs_secure_link");
				return this.key(owner, body);
			},
		},
	};

	/** The response for an accounts route, or null for any other path. The trusted listener is the Mac's; the other one the app's. */
	async handle(req: Request, url: URL, trusted: boolean, encrypted = false): Promise<Response | null> {
		const path = url.pathname;
		if (!accountsRoute(path)) return null;
		try {
			let owner = MAC;
			if (!trusted) {
				const gate = this.deps.appGate(req.headers, encrypted);
				if ("error" in gate) return reply({ error: gate.error }, gate.status);
				owner = { surface: "device", deviceId: gate.device.id };
			}
			if (path === ACCOUNTS_STATUS_PATH) return req.method === "GET" ? reply(await this.statusView()) : reply({ error: "method_not_allowed" }, 405);
			const prefix = trusted ? ACCOUNTS_PATH : APP_ACCOUNTS_PATH;
			const route = within(path, prefix) ? (trusted ? this.macRoutes : this.phoneRoutes)[path.slice(prefix.length)] : undefined;
			if (route === undefined) return reply({ error: "not_found" }, 404);
			if (trusted) {
				const denied = await this.deps.macOnly(req);
				if (denied !== null) return denied;
			}
			const run = req.method === "GET" ? route.GET : req.method === "POST" ? route.POST : undefined;
			if (run === undefined) return reply({ error: "method_not_allowed" }, 405);
			return reply(await run(owner, req.method === "POST" ? await readBody(req) : {}));
		} catch (error) {
			if (error instanceof AccountsError) return failure(error);
			throw error;
		}
	}

	/** Marks the cached status old: an account change, a login step or an engine status change. */
	invalidate(): void {
		this.stale = true;
	}

	/**
	 * The `/api/health` field: the last known status. Follow-up 20 (C3): health is a background read and never reads itself, since a
	 * read opens the accounts session; every status read elsewhere reaches it through note().
	 */
	health(): AccountsHealth {
		return accountsHealth(this.known);
	}

	/** A status the accounts service read for anyone (src/main.ts onStatus). The cache stays stale: only a read here makes it fresh. */
	note(status: AccountsStatus): void {
		this.known = status;
	}

	private fresh(): Promise<AccountsStatus | null> {
		this.reading ??= this.refresh().finally(() => { this.reading = null; });
		return this.reading;
	}

	private async refresh(): Promise<AccountsStatus | null> {
		return !this.stale || await this.deps.busy() !== null || !this.deps.ready() ? this.known : await this.read();
	}

	private async read(): Promise<AccountsStatus> {
		this.stale = false;
		try {
			this.known = await this.deps.service.status();
			return this.known;
		} catch (error) {
			this.stale = true;
			this.deps.log(`accounts status read failed: ${error instanceof AccountsError ? error.detail ?? error.code : String(error)}`);
			throw error;
		}
	}

	private async statusView(): Promise<AccountsStatus> {
		const status = await this.fresh();
		if (status === null) {
			const busy = await this.deps.busy();
			throw busy !== null ? new AccountsError("accounts_busy", 409, busy) : new AccountsError("engine_not_ready", 503);
		}
		return { ready: status.ready, unsupported: status.unsupported, providers: status.providers.map(({ id, name, state }) => ({ id, name, state })) };
	}

	private async listing(owner: LoginOwner, phone: boolean): Promise<unknown> {
		const busy = await this.deps.busy();
		if (busy !== null) throw new AccountsError("accounts_busy", 409, busy);
		const rows: unknown[] = [];
		for (const provider of await this.deps.service.providers()) {
			const accounts = provider.configured && provider.authType === "oauth" ? await this.deps.service.accounts(provider.id) : [];
			rows.push({
				...provider, deviceCodeOnly: DEVICE_CODE_ONLY_PROVIDERS.includes(provider.id),
				...(phone ? { phoneSignIn: provider.authType === "oauth" && this.phoneMethods[provider.id] !== undefined } : {}), accounts,
			});
		}
		if (!phone) return { providers: rows, login: this.deps.service.view(owner) };
		return { providers: rows, keyAllowed: secureLink(this.deps.access()), login: await this.phoneView(owner) };
	}

	/** Bug 758: the Mac's refusal names the command that works there; a phone is sent to the Mac's web page instead. */
	private async deviceCodeRefusal(phone: boolean): Promise<AccountsError> {
		if (phone) return refusal("device_code_unsupported");
		const command = await this.deps.loginCommand();
		return new AccountsError("device_code_unsupported", 409, say({
			en: `This sign-in needs a device code, which only the terminal can finish for now. ${message("en", "loginHint", { command })}`,
			ko: `이 로그인은 기기 코드가 필요해서 지금은 터미널에서만 끝낼 수 있습니다. ${message("ko", "loginHint", { command })}`,
		}));
	}

	private async start(owner: LoginOwner, body: Body, phone: boolean): Promise<unknown> {
		const provider = text(body, "provider");
		const slotId = optionalText(body, "slotId");
		if (DEVICE_CODE_ONLY_PROVIDERS.includes(provider)) throw await this.deviceCodeRefusal(phone);
		if (phone && this.phoneMethods[provider] === undefined) throw refusal("mac_only_method");
		// Improvement 1061: the newer way starts only for an account the listing offers it to, whatever the page asks.
		const oneMore = body.oneMore === true;
		if (oneMore && !this.deps.service.offersOneMore(provider, slotId)) throw refusal("sign_in_way_off");
		const view = await this.deps.service.startLogin(provider, { ...owner, ...(slotId === undefined ? {} : { slotId }), ...(oneMore ? { oneMore } : {}) });
		return { login: phone ? await this.phoneView(owner) : view };
	}

	private answerOf(owner: LoginOwner, body: Body): { dialogId: string; answer: LoginAnswer } {
		const dialogId = text(body, "dialogId");
		if (body.cancelled === true) return { dialogId, answer: { cancelled: true } };
		if (typeof body.value !== "string") throw new AccountsError("invalid_request", 400, "value");
		if (newerWayRefused(this.deps.service.view(owner)?.provider ?? "", body.value)) throw refusal("sign_in_way_off");
		return { dialogId, answer: body.value };
	}

	/** The Mac answers every prompt except a device-code method (D5: the terminal finishes those). */
	private async answerMac(owner: LoginOwner, body: Body): Promise<unknown> {
		const { dialogId, answer } = this.answerOf(owner, body);
		const view = this.deps.service.view(owner);
		if (typeof answer === "string" && view?.prompt?.method === "select" && terminalOnly(view.provider, answer)) throw await this.deviceCodeRefusal(false);
		return { login: await this.deps.service.answer(owner, dialogId, answer) };
	}

	/** A phone answers typed prompts only; the gateway answers the method select itself (phoneView). */
	private async answerPhone(owner: LoginOwner, body: Body): Promise<unknown> {
		const { dialogId, answer } = this.answerOf(owner, body);
		if (this.deps.service.view(owner)?.prompt?.method === "select") throw refusal("mac_only_method");
		await this.deps.service.answer(owner, dialogId, answer);
		return { login: await this.phoneView(owner) };
	}

	private async cancel(owner: LoginOwner): Promise<unknown> {
		await this.deps.service.cancelLogin(owner);
		return { login: this.deps.service.view(owner) };
	}

	private async key(owner: LoginOwner, body: Body): Promise<unknown> {
		const stored = await this.deps.service.setApiKey(owner, text(body, "provider"), text(body, "key"), optionalText(body, "region"));
		return { ok: true, keyHint: stored.keyHint };
	}

	/**
	 * The phone's login view. A method select is answered here with the provider's phone-safe option; a select without one (an
	 * engine that changed its labels) cancels the login instead of leaving the phone a choice it cannot finish. While the accounts
	 * are busy the select waits.
	 */
	private async phoneView(owner: LoginOwner): Promise<LoginView | null> {
		const selecting = () => this.deps.service.view(owner)?.prompt?.method === "select";
		const busy = selecting() && await this.deps.busy() !== null;
		// Read after the wait: the login may have moved on or ended meanwhile.
		const view = this.deps.service.view(owner);
		const prompt = view?.prompt;
		if (view === null || prompt?.method !== "select" || busy) return view;
		const pick = (this.phoneMethods[view.provider] ?? []).find((label) => prompt.options?.includes(label) === true);
		try {
			if (pick === undefined) await this.deps.service.cancelLogin(owner);
			else await this.deps.service.answer(owner, prompt.dialogId, pick);
		} catch (error) {
			if (!(error instanceof AccountsError && error.code === "prompt_gone")) throw error;
		}
		return this.deps.service.view(owner);
	}
}
