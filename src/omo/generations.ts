import type { RuntimeSlot } from "../runtime/paths.ts";
import type { OmoClientHandlers, OmoEvent, OmoStatus } from "./client.ts";

/**
 * Improvement 77 (.omo/plans/gateway-zero-downtime-upgrade.md 0.3): the gateway's view of one or two runtime
 * generations as one OMO. Hub and WorkRouter keep talking to a single RPC; this router sends each command to the
 * generation that owns its session and opens every new session on the active generation.
 *
 * Safety rule: a session file is open in at most one generation. A session stays owned by its generation until that
 * generation reports it parked or closed, or ends; only then may the same file open on the active generation. A non-active
 * generation that is unreachable keeps its sessions, so a short link drop never lets a second writer open the file.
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

export type SlotLiveness = "running" | "exited" | "unreachable";

export interface RouterDeps {
	readonly connect: (endpoint: GenerationEndpoint, handlers: OmoClientHandlers) => OmoRpc;
	readonly liveness: (endpoint: GenerationEndpoint) => Promise<SlotLiveness>;
	readonly log: (line: string) => void;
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

export async function bridgeLiveness(url: string, token: string, fetcher: typeof fetch = fetch): Promise<SlotLiveness> {
	try {
		const res = await fetcher(new URL("/internal/generation", url.replace(/^ws/, "http")), {
			method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
			body: JSON.stringify({ action: "status" }), signal: AbortSignal.timeout(LIVENESS_TIMEOUT_MS),
		});
		if (!res.ok) return "unreachable";
		const body = await res.json().catch(() => null) as { omo?: unknown } | null;
		return body?.omo === "exited" ? "exited" : body?.omo === "running" ? "running" : "unreachable";
	} catch {
		return "unreachable";
	}
}

class Generation {
	status: OmoStatus = "disconnected";
	/** Its session list was read since its last connect, so its owners are known. */
	seeded = false;
	/** It has connected or failed once; an unsettled non-active slot holds the gateway's ready. */
	settled = false;
	client!: OmoRpc;
	constructor(readonly endpoint: GenerationEndpoint) {}
}

export class GenerationRouter implements OmoRpc {
	private readonly generations = new Map<RuntimeSlot, Generation>();
	private readonly owner = new Map<string, RuntimeSlot>();
	private readonly paths = new Map<string, string>();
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
		this.release(slot, "session_closed", "generation_ended");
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

	command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		if (type === "list_sessions") return this.listAll(params) as Promise<T>;
		if (type === "open_session") return this.open(params) as Promise<T>;
		return this.generation(this.route(params.sessionId)).client.command<T>(type, params);
	}

	send(record: Record<string, unknown>): void {
		this.generation(this.route(record.sessionId)).client.send(record);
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

	private route(sessionId: unknown): RuntimeSlot {
		return typeof sessionId === "string" ? this.owner.get(sessionId) ?? this.active : this.active;
	}

	private add(endpoint: GenerationEndpoint): Generation {
		const gen = new Generation(endpoint);
		gen.client = this.deps.connect(endpoint, {
			onEvent: (event) => this.onEvent(gen, event),
			onStatus: (status, detail) => this.onStatus(gen, status, detail),
			...(this.handlers.onLifecycle ? { onLifecycle: this.handlers.onLifecycle } : {}),
			...(this.handlers.onRecoveryReceipt ? { onRecoveryReceipt: this.handlers.onRecoveryReceipt } : {}),
		});
		this.generations.set(endpoint.slot, gen);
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

	private pathOwner(sessionPath: string): RuntimeSlot | undefined {
		for (const [sessionId, path] of this.paths) if (path === sessionPath) return this.owner.get(sessionId);
		return undefined;
	}

	private async open(params: Record<string, unknown>): Promise<unknown> {
		const path = typeof params.sessionPath === "string" ? params.sessionPath : undefined;
		const slot = (path !== undefined ? this.pathOwner(path) : undefined) ?? this.active;
		const opened = await this.generation(slot).client.command<{ sessionId?: unknown }>("open_session", params);
		if (typeof opened?.sessionId === "string") this.remember(slot, opened.sessionId, path);
		return opened;
	}

	private async listAll(params: Record<string, unknown>): Promise<{ sessions: Listed[] }> {
		const ready = [...this.generations.values()].filter((gen) => gen.status === "ready");
		const lists = await Promise.all(ready.map(async (gen) => {
			const listed = await gen.client.command<{ sessions?: Listed[] }>("list_sessions", params);
			const sessions = Array.isArray(listed?.sessions) ? listed.sessions : [];
			for (const session of sessions) if (typeof session.sessionId === "string") this.remember(gen.endpoint.slot, session.sessionId, session.sessionPath);
			return sessions;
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
			ids.add(session.sessionId);
			this.remember(slot, session.sessionId, session.sessionPath);
		}
		const gone = [...this.owner].filter(([id, owner]) => owner === slot && !ids.has(id)).map(([id]) => id);
		for (const sessionId of gone) {
			this.forget(sessionId);
			this.handlers.onEvent({ type: "session_parked", sessionId, reason: "handoff_parked", synthetic: true });
		}
		gen.seeded = true;
		if (gone.length > 0 && slot !== this.active) this.handlers.onReleased?.(slot);
	}

	private release(slot: RuntimeSlot, type: "session_closed" | "session_parked", reason: string): void {
		const ids = [...this.owner].filter(([, owner]) => owner === slot).map(([id]) => id);
		for (const sessionId of ids) {
			this.forget(sessionId);
			this.handlers.onEvent({ type, sessionId, reason, synthetic: true });
		}
		this.handlers.onReleased?.(slot);
	}

	private onEvent(gen: Generation, event: OmoEvent): void {
		const slot = gen.endpoint.slot;
		const sessionId = typeof event.sessionId === "string" ? event.sessionId : undefined;
		const ends = event.type === "session_closed" || event.type === "session_parked";
		if (sessionId !== undefined && ends) this.forget(sessionId);
		else if (sessionId !== undefined && !this.owner.has(sessionId)) this.owner.set(sessionId, slot);
		this.handlers.onEvent(event);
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
			this.readyPending = false;
			this.reported = status;
			this.handlers.onStatus(status, detail);
			return;
		}
		if (status === "ready") {
			void this.seed(gen)
				.then(() => gen.status === "ready" ? gen.client.resumeUi() : undefined)
				.catch((error) => this.deps.log(`runtime: slot ${slot} session list failed: ${String(error)}`))
				.finally(() => this.checkReady());
			return;
		}
		if (status === "disconnected") {
			void this.deps.liveness(gen.endpoint).then((liveness) => {
				if (liveness !== "exited" || gen.status === "ready" || this.generations.get(slot) !== gen) return;
				this.deps.log(`runtime: slot ${slot} OMO has exited; releasing its sessions`);
				this.release(slot, "session_closed", "generation_ended");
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
