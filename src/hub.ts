import { scopedActionId, type DialogAnswer, type DialogGate, type DialogMethod, type DialogRequest, type DialogResolution } from "./approvals.ts";
import type { SttProvider } from "./adapters/voice/stt.ts";
import { type OmoClient, OmoCommandError, type OmoEvent, type OmoStatus } from "./omo/client.ts";
import { type ActionAnswerData, type ConversationInfo, type Envelope, PROTOCOL_VERSION, type Source, type Trust } from "./protocol.ts";
import { readFileSync, statSync } from "node:fs";
import { mediaFile } from "./media.ts";
import type { Store, StoredEvent } from "./store.ts";
import { type TranscriptLog, toRecord } from "./transcript.ts";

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
	/** When a conversation moves to a fresh omo session (see rotationReason). */
	rotation?: { maxAgeMs?: number; idleMs?: number; maxBytes?: number };
	/** Size of an omo session file, or null when it cannot be read. */
	sessionBytes?: (path: string) => number | null;
	transcript?: TranscriptLog;
	/** Where attached images live (`dir`, as this process sees it) and the same folder's path on the Mac, for the agent. */
	media?: { dir: string; hostDir?: string };
	now?: () => number;
}

/** Anthropic rejects images over 5 MB; bigger attachments reach the agent as a file path only. */
const PROMPT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const MAX_ATTACHMENTS = 4;

export type RotationReason = "manual" | "age" | "size" | "overflow";

const ROTATE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const ROTATE_IDLE_MS = 20 * 60 * 1000;
// The failed main session was 18 MB on disk for a ~1.34M-token request; 8 MB keeps a flattened replay well under 1M.
const ROTATE_MAX_BYTES = 8 * 1024 * 1024;
const HANDOFF_MAX_CHARS = 8000;
const HANDOFF_LINE_CHARS = 600;
const CONTEXT_OVERFLOW = /prompt is too long|context overflow/i;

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
	lastPrompt: string | null;
	lastPromptIsRetry: boolean;
	/** A prompt that hit the model's context limit, re-sent in a fresh session once the turn settles. */
	overflowRetry: string | null;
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
export interface ScopedQuestionFrame {
	id: string;
	toolCallId?: string;
	questions: QuestionItem[];
	askedAtMs?: number;
	deadlineAtMs?: number;
}

interface QuestionCard {
	actionId: string;
	scope: string;
	conv: string;
	targetSessionPath: string;
	sourceRequestId: string;
	legacyActionId: string;
	method: "question";
	permission: false;
	title: string;
	detail: string;
	options: string[];
	questions: QuestionItem[];
	createdAt: number;
	deadlineAt: number;
}

export interface ScopedUiOwner {
	readonly conv: string;
	readonly scope: string;
	readonly sessionId: string;
	readonly sessionPath: string;
}

const QUESTION_OUTCOME_BY: Record<string, "user" | "timeout" | "cancelled"> = { answered: "user", "comment-submitted": "user", timed_out: "timeout", cancelled: "cancelled" };

const DIALOG_METHODS = new Set<DialogMethod>(["select", "confirm", "input", "editor"]);
const ASK_TOOL = /(^|__)ask_user_question$/;
const QUESTION_GRACE_MS = 4000;
const PERMISSION_PREFIX = "Permission required:";
const AUTO_CONTINUE_LIMIT = 2;
const CONTINUE_PROMPT =
	"[게이트웨이 알림] 게이트웨이나 omo가 재시작되면서 이전 작업이 중간에 끊겼습니다. 세션 기록에서 마지막으로 한 일을 확인하고, 이미 끝난 단계는 반복하지 말고 끊긴 지점부터 이어서 마무리해 주세요.";

/** A model as omo reports it (get_available_models / get_state); only the fields the gateway uses. */
interface OmoModel {
	provider: string;
	id: string;
	name?: string;
}

export interface ModelChoice {
	provider: string;
	id: string;
	name: string;
}

export interface ModelInfo {
	current: ModelChoice | null;
	thinkingLevel: string | null;
	options: ModelChoice[];
}

/** The model chosen from web/app, applied to every omo session the gateway opens. */
const MODEL_SETTING = "omo.model";
const DATED_MODEL_ID = /-\d{8}$/;

function modelChoice(m: OmoModel): ModelChoice {
	return { provider: m.provider, id: m.id, name: m.name || m.id };
}

