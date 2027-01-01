import { localRequest } from "../local-request.ts";
import type { RuntimeSlot } from "../runtime/paths.ts";
import { activeRecord, isLocalBridge, type SlotRegistry, slotUrl } from "../runtime/slots.ts";
import { OmoCommandError, type OmoClientHandlers, type OmoEvent, type OmoStatus } from "./client.ts";

/**
 * Improvement 77 (.omo/plans/gateway-zero-downtime-upgrade.md 0.3): the gateway's view of one or two runtime
 * generations as one OMO. Hub and WorkRouter keep talking to a single RPC; this router sends each command to the
 * generation that owns its session and opens every new session on the active generation.
 *
 * Safety rule: a session file is open in at most one generation. A session stays owned by its generation until that
 * generation reports it parked or closed, or ends; only then may the same file open on the active generation. A non-active
 * generation that is unreachable keeps its sessions, so a short link drop never lets a second writer open the file.
 *
 * Bug 714: a session id is the engine host's own number (`rpc-22`), unique only inside that host. Two generations can report
 * the same id for two different sessions (an update on 2026-12-23 sent main's commands to a work session that way). The first
 * generation seen with an id keeps it; another generation's session with that id is known to the rest of the gateway by an
 * alias (`rpc-22@a`), and this router translates the alias on every command, answer and event of that session. An id stays
 * with its generation after the session ends, so a late command for an ended session never reaches another generation's
 * session with the same number: it goes to its own generation, or is refused (`unknown_session`) once that generation ended.
 */

export interface OmoRpc {
	readonly currentStatus: OmoStatus;
	readonly protocolInfo: unknown;
	command<T = unknown>(type: string, params?: Record<string, unknown>): Promise<T>;
	send(record: Record<string, unknown>): void;
	resumeUi(): Promise<unknown>;
	start(): void;
	stop(): void;
}

export interface GenerationEndpoint {
	readonly slot: RuntimeSlot;
	readonly url: string;
}

/** One generation's engine, for a question about the engine itself (src/engine-memory.ts). */
export interface EngineLink {
	readonly url: string;
	/** Its get_protocol_info; null while it is not connected. */
	readonly info: unknown;
	/** Asks this engine, whichever is active. Session ids in the answer are its own (bug 714), and nothing is noted about them. */
	ask<T>(type: string, params: Record<string, unknown>): Promise<T>;
}

export type SlotLiveness = "running" | "exited" | "unreachable";

export interface RouterDeps {
	readonly connect: (endpoint: GenerationEndpoint, handlers: OmoClientHandlers) => OmoRpc;
	readonly liveness: (endpoint: GenerationEndpoint) => Promise<SlotLiveness>;
	readonly log: (line: string) => void;
	/** Clock and timer for the open_session retry (bug 118); tests pass fakes. */
	readonly now?: () => number;
	readonly wait?: (ms: number) => Promise<void>;
}

export interface RouterHandlers extends OmoClientHandlers {
	/** Sessions of a non-active generation were released (parked, or that generation ended); they may reopen now. */
	onReleased?(slot: RuntimeSlot): void;
}

export interface SlotView {
	readonly slot: RuntimeSlot;
	readonly url: string;
	readonly active: boolean;
	readonly status: OmoStatus;
	readonly seeded: boolean;
	readonly sessions: number;
}

type Listed = { sessionId?: unknown; sessionPath?: unknown };

const LIVENESS_TIMEOUT_MS = 5000;
/** The engine command, and the capability of the same name, that moves one session. */
const HANDOFF_SESSION = "zgw_handoff_session";

/**
 * Bug 134: an installed gateway gets ZGW_OMO_URL from config.env, and it names this Mac's own slot a bridge. That value
 * must not hide run/runtime-slots.json: when the update handoff restarts the gateway, the generation that still holds the
 * sessions can be slot b. The registry is used unless ZGW_OMO_URL names another OMO (Docker, tests).
 */
