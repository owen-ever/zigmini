import { createHash, randomUUID } from "node:crypto";

// 294 C7: server-side registry of Aside browser targets for registered agents. The model only ever sees an opaque
// targetHandle. A handle is bound to the local host, the confirmed CLI account, the CDP targetId (the official CLI
// exposes no other tab generation token, so a recreated tab gets a new targetId and never inherits a handle), the
// allowed origin, and the owning agent incarnation. Borrowed tabs are open tabs the agent listed (list_tabs); owned tabs
// are opened by the adapter and closed by it.

export type AsideOperation = "list_tabs" | "open_owned" | "read" | "screenshot" | "navigate_owned" | "click" | "fill" | "close_owned";
export type AsidePermission = "browser.aside.read" | "browser.aside.control";

export type AsideRequest =
	| { readonly operation: "list_tabs" }
	| { readonly operation: "open_owned"; readonly url: string }
	| { readonly operation: "read" | "screenshot" | "close_owned"; readonly targetHandle: string }
	| { readonly operation: "navigate_owned"; readonly targetHandle: string; readonly url: string }
	| { readonly operation: "click"; readonly targetHandle: string; readonly snapshotRevision: string; readonly ref: string }
	| { readonly operation: "fill"; readonly targetHandle: string; readonly snapshotRevision: string; readonly ref: string; readonly text: string };

export type AsideRefusal =
	| "invalid_input" | "protected_target" | "unknown_target" | "target_closed" | "target_suspended" | "target_changed"
	| "origin_changed" | "account_changed" | "target_identity_unclear" | "borrowed_target" | "stale_ref" | "excluded_frame"
	| "permission_denied" | "aside_cli_unavailable" | "aside_output_invalid" | "aside_failed" | "stopped";

export interface AsideTarget {
	readonly handle: string;
	readonly kind: "borrowed" | "owned";
	readonly host: string;
	readonly account: string;
	readonly targetId: string;
	origin: string;
	readonly agentId: string;
	readonly incarnation: number;
	state: "active" | "suspended" | "closed";
	snapshotRevision: string | null;
}

export interface CleanupReceipt {
	readonly handle: string;
	readonly targetId: string;
	readonly reason: string;
	readonly outcome: "closed" | "close_failed" | "kept_borrowed";
	readonly at: string;
}

const FIELDS: Record<AsideOperation, readonly string[]> = {
	list_tabs: [],
	open_owned: ["url"],
	read: ["targetHandle"],
	screenshot: ["targetHandle"],
	close_owned: ["targetHandle"],
	navigate_owned: ["targetHandle", "url"],
	click: ["targetHandle", "snapshotRevision", "ref"],
	fill: ["targetHandle", "snapshotRevision", "ref", "text"],
};
const TEXT_LIMIT = 4000;

/** Validates the model input as the closed union. Any extra key (code, selector, account, host, ...) is refused. */
export function parseAsideRequest(input: unknown): AsideRequest | { readonly refused: "invalid_input" } {
	if (!input || typeof input !== "object" || Array.isArray(input)) return { refused: "invalid_input" };
	const record = input as Record<string, unknown>;
	const operation = record.operation;
	if (typeof operation !== "string" || !Object.hasOwn(FIELDS, operation)) return { refused: "invalid_input" };
	const fields = FIELDS[operation as AsideOperation];
	for (const key of Object.keys(record)) if (key !== "operation" && !fields.includes(key)) return { refused: "invalid_input" };
	for (const key of fields) {
		const value = record[key];
		if (typeof value !== "string" || value.length === 0) return { refused: "invalid_input" };
		if (key === "text" ? value.length > TEXT_LIMIT : value.length > 2048) return { refused: "invalid_input" };
	}
	return record as unknown as AsideRequest;
}

export function permissionFor(operation: AsideOperation): AsidePermission {
	return operation === "list_tabs" || operation === "read" || operation === "screenshot" ? "browser.aside.read" : "browser.aside.control";
}