/** omo's list without dated snapshots (claude-haiku-4-5-20251001) whose undated alias is also offered. */
export function modelOptions(models: OmoModel[]): ModelChoice[] {
	const ids = new Set(models.map((m) => `${m.provider}/${m.id}`));
	return models.filter((m) => !(DATED_MODEL_ID.test(m.id) && ids.has(`${m.provider}/${m.id.replace(DATED_MODEL_ID, "")}`))).map(modelChoice);
}

export class Hub {
	private readonly runtime = new Map<string, ConvRuntime>();
	private readonly sessionToConv = new Map<string, string>();
	/** Open ask_user_question cards by scope-qualified gateway action ID. omo owns their lifetime. */
	private readonly questions = new Map<string, QuestionCard>();
	private readonly legacyQuestionHistoryAliases = new Map<string, string>();
	private readonly uiOwners = new Map<string, ScopedUiOwner>();
	private readonly uiSessionScopes = new Map<string, string>();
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

	/** True while any conversation has a turn running or a session opening (the nightly omo upgrade waits for idle). */
	busy(): boolean {
		for (const rt of this.runtime.values()) if (rt.running || rt.opening) return true;
		return false;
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

	/** The models omo can use right now (its logged-in providers) and the one a conversation's session is on. */
	async models(convId = "main"): Promise<ModelInfo> {
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const omo = this.requireOmo();
		const { sessionId } = await this.ensureSession(conv);
		const [available, state] = await Promise.all([
			omo.command<{ models?: OmoModel[] }>("get_available_models", { sessionId }),
			omo.command<{ model?: OmoModel | null; thinkingLevel?: string }>("get_state", { sessionId }),
		]);
		return {
			current: state.model ? modelChoice(state.model) : null,
			thinkingLevel: state.thinkingLevel ?? null,
			options: modelOptions(available.models ?? []),
		};
	}

	/** Switches every open session now and remembers the choice for sessions opened later (rotation, restart). */
	async setModel(provider: string, modelId: string): Promise<ModelInfo> {
		const offered = await this.models("main");
		if (!offered.options.some((o) => o.provider === provider && o.id === modelId)) throw new Error(`unknown_model:${provider}/${modelId}`);
		this.store.setSetting(MODEL_SETTING, JSON.stringify({ provider, modelId }));
		const omo = this.requireOmo();
		for (const rt of this.runtime.values()) {
			if (rt.sessionId) await omo.command("extension_request", { sessionId: rt.sessionId, name: "zgw.set_model", data: { provider, modelId } });
		}
		const info = await this.models("main");
		this.emit("*", "model.changed", info, false);
		return info;
	}

	private savedModel(): { provider: string; modelId: string } | null {
		const raw = this.store.getSetting(MODEL_SETTING);
		if (!raw) return null;
		try {
			const v = JSON.parse(raw) as { provider?: unknown; modelId?: unknown };
			return typeof v.provider === "string" && typeof v.modelId === "string" ? { provider: v.provider, modelId: v.modelId } : null;
		} catch {
			return null;
		}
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
			this.uiOwners.clear();
			this.uiSessionScopes.clear();
			for (const [conv, rt] of this.runtime) {
				rt.sessionId = null;
				rt.opening = null;
				rt.running = false;
				const scope = this.conversationScope(conv);
				this.dialogs.cancelScope(scope, "omo 연결이 끊겼습니다.");
				for (const [id, card] of this.questions) {
					if (card.scope !== scope) continue;
					this.questions.delete(id);
					this.legacyQuestionHistoryAliases.delete(id);
				}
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
				else if (this.openQuestionCards(conv.id, this.conversationScope(conv.id)).size > 0) await this.ensureSession(conv);
			} catch (error) {
				this.emit(conv.id, "error", { message: `이전 작업 복구 실패: ${errorMessage(error)}` });
			}
		}
	}

	/** `images` are names of files already uploaded to the media folder; unknown names are dropped. */
	async sendText(convId: string, text: string, src: Source, trust: Trust, images: string[] = []): Promise<void> {
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const body = text.trim();
		const dir = this.options.media?.dir;
		const attached = dir ? [...new Set(images)].filter((n) => mediaFile(dir, n)).slice(0, MAX_ATTACHMENTS) : [];
		if (!body && attached.length === 0) return;
		const reason = this.rotationReason(conv);
		if (reason) await this.rotateSession(convId, reason).catch((error) => this.emit(convId, "error", { message: `세션 교체 실패: ${errorMessage(error)}` }));
		this.emit(convId, "message.user", { text: body, src, trust, ...(attached.length ? { images: attached } : {}) });
		await this.prompt(convId, body, false, attached);
	}

