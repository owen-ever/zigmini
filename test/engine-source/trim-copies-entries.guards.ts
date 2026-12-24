import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import { mirrorSource } from "../fixtures/engine-source-mirror.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 755: the new engine reads a session's entries in more than one step (senpi#3968). A compaction that ended in between gave the
// oldest entry it keeps a new parent, in the very object the read was about to answer with. The gateway stores an entry the first time
// it reads it (INSERT OR IGNORE), so that history lost everything before the entry. The guards run the real session manager on files.
const NAME = "trim-copies-entries";
const SESSIONS = "core/session-manager.ts";

type Fields = Record<string, unknown>;
interface Entry { readonly id: string; readonly type: string; readonly parentId: string | null }
interface Manager {
	appendModelChange(provider: string, id: string): string;
	appendOwnedMessage(message: Fields, options?: Fields): string;
	appendCompaction(summary: string, firstKeptEntryId: string, tokensBefore: number, details?: unknown): string;
	getEntries(): Promise<Entry[]>;
	dispose(): void;
	/** Private in the engine: what it holds in memory. */
	readonly fileEntries: readonly Entry[];
}
export interface Modules { readonly create: (cwd: string, dir: string) => Manager }

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const mirror = await mirrorSource(src, root, NAME, [SESSIONS], options.without === true ? "without" : "patched");
	return mirror.at(SESSIONS).SessionManager as unknown as Modules;
}

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const reply = (text: string): Fields => ({ role: "assistant", content: [{ type: "text", text }], api: "openai-completions", provider: "openai",
	model: "gpt-x", usage, stopReason: "stop", timestamp: 0 });
const ask = (text: string): Fields => ({ role: "user", content: text, timestamp: 0 });
const links = (entries: readonly Entry[]) => entries.map(({ id, parentId }) => [id, parentId]);

/** A written session: a model change, two turns, and the id of the message a compaction keeps from. */
async function session(m: Modules, run: (manager: Manager, kept: string) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-engine-trim-"));
	const manager = m.create(dir, join(dir, "sessions"));
	try {
		manager.appendModelChange("openai", "gpt-x");
		manager.appendOwnedMessage(ask("first"));
		manager.appendOwnedMessage(reply("one"));
		const kept = manager.appendOwnedMessage(ask("second"));
		manager.appendOwnedMessage(reply("two"));
		await run(manager, kept);
	} finally {
		manager.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Fails on the engine without the patch. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a read during a compaction answers with every entry's own parent", run: (m) => session(m, async (manager, kept) => {
		const before = links(await manager.getEntries());
		const reading = manager.getEntries();
		manager.appendCompaction("SUMMARY", kept, 100);
		deepStrictEqual(links(await reading), before);
	}) },
];

/** Holds on both engines. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "what stays in memory after a compaction is one chain, and a later read answers from the file", run: (m) => session(m, async (manager, kept) => {
		const before = links(await manager.getEntries());
		const compaction = manager.appendCompaction("SUMMARY", kept, 100);
		const held = manager.fileEntries.filter(({ type }) => type !== "session");
		ok(held.length < before.length, "the compaction dropped nothing from memory");
		deepStrictEqual(held.map(({ parentId }) => parentId), [null, ...held.slice(0, -1).map(({ id }) => id)]);
		deepStrictEqual(links(await manager.getEntries()).slice(0, before.length), before);
		strictEqual((await manager.getEntries()).at(-1)?.id, compaction);
	}) },
];

export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const BEHAVIOR_GUARDS = GUARDS;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: patchFile("senpi", NAME), anchor: "+\t\tconst relinked = retained.map((entry): FileEntry => {", lines: 9 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "relinks-in-place", pattern: /\{ \.\.\.entry, parentId \}/g, replace: () => "Object.assign(entry, { parentId })" },
	{ name: "not-relinked", pattern: /\{ \.\.\.entry, parentId \}/g, replace: () => "entry" },
	{ name: "chain-not-advanced", pattern: /parentId = entry\.id;/g, replace: () => "" },
];