/** Normalized http(s) origin, or null for anything else (about:, chrome:, file:, data:, javascript:, aside:, ...). */
export function originOf(url: string): string | null {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
	return parsed.origin;
}

/**
 * A credential page, matched on a URL's path and hash route (`pathname + hash`) decoded up to three times so `%6Cogin` and `%256Cogin`
 * are `login` too. A page file (`/login.html`, `/login.php`), path parameters (`/login;jsessionid=1`) and a hash route (`#/login`) count.
 * Self-contained on purpose: host/omo-bridge/agent-aside.ts embeds this function's source in its browser scripts, so the in-page check
 * before any page access applies this same rule (agent isolation todo 20).
 */
export function credentialPath(pathAndHash: string): boolean {
	let path = pathAndHash;
	for (let round = 0; round < 3; round++) {
		try { path = decodeURIComponent(path); } catch { break; }
	}
	return /\/(login|signin|sign-in|logout|password|passwords|oauth|authorize|2fa|mfa|security|credentials?)(\.(html?|php|aspx?|jsp|cgi|do))?([/?;#]|$)/i.test(path);
}

/**
 * Local names and every spelling of a loopback or unspecified address. The URL parser has already turned numeric and hex IPv4 forms
 * into dotted ones and IPv4-mapped IPv6 into `::ffff:7f00:1`; a trailing dot names the same host.
 */
function loopbackHost(hostname: string): boolean {
	const host = hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
	if (host === "localhost" || [".localhost", ".local", ".internal"].some((suffix) => host.endsWith(suffix))) return true;
	if (/^127\.\d+\.\d+\.\d+$/.test(host) || host === "0.0.0.0" || host === "::1" || host === "::") return true;
	const mapped = /^::ffff:([0-9a-f]+):[0-9a-f]+$/.exec(host);
	if (mapped === null) return false;
	const high = Number.parseInt(mapped[1] as string, 16);
	return high >> 8 === 0x7f || high === 0;
}

/** The host without a trailing dot, so `gw.example.` is the gateway `gw.example` too. */
const bareHost = (url: URL): string => url.hostname.replace(/\.$/, "");

/** A gateway origin entry with this port protects its host on every scheme and port (a proxy name in front of the gateway). */
export const ANY_PORT = "0";
export const anyPortOrigin = (name: string): string => `http://${name.includes(":") ? `[${name}]` : name}:${ANY_PORT}`;

const portOf = (url: URL): number => Number(url.port || (url.protocol === "https:" ? 443 : 80));

/**
 * Gateway origins, any loopback or local spelling on a gateway port, and credential pages are never model targets. `gatewayOrigins` are
 * the gateway's own origins (every name this Mac answers to, on every port the gateway serves); their ports are the gateway ports.
 * Agent isolation todo 20 (operator decision 2026-12-01): a loopback address on another port (a local development server) is allowed.
 */
export function isProtectedUrl(url: string, gatewayOrigins: readonly string[]): boolean {
	if (originOf(url) === null) return true;
	const parsed = new URL(url);
	const host = bareHost(parsed);
	const port = portOf(parsed);
	// Verifier V2-1: a gateway origin is its host and port on http and https (Tailscale Serve and other proxies answer https).
	for (const entry of gatewayOrigins) {
		const gateway = new URL(entry);
		if (bareHost(gateway) === host && (gateway.port === ANY_PORT || portOf(gateway) === port)) return true;
	}
	const gatewayPort = gatewayOrigins.some((gateway) => portOf(new URL(gateway)) === port);
	return (gatewayPort && loopbackHost(parsed.hostname)) || credentialPath(parsed.pathname + parsed.hash);
}

/** A main-document ref the host produced (e<n>). Frame-prefixed refs (f<n>e<n>) are iframe content and are refused. */
export function classifyRef(ref: string): "main" | "frame" | "invalid" {
	if (/^e\d{1,5}$/.test(ref)) return "main";
	if (/^f\d{1,5}e\d{1,5}$/.test(ref)) return "frame";
	return "invalid";
}

export interface Observation {
	readonly targetId: string;
	readonly url: string;
	readonly account: string;
}

/** Compares what the CLI reported with the bound target. Checked before and after every read and action. */
export function checkObservation(target: AsideTarget, observed: Observation): "ok" | "target_changed" | "origin_changed" | "account_changed" {
	if (observed.account !== target.account) return "account_changed";
	if (observed.targetId !== target.targetId) return "target_changed";
	if (originOf(observed.url) !== target.origin) return "origin_changed";
	return "ok";
}

export function snapshotRevision(targetId: string, url: string, elements: readonly string[]): string {
	return createHash("sha256").update(JSON.stringify([targetId, url, elements])).digest("hex").slice(0, 16);
}

export class AsideTargetRegistry {
	private readonly targets = new Map<string, AsideTarget>();
	readonly receipts: CleanupReceipt[] = [];

	constructor(private readonly now: () => Date = () => new Date()) {}

	/**
	 * Binds an open tab the agent listed (list_tabs). The tool permission covers it; protected tabs are never bound. Only the
	 * handle and the tab's title and address go to the model.
	 */
	designate(input: { host: string; account: string; targetId: string; url: string; agentId: string; incarnation: number;
		gatewayOrigins: readonly string[] }): AsideTarget | { readonly refused: AsideRefusal } {
		if (!input.account || !input.targetId || !input.host) return { refused: "target_identity_unclear" };
		if (isProtectedUrl(input.url, input.gatewayOrigins)) return { refused: "protected_target" };
		return this.add("borrowed", input);
	}

	/** The active target of this agent incarnation for one tab under one account, so a new listing keeps its handle. */
	find(input: { account: string; targetId: string; agentId: string; incarnation: number }): AsideTarget | null {
		for (const target of this.targets.values()) {
			if (target.state === "active" && target.account === input.account && target.targetId === input.targetId &&
				target.agentId === input.agentId && target.incarnation === input.incarnation) return target;
		}
		return null;
	}

	registerOwned(input: { host: string; account: string; targetId: string; url: string; agentId: string; incarnation: number }): AsideTarget {
		return this.add("owned", input);
	}

	private add(kind: AsideTarget["kind"], input: { host: string; account: string; targetId: string; url: string; agentId: string; incarnation: number }): AsideTarget {
		const origin = originOf(input.url);
		if (origin === null) throw new Error("aside_target_origin_invalid");
		const target: AsideTarget = { handle: `ash_${randomUUID()}`, kind, host: input.host, account: input.account, targetId: input.targetId, origin,
			agentId: input.agentId, incarnation: input.incarnation, state: "active", snapshotRevision: null };
		this.targets.set(target.handle, target);
		return target;
	}

	/** The target for this agent incarnation, or why it cannot be used. Another agent's handle is unknown to this one. */
	resolve(handle: string, agentId: string, incarnation: number): AsideTarget | { readonly refused: AsideRefusal } {
		const target = this.targets.get(handle);
		if (!target || target.agentId !== agentId || target.incarnation !== incarnation) return { refused: "unknown_target" };
		if (target.state === "closed") return { refused: "target_closed" };
		if (target.state === "suspended") return { refused: "target_suspended" };
		return target;
	}

	/** Keeps the record and marks it suspended; a new selection is needed to continue. */
	suspend(target: AsideTarget): void {
		target.state = "suspended";
		target.snapshotRevision = null;
	}

	recordClose(target: AsideTarget, reason: string, outcome: CleanupReceipt["outcome"]): void {
		if (outcome === "closed") target.state = "closed";
		this.receipts.push({ handle: target.handle, targetId: target.targetId, reason, outcome, at: this.now().toISOString() });
	}

	ownedActive(agentId: string): AsideTarget[] {
		return [...this.targets.values()].filter((target) => target.agentId === agentId && target.kind === "owned" && target.state !== "closed");
	}

	borrowed(agentId: string): AsideTarget[] {
		return [...this.targets.values()].filter((target) => target.agentId === agentId && target.kind === "borrowed");
	}
}