	/** The attached files as model image blocks, plus a line naming where they are on the Mac. */
	private attachments(names: string[]): { images: { type: "image"; data: string; mimeType: string }[]; note: string } {
		const media = this.options.media;
		if (!media || names.length === 0) return { images: [], note: "" };
		const images: { type: "image"; data: string; mimeType: string }[] = [];
		for (const name of names) {
			const file = mediaFile(media.dir, name);
			if (!file || statSync(file.path).size > PROMPT_IMAGE_MAX_BYTES) continue;
			images.push({ type: "image", data: readFileSync(file.path).toString("base64"), mimeType: file.type });
		}
		const where = media.hostDir ?? media.dir;
		return { images, note: `[첨부 이미지 ${names.length}장: ${names.map((n) => `${where}/${n}`).join(", ")}]` };
	}

	/**
	 * Moves the conversation to a fresh omo session file. The chat history stays; the old session file stays on disk,
	 * and the next prompt carries a short note with the recent exchange (the handoff) so the new session has context.
	 */
	async rotateSession(convId: string, reason: RotationReason): Promise<ConversationInfo> {
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const rt = this.rt(convId);
		if (rt.running || rt.opening) throw new Error("turn_running");
		const from = conv.threadId;
		const to = `${this.options.sessionDir.replace(/\/$/, "")}/zgw-${conv.id}-${fileStamp(this.now())}.jsonl`;
		const handoff = this.buildHandoff(convId, reason, from);
		const oldSession = rt.sessionId;
		const oldOwner = oldSession ? this.ownerForConversation(convId, oldSession) : null;
		const scope = this.conversationScope(convId);
		this.dialogs.cancelScope(scope, "omo 세션을 새로 시작했습니다.");
		if (oldOwner) this.syncScopedQuestions(oldOwner, []);
		rt.sessionId = null;
		rt.itemId = null;
		rt.itemText = "";
		this.unwatchConversation(convId);
		if (oldSession) {
			this.sessionToConv.delete(oldSession);
			if (oldOwner) this.releaseScopedUiOwner(oldOwner);
		}
		if (this.omoStatus === "ready") {
			await this.closeOldSession(oldSession, from).catch((error) => console.error(`close_session failed (${convId}): ${errorMessage(error)}`));
		}
		this.store.rotateThread(convId, to, new Date(this.now()).toISOString(), handoff);
		this.emit(convId, "conversation.thread", { threadId: to });
		this.emit(convId, "session.rotated", { reason, from, to });
		this.emit(convId, "notice", {
			kind: "session-rotated",
			level: "info",
			message: `새 omo 세션으로 교체했습니다 (${this.reasonLabel(reason)}). 화면의 대화 기록은 그대로이고, 다음 메시지부터 새 세션에서 이어집니다.`,
		});
		return this.store.getConversation(convId) ?? conv;
	}

	/**
	 * Frees the replaced session in omo. One this connection never attached (e.g. retained across a gateway restart)
	 * is attached first only if omo still has it loaded, so a big old file is never loaded just to be closed.
	 */
	private async closeOldSession(sessionId: string | null, path: string | null): Promise<void> {
		const omo = this.requireOmo();
		if (sessionId) {
			await omo.command("close_session", { sessionId });
			return;
		}
		if (!path) return;
		const listed = await omo.command<{ sessions?: { sessionPath?: string }[] }>("list_sessions", { include_all: true });
		if (!(listed.sessions ?? []).some((s) => s.sessionPath === path)) return;
		const attached = await omo.command<{ sessionId: string }>("open_session", { sessionPath: path, cwd: this.options.cwd });
		await omo.command("close_session", { sessionId: attached.sessionId });
	}

	/** Rotates every conversation that is due (see rotationReason). Run periodically. */
	async sweepSessions(): Promise<void> {
		if (this.omoStatus !== "ready") return;
		for (const conv of this.store.listConversations()) {
			const reason = this.rotationReason(conv);
			if (!reason) continue;
			await this.rotateSession(conv.id, reason).catch((error) => console.error(`session rotation failed (${conv.id}): ${errorMessage(error)}`));
		}
	}

