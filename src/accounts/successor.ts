// Improvement 1061: the engine signs a ChatGPT account in again only the way it was signed in before. To change the way, the new sign-in
// comes beside the account; this finds it in the engine's auth.json and says what it takes over. It also reads the plan of an account.
// Tokens and mail addresses are only compared here; none of them leaves this module.
import { createHash } from "node:crypto";
import { jwtClaims, record } from "../usage.ts";
import { CHATGPT_PROVIDER, CHATGPT_ROUTES } from "./engine-methods.ts";

type Stored = Readonly<Record<string, unknown>>;

/** The account to replace, and what was stored before the new sign-in. */
export interface Replaced {
	readonly account: Stored;
	readonly tokens: ReadonlySet<unknown>;
	readonly names: ReadonlySet<unknown>;
}

export interface Successor {
	readonly account: Stored;
	readonly name: string;
	/** False when the engine renewed an account that was there before. */
	readonly added: boolean;
	/** The account before was the pinned one. */
	readonly pinned: boolean;
	/** The user's own order with the new account in the old one's place; null when that order doesn't name the old one. */
	readonly order: readonly string[] | null;
}

function entryOf(auth: unknown): Stored {
	return record(record(auth)?.[CHATGPT_PROVIDER]) ?? {};
}

export function chatgptAccounts(auth: unknown): readonly Stored[] {
	const entry = entryOf(auth);
	return Array.isArray(entry.accounts) ? entry.accounts.map((account) => record(account) ?? {}) : [{ ...entry, name: "default" }];
}

export function isNewer(account: Stored | undefined): boolean {
	return account?.route === CHATGPT_ROUTES.siwc.id;
}

function claimsOf(account: Stored, name: string): Stored | null {
	return typeof account.access === "string" ? record(jwtClaims(account.access)?.[`https://api.openai.com/${name}`]) : null;
}

/** The plan as OpenAI names it in the token of an older-way account. The newer way's token doesn't name one (developers.openai.com/siwc, token reference). */
export function planOf(account: Stored): unknown {
	return isNewer(account) ? undefined : claimsOf(account, "auth")?.chatgpt_plan_type;
}

/** The engine keeps the mail address of a newer-way account beside its token; the older way has it in the token. */
function personOf(account: Stored): string | null {
	const mail = isNewer(account) ? account.email : claimsOf(account, "profile")?.email;
	return typeof mail === "string" && mail !== "" ? mail.toLowerCase() : null;
}

export function replaced(auth: unknown, name: string): Replaced | undefined {
	const accounts = chatgptAccounts(auth);
	const account = accounts.find((candidate) => candidate.name === name);
	return account === undefined ? undefined : { account, tokens: new Set(accounts.map(({ access }) => access)), names: new Set(accounts.map((candidate) => candidate.name)) };
}

/**
 * The new sign-in when it is surely the same person's: exactly one account of the other way has a token that wasn't there before, and it
 * has the mail address of the account before. Null otherwise, and then both accounts stay: a browser can be signed in to ChatGPT as
 * somebody else, and that must not cost the user the account before.
 */
export function successor(auth: unknown, before: Replaced): Successor | null {
	const added = chatgptAccounts(auth).filter((candidate) => isNewer(candidate) !== isNewer(before.account) && !before.tokens.has(candidate.access));
	const [account] = added;
	const person = personOf(before.account);
	if (account === undefined || added.length > 1 || typeof account.name !== "string" || person === null || personOf(account) !== person) return null;
	const entry = entryOf(auth);
	const order: readonly unknown[] = Array.isArray(entry.order) ? entry.order : [];
	const old = before.account.name;
	return {
		account, name: account.name, added: !before.names.has(account.name), pinned: entry.pinned === old,
		order: order.includes(old) ? order.filter((other) => other !== account.name).map((other) => String(other === old ? account.name : other)) : null,
	};
}

const SETTING = "accounts.chatgpt.newerWay";
/** More accounts than anybody has; the oldest notes of removed ones go. */
const KEPT = 50;

/**
 * The newer-way accounts whose plan is known to need that way. Their own token doesn't name the plan, so it is noted when the older way
 * told it. The note is a hash of the client ID that OpenAI issued for the account.
 */
export class NewerWayAccounts {
	constructor(private readonly settings: { get(key: string): string | null; set(key: string, value: string): void }) {}

	private notes(): readonly string[] {
		return JSON.parse(this.settings.get(SETTING) ?? "[]") as string[];
	}

	has(clientId: unknown): boolean {
		return typeof clientId === "string" && this.notes().includes(noteOf(clientId));
	}

	add(clientId: unknown): void {
		if (typeof clientId !== "string" || this.has(clientId)) return;
		this.settings.set(SETTING, JSON.stringify([...this.notes(), noteOf(clientId)].slice(-KEPT)));
	}
}

function noteOf(clientId: string): string {
	return createHash("sha256").update(clientId).digest("hex").slice(0, 16);
}
