import type { DialogAnswer, DialogGate, DialogMethod, DialogResolution } from "./approvals.ts";
import type { SttProvider } from "./adapters/voice/stt.ts";
import { type OmoClient, OmoCommandError, type OmoEvent, type OmoStatus } from "./omo/client.ts";
import { type ActionAnswerData, type ConversationInfo, type Envelope, PROTOCOL_VERSION, type Source, type Trust } from "./protocol.ts";
import type { Store, StoredEvent } from "./store.ts";

export type Broadcast = (envelope: Envelope) => void;

export interface HistoryQuery {
	before?: number;
	after?: number;
	limit?: number;
}

/** `hasMore`: whether older events exist before this page (null for a resume page, which says nothing about that). */
export interface HistoryPage {
	mode: "latest" | "before" | "after";
	events: Envelope[];
	hasMore: boolean | null;
	reset?: true;
}

const HISTORY_PAGE = 100;
const HISTORY_MAX_PAGE = 500;
const HISTORY_MAX_RESUME = 1000;

export interface HubOptions {
	cwd: string;
	sessionDir: string;
	permissionPreset: string;
	sttLanguage: string;
	questionGraceMs?: number;
}

interface OpenResult {
	sessionId: string;
	streaming: boolean;
}

export interface SlashCommand {
	name: string;
	description: string;
	source: string;
}

interface ConvRuntime {
	sessionId: string | null;
	opening: Promise<OpenResult> | null;
	running: boolean;
	itemId: string | null;
	itemText: string;
}

interface ContentPart {
	type?: string;
	text?: string;
	thinking?: string;
}

interface SessionEntry {
	type?: string;
	id?: string;
	timestamp?: string;
	message?: { role?: string; content?: ContentPart[] | string; stopReason?: string };
}

interface EntriesResult {
	entries: SessionEntry[];
	leafId: string | null;
}

interface QuestionItem {
	id: string;
	header?: string;
	question: string;
	options: { label: string; description?: string }[];
	multiSelect?: boolean;
}

/** omo's `extension_ui_request{method:"question"}` frame (ask_user_question), also listed in open_session `state.pendingQuestions`. */
interface QuestionFrame {
	id: string;
	toolCallId?: string;
	questions: QuestionItem[];
	askedAtMs?: number;
	deadlineAtMs?: number;
}

interface QuestionCard {
	actionId: string;
	conv: string;
	method: "question";
	permission: false;
	title: string;
	detail: string;
	options: string[];
	questions: QuestionItem[];
	createdAt: number;
	deadlineAt: number;
}

const QUESTION_OUTCOME_BY: Record<string, "user" | "timeout" | "cancelled"> = { answered: "user", "comment-submitted": "user", timed_out: "timeout", cancelled: "cancelled" };

const DIALOG_METHODS = new Set<DialogMethod>(["select", "confirm", "input", "editor"]);
const ASK_TOOL = /(^|__)ask_user_question$/;
const QUESTION_GRACE_MS = 4000;
const PERMISSION_PREFIX = "Permission required:";
const AUTO_CONTINUE_LIMIT = 2;
const CONTINUE_PROMPT =
	"[게이트웨이 알림] 게이트웨이나 omo가 재시작되면서 이전 작업이 중간에 끊겼습니다. 세션 기록에서 마지막으로 한 일을 확인하고, 이미 끝난 단계는 반복하지 말고 끊긴 지점부터 이어서 마무리해 주세요.";

export class Hub {
	private readonly runtime = new Map<string, ConvRuntime>();
	private readonly sessionToConv = new Map<string, string>();
	/** Open ask_user_question cards by omo question id (also the card's actionId). omo owns their lifetime. */
	private readonly questions = new Map<string, QuestionCard>();
	/** ask_user_question calls whose card has not reached this connection yet, by tool call id. */
	private readonly askWatches = new Map<string, { conv: string; timer: ReturnType<typeof setTimeout> }>();
	private omoStatus: OmoStatus = "disconnected";
	private omo: OmoClient | null = null;
	private counter = 0;

