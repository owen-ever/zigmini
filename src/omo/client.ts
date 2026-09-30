export type OmoStatus = "connecting" | "ready" | "disconnected";

export interface OmoEvent {
	type: string;
	sessionId?: string;
	[key: string]: unknown;
}

export interface OmoResponse {
	type: "response";
	id: string;
	command?: string;
	success: boolean;
	data?: unknown;
	error?: string;
}

export interface OmoClientHandlers {
	onEvent(event: OmoEvent): void;
	onStatus(status: OmoStatus, detail?: string): void;
}

export class OmoCommandError extends Error {
	constructor(
		readonly command: string,
		readonly code: string,
	) {
		super(`${command}: ${code}`);
	}
}

type Pending = { command: string; resolve: (data: unknown) => void; reject: (error: Error) => void };

export class OmoClient {
	private ws: WebSocket | null = null;
	private nextId = 1;
	private readonly pending = new Map<string, Pending>();
	private status: OmoStatus = "disconnected";
	private stopped = false;
	private retryMs = 1000;

	constructor(
		private readonly url: string,
		private readonly token: string,
		private readonly handlers: OmoClientHandlers,
	) {}

	get currentStatus(): OmoStatus {
		return this.status;
	}

	start(): void {
		this.stopped = false;
		this.connect();
	}

	stop(): void {
		this.stopped = true;
		this.ws?.close();
	}

	command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		const ws = this.ws;
		if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error("omo_not_connected"));
		const id = `g${this.nextId++}`;
		return new Promise<T>((resolve, reject) => {
			this.pending.set(id, { command: type, resolve: resolve as (d: unknown) => void, reject });
			ws.send(JSON.stringify({ id, type, ...params }));
		});
	}

	send(record: Record<string, unknown>): void {
		this.ws?.send(JSON.stringify(record));
	}

	private setStatus(status: OmoStatus, detail?: string): void {
		this.status = status;
		this.handlers.onStatus(status, detail);
	}

	private connect(): void {
		this.setStatus("connecting");
		const ws = new WebSocket(this.url, { headers: { Authorization: `Bearer ${this.token}` } } as unknown as string[]);
		this.ws = ws;
		ws.onopen = () => {
			this.command("get_protocol_info")
				.then((info) => {
					const mode = (info as { mode?: string }).mode;
					if (mode !== "multi") throw new Error(`omo host is not multi-session (mode=${mode})`);
					// "question": ask_user_question arrives as one broadcast `question` request that omo replays to
					// connections attaching later, instead of per-connection select/input dialogs lost on reconnect.
					return this.command("set_client_info", { width: 100, capabilities: ["question", "extension_events"] });
				})
				.then(() => {
					this.retryMs = 1000;
					this.setStatus("ready");
				})
				.catch((error: Error) => {
					this.setStatus("disconnected", error.message);
					ws.close();
				});
		};
		ws.onmessage = (event) => this.handleLine(String(event.data));
		ws.onclose = () => {
			for (const [, p] of this.pending) p.reject(new Error("omo_disconnected"));
			this.pending.clear();
			this.ws = null;
			this.setStatus("disconnected");
			if (!this.stopped) {
				setTimeout(() => this.connect(), this.retryMs);
				this.retryMs = Math.min(this.retryMs * 2, 30_000);
			}
		};
		ws.onerror = () => ws.close();
	}

	private handleLine(line: string): void {
		let record: OmoEvent | OmoResponse;
		try {
			record = JSON.parse(line);
		} catch {
			return;
		}
		if (record.type === "response") {
			const response = record as OmoResponse;
			const p = this.pending.get(response.id);
			if (!p) return;
			this.pending.delete(response.id);
			if (response.success) p.resolve(response.data);
			else p.reject(new OmoCommandError(p.command, response.error ?? "unknown_error"));
			return;
		}
		this.handlers.onEvent(record as OmoEvent);
	}
}
