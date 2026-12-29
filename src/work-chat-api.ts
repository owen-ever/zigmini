import { mediaFile } from "./media.ts";
import type { OmoEvent } from "./omo/client.ts";
import { SecurityRuntimeError } from "./security-allow.ts";
import { SecurityCheckError, type MessageGuard, type SecurityChecker } from "./security-check.ts";
import type { Store, WorkItem } from "./store.ts";
import { deliveryShown, WorkChat, type WorkChatWork } from "./work-chat.ts";
import type { WorkStatusFeed } from "./work-status.ts";
import type { WorkWatcher } from "./work-watch.ts";
import { RoutingError, type WorkRouter } from "./work.ts";
import { userMessageKey } from "./work-user.ts";

/**
 * Work 5417268e: the addresses and the socket messages of a work's own conversation. src/main.ts makes this only while src/work-chat-lock.ts
 * is open, so a closed gateway answers all of them like any address or message it does not know. Both ports reach it behind the same page and
 * device checks as the chat.
 */
const ROUTE = /^\/api\/works\/([^/]+)\/chat(?:\/(messages|stop))?$/;
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_PICTURES = 4;
/** The user's own messages that are drawn from the store, for the ones the work has not read yet. */
const MESSAGES = 50;

interface Screen { send(text: string): unknown }
interface Deps {
	readonly store: Store;
	readonly work: WorkRouter;
	readonly watcher: Pick<WorkWatcher, "verdict">;
	readonly board: Pick<WorkStatusFeed, "board">;
	readonly guard: Pick<MessageGuard, "holdOrPass">;
	readonly checker: Pick<SecurityChecker, "runtimeOccurrences">;
	readonly home: string;
	readonly mediaDir: string;
	/** Hub.admitWorkRequest: no command enters during maintenance or while a session of main is replaced, as for main's own commands. */
	admit(operation: () => Promise<Response>): Promise<Response>;
	envelope(type: string, data: unknown, conv: string): string;
}

function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }

export class WorkChatApi {
	/** Which screens show which work. A work nobody looks at sends nothing. */
	private readonly screens = new Map<string, Set<Screen>>();
	private readonly chat: WorkChat;

	constructor(private readonly d: Deps) {
		this.chat = new WorkChat({
			checker: d.checker, home: d.home, work: (id) => d.store.getWork(id), messages: (id) => d.store.userMessages(id, MESSAGES),
			detail: (work) => this.detail(work), watched: (id) => this.screens.has(id),
			publish: (id, type, data) => {
				const text = d.envelope(type, data, `work:${id}`);
				for (const screen of this.screens.get(id) ?? []) screen.send(text);
			},
		});
	}

	onEvent(workId: string, event: OmoEvent): void {
		this.chat.onEvent(workId, event);
	}

	/** A command or the state of a work changed; without an id, any work can have. */
	changed(workId?: string): void {
		for (const id of workId === undefined ? [...this.screens.keys()] : [workId]) this.chat.changed(id);
	}

	/** Takes a socket message of this feature. The screen is entered first, so nothing that happens while the page is read is missed. */
	message(screen: Screen, { type, data }: { readonly type: string; readonly data?: unknown }): boolean {
		if (type !== "work.chat.open" && type !== "work.chat.close") return false;
		const workId = record(data) && typeof data.workId === "string" ? data.workId : "";
		this.leave(screen, workId);
		if (type === "work.chat.close" || !this.d.store.getWork(workId)) return true;
		this.screens.set(workId, (this.screens.get(workId) ?? new Set()).add(screen));
		screen.send(this.d.envelope("work.chat.page", this.chat.open(workId), `work:${workId}`));
		return true;
	}

	/** The screen closed this work, or went away and with it all of them. */
	leave(screen: Screen, workId?: string): void {
		for (const [id, screens] of this.screens) {
			if ((workId === undefined || id === workId) && screens.delete(screen) && screens.size === 0) this.screens.delete(id);
		}
	}