	constructor(
		private readonly store: Store,
		private readonly dialogs: DialogGate,
		private readonly stt: SttProvider,
		private readonly options: HubOptions,
		private readonly broadcast: Broadcast,
	) {
		if (!store.getConversation("main")) store.createConversation("main", "main");
	}

	attachOmo(omo: OmoClient): void {
		this.omo = omo;
	}

	snapshot(): Record<string, unknown> {
		return {
			conversations: this.store.listConversations(),
			approvals: [...this.dialogs.list(), ...this.questions.values()],
			omo: this.omoStatus,
			stt: this.stt.name,
		};
	}

	/**
	 * One page of a conversation's stored events, oldest first. `after` resumes from the last event a client has
	 * (falling back to the latest page with `reset` when too much was missed), `before` pages further back.
	 */
	history(conv: string, query: HistoryQuery = {}): HistoryPage {
		const limit = Math.min(Math.max(Math.trunc(query.limit ?? HISTORY_PAGE), 1), HISTORY_MAX_PAGE);
		const toEnvelope = (e: StoredEvent): Envelope => ({ v: PROTOCOL_VERSION, id: `h${e.seq}`, ts: e.ts, conv: e.conv, type: e.type, data: e.data, seq: e.seq });
		if (query.after !== undefined) {
			const missed = this.store.eventsAfter(conv, query.after, HISTORY_MAX_RESUME + 1);
			if (missed.length <= HISTORY_MAX_RESUME) return { mode: "after", events: missed.map(toEnvelope), hasMore: null };
		}
		const rows = query.before !== undefined ? this.store.eventsBefore(conv, query.before, limit + 1) : this.store.recentEvents(conv, limit + 1);
		const hasMore = rows.length > limit;
		const events = (hasMore ? rows.slice(1) : rows).map(toEnvelope);
		if (query.before !== undefined) return { mode: "before", events, hasMore };
		return { mode: "latest", events, hasMore, ...(query.after !== undefined ? { reset: true } : {}) };
	}

	createConversation(title: string): ConversationInfo {
		const conv = this.store.createConversation(this.nextId("c"), title.trim() || "새 대화");
		this.emit("*", "conversation.created", conv);
		return conv;
	}

	onOmoStatus(status: OmoStatus, detail?: string): Promise<void> {
		this.omoStatus = status;
		if (status !== "ready") {
			this.sessionToConv.clear();
			// Questions survive in omo; open_session replays the ones still pending (syncQuestions).
			this.questions.clear();
			for (const [conv, rt] of this.runtime) {
				rt.sessionId = null;
				rt.opening = null;
				rt.running = false;
				this.dialogs.cancelConversation(conv, "omo 연결이 끊겼습니다.");
			}
		}
		this.emit("*", "omo.status", { status, detail: detail ?? null }, false);
		return status === "ready" ? this.recover() : Promise.resolve();
	}

	/**
	 * omo 연결이 (다시) 준비되면 끝나지 않은 턴이 남은 대화를 세션에 다시 붙입니다.
	 * 게이트웨이가 꺼져 있던 동안 나온 답은 세션 기록에서 채우고, 그 사이 끝난 턴은 마무리 표시를 하고,
	 * omo 쪽에서도 끊긴 턴은 자동으로 이어서 하라고 지시합니다(한 지시당 최대 AUTO_CONTINUE_LIMIT 번).
	 */
	async recover(): Promise<void> {
		for (const conv of this.store.listConversations()) {
			try {
				if (this.hasUnfinishedTurn(conv.id)) await this.recoverConversation(conv);
				else if (this.openQuestionCards(conv.id).size > 0) await this.ensureSession(conv);
			} catch (error) {
				this.emit(conv.id, "error", { message: `이전 작업 복구 실패: ${errorMessage(error)}` });
			}
		}
	}

	async sendText(convId: string, text: string, src: Source, trust: Trust): Promise<void> {
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const body = text.trim();
		if (!body) return;
		this.emit(convId, "message.user", { text: body, src, trust });
		try {
			const { sessionId } = await this.ensureSession(conv);
			const rt = this.rt(convId);
			const params: Record<string, unknown> = { sessionId, message: body };
			if (rt.running) params.streamingBehavior = "steer";
			await this.requireOmo().command("prompt", params);
		} catch (error) {
			this.emit(convId, "error", { message: errorMessage(error) });
		}
	}

