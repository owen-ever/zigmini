import type { OmoEvent } from "./client.ts";

/**
 * Bug 704: an update moves main to the new engine first and checks it there; running work follows only when this says `moved`
 * (src/update/handoff.ts). The check calls no model of its own: main must open from the same file with the same model, and a turn
 * that was running must get an answer from the model on the new engine. An idle main is checked by its open and its state alone.
 *
 * Bug 1017: `connecting` says that this gateway has no link to the engines yet, as after a restart, so the move has not begun and nothing
 * is known about main. It is a mark on `moving`, because an update that does not know it then asks again instead of taking it for an end.
 */
export type MainMove = { readonly state: "moving"; readonly connecting?: true } | { readonly state: "moved" | "unsupported" } | { readonly state: "failed"; readonly reason: string };

export interface MainState {
	readonly sessionId?: unknown;
	readonly model?: { readonly provider?: unknown; readonly id?: unknown } | null;
	readonly isStreaming?: unknown;
}

export interface MainMoveDeps {
	/** True when the active generation holds this session. */
	readonly onActive: (sessionId: string) => boolean;
	/** False when an old generation's engine cannot release a session at a step boundary: it drains its turns to their end. Null: not known yet. */
	readonly supported: () => boolean | null;
	/** Asks the generation that holds the session to release it at its next step boundary. */
	readonly handOff: (sessionId: string) => Promise<unknown>;
	/** Opens main where its session is, else on the active generation; null when main has no conversation file yet. */
	readonly open: () => Promise<string | null>;
	readonly state: (sessionId: string) => Promise<MainState>;
	/** Whether the works were opened after the last connection. */
	readonly worksBack: () => boolean;
}

const modelOf = (state: MainState) => state.model ? `${String(state.model.provider)}/${String(state.model.id)}` : null;

export class MainMover {
	private result: MainMove | null = null;
	private readonly closed = new Set<string>();
	private readonly answered = new Set<string>();
	private readonly settled = new Set<string>();
	/** Looks again at what the move waits for. */
	private wake: () => void = () => {};

	constructor(private readonly deps: MainMoveDeps) {}

	/**
	 * The update asks again until the answer is not `moving`; the next question after that starts a new move. The old engine drains on
	 * that answer and opens no session from then on, so the answer waits for the works the restarted gateway still has to open there.
	 */
	poll(): MainMove {
		if (this.result === null) {
			const supported = this.deps.supported();
			if (supported === null) return { state: "moving", connecting: true };
			this.result = { state: "moving" };
			void this.move(supported)
				.catch((error: unknown): MainMove => ({ state: "failed", reason: error instanceof Error ? error.message : String(error) }))
				.then((result) => { this.result = result; });
		}
		const result = this.result;
		if (result.state === "moving" || (result.state !== "failed" && !this.deps.worksBack())) return { state: "moving" };
		this.result = null;
		return result;
	}

	/** Every engine event, after the hub handled it. */
	event(event: OmoEvent): void {
		if (this.result?.state !== "moving") return;
		const session = event.sessionId as string;
		const message = event.message as { role?: unknown; stopReason?: unknown } | undefined;
		if (event.type === "session_closed" || event.type === "session_parked") this.closed.add(session);
		else if (event.type === "message_end" && message?.role === "assistant" && message.stopReason !== "error" && message.stopReason !== "aborted") this.answered.add(session);
		else if (event.type === "agent_settled") this.settled.add(session);
		this.wake();
	}

	private until(ok: () => boolean): Promise<void> {
		return new Promise((resolve) => {
			this.wake = () => { if (ok()) resolve(); };
			this.wake();
		});
	}

	private async move(supported: boolean): Promise<MainMove> {
		for (const seen of [this.closed, this.answered, this.settled]) seen.clear();
		if (!supported) return { state: "unsupported" };
		let main = await this.deps.open();
		if (main === null) return { state: "moved" };
		let before: MainState | null = null;
		if (!this.deps.onActive(main)) {
			const from = main;
			before = await this.deps.state(from);
			await this.deps.handOff(from);
			await this.until(() => this.closed.has(from));
			// Only what comes after the release counts as the new engine's: each engine numbers its sessions, so main can keep its id (bug 714).
			this.answered.clear();
			this.settled.clear();
			main = await this.deps.open();
			if (main === null || !this.deps.onActive(main)) return { state: "failed", reason: "main_not_moved" };
		}
		const to = main;
		const state = await this.deps.state(to);
		if (modelOf(state) === null) return { state: "failed", reason: "main_model_missing" };
		if (before !== null && state.sessionId !== before.sessionId) return { state: "failed", reason: "main_session_changed" };
		if (before !== null && modelOf(state) !== modelOf(before)) return { state: "failed", reason: "main_model_changed" };
		if (state.isStreaming !== true) return { state: "moved" };
		await this.until(() => this.answered.has(to) || this.settled.has(to));
		return this.answered.has(to) ? { state: "moved" } : { state: "failed", reason: "main_turn_failed" };
	}
}