	/** Null: not an address of this feature. */
	async handle(req: Request, url: URL): Promise<Response | null> {
		const [, id, what] = ROUTE.exec(url.pathname) ?? [];
		if (id === undefined) return null;
		const work = this.d.store.getWork(id);
		if (!work) return Response.json({ error: "work_not_found" }, { status: 404 });
		if (req.method !== (what === undefined ? "GET" : "POST")) return Response.json({ error: "method_not_allowed" }, { status: 405 });
		try {
			if (what === undefined) return Response.json(this.chat.page(id, url.searchParams.get("before")));
			return await this.d.admit(() => this.act(work, what, req));
		} catch (error) {
			if (error instanceof SecurityCheckError) return Response.json({ error: error.code, message: error.message, held: error.held }, { status: 422, headers: { "cache-control": "no-store" } });
			if (error instanceof SecurityRuntimeError) return Response.json({ error: error.code }, { status: error.code === "held_conflict" ? 409 : 503 });
			if (error instanceof RoutingError) return Response.json({ error: error.code }, { status: error.status });
			throw error;
		}
	}

	private async act(work: WorkItem, what: string, req: Request): Promise<Response> {
		const body: unknown = await req.json().catch(() => null);
		if (!record(body) || typeof body.id !== "string" || !ID.test(body.id)) throw new RoutingError("invalid_request", 400);
		if (what === "messages") return Response.json(this.write(work, body.id, body));
		if (body.what === "answer") await this.d.work.stopAnswer(work.id);
		else if (body.what === "work") this.d.work.userStop(work.id, body.id);
		else throw new RoutingError("invalid_request", 400);
		return Response.json({ stopped: true });
	}

	private write(work: WorkItem, id: string, { text, images = [], reopen = false }: Record<string, unknown>): { commandSeq: number; delivery: string } {
		if (typeof text !== "string" || typeof reopen !== "boolean" || !Array.isArray(images) || images.length > MAX_PICTURES ||
			!images.every((name) => typeof name === "string" && mediaFile(this.d.mediaDir, name)) || (!text.trim() && images.length === 0)) throw new RoutingError("invalid_work_message", 400);
		const message = { id, text: text.trim(), images: images as string[], reopen };
		const requestKey = userMessageKey(work.id, id);
		const known = this.d.store.workCommandOf(work.id, requestKey);
		if (!known) {
			if (!this.d.work.reachable(work)) throw new RoutingError("folder_missing");
			// The same check as a message to main. A held one goes out when the user allows it on its card.
			this.d.guard.holdOrPass(work.ownerConv, "message", [message.text], async (receipt) => {
				receipt({ kind: "work_message", requestKey });
				try {
					this.d.work.userMessage(work.id, message);
				} catch (error) {
					throw error instanceof RoutingError ? new SecurityRuntimeError("dispatch_failed") : error;
				}
			}, { key: requestKey, submissionId: id, snapshot: message });
		}
		const command = known ?? this.d.work.userMessage(work.id, message);
		return { commandSeq: command.seq, delivery: deliveryShown(command.delivery) };
	}

	private detail(work: WorkItem): WorkChatWork {
		const { store, watcher, board } = this.d;
		const verdict = watcher.verdict(work);
		const model = store.currentWorkModel(work.id);
		const reachable = this.d.work.reachable(work);
		return {
			id: work.id, title: work.title, state: verdict.state, stateNote: verdict.note ?? null, ended: ["completed", "failed", "cancelled"].includes(work.status),
			answering: this.d.work.answering(work.id), canWrite: reachable, refusal: reachable ? null : "folder_missing",
			clearable: board.board.slots.some((slot) => slot?.id === work.id && (slot.state === "completed" || slot.state === "cancelled")),
			model: model && { provider: model.provider, id: model.modelId, thinkingLevel: model.thinkingLevel },
			updatedAt: new Date(verdict.since).toISOString(),
		};
	}
}
