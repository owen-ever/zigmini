import { type FileHandle, open } from "node:fs/promises";
import { TODO_ENTRY } from "./engine/session-record.ts";
import type { OmoEvent } from "./omo/client.ts";
import { redact } from "./redact.ts";
import type { SecurityChecker } from "./security-check.ts";
import type { WorkItem } from "./store.ts";
import { type Screen, WorkScreens } from "./work-screens.ts";

/**
 * Work 5417268e: the todo list that a work's session keeps for itself, in its own words and order. The engine writes the whole list into the
 * session file at every change, so the newest entry of that kind is the list. src/main.ts makes this only while src/work-chat-lock.ts has it
 * open; until then its socket messages are answered like any message the gateway does not know.
 */
const STATUSES = ["pending", "in_progress", "completed", "abandoned"] as const;
export type WorkTodoStatus = (typeof STATUSES)[number];
export type WorkTodoList = { phases: { name: string; tasks: { text: string; status: WorkTodoStatus }[] }[] };
interface Privacy { readonly checker: Pick<SecurityChecker, "runtimeOccurrences">; readonly home: string }
interface Deps extends Privacy {
	readonly work: (id: string) => Pick<WorkItem, "sessionPath"> | null;
	envelope(type: string, data: unknown, conv: string): string;
}

function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }

/** Null: no list, or one without a task. What the engine wrote in another shape is no list either. */
export function workTodoList(data: unknown, { checker, home }: Privacy): WorkTodoList | null {
	if (!record(data) || !Array.isArray(data.phases)) return null;
	const phases: WorkTodoList["phases"] = [];
	for (const phase of data.phases) {
		if (!record(phase) || typeof phase.name !== "string" || !Array.isArray(phase.tasks)) return null;
		const tasks: WorkTodoList["phases"][number]["tasks"] = [];
		for (const task of phase.tasks) {
			const status = record(task) ? STATUSES.find((known) => known === task.status) : undefined;
			if (!record(task) || typeof task.content !== "string" || status === undefined) return null;
			tasks.push({ text: redact(task.content, checker, home), status });
		}
		phases.push({ name: redact(phase.name, checker, home), tasks });
	}
	return phases.some(({ tasks }) => tasks.length > 0) ? { phases } : null;
}

const STEP = 1024 * 1024;
/** How a list entry starts. A list that stands inside another entry has no line of its own. */
const ENTRY = Buffer.from(`\n{"type":"custom","customType":"${TODO_ENTRY}",`);

async function bytes(file: FileHandle, from: number, to: number): Promise<Buffer> {
	const buffer = Buffer.alloc(to - from);
	return buffer.subarray(0, (await file.read(buffer, 0, buffer.length, from)).bytesRead);
}

/** The line at `from`; null while the engine still writes it. */
async function lineAt(file: FileHandle, from: number, size: number): Promise<string | null> {
	const parts: Buffer[] = [];
	for (let at = from; at < size; at += STEP) {
		const part = await bytes(file, at, Math.min(size, at + STEP)), end = part.indexOf(10);
		parts.push(end < 0 ? part : part.subarray(0, end));
		if (end >= 0) return Buffer.concat(parts).toString();
	}
	return null;
}

/**
 * The data of the newest list entry behind `from`, undefined without one. The file is searched from its end in steps, so a long session
 * neither fills the memory nor holds the gateway up. `end`: the end of the last whole line, where the next search starts.
 */
export async function newestTodo(path: string, from = 0): Promise<{ data?: unknown; end: number }> {
	const file = await open(path, "r").catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return null;
		throw error;
	});
	if (file === null) return { end: 0 };
	try {
		const { size } = await file.stat();
		// A file that became shorter is another one.
		const start = size < from ? 0 : from;
		let end: number | undefined;
		// One byte earlier, for the line break before the first new line.
		for (let to = size, first = Math.max(0, start - 1); to > first; to -= STEP) {
			const at = Math.max(first, to - STEP), part = await bytes(file, at, Math.min(size, to + ENTRY.length - 1));
			const last = part.lastIndexOf(10);
			if (end === undefined && last >= 0) end = at + last + 1;
			for (let found = part.lastIndexOf(ENTRY); found >= 0; found = found === 0 ? -1 : part.lastIndexOf(ENTRY, found - 1)) {
				const line = await lineAt(file, at + found + 1, size);
				if (line !== null) return { data: (JSON.parse(line) as { data?: unknown }).data, end: end ?? start };
			}
		}
		return { end: end ?? start };
	} finally {
		await file.close();
	}
}

/** The engine's tool for the work's own to-do list. Its result repeats the request that the list serves. */
export function listTool(name: string): boolean {
	return name.startsWith("todo");
}

export class WorkTodoApi {
	private readonly screens = new WorkScreens();
	/** What the last read of a shown work found, and where the next one starts. */
	private readonly known = new Map<string, { list: WorkTodoList | null; end: number }>();
	/** The reads of one work follow each other, so a later one is never overtaken by an earlier one. */
	private readonly reads = new Map<string, Promise<void>>();

	constructor(private readonly d: Deps) {}

	/** Takes a socket message of this feature. */
	message(screen: Screen, { type, data }: { readonly type: string; readonly data?: unknown }): boolean {
		if (type !== "work.todo.open" && type !== "work.todo.close") return false;
		const workId = record(data) && typeof data.workId === "string" ? data.workId : "";
		this.screens.leave(screen, workId);
		if (type === "work.todo.close" || !this.d.work(workId)) return true;
		this.screens.show(workId, screen);
		this.read(workId, screen);
		return true;
	}

	leave(screen: Screen): void {
		this.screens.leave(screen);
	}

	/** The engine names no list entry, but the tool result that follows it. */
	onEvent(workId: string, { type, entry }: OmoEvent): void {
		if (type !== "entry_appended" || !record(entry) || !record(entry.message)) return;
		const { role, toolName } = entry.message;
		if (role === "toolResult" && typeof toolName === "string" && listTool(toolName) && this.screens.shown(workId)) this.read(workId);
	}

	/** Something about the works changed; the engine's events may have been missed meanwhile. */
	changed(): void {
		for (const id of this.screens.works()) this.read(id);
	}

	/** Sends a changed list to every screen that shows the work, and in any case the list to the `screen` that just opened it. */
	private read(workId: string, screen?: Screen): void {
		const next = (this.reads.get(workId) ?? Promise.resolve()).then(async () => {
			const work = this.d.work(workId), before = this.known.get(workId);
			if (!work) return;
			const { data, end } = await newestTodo(work.sessionPath, before?.end);
			// Nothing new is the list as it was, unless the file is another one now.
			const list = data !== undefined ? workTodoList(data, this.d) : before && end >= before.end ? before.list : null;
			this.known.set(workId, { list, end });
			const same = before !== undefined && JSON.stringify(before.list) === JSON.stringify(list);
			if (!same || screen) this.screens.send(workId, this.d.envelope("work.todo", { workId, list }, `work:${workId}`), same ? screen : undefined);
		}).catch((error: unknown) => console.error(`work todo ${workId}: ${error instanceof Error ? error.message : String(error)}`))
			.finally(() => { if (this.reads.get(workId) === next) this.reads.delete(workId); });
		this.reads.set(workId, next);
	}
}
