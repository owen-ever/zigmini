import { FrameSocket } from "./frame-socket.ts";
import { NativeLifecycleLog, type NativeLifecycleRecord } from "./lifecycle.ts";
import { RecoveryReceiptLog } from "./recovery-receipt.ts";
import type { RecoveryOpenContext, RecoveryReceiptRecord } from "./recovery-receipt-types.ts";

export type OmoStatus = "connecting" | "ready" | "disconnected";

interface OmoSocket {
	readonly readyState: number;
	onopen: (() => void) | null;
	onmessage: ((event: { readonly data: string }) => void) | null;
	onclose: ((event: { readonly code: number; readonly reason: string; readonly wasClean: boolean }) => void) | null;
	onerror: ((event: { readonly message?: string }) => void) | null;
	send(text: string): void;
	close(): void;
}

export interface OmoEvent {
	type: string;
	sessionId?: string;
	[key: string]: unknown;
}

/** Public S3 terminal categories. Native diagnostics never cross the UI boundary. */
export const COMPACTION_FAILURE_KINDS = [
	"invalid_model", "auth_missing", "auth_expired", "quota", "org_denied", "model_unavailable",
	"refused", "timeout", "incomplete", "empty", "context_budget", "stale", "provider",
	// Bug 223: the provider's local account pool refused to send; quota versus auth is not known.
	"account_blocked",
] as const;
export type CompactionFailureKind = typeof COMPACTION_FAILURE_KINDS[number];
export type CompactionOutcome =
	| { readonly status: "failed"; readonly failureKind: CompactionFailureKind }
	| { readonly status: "cancelled" | "completed" };

export function blockingCompaction(event: OmoEvent): boolean {
	return event.blocking !== false && event.reason !== "speculative" && event.reason !== "idle";
}

/** Old engines have no structured failure; do not classify their raw error strings. */
export function compactionOutcome(event: OmoEvent): CompactionOutcome {
	const failure = event.failure;
	const structured = typeof failure === "object" && failure !== null;
	if (event.aborted === true && !structured && event.rejectionCause !== "cancelled-by-extension") return { status: "cancelled" };
	const result = typeof event.result === "object" && event.result !== null && !Array.isArray(event.result);
	const failed = structured || typeof event.errorMessage === "string" || event.accepted === false ||
		(event.accepted !== true && !result);
	if (!failed) return { status: "completed" };
	const kind = structured && "kind" in failure ? failure.kind : undefined;
	for (const known of COMPACTION_FAILURE_KINDS) if (kind === known) return { status: "failed", failureKind: known };
	return { status: "failed", failureKind: "provider" };
}

export interface OmoResponse {
	type: "response";
	id: string;
	command?: string;
	success: boolean;
	data?: unknown;
	error?: string;
	/** Structured detail of a refusal, e.g. `retry_after_ms` on `session_path_in_use`. */
	errorData?: unknown;
	/** The refusal's fixed name, where `error` is a sentence. */
	errorCode?: string;
}

export interface OmoClientHandlers {
	onEvent(event: OmoEvent): void;
	onStatus(status: OmoStatus, detail?: string): void;
	/** Operational receipt log, separate from session/UI event delivery. */
	onLifecycle?(record: NativeLifecycleRecord): void;
	/** Content-safe recovery receipts, separate from native lifecycle evidence. */
	onRecoveryReceipt?(record: RecoveryReceiptRecord): void;
}

export class OmoCommandError extends Error {
	constructor(
		readonly command: string,
		readonly code: string,
		readonly errorData?: unknown,
		readonly errorCode?: string,
	) {
		super(`${command}: ${code}`);
	}
}

/**
 * Bug 720: the engine's exact refusal of a prompt that arrives while it summarizes the conversation. It refuses before it queues the
 * prompt or starts a turn, also after it already said it took the command in, so nothing of the message ran.
 */
export const COMPACTION_RUNNING_REFUSAL = "Cannot submit a prompt while compaction is in progress. Wait for compaction to finish and retry.";
/**
 * The errorCode of an engine that an update is ending (since OMO 5.1.188, senpi#8514): it starts no turn any more on a session it still
 * holds, records nothing of the message and lets the session go to the next engine at once.
 */
const HANDOFF_REFUSAL = "handoff_preflight_expired";
/** Why a prompt was refused of which nothing ran, so that it goes again by itself; null for every other error. */
export function goesAgain(error: unknown): "compaction_in_progress" | "session_handed_over" | null {
	if (!(error instanceof OmoCommandError) || error.command !== "prompt") return null;
	return error.code === COMPACTION_RUNNING_REFUSAL ? "compaction_in_progress" : error.errorCode === HANDOFF_REFUSAL ? "session_handed_over" : null;
}

type Pending = {
	command: string;
	resolve: (data: unknown) => void;
	reject: (error: Error) => void;
	recoveryOpen?: RecoveryOpenContext;
};

/** A link that stayed ready this long reconnects quickly again; one dropped sooner keeps backing off. */
const STABLE_READY_MS = 10_000;

export class OmoClient {
	private ws: OmoSocket | null = null;
	private nextId = 1;
	private readonly instanceId = crypto.randomUUID();
	private readonly pending = new Map<string, Pending>();
	private status: OmoStatus = "disconnected";
	private stopped = false;
	private retryMs = 1000;
	private readyAt: number | null = null;
	private retryTimer: ReturnType<typeof setTimeout> | undefined;
	private readonly lifecycle: NativeLifecycleLog | undefined;
	private readonly recovery: RecoveryReceiptLog | undefined;
	/** get_protocol_info of the latest handshake; read it only while the status is ready. */
	protocolInfo: unknown = null;