	/**
	 * Why the conversation should move to a fresh session now, or null. Never while it is in use (a running or
	 * unfinished turn, an open approval or question). "size": the session file is big enough that a full replay could
	 * exceed the model window. "age": the session is older than maxAgeMs, has been used, and was quiet for idleMs.
	 */
	private rotationReason(conv: ConversationInfo): RotationReason | null {
		if (!conv.threadId?.startsWith("/")) return null;
		const rt = this.rt(conv.id);
		if (rt.running || rt.opening || this.hasUnfinishedTurn(conv.id)) return null;
		const scope = this.conversationScope(conv.id);
		if (this.dialogs.listScope(scope).length > 0 || [...this.questions.values()].some((q) => q.scope === scope)) return null;
		const bytes = (this.options.sessionBytes ?? fileBytes)(conv.threadId);
		if (bytes !== null && bytes >= (this.options.rotation?.maxBytes ?? ROTATE_MAX_BYTES)) return "size";
		const now = this.now();
		const started = Date.parse(this.store.getSessionMeta(conv.id).startedAt ?? conv.createdAt);
		const usedSinceRotation = this.store.lastSeq(conv.id, "message.user") > this.store.lastSeq(conv.id, "session.rotated");
		if (!usedSinceRotation) return null;
		const last = this.store.lastActivity(conv.id);
		const quietFor = last ? now - Date.parse(last) : Number.POSITIVE_INFINITY;
		if (now - started >= (this.options.rotation?.maxAgeMs ?? ROTATE_MAX_AGE_MS) && quietFor >= (this.options.rotation?.idleMs ?? ROTATE_IDLE_MS)) return "age";
		return null;
	}

	private reasonLabel(reason: RotationReason): string {
		const hours = Math.round((this.options.rotation?.maxAgeMs ?? ROTATE_MAX_AGE_MS) / 3_600_000);
		return { manual: "직접 요청", age: `세션이 ${hours}시간을 넘겨 쉬는 중`, size: "세션 기록이 너무 커짐", overflow: "모델 컨텍스트 한도 초과" }[reason];
	}

	/** Recent user/assistant lines from the gateway's own history, newest kept, within HANDOFF_MAX_CHARS. */
	private buildHandoff(conv: string, reason: RotationReason, from: string | null): string {
		const lines: string[] = [];
		let budget = HANDOFF_MAX_CHARS;
		const said = this.store.recentEvents(conv, 400).filter((e) => e.type === "message.user" || e.type === "message.final");
		for (const e of said.reverse()) {
			const text = (e.data as { text?: string }).text?.trim();
			if (!text) continue;
			const clipped = text.length > HANDOFF_LINE_CHARS ? `${text.slice(0, HANDOFF_LINE_CHARS)}…` : text;
			const line = `${e.type === "message.user" ? "redacted" : "지그"}: ${clipped}`;
			if (line.length > budget) break;
			budget -= line.length;
			lines.unshift(line);
		}
		return [
			`[게이트웨이 알림] 이 대화는 새 omo 세션으로 교체됐습니다 (${this.reasonLabel(reason)}).`,
			from ? `이전 세션의 전체 기록은 ${from} 에 남아 있습니다. 파일이 크니 필요할 때 필요한 부분만 검색해서 보세요.` : "",
			"아래는 직전 대화의 최근 부분입니다. 맥락으로만 참고하세요.",
			"---",
			...lines,
			"---",
		]
			.filter(Boolean)
			.join("\n");
	}

	/** Sends one prompt; a pending handoff is prepended once. A context-overflow rejection moves to a fresh session and retries once. */
	private async prompt(convId: string, body: string, isRetry: boolean, images: string[] = []): Promise<void> {
		const conv = this.store.getConversation(convId);
		if (!conv) return;
		const rt = this.rt(convId);
		try {
			const { sessionId } = await this.ensureSession(conv);
			const handoff = rt.running ? null : this.store.getSessionMeta(convId).handoff;
			const attached = this.attachments(images);
			const text = [body, attached.note].filter(Boolean).join("\n\n");
			const params: Record<string, unknown> = { sessionId, message: handoff ? `${handoff}\n\n[이번 메시지]\n${text}` : text };
			if (attached.images.length) params.images = attached.images;
			if (rt.running) params.streamingBehavior = "steer";
			rt.lastPrompt = body;
			rt.lastPromptIsRetry = isRetry;
			await this.requireOmo().command("prompt", params);
			if (handoff) this.store.setHandoff(convId, null);
		} catch (error) {
			const message = errorMessage(error);
			if (!isRetry && CONTEXT_OVERFLOW.test(message)) {
				await this.recoverFromOverflow(convId, body);
				return;
			}
			this.emit(convId, "error", { message });
		}
	}

