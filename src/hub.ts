import type { DialogAnswer, DialogGate, DialogMethod, DialogResolution } from "./approvals.ts";
import type { SttProvider } from "./adapters/voice/stt.ts";
import { type OmoClient, OmoCommandError, type OmoEvent, type OmoStatus } from "./omo/client.ts";
import { type ActionAnswerData, type ConversationInfo, type Envelope, PROTOCOL_VERSION, type Source, type Trust } from "./protocol.ts";
import { readFileSync, statSync } from "node:fs";
import { mediaFile } from "./media.ts";
import type { Store, StoredEvent } from "./store.ts";
import { type TranscriptLog, toRecord } from "./transcript.ts";
import { MaintenanceError, nativeMaintenanceBlocker } from "./maintenance.ts";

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
	transcript?: TranscriptLog;
	/** Where attached images live (`dir`, as this process sees it) and the same folder's path on the Mac, for the agent. */
	media?: { dir: string; hostDir?: string };
	now?: () => number;
	rotation?: { maxAgeMs?: number; idleMs?: number };
}

/** Anthropic rejects images over 5 MB; bigger attachments reach the agent as a file path only. */
const PROMPT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const MAX_ATTACHMENTS = 4;

export type RotationReason = "manual" | "age";

const ROTATE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const ROTATE_IDLE_MS = 20 * 60 * 1000;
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
	rotating: boolean;
	rotationDone: Promise<void> | null;
	finishRotation: (() => void) | null;
	admitting: number;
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
	/** Open ask_user_question cards by omo question id (also the card's actionId). omo owns their lifetime. */
	private readonly questions = new Map<string, QuestionCard>();
	/** ask_user_question calls whose card has not reached this connection yet, by tool call id. */
	private readonly askWatches = new Map<string, { conv: string; timer: ReturnType<typeof setTimeout> }>();
	private omoStatus: OmoStatus = "disconnected";
	private omo: OmoClient | null = null;
	private counter = 0;
	private generation = 0;
	private admissions = 0;
	private maintenanceId: string | null = null;

	constructor(
		private readonly store: Store,
		private readonly dialogs: DialogGate,
		private readonly stt: SttProvider,
		private readonly options: HubOptions,
		private readonly broadcast: Broadcast,
	) {
		if (!store.getConversation("main")) store.createConversation("main", "main");
		this.maintenanceId = store.getSetting("maintenance.owner") || null;
	}

	attachOmo(omo: OmoClient): void {
		this.omo = omo;
	}

	/** True while any conversation has a turn running or a session opening (the nightly omo upgrade waits for idle). */
	busy(): boolean {
		for (const rt of this.runtime.values()) {
			if (rt.running || rt.opening || rt.rotating || rt.admitting > 0) return true;
		}
		return false;
	}

	maintenanceOwner(): string | null {
		return this.maintenanceId;
	}

	private maintenanceBlocker(): string | null {
		if (this.omoStatus !== "ready") return "maintenance_omo_not_ready";
		if (this.admissions > 0) return "maintenance_admission_pending";
		if (this.dialogs.list().length > 0 || this.questions.size > 0 || this.askWatches.size > 0) {
			return "maintenance_decisions_pending";
		}
		for (const conv of this.store.listConversations()) {
			if (this.rotationBlocked(conv.id) || this.closeUncertain(conv.id)) return "maintenance_gateway_work";
		}
		return null;
	}

	holdMaintenance(id: string): string | null {
		if (this.maintenanceId) return "maintenance_already_held";
		const blocked = this.maintenanceBlocker();
		if (blocked) return blocked;
		this.maintenanceId = id;
		this.store.setSetting("maintenance.owner", id);
		return null;
	}

	releaseMaintenance(id: string): void {
		if (this.maintenanceId !== id) throw new MaintenanceError("maintenance_owner_mismatch");
		this.store.setSetting("maintenance.owner", "");
		this.maintenanceId = null;
	}

	async checkMaintenance(signal: AbortSignal): Promise<string | null> {
		const blocked = this.maintenanceBlocker();
		if (blocked) return blocked;
		const generation = this.generation;
		const owners = new Map<string, string>();
		for (const [conv, rt] of this.runtime) {
			const path = this.store.getConversation(conv)?.threadId;
			if (rt.sessionId && path) owners.set(rt.sessionId, path);
		}
		const reason = await nativeMaintenanceBlocker(
			(type, params) => this.requireOmo().command(type, params),
			owners,
			signal,
		);
		if (generation !== this.generation || this.omoStatus !== "ready") {
			return "maintenance_generation_changed";
		}
		return reason ?? this.maintenanceBlocker();
	}

	async admitNative<T>(operation: () => Promise<T>): Promise<T> {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		this.admissions += 1;
		try {
			return await operation();
		} finally {
			this.admissions -= 1;
		}
	}

	snapshot(): Record<string, unknown> {
		return {
			conversations: this.store.listConversations(),
			approvals: [...this.dialogs.list(), ...this.questions.values()],
			sessionTransitions: [...this.runtime]
				.filter(([, runtime]) => runtime.rotating)
				.map(([conv]) => conv),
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

	/** Switches every open session now and remembers the choice for sessions opened later (manual replacement, restart). */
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
			this.generation += 1;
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
		return status === "ready" && !this.maintenanceId ? this.recover() : Promise.resolve();
	}

	/**
	 * omo 연결이 (다시) 준비되면 끝나지 않은 턴이 남은 대화를 세션에 다시 붙입니다.
	 * 게이트웨이가 꺼져 있던 동안 나온 답은 세션 기록에서 채우고, 그 사이 끝난 턴은 마무리 표시를 하고,
	 * omo 쪽에서도 끊긴 턴은 자동으로 이어서 하라고 지시합니다(한 지시당 최대 AUTO_CONTINUE_LIMIT 번).
	 */
	async recover(): Promise<void> {
		if (this.maintenanceId) return;
		for (const conv of this.store.listConversations()) {
			try {
				if (this.hasUnfinishedTurn(conv.id)) await this.recoverConversation(conv);
				else if (this.openQuestionCards(conv.id).size > 0) await this.ensureSession(conv);
			} catch (error) {
				this.emit(conv.id, "error", { message: `이전 작업 복구 실패: ${errorMessage(error)}` });
			}
		}
	}

	/** `images` are names of files already uploaded to the media folder; unknown names are dropped. */
	async sendText(convId: string, text: string, src: Source, trust: Trust, images: string[] = []): Promise<void> {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const body = text.trim();
		const dir = this.options.media?.dir;
		const attached = dir ? [...new Set(images)].filter((n) => mediaFile(dir, n)).slice(0, MAX_ATTACHMENTS) : [];
		if (!body && attached.length === 0) return;
		this.emit(convId, "message.user", { text: body, src, trust, ...(attached.length ? { images: attached } : {}) });
		const rotationDone = this.rt(convId).rotationDone;
		if (rotationDone) await rotationDone;
		if (this.closeUncertain(convId)) throw new Error("session_close_unknown");
		await this.prompt(convId, body, attached);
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
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const rt = this.rt(convId);
		if (rt.rotating || this.rotationBlocked(convId)) throw new Error("turn_running");
		if (this.omoStatus !== "ready" || this.closeUncertain(convId)) throw new Error("session_ownership_unknown");
		const from = conv.threadId;
		const admittedUser = this.store.lastSeq(convId, "message.user");
		const handoffThrough = this.store.recentEvents(convId, 1).at(-1)?.seq ?? 0;
		const latch = Promise.withResolvers<void>();
		rt.rotating = true;
		rt.rotationDone = latch.promise;
		rt.finishRotation = latch.resolve;
		this.emit(convId, "session.transition", { active: true, label: "세션 교체 중" }, false);
		try {
			const { sessionId } = await this.ensureSession(conv, true);
			const readiness = await this.requireOmo().command<{
				version?: number;
				status?: string;
				reason?: string;
				sessionId?: string;
				sessionPath?: string;
			}>("extension_request", { sessionId, name: "zgw.continuity_readiness" });
			const state = await this.requireOmo().command<{
				sessionId?: string;
				sessionFile?: string;
				isStreaming?: boolean;
				isCompacting?: boolean;
				isBashRunning?: boolean;
				pendingMessageCount?: number;
				retryAttempt?: number;
				pendingQuestions?: unknown[];
			}>("get_state", { sessionId });
			const source = this.store.getConversation(convId)?.threadId;
			if (
				readiness.version !== 1 ||
				readiness.status !== "ready" ||
				typeof readiness.sessionId !== "string" ||
				typeof readiness.sessionPath !== "string" ||
				readiness.sessionId !== state.sessionId ||
				readiness.sessionPath !== state.sessionFile ||
				readiness.sessionPath !== source
			) {
				throw new Error(`session_ownership_unknown:${readiness.reason ?? "readiness_unavailable"}`);
			}
			if (
				state.isStreaming !== false ||
				state.isCompacting !== false ||
				state.isBashRunning !== false ||
				state.pendingMessageCount !== 0 ||
				state.retryAttempt !== 0 ||
				!Array.isArray(state.pendingQuestions) ||
				state.pendingQuestions.length !== 0
			) {
				throw new Error("session_native_busy");
			}
			if (
				this.omoStatus !== "ready" ||
				rt.sessionId !== sessionId ||
				from !== source ||
				this.store.lastSeq(convId, "message.user") !== admittedUser ||
				this.rotationBlocked(convId)
			) {
				throw new Error("turn_running");
			}
			try {
				await this.requireOmo().command("close_session", { sessionId });
				const listed = await this.requireOmo().command<{
					sessions?: { sessionId?: string; sessionPath?: string }[];
				}>("list_sessions", { include_all: true, include_workers: true });
				if (
					!Array.isArray(listed.sessions) ||
					listed.sessions.some(
						(entry) =>
							!entry ||
							typeof entry.sessionId !== "string" ||
							typeof entry.sessionPath !== "string" ||
							entry.sessionId === sessionId ||
							entry.sessionPath === source,
					)
				) {
					throw new Error("session_retirement_unconfirmed");
				}
			} catch (error) {
				this.emit(convId, "session.close.unknown", {
					sessionPath: source,
					sessionId,
					message: errorMessage(error),
				});
				throw error;
			}
			this.sessionToConv.delete(sessionId);
			rt.sessionId = null;
			rt.itemId = null;
			rt.itemText = "";
			this.unwatchConversation(convId);
			this.dialogs.cancelConversation(convId, "omo 세션을 새로 시작했습니다.");
			for (const [id, card] of this.questions) if (card.conv === convId) this.questions.delete(id);
			const to = `${this.options.sessionDir.replace(/\/$/, "")}/zgw-${conv.id}-${fileStamp(this.now())}-${crypto.randomUUID().slice(0, 8)}.jsonl`;
			const handoff = this.buildHandoff(convId, reason, source, handoffThrough);
			this.store.rotateThread(convId, to, new Date(this.now()).toISOString(), handoff);
			this.syncQuestions(convId, []);
			this.emit(convId, "conversation.thread", { threadId: to });
			this.emit(convId, "session.rotated", { reason, from, to });
			this.emit(convId, "notice", {
				kind: "session-rotated",
				level: "info",
				message: `새 omo 세션으로 교체했습니다 (${this.reasonLabel(reason)}). 화면의 대화 기록은 그대로이고, 다음 메시지부터 새 세션에서 이어집니다.`,
			});
			return this.store.getConversation(convId) ?? conv;
		} finally {
			rt.rotating = false;
			this.emit(convId, "session.transition", { active: false, label: null }, false);
			rt.finishRotation?.();
			rt.finishRotation = null;
			rt.rotationDone = null;
		}
	}

	private closeUncertain(conv: string): boolean {
		return this.store.lastSeq(conv, "session.close.unknown") > this.store.lastSeq(conv, "session.rotated");
	}

	private rotationBlocked(conv: string): boolean {
		const rt = this.rt(conv);
		return (
			rt.running ||
			rt.opening !== null ||
			rt.admitting > 0 ||
			this.hasUnfinishedTurn(conv) ||
			this.dialogs.list().some((dialog) => dialog.conv === conv) ||
			[...this.questions.values()].some((question) => question.conv === conv)
		);
	}

	async sweepSessions(): Promise<void> {
		if (this.maintenanceId) return;
		if (this.omoStatus !== "ready") return;
		for (const conv of this.store.listConversations()) {
			if (!this.rotationEligible(conv)) continue;
			await this.rotateSession(conv.id, "age").catch((error) => {
				console.error(`session rotation failed (${conv.id}): ${errorMessage(error)}`);
			});
		}
	}

	private rotationEligible(conv: ConversationInfo): boolean {
		if (!conv.threadId?.startsWith("/") || this.closeUncertain(conv.id) || this.rotationBlocked(conv.id)) return false;
		const started = Date.parse(this.store.getSessionMeta(conv.id).startedAt ?? conv.createdAt);
		const used = this.store.lastSeq(conv.id, "message.user") > this.store.lastSeq(conv.id, "session.rotated");
		if (!used) return false;
		const now = this.now();
		const last = this.store.lastActivity(conv.id);
		const quietFor = last ? now - Date.parse(last) : Number.POSITIVE_INFINITY;
		return (
			now - started >= (this.options.rotation?.maxAgeMs ?? ROTATE_MAX_AGE_MS) &&
			quietFor >= (this.options.rotation?.idleMs ?? ROTATE_IDLE_MS)
		);
	}

	private reasonLabel(reason: RotationReason): string {
		const hours = Math.round((this.options.rotation?.maxAgeMs ?? ROTATE_MAX_AGE_MS) / 3_600_000);
		return reason === "manual" ? "직접 요청" : `세션이 ${hours}시간을 넘겨 쉬는 중`;
	}

	/** Recent user/assistant lines from the gateway's own history, newest kept, within HANDOFF_MAX_CHARS. */
	private buildHandoff(conv: string, reason: RotationReason, from: string | null, throughSeq = Number.POSITIVE_INFINITY): string {
		const lines: string[] = [];
		let budget = HANDOFF_MAX_CHARS;
		const said = this.store
			.recentEvents(conv, 400)
			.filter((event) => event.seq <= throughSeq && (event.type === "message.user" || event.type === "message.final"));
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

	/** Sends one prompt. Native same-session compaction owns overflow recovery; the gateway never replays it. */
	private async prompt(convId: string, body: string, images: string[] = []): Promise<void> {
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
			await this.requireOmo().command("prompt", params);
			if (handoff) this.store.setHandoff(convId, null);
		} catch (error) {
			if (error instanceof Error) {
				this.emit(convId, "error", this.continuityError(error.message));
			} else {
				this.emit(convId, "error", this.continuityError(String(error)));
			}
		}
	}

	private continuityError(message: string): { message: string; kind?: "continuity-protected" } {
		if (!CONTEXT_OVERFLOW.test(message)) return { message };
		return {
			kind: "continuity-protected",
			message: `${message}. 같은 omo 세션을 유지합니다. 원인을 해결한 뒤 계속할 지시를 보내 주세요. 이전 입력은 자동 재전송하지 않습니다.`,
		};
	}

	private now(): number {
		return this.options.now?.() ?? Date.now();
	}

	async sendVoice(convId: string, audio: Blob, filename: string, src: Source): Promise<string> {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		const rt = this.rt(convId);
		rt.admitting += 1;
		try {
			const text = await this.stt.transcribe(audio, { language: this.options.sttLanguage, filename });
			await this.sendText(convId, text, { ...src, device: src.device ?? "mic" }, "owner-voice");
			return text;
		} finally {
			rt.admitting -= 1;
		}
	}

	async interrupt(convId: string): Promise<void> {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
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
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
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
					this.emit(conv, "error", this.continuityError(message.errorMessage ?? "모델 응답 오류"));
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
			case "compaction_start":
				this.emit(conv, "session.compaction", { status: "running", reason: event.reason, requestId: event.requestId });
				return;
			case "compaction_end": {
				const failed = typeof event.errorMessage === "string" || event.accepted === false ||
					(event.accepted !== true && (typeof event.result !== "object" || event.result === null));
				this.emit(conv, "session.compaction", {
					status: event.aborted === true ? "cancelled" : failed ? "failed" : "completed",
					reason: event.reason,
					requestId: event.requestId,
					accepted: event.accepted,
					error: event.errorMessage,
					rejectionCause: event.rejectionCause,
				});
				if (event.aborted === true) {
					this.emit(conv, "notice", {
						kind: "compaction-cancelled",
						level: "warning",
						message: "컨텍스트 압축이 취소됐습니다. 같은 세션을 유지하며 이전 입력을 자동으로 다시 보내지 않습니다.",
					});
				} else if (failed) {
					this.emit(conv, "error", {
						kind: "compaction-failed",
						message: `컨텍스트 압축 실패: ${event.errorMessage ?? event.rejectionCause ?? "완료 결과가 없습니다"}. 같은 세션을 유지합니다. 원인을 해결한 뒤 계속할 지시를 보내 주세요. 이전 입력은 자동 재전송하지 않습니다.`,
					});
				}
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
		const opened = this.requireOmo().command<{
			sessionId: string;
			state?: { isStreaming?: boolean; autoCompactionEnabled?: boolean; pendingQuestions?: QuestionFrame[] };
		}>("open_session", {
			sessionPath,
			cwd: this.options.cwd,
			permissionPreset: this.options.permissionPreset,
			retain_on_disconnect: true,
			kind: "interactive",
			context: { zgw_conv: conv.id, zgw_role: "main" },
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

	private async ensureSession(conv: ConversationInfo, duringRotation = false): Promise<OpenResult> {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		if (this.closeUncertain(conv.id)) throw new Error("session_close_unknown");
		const rt = this.rt(conv.id);
		if (rt.rotating && !duringRotation) throw new Error("session_rotating");
		if (rt.sessionId) return { sessionId: rt.sessionId, streaming: rt.running };
		if (rt.opening) return rt.opening;
		const { sessionPath, opened } = this.openSession(conv);
		rt.opening = opened
			.then(async (data) => {
				if (data.state?.autoCompactionEnabled !== true) {
					await this.requireOmo().command("set_auto_compaction", { sessionId: data.sessionId, enabled: true });
				}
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
			rt = {
				sessionId: null,
				opening: null,
				running: false,
				rotating: false,
				rotationDone: null,
				finishRotation: null,
				admitting: 0,
				itemId: null,
				itemText: "",
			};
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
