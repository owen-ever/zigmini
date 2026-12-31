import { existsSync, readFileSync } from "node:fs";
import { hostname, networkInterfaces } from "node:os";
import { isIP } from "node:net";
import { join } from "node:path";
import { anyPortOrigin } from "./agent/aside-targets.ts";
import { parseTailscale, type TailscaleRun } from "./cli/access.ts";
import { foreignPage } from "./page-origin.ts";
import type { RuntimePorts } from "./runtime/paths.ts";

/**
 * Agent isolation todo 20 (verifier V20-1, operator decision 2026-12-01): the Host header check every gateway listener and the owner APIs
 * share. A page or an agent's browser that reaches the gateway under a name resolving to this Mac (DNS rebinding, a loopback alias) sends
 * that name as Host; the gateway answers it only under a name this Mac already answers to. Nothing is registered: the names come from
 * existing config and the running system.
 */

/** The Host header's name: lower-case, without brackets, port or trailing dot; null for a malformed Host. */
export function hostName(header: string): string | null {
	if (!URL.canParse(`http://${header}`)) return null;
	return new URL(`http://${header}`).hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
}

/**
 * True when the Host header is allowed: an entry `name:port` allows that exact Host (the owner APIs' web origins), an entry without a
 * port allows the name on any port (the gateway listeners).
 */
export function hostAllowed(header: string | null, allowed: ReadonlySet<string>): boolean {
	if (header === null || header === "") return false;
	if (allowed.has(header.toLowerCase())) return true;
	const name = hostName(header);
	return name !== null && allowed.has(name);
}

/** The exact `host:port` of each web origin (the tool-permission and attachment owner APIs accept only these). */
export function originHosts(origins: readonly string[]): ReadonlySet<string> {
	return new Set(origins.map((origin) => new URL(origin).host.toLowerCase()));
}

export interface MachineHostSources {
	/** The listeners' configured hosts (ZGW_HOST, ZGW_LAN_HOST); a wildcard (0.0.0.0, ::) names nothing. */
	readonly listenerHosts: readonly string[];
	/** The runtime home that holds access.json (the address setup chose for the app: Tailscale name, home Wi-Fi or the owner's domain). */
	readonly home: string;
	readonly interfaces?: () => ReturnType<typeof networkInterfaces>;
	readonly hostname?: () => string;
	/** This Mac's Tailscale DNS name (what Tailscale Serve passes as Host), already resolved; null when there is none. */
	readonly tailscale?: () => string | null;
}

/** The Tailscale name of a `tailscale status --json` run (src/cli/access.ts parseTailscale); null for no CLI, a failed run or no name. */
export function tailscaleName(run: TailscaleRun): string | null {
	if (run === null || run.code !== 0) return null;
	const parsed = parseTailscale(run.stdout, 1, "en");
	// A DNSName that is not a plain host name (spaces, a path, a bad escape) names nothing (verifier V2-5: it used to throw at startup).
	if (!("url" in parsed) || !URL.canParse(parsed.url)) return null;
	const url = new URL(parsed.url);
	return url.pathname === "/" && url.search === "" && url.hash === "" && url.username === "" ? url.hostname : null;
}

export interface GatewayHostNames {
	/** Names that reach this Mac itself: the loopback spellings, the configured listener hosts, every current interface address (home
	 * Wi-Fi, Tailscale addresses), the machine name and its `.machine` name. */
	readonly machine: Set<string>;
	/** Names that reach the gateway through a proxy in front of its web port and are not machine names: the Tailscale DNS name (Tailscale
	 * Serve) and the host of access.json's url (what the enroll QR gave the app, e.g. the owner's domain). */
	readonly front: Set<string>;
}

/** The names this Mac answers the gateway under, split by how they reach it (the Host guard and the agent's Aside rule share them). */
export function gatewayHostNames(sources: MachineHostSources): GatewayHostNames {
	const machine = new Set(["localhost", "127.0.0.1", "::1"]);
	const front = new Set<string>();
	const add = (into: Set<string>, value: string | null | undefined) => {
		const name = value ? hostName(isIP(value) === 6 ? `[${value}]` : value) : null;
		if (name && name !== "0.0.0.0" && name !== "::") into.add(name);
	};
	for (const host of sources.listenerHosts) add(machine, host);
	for (const list of Object.values((sources.interfaces ?? networkInterfaces)())) for (const entry of list ?? []) add(machine, entry.address.split("%")[0]);
	const computer = (sources.hostname ?? hostname)();
	add(machine, computer);
	if (!computer.includes(".")) add(machine, `${computer}.local`);
	add(front, sources.tailscale?.());
	const access = join(sources.home, "access.json");
	if (existsSync(access)) {
		try {
			const url = (JSON.parse(readFileSync(access, "utf8")) as { url?: unknown } | null)?.url;
			if (typeof url === "string" && URL.canParse(url)) add(front, new URL(url).host);
		} catch {
			// An unreadable access.json names nothing; enroll.ts reports it.
		}
	}
	for (const name of machine) front.delete(name);
	return { machine, front };
}

export type GatewayPorts = RuntimePorts;

/** The ports the gateway serves (runtimePaths().ports): web, both app ports, the bridge slots, speech and voice. */
export function gatewayPortList(ports: GatewayPorts): number[] {
	return [ports.web, ports.app, ports.appTls, ports.bridge - 1, ports.bridge, ports.bridge + 1, ports.stt, ports.tts];
}