export function startupGenerations(explicitUrl: string | undefined, localUrl: string, registry: () => SlotRegistry | null): { endpoints: GenerationEndpoint[]; active: RuntimeSlot } {
	const url = explicitUrl || localUrl;
	const listed = isLocalBridge(url, localUrl) ? registry() : null;
	if (listed === null) return { endpoints: [{ slot: "a", url }], active: "a" };
	return { endpoints: listed.slots.map((record) => ({ slot: record.slot, url: slotUrl(record) })), active: activeRecord(listed).slot };
}

/**
 * Bug 118: after a bridge restart the previous OMO host can still hold its claim on a session file for a moment (the
 * bridge's SIGTERM ends the host without waiting for it). The new host answers open_session with `session_path_in_use`
 * and `errorData.retry_after_ms` until that claim is gone; OMO documents the refusal as retryable. The open waits it out
 * for at most SESSION_PATH_WAIT_MS and never takes the path from the other host.
 * Bug 134: `session_held` (a live holder outside this host's daemon family, e.g. a draining older generation) is waited
 * out the same way; it carries no retry hint, so the open waits SESSION_PATH_RETRY_MS between tries.
 * Bug 749: engine 5.1.188 runs the opens of one session one after the other. One that waited 10 s for the open before it is refused with
 * `retirement_store_unavailable` and the action below (its core/session-retirement.ts queueOpen), and opens once that one is done. The
 * same code with another action names a broken store, which waiting does not mend.
 */
export const SESSION_PATH_WAIT_MS = 60_000;
export const SESSION_PATH_RETRY_MS = 2000;
const OPEN_AGAIN = "check_retirement_store_and_retry";

/**
 * Runs `run` for a session this gateway may not hold yet: a work can report before the recovery after a restart reached it. Engine
 * 5.1.188 (senpi#7598) answers most commands only on a connection that is attached to the session. A close lets go of one attachment,
 * so this one ends with `run`; the hub and the work router keep their own.
 */
export async function whileAttached<T>(omo: Pick<OmoRpc, "command">, session: { readonly sessionId: string; readonly durableSessionId?: unknown }, run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		if ((error as { code?: unknown } | null)?.code !== "session_not_attached") throw error;
	}
	const { sessionId, durableSessionId } = session;
	await omo.command("attach_session", { sessionId, durableSessionId });
	try {
		return await run();
	} finally {
		await omo.command("release_attachment", { sessionId });
	}
}

/** Milliseconds to wait before reopening after this error, or null when the error is not a held session. */
export function sessionPathRetryMs(error: unknown): number | null {
	if (typeof error !== "object" || error === null) return null;
	const code = (error as { code?: unknown }).code;
	const data = (error as { errorData?: unknown }).errorData;
	const detail: { readonly retry_after_ms?: unknown; readonly action?: unknown } = typeof data === "object" && data !== null ? data : {};
	if (code === "session_held" || (code === "retirement_store_unavailable" && detail.action === OPEN_AGAIN)) return SESSION_PATH_RETRY_MS;
	if (code !== "session_path_in_use") return null;
	const hint = detail.retry_after_ms;
	return typeof hint === "number" && hint > 0 ? hint : SESSION_PATH_RETRY_MS;
}

/**
 * Engine 5.1.188 (senpi #8975): `session_id_in_use` refuses a session file whose header id is the id of another session the
 * same host has open (session-registry-claims.ts assertDurableIdAvailable). Each host checks only its own sessions, so two
 * generations never cause it (they meet as `session_held` or `session_path_in_use`); a reopen of the same file attaches;
 * a rotation and an engine fork write a new id. It means a second file with a copied header, and it lasts until that other
 * session closes, which for a retained work session can be hours. Waiting does not help, so the open fails at once and
 * says why. The code stays `session_id_in_use` for callers that read it.
 */
