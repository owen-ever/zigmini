import { constants } from "node:fs";
import { access, readdir, readFile } from "node:fs/promises";
import { basename, join, sep } from "node:path";
import { tildeHome } from "../security/terms.ts";
import type { Store } from "../store.ts";
import type { CleanupItem } from "./cleanup-items.ts";
import type { CleanupLook } from "./cleanup-look.ts";

/**
 * The one cleanup notice after an update (work 3733c3bb). An item of cleanup-items.ts without a record waits, so no version is
 * compared: a web update, `zigmini update` and `bun add -g` are the same, and the items of skipped versions go out together.
 * When main has answered the owner on the new version, the gateway searches main's memories and the rule files. Without a
 * matching sentence the item is done and main stays asleep. Otherwise main gets one hidden message and tidies up; the gateway
 * itself writes none of these files.
 */

export const CLEANUP_MESSAGE = "zgw.update_cleanup";
/** The first message and one more when its turn was cut off. */
const MAX_SENDS = 2;
/** Sentences shown in one message, for the memories and for each rule file, and the length of one: the notice must stay cheap. */
const MAX_SHOWN = 40;
const MAX_TEXT = 260;

export const CLEANUP_INSTRUCTION = `zigmini was updated, and a feature in items replaced something that your memories or the rule files of this computer may still tell you to do. The gateway sends this once; the user did not write it.
1. found holds the sentences that keywords matched, so many of them can be fine. Judge them as they are shown, and open a file only to change it. more counts sentences that were left out: do not look for them.
2. Memories: with your memory tools, correct or delete only what matches outdated. Leave everything that keep names, and leave notes that only record what happened. When a sentence says both, change only its outdated part.
3. Rule files: never edit them on your own. When a sentence there is outdated, ask with one ask_user_question card (required: true) for all files together. For each sentence the card shows the file, the sentence now, the sentence after the change, and why. Edit only after the user allows it, and only what the card showed. When the user refuses or does not answer, leave the files and never ask again.
4. When you changed or asked something, tell the user in one or two short sentences, in the user's language, what you changed. When nothing was outdated, end your turn without writing any text.
Do nothing else in this turn.`;

type CleanupRecord =
	| { readonly state: "done"; readonly result: "new_install" | "nothing_found" | "finished" | "interrupted"; readonly at: string }
	| { readonly state: "sent"; readonly sends: number; readonly notification_id: string; readonly session_path: string; readonly at: string };

export interface CleanupDeps {
	readonly items: readonly CleanupItem[];
	readonly store: Pick<Store, "getSetting" | "setSetting" | "lastSeq" | "getLedger" | "ledgerPath">;
	/** The rule files main reads besides the package's own. */
	readonly ruleFiles: readonly string[];
	/** True until the update has its result and its helper ended: a version that may still be rolled back tidies nothing. */
	readonly updateUnfinished: () => Promise<boolean>;
	/** Null while main's session cannot answer. */
	readonly look: () => Promise<CleanupLook | null>;
	/** Starts main's turn. `sending` runs right before the message leaves; false when main is busy, and then nothing was sent. */
	readonly send: (notificationId: string, content: string, sending: (sessionPath: string) => void) => Promise<boolean>;
	readonly now: () => Date;
	readonly log: (line: string) => void;
}

export class UpdateCleanup {
	/** Main answered the owner since the start of the gateway or since the last message. */
	private answered = false;
	private running: Promise<void> = Promise.resolve();

	constructor(private readonly deps: CleanupDeps) {}

	/** An installation whose main never got a message of the owner has nothing old to tidy. */
	start(): void {
		if (this.deps.store.lastSeq("main", "message.user") > 0) return;
		for (const item of this.deps.items) if (this.record(item) === null) this.finish(item, "new_install");
	}

	waiting(): boolean {
		return this.deps.items.some((item) => this.record(item)?.state !== "done");
	}

	/**
	 * A turn of main ended. `answered`: it was the owner's and has a finished answer. The engine can answer the send of the notice after
	 * the notice's own turn ended, so the ends are taken one after the other and none is dropped.
	 */
	turnEnded(answered: boolean): Promise<void> {
		if (answered) this.answered = true;
		this.running = this.running.then(() => this.run())
			.catch((error) => this.deps.log(`update cleanup: ${error instanceof Error ? error.message : String(error)}`));
		return this.running;
	}

	private async run(): Promise<void> {
		for (const item of this.deps.items) {
			const record = this.record(item);
			if (record?.state === "sent" && cleanupFinished(this.deps.store, record.notification_id, record.session_path)) this.finish(item, "finished");
		}
		if (!this.answered) return;
		for (const item of this.deps.items) {
			const record = this.record(item);
			if (record?.state === "sent" && record.sends >= MAX_SENDS) this.finish(item, "interrupted");
		}
		if (!this.waiting() || await this.deps.updateUnfinished()) return;
		const look = await this.deps.look();
		if (look === null) return;
		const items = this.deps.items.filter((item) => this.record(item)?.state !== "done" && look.items.includes(item.id));
		const memory = await searchMemory(look.memory, items);
		const rules = await Promise.all(this.deps.ruleFiles.map((file) => searchFile(file, items)));
		const found = items.filter((item) => [memory, ...rules].some((hits) => hits.some((hit) => hit.item === item.id)));
		for (const item of items) if (!found.includes(item)) this.finish(item, "nothing_found");
		if (found.length === 0) return;
		const notificationId = crypto.randomUUID();
		await this.deps.send(notificationId, JSON.stringify({
			notification_id: notificationId,
			items: found.map(({ id, now, outdated, keep }) => ({ id, now, outdated, keep })),
			found: {
				memory: memory.length === 0 ? null : { folder: tildeHome(look.memory!), ...shown(memory) },
				rules: this.deps.ruleFiles.flatMap((file, i) => rules[i]!.length === 0 ? [] : [{ file: tildeHome(file), ...shown(rules[i]!) }]),
			},
			instruction: CLEANUP_INSTRUCTION,
		}), (sessionPath) => {
			this.answered = false;
			for (const item of found) {
				const record = this.record(item);
				this.write(item, { state: "sent", sends: record?.state === "sent" ? record.sends + 1 : 1, notification_id: notificationId,
					session_path: sessionPath, at: this.deps.now().toISOString() });
			}
		});
	}