	private async recoverFromOverflow(convId: string, body: string): Promise<void> {
		this.emit(convId, "notice", { kind: "overflow-rotate", level: "warning", message: "모델 컨텍스트 한도를 넘어 새 omo 세션으로 옮기고 마지막 메시지를 다시 보냅니다." });
		try {
			await this.rotateSession(convId, "overflow");
		} catch (error) {
			this.emit(convId, "error", { message: `세션 교체 실패: ${errorMessage(error)}` });
			return;
		}
		await this.prompt(convId, body, true);
	}

	private now(): number {
		return this.options.now?.() ?? Date.now();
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
		this.dialogs.cancelScope(this.conversationScope(convId), "사용자가 작업을 중단했습니다.");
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
		const pending = this.resolvePendingAction(data.actionId);
		if (!pending) return false;
		if (pending.question) return this.answerQuestion(pending.question, data);
		const request = pending.dialog;
		if (!request || !this.currentScopedUiOwner(request.scope, request.targetSessionPath)) return false;
		let answer: DialogAnswer;
		if (data.cancel) answer = { kind: "cancel", reason: null };
		else if (typeof data.confirmed === "boolean") answer = { kind: "confirm", confirmed: data.confirmed };
		else if (typeof data.value === "string") answer = { kind: "value", value: data.value };
		else return false;
		return this.dialogs.answer(request.actionId, answer);
	}