	async sendVoice(convId: string, audio: Blob, filename: string, src: Source): Promise<string> {
		const text = await this.stt.transcribe(audio, { language: this.options.sttLanguage, filename });
		await this.sendText(convId, text, { ...src, device: src.device ?? "mic" }, "owner-voice");
		return text;
	}

	async interrupt(convId: string): Promise<void> {
		const rt = this.rt(convId);
		if (!rt.sessionId || !rt.running) return;
		await this.requireOmo().command("abort", { sessionId: rt.sessionId });
		this.dialogs.cancelConversation(convId, "사용자가 작업을 중단했습니다.");
	}

	/** omo's slash commands and skills for the conversation's session, trimmed to what the input menu shows. */
	async commands(convId: string): Promise<SlashCommand[]> {
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const { sessionId } = await this.ensureSession(conv);
		const { commands } = await this.requireOmo().command<{ commands: { name: string; description?: string; source: string }[] }>("get_commands", { sessionId });
		return commands.map((c) => ({ name: c.name, description: c.description ?? "", source: c.source }));
	}

	answerAction(data: ActionAnswerData): boolean {
		const question = this.questions.get(data.actionId);
		if (question) return this.answerQuestion(question, data);
		let answer: DialogAnswer;
		if (data.cancel) answer = { kind: "cancel", reason: null };
		else if (typeof data.confirmed === "boolean") answer = { kind: "confirm", confirmed: data.confirmed };
		else if (typeof data.value === "string") answer = { kind: "value", value: data.value };
		else return false;
		return this.dialogs.answer(data.actionId, answer);
	}