export class SessionIdInUseError extends OmoCommandError {
	constructor(readonly refusal: unknown) {
		super("open_session", "session_id_in_use", (refusal as { errorData?: unknown } | null)?.errorData);
		this.message = "open_session: session_id_in_use: this session file has the session id of another session that is open on the same OMO host " +
			"(a copied session file); it is not retried, because the refusal lasts until that other session closes";
	}
}

function sessionIdInUse(error: unknown): boolean {
	return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "session_id_in_use";
}

/**
 * Bug 345: a command for a session that a non-active generation owns while that generation is not connected. The session
 * stays owned there (safety rule above) until that generation comes back or is released; the router then reports
 * onReleased, so the caller tries again. It is not a failure to show the user. The message stays omo_not_connected.
 */
export class GenerationUnavailableError extends Error {
	constructor(readonly slot: RuntimeSlot) {
		super("omo_not_connected");
	}
}

/** The client's errors for a link that is down or dropped while the command waited. */
function lostLink(error: unknown): boolean {
	return error instanceof Error && (error.message === "omo_not_connected" || error.message === "omo_disconnected");
}

/** What a bridge says about its engine process (host/omo-bridge/bridge.ts generationStatus). */
export interface BridgeStatus {
	readonly omo?: "running" | "exited";
	/** The process the bridge started: on Windows the launcher that waits for the engine. */
	readonly omoPid?: number;
	/** The engine itself (src/engine/engine-process.ts), null while it is not known; bridges up to 4.0.1-beta do not send it. */
	readonly enginePid?: number | null;
	/** Milliseconds since 1970; bridges up to 4.0.0-beta do not send it. */
	readonly omoStartedAt?: number;
}

/** Null when the bridge does not answer. */
export async function bridgeStatus(url: string, token: string, fetcher: typeof fetch = fetch): Promise<BridgeStatus | null> {
	try {
		const res = await localRequest(new URL("/internal/generation", url.replace(/^ws/, "http")), {
			method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
			body: JSON.stringify({ action: "status" }), signal: AbortSignal.timeout(LIVENESS_TIMEOUT_MS),
		}, fetcher);
		return res.ok ? await res.json() as BridgeStatus | null : null;
	} catch {
		return null;
	}
}

export async function bridgeLiveness(url: string, token: string, fetcher: typeof fetch = fetch): Promise<SlotLiveness> {
	return (await bridgeStatus(url, token, fetcher))?.omo ?? "unreachable";
}

class Generation {
	status: OmoStatus = "disconnected";
	/** Its session list was read since its last connect, so its owners are known. */
	seeded = false;
	/** It has connected or failed once; an unsettled non-active slot holds the gateway's ready. */
	settled = false;
	/** Bug 345: it refused a command since it last reported released, so a caller waits for that report. */
	refused = false;
	/** Its bridge said that its engine ended, and it has not connected since. */
	exited = false;
	client!: OmoRpc;
	/** Bug 714: the suffix of this generation's aliases: its slot, numbered when the slot was added again. */
	constructor(readonly endpoint: GenerationEndpoint, readonly name: string) {}
}

export class GenerationRouter implements OmoRpc {
	private readonly generations = new Map<RuntimeSlot, Generation>();
	private readonly owner = new Map<string, RuntimeSlot>();
	private readonly paths = new Map<string, string>();
	/** Bug 714: the generation whose sessions go by each host id as it is. Kept after the session ends. */
	private readonly claims = new Map<string, Generation>();
	/** Bug 714: alias -> its generation and the id that host knows the session by. Kept after the session ends. */
	private readonly aliases = new Map<string, { gen: Generation; hostId: string }>();
	private readonly added = new Map<RuntimeSlot, number>();
	/** More than one generation has been here, so an id no generation reported may be another generation's. */
	private several = false;
	private active: RuntimeSlot;
	private reported: OmoStatus = "disconnected";
	private readyDetail: string | undefined;
	private readyPending = false;
	private started = false;

