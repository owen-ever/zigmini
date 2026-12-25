/** The session files a sub task (process mode) leaves under its parent's agent folder, and waiting for one of them without a fixed delay. */
import { existsSync, readdirSync, readFileSync, watch } from "node:fs";
import { dirname, join } from "node:path";

export type Entry = { type?: unknown; customType?: unknown; message?: { role?: unknown; stopReason?: unknown; content?: unknown }; data?: { state?: unknown } };

export function filesUnder(root: string, keep: (path: string) => boolean): string[] {
	if (!existsSync(root)) return [];
	return readdirSync(root, { recursive: true, encoding: "utf8" }).map((part) => join(root, part)).filter(keep);
}
export const entries = (file: string): Entry[] => readFileSync(file, "utf8").split("\n").filter((line) => line.trim().length > 0).map((line) => JSON.parse(line) as Entry);
/** The place of the child's final answer (assistant, stop) that contains `text`, or -1. */
export const answerAt = (all: readonly Entry[], text: string) => all.findIndex((entry) => entry.type === "message" && entry.message?.role === "assistant"
	&& entry.message.stopReason === "stop" && JSON.stringify(entry.message.content).includes(text));
/** senpi writes this line after a turn, so a file that ends with it belongs to a session at rest. */
export const endsAtRest = (all: readonly Entry[]) => all.at(-1)?.type === "custom" && all.at(-1)?.customType === "session-lifecycle";

/** Subscribe (before the trigger) to `ready` becoming true for `file`; checked on every change of its folder, bounded by `ms`. */
export function whenFile(file: string, ready: () => boolean, label: string, ms: number): Promise<void> {
	const done = Promise.withResolvers<void>();
	const check = () => { try { if (ready()) done.resolve(); } catch { /* a line still being written; the next change rechecks */ } };
	const watcher = watch(dirname(file), check);
	const timer = setTimeout(() => done.reject(new Error(label)), ms);
	check();
	return done.promise.finally(() => { clearTimeout(timer); watcher.close(); });
}