/** A refused page tends to ask again and again: in this time each line is logged once, and no more than this many lines. */
const REFUSED_LOG_MS = 60_000;
const REFUSED_LOG_LINES = 20;

/**
 * The check both listeners make before anything else sees a request: the Host, then the page that sent it. The names are refreshed at most every
 * `ttlMs`, so a new Wi-Fi address or a new access.json applies without a restart.
 */
export class GatewayHostGuard {
	private names: GatewayHostNames = { machine: new Set(), front: new Set() };
	private at = Number.NEGATIVE_INFINITY;
	private tailscaleHost: string | null = null;
	private tailscaleAt = Number.NEGATIVE_INFINITY;
	private tailscaleRead: Promise<void> | null = null;
	/** The message of the last logged failed read, so a read that keeps failing the same way is logged once until one succeeds. */
	private tailscaleFailure: string | null = null;
	private readonly refusedLines = new Set<string>();
	private refusedSince = Number.NEGATIVE_INFINITY;
	private readonly sources: MachineHostSources;

	constructor(sources: MachineHostSources, private readonly ttlMs = 30_000, private readonly now: () => number = Date.now,
		private readonly warn: (line: string) => void = (line) => console.warn(line)) {
		this.sources = { ...sources, tailscale: () => this.tailscaleHost };
	}

	/**
	 * Reads the Tailscale name off the request path (main.ts: once before listening, then on a timer). A failed read names nothing (the
	 * Tailscale Serve name is then refused as forbidden_host) and is logged as a warning, once per distinct failure until a read succeeds.
	 */
	async refreshTailscale(run: () => Promise<TailscaleRun>): Promise<void> {
		try {
			this.tailscaleHost = tailscaleName(await run());
			this.tailscaleFailure = null;
		} catch (error) {
			this.tailscaleHost = null;
			const message = error instanceof Error ? error.message : String(error);
			if (message !== this.tailscaleFailure) {
				this.tailscaleFailure = message;
				this.warn(`gateway host guard: Tailscale name lookup failed, its Serve name is refused until a lookup succeeds: ${message}`);
			}
		}
		this.tailscaleAt = this.now();
		this.at = Number.NEGATIVE_INFINITY;
	}

	/** For a caller that needs a current Tailscale name and is on no request path (agent-control before an Aside call): reads it again when
	 * it is older than `maxAgeMs`; concurrent callers share one read. */
	freshTailscale(run: () => Promise<TailscaleRun>, maxAgeMs = 60_000): Promise<void> {
		if (this.now() - this.tailscaleAt < maxAgeMs) return Promise.resolve();
		return this.tailscaleRead ??= this.refreshTailscale(run).finally(() => { this.tailscaleRead = null; });
	}

	private current(force = false): GatewayHostNames {
		if (force || this.now() - this.at >= this.ttlMs) {
			this.names = gatewayHostNames(this.sources);
			this.at = this.now();
		}
		return this.names;
	}

	allows(header: string | null): boolean {
		const has = (names: GatewayHostNames) => hostAllowed(header, names.machine) || hostAllowed(header, names.front);
		if (has(this.current())) return true;
		// A name that appeared since the last refresh (a new address) is read once more before it is refused.
		return has(this.current(true));
	}

	/**
	 * The refusal of a request under a foreign Host or from a foreign page, or null. The log names the reason and the path, never the query or the body.
	 * `ownQuestion` knows the one request that is answered under any Host: the gateway tries a domain before it saves it (DomainCheck, bug 1000).
	 */
	refusal(req: Request, ownQuestion?: (req: Request) => boolean): Response | null {
		if (!this.allows(req.headers.get("host")) && ownQuestion?.(req) !== true) return forbiddenHost();
		if (!foreignPage(req)) return null;
		const line = `gateway host guard: refused, sent by a page of another site: ${req.method} ${new URL(req.url).pathname.slice(0, 200)}`;
		if (this.now() - this.refusedSince >= REFUSED_LOG_MS) {
			this.refusedLines.clear();
			this.refusedSince = this.now();
		}
		if (this.refusedLines.size < REFUSED_LOG_LINES && !this.refusedLines.has(line)) {
			this.refusedLines.add(line);
			this.warn(line);
		}
		return Response.json({ error: "forbidden_origin" }, { status: 403 });
	}

	/**
	 * The agent's Aside protected targets from these same names (agent isolation todo 20, verifier V2-1): every machine name on every
	 * gateway-owned port, and every front name on every scheme and port (a proxy may serve the web port on 443 or any other port).
	 * Other ports of a machine name (a development server) stay targets.
	 */
	agentTargets(ports: GatewayPorts): string[] {
		const { machine, front } = this.current();
		return [...gatewayOrigins(machine, gatewayPortList(ports)), ...[...front].map(anyPortOrigin)];
	}
}

/** `http://<name>:<port>` for every name and port: the gateway's own origins (isProtectedUrl matches them on http and https). */
export function gatewayOrigins(names: Iterable<string>, ports: Iterable<number>): string[] {
	const list = [...ports];
	return [...names].flatMap((name) => list.map((port) => `http://${name.includes(":") ? `[${name}]` : name}:${port}`));
}

/** The refusal of a request under a foreign Host (the code the owner APIs already answer). */
export function forbiddenHost(): Response {
	return Response.json({ error: "forbidden_host" }, { status: 403 });
}