	onEvent(event: OmoEvent): void {
		if (event.type === "question_resolved") {
			this.resolveQuestion(event);
			return;
		}
		const sessionId = typeof event.sessionId === "string" ? event.sessionId : null;
		const conv = sessionId ? this.sessionToConv.get(sessionId) : undefined;
		if (!conv || !sessionId) return;
		const rt = this.rt(conv);
		switch (event.type) {
			case "agent_start":
				if (!rt.running) {
					rt.running = true;
					this.emit(conv, "turn.started", {});
				}
				return;
			case "message_start": {
				const message = event.message as { role?: string } | undefined;
				if (message?.role === "assistant") {
					rt.itemId = this.nextId("m");
					rt.itemText = "";
				}
				return;
			}
			case "message_update": {
				const delta = event.assistantMessageEvent as { type?: string; delta?: string } | undefined;
				if (typeof delta?.delta !== "string" || !rt.itemId) return;
				if (delta.type === "text_delta") {
					rt.itemText += delta.delta;
					this.emit(conv, "message.delta", { itemId: rt.itemId, delta: delta.delta }, false);
				} else if (delta.type === "thinking_delta") {
					this.emit(conv, "thinking.delta", { itemId: rt.itemId, delta: delta.delta }, false);
				}
				return;
			}
			case "message_end": {
				const message = event.message as { role?: string; content?: ContentPart[]; stopReason?: string; errorMessage?: string } | undefined;
				if (message?.role !== "assistant") return;
				const itemId = rt.itemId ?? this.nextId("m");
				const content = message.content ?? [];
				const thinking = content.filter((c) => c.type === "thinking").map((c) => c.thinking ?? "").join("\n\n").trim();
				if (thinking) this.emit(conv, "thinking.final", { itemId, text: thinking });
				const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
				if (text || rt.itemText) this.emit(conv, "message.final", { itemId, text: text || rt.itemText });
				if (message.stopReason === "aborted") {
					this.emit(conv, "notice", { message: "작업을 중단했습니다.", level: "info" });
				} else if (message.stopReason === "error" || message.errorMessage) {
					this.emit(conv, "error", { message: message.errorMessage ?? "모델 응답 오류" });
				}
				rt.itemId = null;
				rt.itemText = "";
				return;
			}
			case "tool_execution_start":
				this.emit(conv, "progress.update", {
					itemId: event.toolCallId,
					kind: event.toolName,
					summary: summarizeArgs(event.args),
					status: "inProgress",
				});
				if (ASK_TOOL.test(String(event.toolName))) this.watchAsk(conv, String(event.toolCallId), event.args);
				return;
			case "tool_execution_end": {
				this.unwatchAsk(String(event.toolCallId));
				const result = event.result as { content?: ContentPart[] } | undefined;
				const output = (result?.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
				this.emit(conv, "progress.update", {
					itemId: event.toolCallId,
					kind: event.toolName,
					summary: summarizeArgs(event.args),
					status: event.isError ? "failed" : "completed",
					output: output.slice(0, 2000),
				});
				return;
			}
			case "agent_settled":
				rt.running = false;
				this.unwatchConversation(conv);
				this.dialogs.cancelConversation(conv, "작업이 끝났습니다.");
				this.emit(conv, "turn.completed", { status: "completed" });
				void this.saveCursor(conv, sessionId);
				return;
			case "extension_ui_request":
				this.onUiRequest(conv, sessionId, event);
				return;
			case "session_closed":
			case "session_parked":
				this.sessionToConv.delete(sessionId);
				rt.sessionId = null;
				rt.running = false;
				return;
			default:
				return;
		}
	}

	private onUiRequest(conv: string, sessionId: string, event: OmoEvent): void {
		const method = event.method as string;
		const requestId = String(event.id);
		if (method === "notify") {
			this.emit(conv, "notice", { message: event.message, level: event.notifyType ?? "info" });
			return;
		}
		if (method === "question") {
			this.unwatchConversation(conv);
			this.openQuestion(conv, event as unknown as QuestionFrame);
			return;
		}
		if (!DIALOG_METHODS.has(method as DialogMethod)) return;
		this.unwatchConversation(conv);
		const rawTitle = typeof event.title === "string" ? event.title : "";
		const permission = method === "select" && rawTitle.startsWith(PERMISSION_PREFIX);
		const [firstLine, ...rest] = rawTitle.split("\n");
		const detailParts = [rest.join("\n").trim(), typeof event.message === "string" ? event.message : "", typeof event.prefill === "string" ? event.prefill : ""];
		const actionId = this.nextId("a");
		const request = this.dialogs.open(
			{
				actionId,
				conv,
				method: method as DialogMethod,
				permission,
				title: permission ? `권한 요청: ${firstLine?.slice(PERMISSION_PREFIX.length).trim() ?? ""}` : (firstLine ?? ""),
				detail: detailParts.filter(Boolean).join("\n\n"),
				options: Array.isArray(event.options) ? (event.options as unknown[]).map(String) : [],
			},
			(resolution) => this.onDialogResolved(sessionId, requestId, conv, resolution),
		);
		this.emit(conv, "action.request", request);
	}

	private onDialogResolved(sessionId: string, requestId: string, conv: string, resolution: DialogResolution): void {
		if (resolution.by !== "cancelled" || this.sessionToConv.has(sessionId)) {
			const base = { type: "extension_ui_response", id: requestId, sessionId };
			const a = resolution.answer;
			if (a.kind === "value") this.omo?.send({ ...base, value: a.value });
			else if (a.kind === "confirm") this.omo?.send({ ...base, confirmed: a.confirmed });
			else this.omo?.send({ ...base, cancelled: true });
		}
		this.emit(conv, "action.resolved", resolution);
	}

	/** Shows an ask_user_question card once; a replay of a card already in the conversation history only re-arms it. */
	private openQuestion(conv: string, frame: QuestionFrame): void {
		if (this.questions.has(frame.id)) return;
		const now = Date.now();
		const card: QuestionCard = {
			actionId: frame.id,
			conv,
			method: "question",
			permission: false,
			title: frame.questions.map((q) => q.header || q.question).join(" · "),
			detail: "",
			options: [],
			questions: frame.questions,
			createdAt: frame.askedAtMs ?? now,
			deadlineAt: frame.deadlineAtMs ?? now,
		};
		this.questions.set(frame.id, card);
		if (!this.openQuestionCards(conv).has(frame.id)) this.emit(conv, "action.request", card);
	}

	private answerQuestion(card: QuestionCard, data: ActionAnswerData): boolean {
		const sessionId = this.rt(card.conv).sessionId;
		if (!sessionId || !this.omo) return false;
		const base = { type: "extension_ui_response", id: card.actionId, sessionId };
		if (data.cancel) this.omo.send({ ...base, cancelled: true });
		else if (data.answers) this.omo.send({ ...base, answers: data.answers, comment: data.comment ?? "" });
		else return false;
		return true;
	}

	private resolveQuestion(event: OmoEvent): void {
		const id = String(event.id);
		const card = this.questions.get(id);
		if (!card) return;
		this.questions.delete(id);
		const outcome = String(event.outcome);
		this.emit(card.conv, "action.resolved", {
			actionId: id,
			answer: { kind: "question", outcome, answers: event.answers ?? {}, comment: event.comment ?? "" },
			by: QUESTION_OUTCOME_BY[outcome] ?? "user",
		});
	}

	/** After (re)attaching: re-arm the questions omo still waits on, and close history cards omo no longer has. */
	private syncQuestions(conv: string, pending: QuestionFrame[]): void {
		for (const frame of pending) this.openQuestion(conv, frame);
		const live = new Set(pending.map((f) => f.id));
		for (const id of this.openQuestionCards(conv)) {
			if (live.has(id)) continue;
			this.emit(conv, "action.resolved", { actionId: id, answer: { kind: "cancel", reason: "게이트웨이가 꺼져 있던 동안 끝난 질문입니다." }, by: "cancelled" });
		}
	}

	/** ids of question cards in the conversation history that have no action.resolved yet. */
	private openQuestionCards(conv: string): Set<string> {
		const open = new Set<string>();
		for (const e of this.store.recentEvents(conv)) {
			const data = e.data as { actionId?: string; method?: string };
			if (!data.actionId) continue;
			if (e.type === "action.request" && data.method === "question") open.add(data.actionId);
			else if (e.type === "action.resolved") open.delete(data.actionId);
		}
		return open;
	}

	private async recoverConversation(conv: ConversationInfo): Promise<void> {
		const { sessionId, streaming } = await this.ensureSession(conv);
		const rt = this.rt(conv.id);
		if (streaming) rt.running = true;
		const { entries, leafId } = await this.entriesOfOpenTurn(conv.id, sessionId);
		const recovered = this.emitMissedAnswers(conv.id, entries);
		if (!this.hasUnfinishedTurn(conv.id)) return;
		if (rt.running) {
			this.emit(conv.id, "notice", { kind: "reattached", level: "info", message: `게이트웨이가 다시 연결돼 진행 중인 작업을 이어서 받습니다.${recoveredNote(recovered)}` });
			return;
		}
		const last = [...entries].reverse().find((e) => e.type === "message" && e.message)?.message;
		if (last?.role === "assistant" && last.stopReason === "stop") {
			if (leafId) this.store.setCursor(conv.id, leafId);
			this.emit(conv.id, "notice", { kind: "recovered", level: "info", message: `게이트웨이가 꺼져 있던 동안 끝난 작업 결과를 가져왔습니다.${recoveredNote(recovered)}` });
			this.emit(conv.id, "turn.completed", { status: "completed" });
			return;
		}
		const tries = this.store
			.eventsAfter(conv.id, this.store.lastSeq(conv.id, "message.user"))
			.filter((e) => e.type === "notice" && (e.data as { kind?: string }).kind === "auto-continue").length;
		if (tries >= AUTO_CONTINUE_LIMIT) {
			this.emit(conv.id, "notice", { kind: "interrupted", level: "warning", message: `작업이 끊겨 자동으로 ${tries}번 이어 보냈지만 끝나지 않았습니다. 확인 후 다시 지시해 주세요.` });
			this.emit(conv.id, "turn.completed", { status: "interrupted" });
			return;
		}
		const promptReached = entries.some((e) => e.type === "message" && e.message?.role === "user");
		const lastUser = this.store.eventsAfter(conv.id, this.store.lastSeq(conv.id, "message.user") - 1)[0]?.data as { text?: string } | undefined;
		const message = promptReached || !lastUser?.text ? CONTINUE_PROMPT : lastUser.text;
		this.emit(conv.id, "notice", { kind: "auto-continue", level: "warning", message: `재시작으로 끊긴 작업을 이어서 진행합니다 (${tries + 1}/${AUTO_CONTINUE_LIMIT}).${recoveredNote(recovered)}` });
		await this.requireOmo().command("prompt", { sessionId, message });
	}

	private hasUnfinishedTurn(conv: string): boolean {
		return this.store.lastSeq(conv, "turn.started") > this.store.lastSeq(conv, "turn.completed");
	}

	/** 마지막으로 끝난 턴 이후의 세션 항목. 커서가 없거나 무효하면 전체에서 이번 턴 지시 시각 이후만 고릅니다. */
	private async entriesOfOpenTurn(conv: string, sessionId: string): Promise<EntriesResult> {
		const omo = this.requireOmo();
		const cursor = this.store.getCursor(conv);
		if (cursor) {
			try {
				return await omo.command<EntriesResult>("get_entries", { sessionId, since: cursor });
			} catch (error) {
				if (!(error instanceof OmoCommandError)) throw error;
			}
		}
		const all = await omo.command<EntriesResult>("get_entries", { sessionId });
		const firstUser = this.store.eventsAfter(conv, this.store.lastSeq(conv, "turn.completed")).find((e) => e.type === "message.user");
		if (!firstUser) return all;
		// 컨테이너와 호스트 시계가 조금 어긋날 수 있어 5초 여유를 둡니다. 겹친 답은 emitMissedAnswers 가 걸러 냅니다.
		const since = new Date(Date.parse(firstUser.ts) - 5000).toISOString();
		return { leafId: all.leafId, entries: all.entries.filter((e) => (e.timestamp ?? "") >= since) };
	}

	/** 세션에는 있지만 이번 턴 기록에 아직 없는 어시스턴트 답을 message.final 로 보냅니다. */
	private emitMissedAnswers(conv: string, entries: SessionEntry[]): number {
		const shown = new Set(
			this.store
				.eventsAfter(conv, this.store.lastSeq(conv, "turn.completed"))
				.filter((e) => e.type === "message.final")
				.map((e) => (e.data as { text?: string }).text),
		);
		let count = 0;
		for (const entry of entries) {
			if (entry.type !== "message" || entry.message?.role !== "assistant") continue;
			const text = contentText(entry.message.content);
			if (!text || shown.has(text)) continue;
			shown.add(text);
			this.emit(conv, "message.final", { itemId: this.nextId("m"), text, recovered: true });
			count += 1;
		}
		return count;
	}

	private async saveCursor(conv: string, sessionId: string): Promise<void> {
		const cursor = this.store.getCursor(conv);
		try {
			const result = await this.requireOmo().command<EntriesResult>("get_entries", cursor ? { sessionId, since: cursor } : { sessionId });
			if (result.leafId) this.store.setCursor(conv, result.leafId);
		} catch (error) {
			console.error(`omo cursor update failed (${conv}): ${errorMessage(error)}`);
		}
	}

	private openSession(conv: ConversationInfo) {
		const storedPath = conv.threadId?.startsWith("/") ? conv.threadId : null;
		const sessionPath = storedPath ?? `${this.options.sessionDir.replace(/\/$/, "")}/zgw-${conv.id}.jsonl`;
		const opened = this.requireOmo().command<{ sessionId: string; state?: { isStreaming?: boolean; pendingQuestions?: QuestionFrame[] } }>("open_session", {
			sessionPath,
			cwd: this.options.cwd,
			permissionPreset: this.options.permissionPreset,
			retain_on_disconnect: true,
			kind: "interactive",
			context: { zgw_conv: conv.id },
		});
		return { sessionPath, opened };
	}

	private watchAsk(conv: string, toolCallId: string, args: unknown): void {
		this.unwatchAsk(toolCallId);
		const timer = setTimeout(() => void this.recoverMissingQuestion(conv, toolCallId, args), this.options.questionGraceMs ?? QUESTION_GRACE_MS);
		this.askWatches.set(toolCallId, { conv, timer });
	}

	private unwatchAsk(toolCallId: string): void {
		const watch = this.askWatches.get(toolCallId);
		if (!watch) return;
		clearTimeout(watch.timer);
		this.askWatches.delete(toolCallId);
	}

	private unwatchConversation(conv: string): void {
		for (const [id, watch] of this.askWatches) if (watch.conv === conv) this.unwatchAsk(id);
	}

	/**
	 * An ask_user_question whose card never arrived: omo may have routed it to another connection.
	 * Re-attaching lists the questions omo still waits on; if ours is not among them, show its text so it is not invisible.
	 */
	private async recoverMissingQuestion(conv: string, toolCallId: string, args: unknown): Promise<void> {
		if (!this.askWatches.delete(toolCallId)) return;
		const info = this.store.getConversation(conv);
		if (info) {
			try {
				const { state } = await this.openSession(info).opened;
				const pending = state?.pendingQuestions ?? [];
				for (const frame of pending) this.openQuestion(conv, frame);
				if (pending.some((f) => f.toolCallId === toolCallId || f.toolCallId === undefined)) return;
			} catch (error) {
				console.error(`question recovery failed (${conv}): ${errorMessage(error)}`);
			}
		}
		this.emit(conv, "notice", { kind: "question-unreachable", level: "warning", message: unreachableQuestionText(args) });
	}

	private async ensureSession(conv: ConversationInfo): Promise<OpenResult> {
		const rt = this.rt(conv.id);
		if (rt.sessionId) return { sessionId: rt.sessionId, streaming: rt.running };
		if (rt.opening) return rt.opening;
		const { sessionPath, opened } = this.openSession(conv);
		rt.opening = opened
			.then((data) => {
				rt.sessionId = data.sessionId;
				this.sessionToConv.set(data.sessionId, conv.id);
				if (conv.threadId !== sessionPath) {
					this.store.setThread(conv.id, sessionPath);
					this.emit(conv.id, "conversation.thread", { threadId: sessionPath });
				}
				this.syncQuestions(conv.id, data.state?.pendingQuestions ?? []);
				return { sessionId: data.sessionId, streaming: data.state?.isStreaming === true };
			})
			.finally(() => {
				rt.opening = null;
			});
		return rt.opening;
	}

	private requireOmo(): OmoClient {
		if (!this.omo) throw new Error("omo_not_attached");
		return this.omo;
	}

	private rt(conv: string): ConvRuntime {
		let rt = this.runtime.get(conv);
		if (!rt) {
			rt = { sessionId: null, opening: null, running: false, itemId: null, itemText: "" };
			this.runtime.set(conv, rt);
		}
		return rt;
	}

	private nextId(prefix: string): string {
		return `${prefix}${Date.now().toString(36)}${(this.counter++).toString(36)}`;
	}

	private emit(conv: string, type: string, data: unknown, persist = true): void {
		const stored = persist && conv !== "*" ? this.store.appendEvent(conv, type, data) : null;
		this.broadcast({ v: PROTOCOL_VERSION, id: this.nextId("e"), ts: stored?.ts ?? new Date().toISOString(), conv, type, data, ...(stored ? { seq: stored.seq } : {}) });
	}
}

function unreachableQuestionText(args: unknown): string {
	const questions = ((args as { questions?: unknown } | undefined)?.questions ?? []) as Partial<QuestionItem>[];
	const lines = questions.map((q) => {
		const options = (q.options ?? []).map((o) => o.label).join(" / ");
		return `- ${q.header ? `[${q.header}] ` : ""}${q.question ?? ""}${q.multiSelect ? " (여러 개 선택 가능)" : ""}${options ? `: ${options}` : ""}`;
	});
	return ["질문 창이 웹에 도착하지 않았습니다. 중단 버튼을 누른 뒤 채팅으로 답해 주세요.", ...lines].join("\n");
}

function summarizeArgs(args: unknown): string {
	if (!args || typeof args !== "object") return "";
	const a = args as Record<string, unknown>;
	for (const key of ["command", "path", "file_path", "url", "query", "code"]) {
		if (typeof a[key] === "string") return String(a[key]).slice(0, 300);
	}
	return JSON.stringify(a).slice(0, 300);
}

function contentText(content: ContentPart[] | string | undefined): string {
	if (typeof content === "string") return content;
	return (content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
}

function recoveredNote(count: number): string {
	return count > 0 ? ` 놓친 답변 ${count}개를 채웠습니다.` : "";
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