	constructor(endpoints: readonly GenerationEndpoint[], active: RuntimeSlot, private readonly deps: RouterDeps, private readonly handlers: RouterHandlers) {
		if (!endpoints.some((endpoint) => endpoint.slot === active)) throw new Error(`generation_router_no_active:${active}`);
		this.active = active;
		for (const endpoint of endpoints) this.add(endpoint);
	}

	get activeSlot(): RuntimeSlot {
		return this.active;
	}

	get currentStatus(): OmoStatus {
		return this.reported;
	}

	get protocolInfo(): unknown {
		return this.generation(this.active).client.protocolInfo;
	}

	slots(): SlotView[] {
		return [...this.generations.values()].map((gen) => ({
			slot: gen.endpoint.slot, url: gen.endpoint.url, active: gen.endpoint.slot === this.active, status: gen.status,
			seeded: gen.seeded, sessions: [...this.owner.values()].filter((slot) => slot === gen.endpoint.slot).length,
		}));
	}

	engines(): EngineLink[] {
		return [...this.generations.values()].map(({ endpoint, status, client }) => ({
			url: endpoint.url, info: status === "ready" ? client.protocolInfo : null, ask: (type, params) => client.command(type, params),
		}));
	}

	ownerOf(sessionId: string): RuntimeSlot | undefined {
		return this.owner.get(sessionId);
	}

	start(): void {
		this.started = true;
		for (const gen of this.generations.values()) gen.client.start();
	}

	stop(): void {
		this.started = false;
		for (const gen of this.generations.values()) gen.client.stop();
	}

	addSlot(endpoint: GenerationEndpoint): void {
		if (this.generations.has(endpoint.slot)) return;
		const gen = this.add(endpoint);
		if (this.started) gen.client.start();
	}

	/** The generation ended (its bridge was stopped): sessions it still owned are reported closed to Hub and WorkRouter. */
	removeSlot(slot: RuntimeSlot): void {
		if (slot === this.active) throw new Error("generation_router_remove_active");
		const gen = this.generations.get(slot);
		if (!gen) return;
		this.generations.delete(slot);
		gen.client.stop();
		this.release(gen, "session_closed", "generation_ended");
		this.checkReady();
	}

	async promote(slot: RuntimeSlot): Promise<void> {
		const target = this.generation(slot);
		if (target.status !== "ready") throw new Error(`generation_not_ready:${slot}`);
		if (slot === this.active) return;
		const previous = this.generation(this.active);
		if (previous.status === "ready") await this.seed(previous);
		this.active = slot;
		this.deps.log(`runtime: active generation is now slot ${slot}`);
		if (this.reported === "ready") return;
		this.readyPending = true;
		this.readyDetail = undefined;
		this.checkReady();
	}

	/**
	 * Bug 704: whether every non-active generation can release a session at a step boundary (engine revision 24). Bug 1017: null while this
	 * gateway cannot tell, because it is not ready or has never reached one of them. One whose engine ended holds no session to release.
	 */
	get stepHandoff(): boolean | null {
		if (this.reported !== "ready") return null;
		const old = [...this.generations.values()].filter((gen) => gen.endpoint.slot !== this.active && !gen.exited)
			.map((gen) => gen.client.protocolInfo as { capabilities?: unknown } | null);
		if (old.includes(null)) return null;
		return old.every((protocol) => Array.isArray(protocol?.capabilities) && protocol.capabilities.includes(HANDOFF_SESSION));
	}

	/** Asks the generation that holds this session to release it at its next step boundary; the release arrives as its close event. */
	handOff(sessionId: string): Promise<unknown> {
		return this.command(HANDOFF_SESSION, { sessionId });
	}