	private record(item: CleanupItem): CleanupRecord | null {
		const value = this.deps.store.getSetting(`cleanup.${item.id}`);
		return value === null ? null : JSON.parse(value) as CleanupRecord;
	}

	private write(item: CleanupItem, record: CleanupRecord): void {
		this.deps.store.setSetting(`cleanup.${item.id}`, JSON.stringify(record));
	}

	private finish(item: CleanupItem, result: Extract<CleanupRecord, { state: "done" }>["result"]): void {
		this.write(item, { state: "done", result, at: this.deps.now().toISOString() });
		this.deps.log(`update cleanup: ${item.id} ${result}`);
	}
}

/**
 * The run that the message started ended with a normal answer. An error, a usage limit, a stop, a restart or a replaced session
 * leave it unfinished. A message of the owner or of the gateway ends the search: after a restart the next answer belongs to it.
 * One that joined the running notice counts as an interruption too; the next search then finds only what main left.
 * After an error the engine can go on by itself, but another message of the engine starts something else.
 */
export function cleanupFinished(store: Pick<Store, "getLedger" | "ledgerPath">, notificationId: string, sessionPath: string): boolean {
	const ledger = store.getLedger("main");
	if (ledger?.sessionPath !== sessionPath) return false;
	const path = store.ledgerPath(sessionPath, ledger.leafId, (entry) => entry.customType === CLEANUP_MESSAGE && entry.notificationId === notificationId);
	if (!path?.anchored) return false;
	let cut = false;
	for (const entry of path.entries.slice(1)) {
		if (entry.role === "assistant") {
			if (entry.stopReason === "stop") return true;
			cut = entry.stopReason !== "toolUse";
		} else if (entry.role === "user" || (entry.type === "custom_message" && (cut || /^(?:zgw|zigmini)\./.test(entry.customType ?? "")))) return false;
	}
	return false;
}

interface Hit {
	readonly item: string;
	readonly at: string;
	readonly text: string;
}

/** A note whose name starts with a date tells what happened that day; it is no standing instruction. */
const DATED = /^\d{4}-\d{2}/;

/** The Markdown files of the memory folder, what main always reads (`system/`) first. A folder main cannot write is left alone. */
async function searchMemory(folder: string | null, items: readonly CleanupItem[]): Promise<Hit[]> {
	if (folder === null) return [];
	let names: string[];
	try {
		await access(folder, constants.W_OK);
		names = await readdir(folder, { recursive: true });
	} catch {
		return [];
	}
	const files = names.filter((name) => name.endsWith(".md") && !DATED.test(basename(name)) && !name.split(sep).some((part) => part.startsWith("."))).sort();
	const system = (name: string) => name.startsWith(`system${sep}`);
	const hits: Hit[] = [];
	for (const name of [...files.filter(system), ...files.filter((file) => !system(file))]) {
		for (const hit of await searchFile(join(folder, name), items)) hits.push({ ...hit, at: `${name}:${hit.at}` });
	}
	return hits;
}

/** The sentences of a file that match an item. HTML comments are no instructions (src/agent-rules.ts drops them), so they do not count. */
async function searchFile(file: string, items: readonly CleanupItem[]): Promise<Hit[]> {
	let text: string;
	try {
		text = await readFile(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
	return text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, "")).split("\n").flatMap((line, index) =>
		line.split(/(?<=[.!?])\s+/).flatMap((sentence) => items.filter((item) => item.find.every((pattern) => pattern.test(sentence)))
			.map((item) => ({ item: item.id, at: `${index + 1}`, text: excerpt(sentence.trim(), item.find[0]!) }))));
}

/** A long sentence is cut to the part around the item's first pattern. */
function excerpt(sentence: string, pattern: RegExp): string {
	if (sentence.length <= MAX_TEXT) return sentence;
	const start = Math.min(Math.max(0, sentence.search(pattern) - MAX_TEXT / 2), sentence.length - MAX_TEXT);
	return `${start > 0 ? "…" : ""}${sentence.slice(start, start + MAX_TEXT)}${start + MAX_TEXT < sentence.length ? "…" : ""}`;
}

function shown(hits: readonly Hit[]): { sentences: readonly Hit[]; more?: number } {
	return hits.length <= MAX_SHOWN ? { sentences: hits } : { sentences: hits.slice(0, MAX_SHOWN), more: hits.length - MAX_SHOWN };
}