	constructor(
		private readonly url: string,
		private readonly token: string,
		private readonly handlers: OmoClientHandlers,
		/** Explicit opt-in; independent observers must never share the gateway requester. */
		private readonly connectionId?: string,
	) {
		if (handlers.onLifecycle) this.lifecycle = new NativeLifecycleLog(handlers.onLifecycle);
		if (handlers.onRecoveryReceipt) {
			this.recovery = new RecoveryReceiptLog(connectionId, handlers.onRecoveryReceipt);
		}
	}

	get currentStatus(): OmoStatus {
		return this.status;
	}

	start(): void {
		this.stopped = false;
		this.connect();
	}

	stop(): void {
		this.stopped = true;
		clearTimeout(this.retryTimer);
		this.ws?.close();
	}

	command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		const ws = this.ws;
		if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error("omo_not_connected"));
		const id = `g${this.instanceId}:${this.nextId++}`;
		const wire = { id, type, ...params };
		return new Promise<T>((resolve, reject) => {
			const recoveryOpen = this.recovery?.openRequested(type, id, wire);
			this.pending.set(id, {
				command: type,
				resolve: resolve as (d: unknown) => void,
				reject,
				...(recoveryOpen ? { recoveryOpen } : {}),
			});
			ws.send(JSON.stringify(wire));
		});
	}

	send(record: Record<string, unknown>): void {
		this.ws?.send(JSON.stringify(record));
	}

	/** Call only after acknowledged owner recovery for this connection. */
	resumeUi(): Promise<unknown> {
		return this.connectionId ? this.command("zgw_transport_resume") : Promise.resolve();
	}

	private setStatus(status: OmoStatus, detail?: string): void {
		this.status = status;
		this.lifecycle?.status(status, status === "ready" && detail !== undefined);
		this.handlers.onStatus(status, detail);
	}

	private connect(): void {
		this.setStatus("connecting");
		this.recovery?.connecting();
		if (this.stopped) return;
		const headers: Record<string, string> = {
			Authorization: `Bearer ${this.token}`,
			...(this.connectionId ? { "x-zgw-connection-id": this.connectionId } : {}),
		};
		const ws: OmoSocket = this.url.startsWith("ws://") ? new FrameSocket(this.url, headers)
			: new WebSocket(this.url, { headers } as unknown as string[]) as unknown as OmoSocket;
		this.ws = ws;
		ws.onopen = () => {
			let continuityLoss: string | undefined;
			(this.connectionId ? this.command<{ epoch?: unknown; previousFailure?: unknown }>("zgw_transport_info") : Promise.resolve({ epoch: undefined, previousFailure: null }))
				.then((transport) => {
					if (this.ws === ws) this.lifecycle?.transport(transport);
					if (this.ws === ws) this.recovery?.transport(transport);
					if (transport.previousFailure) continuityLoss = `requester_continuity_lost:${transport.previousFailure}`;
					return this.command("get_protocol_info");
				})
				.then((info) => {
					const mode = (info as { mode?: string }).mode;
					if (mode !== "multi") throw new Error(`omo host is not multi-session (mode=${mode})`);
					if (this.ws === ws) this.protocolInfo = info;
					if (this.ws === ws) this.lifecycle?.protocol(info);
					if (this.ws === ws) this.recovery?.protocol(info);
					// "question": ask_user_question arrives as one broadcast `question` request that omo replays to
					// connections attaching later, instead of per-connection select/input dialogs lost on reconnect.
					return this.command("set_client_info", { width: 100, capabilities: ["question", "extension_events"] });
				})
				.then(() => {
					if (this.ws !== ws || this.stopped) return;
					this.readyAt = Date.now();
					this.recovery?.handshake();
					this.setStatus("ready", continuityLoss);
				})
				.catch((error: Error) => {
					if (this.ws === ws) this.recovery?.handshakeFailed(error);
					this.setStatus("disconnected", error.message);
					ws.close();
				});
		};
		ws.onmessage = (event) => this.handleLine(String(event.data), this.ws !== ws);
		ws.onclose = (event) => {
			if (this.ws !== ws) return;
			for (const [, p] of this.pending) {
				if (p.recoveryOpen) this.recovery?.openDisconnected(p.recoveryOpen);
				p.reject(new Error("omo_disconnected"));
			}
			this.pending.clear();
			this.ws = null;
			this.setStatus("disconnected", event.reason || undefined);
			if (this.readyAt !== null && Date.now() - this.readyAt >= STABLE_READY_MS) this.retryMs = 1000;
			this.readyAt = null;
			if (!this.stopped) {
				this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
				this.retryMs = Math.min(this.retryMs * 2, 30_000);
			}
		};
		ws.onerror = () => ws.close();
	}

	private handleLine(line: string, stale = false): void {
		let record: OmoEvent | OmoResponse;
		try {
			record = JSON.parse(line);
		} catch {
			return;
		}
		if (stale && (typeof record !== "object" || record === null)) return;
		if (record.type === "response") {
			const response = record as OmoResponse;
			if (stale) {
				this.recovery?.unmatchedOpenResponse(response, true);
				return;
			}
			const p = this.pending.get(response.id);
			if (!p) {
				this.recovery?.unmatchedOpenResponse(response, false);
				return;
			}
			this.pending.delete(response.id);
			this.recovery?.handshakeResponse(p.command, response);
			if (p.recoveryOpen) this.recovery?.openResponse(p.recoveryOpen, response);
			if (response.success) p.resolve(response.data);
			else p.reject(new OmoCommandError(p.command, response.error ?? "unknown_error", response.errorData, response.errorCode));
			return;
		}
		if (stale) return;
		this.lifecycle?.received(record as OmoEvent);
		this.handlers.onEvent(record as OmoEvent);
	}
}