	command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		if (type === "list_sessions") return this.listAll(params) as Promise<T>;
		if (type === "open_session") return this.open(params) as Promise<T>;
		const to = this.target(params);
		if (to === null) return Promise.reject(new OmoCommandError(type, "unknown_session"));
		return this.forward(to.slot, (client) => client.command<T>(type, to.record));
	}

	send(record: Record<string, unknown>): void {
		const to = this.target(record);
		if (to === null) return this.deps.log(`runtime: dropped a ${String(record.type)} frame for a session no generation holds`);
		this.generation(to.slot).client.send(to.record);
	}

	async resumeUi(): Promise<unknown> {
		await Promise.all([...this.generations.values()].filter((gen) => gen.status === "ready").map((gen) => gen.client.resumeUi()));
		return undefined;
	}

	private generation(slot: RuntimeSlot): Generation {
		const gen = this.generations.get(slot);
		if (!gen) throw new Error(`generation_unknown:${slot}`);
		return gen;
	}

	/** Bug 345: a non-active generation takes commands for its sessions only while it is connected. */
	private forward<T>(slot: RuntimeSlot, run: (client: OmoRpc) => Promise<T>): Promise<T> {
		const gen = this.generation(slot);
		if (slot === this.active) return run(gen.client);
		if (gen.status !== "ready") return Promise.reject(this.refuse(gen));
		return run(gen.client).catch((error: unknown) => {
			throw lostLink(error) ? this.refuse(gen) : error;
		});
	}

	private refuse(gen: Generation): GenerationUnavailableError {
		gen.refused = true;
		return new GenerationUnavailableError(gen.endpoint.slot);
	}

	private owns(slot: RuntimeSlot): boolean {
		return [...this.owner.values()].includes(slot);
	}

	/**
	 * Bug 714: the generation a record's session id names, with the record as that host reads it. Null when the id names no
	 * session this router can reach: its generation has ended, or no generation reported the id while more than one has been
	 * here. Such an id must not go to the active generation, whose host may use the same number for another session.
	 */
	private target(record: Record<string, unknown>): { slot: RuntimeSlot; record: Record<string, unknown> } | null {
		const sessionId = record.sessionId;
		if (typeof sessionId !== "string") return { slot: this.active, record };
		const alias = this.aliases.get(sessionId);
		const gen = alias?.gen ?? this.claims.get(sessionId);
		if (gen === undefined) return this.several ? null : { slot: this.active, record };
		if (this.generations.get(gen.endpoint.slot) !== gen) return null;
		return { slot: gen.endpoint.slot, record: alias ? { ...record, sessionId: alias.hostId } : record };
	}

	private add(endpoint: GenerationEndpoint): Generation {
		const count = (this.added.get(endpoint.slot) ?? 0) + 1;
		this.added.set(endpoint.slot, count);
		const gen = new Generation(endpoint, count === 1 ? endpoint.slot : `${endpoint.slot}${count}`);
		gen.client = this.deps.connect(endpoint, {
			onEvent: (event) => this.onEvent(gen, event),
			onStatus: (status, detail) => this.onStatus(gen, status, detail),
			...(this.handlers.onLifecycle ? { onLifecycle: this.handlers.onLifecycle } : {}),
			...(this.handlers.onRecoveryReceipt ? { onRecoveryReceipt: this.handlers.onRecoveryReceipt } : {}),
		});
		this.generations.set(endpoint.slot, gen);
		if (this.generations.size > 1) this.several = true;
		return gen;
	}

	private remember(slot: RuntimeSlot, sessionId: string, sessionPath: unknown): void {
		this.owner.set(sessionId, slot);
		if (typeof sessionPath === "string") this.paths.set(sessionId, sessionPath);
	}

	private forget(sessionId: string): void {
		this.owner.delete(sessionId);
		this.paths.delete(sessionId);
	}

	/** Bug 714: the gateway's id for the session this generation's host calls `hostId`; an alias when another generation's sessions go by that id. */
	private known(gen: Generation, hostId: string): string {
		const holder = this.claims.get(hostId);
		if (holder === undefined) this.claims.set(hostId, gen);
		if (holder === undefined || holder === gen) return hostId;
		const alias = `${hostId}@${gen.name}`;
		this.aliases.set(alias, { gen, hostId });
		return alias;
	}

	private pathOwner(sessionPath: string): RuntimeSlot | undefined {
		for (const [sessionId, path] of this.paths) if (path === sessionPath) return this.owner.get(sessionId);
		return undefined;
	}

	private async open(params: Record<string, unknown>): Promise<unknown> {
		const path = typeof params.sessionPath === "string" ? params.sessionPath : undefined;
		const slot = (path !== undefined ? this.pathOwner(path) : undefined) ?? this.active;
		const opened = await this.forward(slot, () => this.openWaiting(slot, params));
		if (typeof opened?.sessionId !== "string") return opened;
		const sessionId = this.known(this.generation(slot), opened.sessionId);
		this.remember(slot, sessionId, path);
		return sessionId === opened.sessionId ? opened : { ...opened, sessionId };
	}

	private async openWaiting(slot: RuntimeSlot, params: Record<string, unknown>): Promise<{ sessionId?: unknown }> {
		const now = this.deps.now ?? Date.now;
		const deadline = now() + SESSION_PATH_WAIT_MS;
		// Every pass awaits the open, so the loop always yields; it ends on success, another error or the deadline.
		for (;;) {
			const attempt = await this.generation(slot).client.command<{ sessionId?: unknown }>("open_session", params)
				.then((opened) => ({ opened }), (error: unknown) => ({ error }));
			if ("opened" in attempt) return attempt.opened;
			if (sessionIdInUse(attempt.error)) {
				this.deps.log(`runtime: slot ${slot} refused the open with session_id_in_use; another open session of that host has the same session id`);
				throw new SessionIdInUseError(attempt.error);
			}
			const retryMs = sessionPathRetryMs(attempt.error);
			const left = deadline - now();
			if (retryMs === null || left <= 0) throw attempt.error;
			const waitMs = Math.min(retryMs, left);
			this.deps.log(`runtime: slot ${slot} refused the open with ${(attempt.error as { code: string }).code}; opening again in ${waitMs}ms`);
			await (this.deps.wait ?? Bun.sleep)(waitMs);
		}
	}

	private async listAll(params: Record<string, unknown>): Promise<{ sessions: Listed[] }> {
		const ready = [...this.generations.values()].filter((gen) => gen.status === "ready");
		const lists = await Promise.all(ready.map(async (gen) => {
			const listed = await gen.client.command<{ sessions?: Listed[] }>("list_sessions", params).catch((error: unknown) => {
				// Bug 1001: an old generation that ends while it is asked is left out, like one that ended before. It failed the message sent just then.
				if (gen.endpoint.slot !== this.active && lostLink(error)) return null;
				throw error;
			});
			return (Array.isArray(listed?.sessions) ? listed.sessions : []).map((session) => {
				if (typeof session.sessionId !== "string") return session;
				const sessionId = this.known(gen, session.sessionId);
				this.remember(gen.endpoint.slot, sessionId, session.sessionPath);
				return sessionId === session.sessionId ? session : { ...session, sessionId };
			});
		}));
		return { sessions: lists.flat() };
	}

	/** Reads a generation's session list; sessions it owned but no longer lists were parked while the link was down. */
	private async seed(gen: Generation): Promise<void> {
		const slot = gen.endpoint.slot;
		const listed = await gen.client.command<{ sessions?: Listed[] }>("list_sessions", { include_workers: true });
		const ids = new Set<string>();
		for (const session of Array.isArray(listed?.sessions) ? listed.sessions : []) {
			if (typeof session.sessionId !== "string") continue;
			const sessionId = this.known(gen, session.sessionId);
			ids.add(sessionId);
			this.remember(slot, sessionId, session.sessionPath);
		}
		const gone = [...this.owner].filter(([id, owner]) => owner === slot && !ids.has(id)).map(([id]) => id);
		for (const sessionId of gone) {
			this.forget(sessionId);
			this.handlers.onEvent({ type: "session_parked", sessionId, reason: "handoff_parked", synthetic: true });
		}
		gen.seeded = true;
		if (slot === this.active) return;
		const retry = gen.refused;
		gen.refused = false;
		if (gone.length > 0 || retry) this.handlers.onReleased?.(slot);
	}

	/**
	 * Bug 345: a generation that owned no session and refused no command gives the active one nothing to reopen.
	 * Bug 704: a session a non-active generation still held when it ended was cut by the update (`cutByUpdate`), not parked.
	 */
	private release(gen: Generation, type: "session_closed" | "session_parked", reason: string): void {
		const slot = gen.endpoint.slot;
		const ids = [...this.owner].filter(([, owner]) => owner === slot).map(([id]) => id);
		for (const sessionId of ids) {
			this.forget(sessionId);
			this.handlers.onEvent({ type, sessionId, reason, synthetic: true, cutByUpdate: true });
		}
		if (ids.length === 0 && !gen.refused) return;
		gen.refused = false;
		this.handlers.onReleased?.(slot);
	}

	private onEvent(gen: Generation, event: OmoEvent): void {
		const slot = gen.endpoint.slot;
		const sessionId = typeof event.sessionId === "string" ? this.known(gen, event.sessionId) : undefined;
		const ends = event.type === "session_closed" || event.type === "session_parked";
		if (sessionId !== undefined && ends) this.forget(sessionId);
		else if (sessionId !== undefined && !this.owner.has(sessionId)) this.owner.set(sessionId, slot);
		const seen = sessionId === undefined || sessionId === event.sessionId ? event : { ...event, sessionId };
		this.handlers.onEvent(ends && slot !== this.active && event.reason === "host_shutdown" ? { ...seen, cutByUpdate: true } : seen);
		if (ends && slot !== this.active) this.handlers.onReleased?.(slot);
	}

	private onStatus(gen: Generation, status: OmoStatus, detail?: string): void {
		gen.status = status;
		const slot = gen.endpoint.slot;
		if (status !== "ready") gen.seeded = false;
		if (status !== "connecting") gen.settled = true;
		if (slot === this.active) {
			if (status === "ready") {
				this.readyPending = true;
				this.readyDetail = detail;
				this.checkReady();
				return;
			}
			this.reported = status;
			this.handlers.onStatus(status, detail);
			return;
		}
		if (status === "ready") {
			gen.exited = false;
			void this.seed(gen)
				.then(() => gen.status === "ready" ? gen.client.resumeUi() : undefined)
				.catch((error) => this.deps.log(`runtime: slot ${slot} session list failed: ${String(error)}`))
				.finally(() => this.checkReady());
			return;
		}
		if (status === "disconnected") {
			void this.deps.liveness(gen.endpoint).then((liveness) => {
				if (liveness !== "exited" || gen.status === "ready" || this.generations.get(slot) !== gen) return;
				gen.exited = true;
				// Bug 345: the exited generation's client keeps reconnecting; only the first exit has sessions to release.
				if (!gen.refused && !this.owns(slot)) return;
				this.deps.log(`runtime: slot ${slot} OMO has exited; releasing its sessions`);
				this.release(gen, "session_closed", "generation_ended");
			}).catch((error) => this.deps.log(`runtime: slot ${slot} liveness failed: ${String(error)}`))
				.finally(() => this.checkReady());
		}
	}

	/** Ready reaches Hub only when every other generation has either listed its sessions or failed to connect once. */
	private checkReady(): void {
		if (!this.readyPending) return;
		const active = this.generations.get(this.active);
		if (!active || active.status !== "ready") return;
		const waiting = [...this.generations.values()].some((gen) => gen.endpoint.slot !== this.active && !(gen.seeded || (gen.settled && gen.status !== "ready")));
		if (waiting) return;
		this.readyPending = false;
		this.reported = "ready";
		this.handlers.onStatus("ready", this.readyDetail);
	}
}