	onEvent(event: OmoEvent): void {
		const sessionId = typeof event.sessionId === "string" ? event.sessionId : null;
		const conv = sessionId ? this.sessionToConv.get(sessionId) : undefined;
		if (!conv || !sessionId) return;
		const owner = this.ownerForConversation(conv, sessionId);
		if (!owner) return;
		if (event.type === "question_resolved") {
			this.handleScopedQuestionResolution(owner, event);
			return;
		}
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
					if (CONTEXT_OVERFLOW.test(message.errorMessage ?? "") && rt.lastPrompt && !rt.lastPromptIsRetry) rt.overflowRetry = rt.lastPrompt;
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
				this.dialogs.cancelScope(owner.scope, "작업이 끝났습니다.");
				this.emit(conv, "turn.completed", { status: "completed" });
				if (rt.overflowRetry) {
					const body = rt.overflowRetry;
					rt.overflowRetry = null;
					void this.recoverFromOverflow(conv, body);
					return;
				}
				void this.saveCursor(conv, sessionId);
				return;
			case "extension_ui_request":
				this.handleScopedUiRequest(owner, event);
				return;
			case "session_closed":
			case "session_parked":
				this.sessionToConv.delete(sessionId);
				this.releaseScopedUiOwner(owner);
				rt.sessionId = null;
				rt.running = false;
				return;
			default:
				return;
		}
	}

	handleScopedUiRequest(owner: ScopedUiOwner, event: OmoEvent): void {
		if (event.sessionId !== owner.sessionId) return;
		if (!this.isCurrentScopedUiOwner(owner)) return;
		const method = event.method as string;
		const requestId = String(event.id);
		if (method === "notify") {
			this.emit(owner.conv, "notice", { message: event.message, level: event.notifyType ?? "info" });
			return;
		}
		if (method === "question") {
			if (owner.scope === this.conversationScope(owner.conv)) this.unwatchConversation(owner.conv);
			this.openQuestion(owner, event as unknown as ScopedQuestionFrame);
			return;
		}
		if (!DIALOG_METHODS.has(method as DialogMethod)) return;
		if (owner.scope === this.conversationScope(owner.conv)) this.unwatchConversation(owner.conv);
		const rawTitle = typeof event.title === "string" ? event.title : "";
		const permission = method === "select" && rawTitle.startsWith(PERMISSION_PREFIX);
		const [firstLine, ...rest] = rawTitle.split("\n");
		const detailParts = [rest.join("\n").trim(), typeof event.message === "string" ? event.message : "", typeof event.prefill === "string" ? event.prefill : ""];
		const actionId = scopedActionId(owner.scope, requestId);
		if (this.dialogs.getExact(actionId) || this.questions.has(actionId)) return;
		const request = this.dialogs.open(
			{
				actionId,
				scope: owner.scope,
				conv: owner.conv,
				targetSessionPath: owner.sessionPath,
				sourceRequestId: requestId,
				legacyActionIds: [requestId],
				method: method as DialogMethod,
				permission,
				title: permission ? `권한 요청: ${firstLine?.slice(PERMISSION_PREFIX.length).trim() ?? ""}` : (firstLine ?? ""),
				detail: detailParts.filter(Boolean).join("\n\n"),
				options: Array.isArray(event.options) ? (event.options as unknown[]).map(String) : [],
			},
			(resolution) => this.onDialogResolved(owner, requestId, resolution),
		);
		this.emit(owner.conv, "action.request", request);
	}

	private onDialogResolved(owner: ScopedUiOwner, sourceRequestId: string, resolution: DialogResolution): void {
		const current = this.currentScopedUiOwner(owner.scope, owner.sessionPath);
		if (current) {
			const base = { type: "extension_ui_response", id: sourceRequestId, sessionId: current.sessionId };
			const a = resolution.answer;
			if (a.kind === "value") this.omo?.send({ ...base, value: a.value });
			else if (a.kind === "confirm") this.omo?.send({ ...base, confirmed: a.confirmed });
			else this.omo?.send({ ...base, cancelled: true });
		}
		this.emit(owner.conv, "action.resolved", resolution);
	}

	/** Shows an ask_user_question card once; a replay of a card already in the conversation history only re-arms it. */
	private openQuestion(owner: ScopedUiOwner, frame: ScopedQuestionFrame): void {
		const actionId = scopedActionId(owner.scope, frame.id);
		if (this.questions.has(actionId) || this.dialogs.getExact(actionId)) return;
		const now = Date.now();
		const card: QuestionCard = {
			actionId,
			scope: owner.scope,
			conv: owner.conv,
			targetSessionPath: owner.sessionPath,
			sourceRequestId: frame.id,
			legacyActionId: frame.id,
			method: "question",
			permission: false,
			title: frame.questions.map((q) => q.header || q.question).join(" · "),
			detail: "",
			options: [],
			questions: frame.questions,
			createdAt: frame.askedAtMs ?? now,
			deadlineAt: frame.deadlineAtMs ?? now,
		};
		this.questions.set(actionId, card);
		const open = this.openQuestionCards(owner.conv, owner.scope);
		if (open.has(frame.id)) this.legacyQuestionHistoryAliases.set(actionId, frame.id);
		if (!open.has(actionId) && !open.has(frame.id)) this.emit(owner.conv, "action.request", card);
	}

	private answerQuestion(card: QuestionCard, data: ActionAnswerData): boolean {
		const owner = this.currentScopedUiOwner(card.scope, card.targetSessionPath);
		if (!owner || !this.omo) return false;
		const base = { type: "extension_ui_response", id: card.sourceRequestId, sessionId: owner.sessionId };
		if (data.cancel) this.omo.send({ ...base, cancelled: true });
		else if (data.answers) this.omo.send({ ...base, answers: data.answers, comment: data.comment ?? "" });
		else return false;
		return true;
	}

	handleScopedQuestionResolution(owner: ScopedUiOwner, event: OmoEvent): void {
		const current = this.currentScopedUiOwner(owner.scope, owner.sessionPath);
		if (!current || current.sessionId !== owner.sessionId || event.sessionId !== owner.sessionId) return;
		const actionId = scopedActionId(owner.scope, String(event.id));
		const card = this.questions.get(actionId);
		if (!card) return;
		this.questions.delete(actionId);
		const historyActionId = this.legacyQuestionHistoryAliases.get(actionId) ?? actionId;
		this.legacyQuestionHistoryAliases.delete(actionId);
		const outcome = String(event.outcome);
		this.emit(card.conv, "action.resolved", {
			actionId: historyActionId,
			answer: { kind: "question", outcome, answers: event.answers ?? {}, comment: event.comment ?? "" },
			by: QUESTION_OUTCOME_BY[outcome] ?? "user",
		});
	}

	/** After (re)attaching: re-arm the questions omo still waits on, and close history cards omo no longer has. */
	syncScopedQuestions(owner: ScopedUiOwner, pending: ScopedQuestionFrame[]): void {
		if (!this.isCurrentScopedUiOwner(owner)) return;
		for (const frame of pending) this.openQuestion(owner, frame);
		const live = new Set(pending.flatMap((frame) => [frame.id, scopedActionId(owner.scope, frame.id)]));
		for (const [id, card] of [...this.questions]) {
			if (card.scope !== owner.scope || live.has(id)) continue;
			this.questions.delete(id);
			const historyActionId = this.legacyQuestionHistoryAliases.get(id) ?? id;
			this.legacyQuestionHistoryAliases.delete(id);
			this.emit(owner.conv, "action.resolved", { actionId: historyActionId, answer: { kind: "cancel", reason: "게이트웨이가 꺼져 있던 동안 끝난 질문입니다." }, by: "cancelled" });
		}
		for (const id of this.openQuestionCards(owner.conv, owner.scope)) {
			if (live.has(id)) continue;
			this.emit(owner.conv, "action.resolved", { actionId: id, answer: { kind: "cancel", reason: "게이트웨이가 꺼져 있던 동안 끝난 질문입니다." }, by: "cancelled" });
		}
	}

	/** ids of question cards in the conversation history that have no action.resolved yet. */
	private openQuestionCards(conv: string, scope: string): Set<string> {
		const open = new Set<string>();
		for (const e of this.store.recentEvents(conv)) {
			const data = e.data as { actionId?: string; method?: string; scope?: string };
			if (!data.actionId) continue;
			if (e.type === "action.request" && data.method === "question" && (data.scope ?? this.conversationScope(conv)) === scope) open.add(data.actionId);
			else if (e.type === "action.resolved") open.delete(data.actionId);
		}
		return open;
	}

	private resolvePendingAction(actionId: string): { question: QuestionCard | null; dialog: DialogRequest | null } | null {
		const exactQuestion = this.questions.get(actionId) ?? null;
		const exactDialog = this.dialogs.getExact(actionId);
		if (exactQuestion || exactDialog) {
			return exactQuestion && exactDialog ? null : { question: exactQuestion, dialog: exactDialog };
		}
		const questions = [...this.questions.values()].filter((card) => card.legacyActionId === actionId);
		const dialogs = this.dialogs.findLegacy(actionId);
		if (questions.length + dialogs.length !== 1) return null;
		return { question: questions[0] ?? null, dialog: dialogs[0] ?? null };
	}

	/**
	 * Trusted attachment boundary. WorkRouter must call this only after the current open_session/reattach
	 * command has acknowledged this exact session ID and persistent session path. UI events and pending
	 * question synchronization never create authority themselves.
	 */
	bindScopedUiOwner(owner: ScopedUiOwner): boolean {
		if (this.omoStatus !== "ready" || !this.omo) return false;
		const previous = this.uiOwners.get(owner.scope);
		const sessionScope = this.uiSessionScopes.get(owner.sessionId);
		if (sessionScope && sessionScope !== owner.scope) return false;
		if (previous && previous.sessionId !== owner.sessionId && this.uiSessionScopes.get(previous.sessionId) === owner.scope) {
			this.uiSessionScopes.delete(previous.sessionId);
		}
		this.uiOwners.set(owner.scope, owner);
		this.uiSessionScopes.set(owner.sessionId, owner.scope);
		return true;
	}

	private isCurrentScopedUiOwner(owner: ScopedUiOwner): boolean {
		const current = this.uiOwners.get(owner.scope);
		return this.omoStatus === "ready" && current?.sessionId === owner.sessionId && current.sessionPath === owner.sessionPath && current.conv === owner.conv;
	}

	releaseScopedUiOwner(owner: ScopedUiOwner): void {
		const current = this.uiOwners.get(owner.scope);
		if (!current || current.sessionId !== owner.sessionId || current.sessionPath !== owner.sessionPath) return;
		this.uiOwners.delete(owner.scope);
		if (this.uiSessionScopes.get(owner.sessionId) === owner.scope) this.uiSessionScopes.delete(owner.sessionId);
	}

	private currentScopedUiOwner(scope: string, sessionPath: string): ScopedUiOwner | null {
		if (this.omoStatus !== "ready") return null;
		const owner = this.uiOwners.get(scope);
		return owner?.sessionPath === sessionPath ? owner : null;
	}

	private conversationScope(conv: string): string {
		return `conv:${conv}`;
	}

	private ownerForConversation(conv: string, sessionId: string): ScopedUiOwner | null {
		const sessionPath = this.store.getConversation(conv)?.threadId;
		if (!sessionPath?.startsWith("/")) return null;
		return { conv, scope: this.conversationScope(conv), sessionId, sessionPath };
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
			// A rotation while this was in flight: the leaf belongs to the old session file.
			if (this.rt(conv).sessionId !== sessionId) return;
			if (result.leafId) this.store.setCursor(conv, result.leafId);
		} catch (error) {
			console.error(`omo cursor update failed (${conv}): ${errorMessage(error)}`);
		}
	}

	private openSession(conv: ConversationInfo) {
		const storedPath = conv.threadId?.startsWith("/") ? conv.threadId : null;
		const sessionPath = storedPath ?? `${this.options.sessionDir.replace(/\/$/, "")}/zgw-${conv.id}.jsonl`;
		const opened = this.requireOmo().command<{ sessionId: string; state?: { isStreaming?: boolean; pendingQuestions?: ScopedQuestionFrame[] } }>("open_session", {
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
				const { sessionPath, opened } = this.openSession(info);
				const { sessionId, state } = await opened;
				const pending = state?.pendingQuestions ?? [];
				const owner = { conv, scope: this.conversationScope(conv), sessionId, sessionPath };
				if (!this.bindScopedUiOwner(owner)) return;
				for (const frame of pending) this.openQuestion(owner, frame);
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
			.then(async (data) => {
				const saved = this.savedModel();
				if (saved) {
					// omo opens a session on its own default model; put it on the one chosen in web/app before any prompt.
					await this.requireOmo()
						.command("extension_request", { sessionId: data.sessionId, name: "zgw.set_model", data: saved })
						.catch((error) => {
							console.error(`saved model not applied (${saved.provider}/${saved.modelId}): ${errorMessage(error)}`);
							this.emit(conv.id, "notice", { kind: "model-unavailable", level: "warning", message: `선택한 모델(${saved.modelId})을 쓸 수 없어 omo 기본 모델로 진행합니다.` });
						});
				}
				rt.sessionId = data.sessionId;
				this.sessionToConv.set(data.sessionId, conv.id);
				if (conv.threadId !== sessionPath) {
					this.store.setThread(conv.id, sessionPath);
					if (!this.store.getSessionMeta(conv.id).startedAt) this.store.setSessionStarted(conv.id, new Date(this.now()).toISOString());
					this.emit(conv.id, "conversation.thread", { threadId: sessionPath });
				}
				const owner = { conv: conv.id, scope: this.conversationScope(conv.id), sessionId: data.sessionId, sessionPath };
				if (!this.bindScopedUiOwner(owner)) throw new Error("omo_owner_not_ready");
				this.syncScopedQuestions(owner, data.state?.pendingQuestions ?? []);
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
			rt = { sessionId: null, opening: null, running: false, itemId: null, itemText: "", lastPrompt: null, lastPromptIsRetry: false, overflowRetry: null };
			this.runtime.set(conv, rt);
		}
		return rt;
	}

	private nextId(prefix: string): string {
		return `${prefix}${Date.now().toString(36)}${(this.counter++).toString(36)}`;
	}

	private emit(conv: string, type: string, data: unknown, persist = true): void {
		const stored = persist && conv !== "*" ? this.store.appendEvent(conv, type, data) : null;
		if (stored && this.options.transcript) {
			const record = toRecord(type, data, { ts: stored.ts, conv, session: this.store.getConversation(conv)?.threadId ?? null });
			try {
				if (record) this.options.transcript.append(record);
			} catch (error) {
				console.error(`transcript append failed (${conv}): ${errorMessage(error)}`);
			}
		}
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

function fileBytes(path: string): number | null {
	try {
		return statSync(path).size;
	} catch {
		return null;
	}
}

/** 2026-09-26T15:43:01.123Z -> 20260926T154301Z */
function fileStamp(ms: number): string {
	return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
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
