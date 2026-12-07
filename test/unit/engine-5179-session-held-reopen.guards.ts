import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 562: the successor host's reopen of a handoff park counted a `session_held` refusal (the gateway's other runtime
// slot still holding main) as a failed open, because multi-session-host.js turned it into `open_failed` and reopenOne
// only waited on `session_path_in_use`. After 8 refusals (about 2 s) it gave up and dropped the park. The patch keeps a
// held refusal's code and errorData (`parkedReopenRefusal`) and reopenOne waits on both held codes, bounded by the watch
// budget; any other refusal still spends one of the 8 attempts. The guards run the patched host-handover-reopen.js
// against temp daemon dirs and a fake open.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-session-held-reopen.patch`;
const RPC = `${SENPI}/modes/rpc`;
const REOPEN = `${RPC}/host-handover-reopen.js`;

type Entry = { readonly sessionPath: string; readonly retainOnDisconnect: boolean; readonly parkedBy?: string };
type Holder = { readonly hostInstance: string; readonly shouldReopen: () => boolean };
type Refused = { readonly success: false; readonly error: string; readonly errorData?: unknown };
type RegistryError = Error & { readonly code: string; readonly detail?: unknown };
export interface Modules {
	readonly refusal: (refused: Refused) => RegistryError;
	readonly reopenParkedSessions: (open: (entry: Entry) => Promise<unknown>, agentDir: string, socket: string, holder: Holder) => Promise<void>;
	readonly record: (daemonDir: string, entry: Entry) => Promise<void>;
	readonly records: (daemonDir: string) => Promise<Entry[]>;
	readonly daemonDir: (agentDir: string, socket: string) => string;
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const placed = await importPlaced(patched, [REOPEN]);
	const reopen = placed[REOPEN] as unknown as {
		parkedReopenRefusal: Modules["refusal"];
		reopenHandoverParkedSessions: Modules["reopenParkedSessions"];
	};
	const targets = readFileSync(join(root, PATCH), "utf8").split("\n").filter((line) => line.startsWith("+++ b/")).map((line) => line.slice(6));
	const parked = await import(join(patched.candidate, RPC, "host-handover-parked.js"));
	const paths = await import(join(patched.candidate, RPC, "host-daemon-paths.js"));
	return {
		refusal: reopen.parkedReopenRefusal,
		reopenParkedSessions: reopen.reopenHandoverParkedSessions,
		record: parked.recordHandoverParkedSession,
		records: parked.readHandoverParkedSessions,
		daemonDir: (agentDir, socket) => paths.createHostDaemonPaths({ socket, agentDir }).dir,
		integrity: () => {
			ok(targets.includes(REOPEN));
			patched.integrity(targets);
		},
	};
}

const PREVIOUS = "previous-host";
const SUCCESSOR = "successor-host";
const HOLDERS = { holders: [{ pid: 4242, host_instance: "slot-b" }] };

/** A temp agent dir with one parked session file of a previous generation, and the record file of that park. */
async function parkedMain(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-session-held-"));
	const socket = join(dir, "rpc.sock");
	const sessionPath = join(dir, "main.jsonl");
	writeFileSync(sessionPath, `${JSON.stringify({ type: "session", id: "durable-main", cwd: dir, timestamp: "2026-12-07T00:00:00.000Z", version: 3 })}\n`);
	const daemon = m.daemonDir(dir, socket);
	await m.record(daemon, { sessionPath, retainOnDisconnect: true, parkedBy: PREVIOUS });
	const recordFile = join(daemon, "handover-parked", `${createHash("sha256").update(sessionPath, "utf8").digest("hex").slice(0, 16)}.json`);
	ok(existsSync(recordFile));
	return { dir, socket, daemon, sessionPath, recordFile, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/**
 * Runs the watch with `answer(n)` deciding the n-th open (1-based); the watch ends once the park record is gone. The
 * guards count attempts, not time: the watch's 250 ms poll timer fires at once while it runs (its 120 s budget reads
 * Date.now and stays real).
 */
async function watch(m: Modules, t: Awaited<ReturnType<typeof parkedMain>>, answer: (n: number) => Refused | undefined) {
	let opens = 0;
	const log: string[] = [];
	const write = process.stderr.write;
	const timer = globalThis.setTimeout;
	process.stderr.write = ((chunk: string | Uint8Array) => { log.push(String(chunk)); return true; }) as typeof process.stderr.write;
	globalThis.setTimeout = ((callback: (...args: unknown[]) => void, _ms?: number, ...args: unknown[]) => timer(callback, 0, ...args)) as typeof setTimeout;
	try {
		await m.reopenParkedSessions(async () => {
			const refused = answer(++opens);
			if (refused) throw m.refusal(refused);
		}, t.dir, t.socket, { hostInstance: SUCCESSOR, shouldReopen: () => existsSync(t.recordFile) });
	} finally {
		process.stderr.write = write;
		globalThis.setTimeout = timer;
	}
	return { opens, log: log.join("") };
}

const held: Refused = { success: false, error: "session_held", errorData: HOLDERS };
const failed: Refused = { success: false, error: "invalid_path" };

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 a held refusal keeps its code and errorData, any other refusal is an open failure",
		async run(m) {
			const sessionHeld = m.refusal(held);
			strictEqual(sessionHeld.name, "RpcSessionRegistryError");
			strictEqual(sessionHeld.code, "session_held");
			deepStrictEqual(sessionHeld.detail, HOLDERS);
			const inUse = m.refusal({ success: false, error: "session_path_in_use", errorData: { retry_after_ms: 50 } });
			strictEqual(inUse.code, "session_path_in_use");
			deepStrictEqual(inUse.detail, { retry_after_ms: 50 });
			strictEqual(m.refusal({ success: false, error: "session_held", errorData: [4242] }).detail, undefined);
			strictEqual(m.refusal({ success: false, error: "session_held", errorData: null }).detail, undefined);
			const other = m.refusal({ ...failed, errorData: HOLDERS });
			strictEqual(other.name, "RpcSessionRegistryError");
			strictEqual(other.code, "open_failed");
			strictEqual(other.message, "open_failed: invalid_path");
			strictEqual(other.detail, undefined);
		},
	},
	{
		name: "5179 a successor waits on session_held past the 8-attempt cap and reopens once the holder lets go",
		async run(m) {
			const t = await parkedMain(m);
			try {
				// 12 held refusals: more than the 8 attempts that used to drop the park.
				const run = await watch(m, t, (n) => n <= 12 ? held : undefined);
				strictEqual(run.opens, 13);
				deepStrictEqual(await m.records(t.daemon), []);
				strictEqual(run.log.includes("gave up reopening parked session"), false);
				ok(run.log.includes(`reopen parked session ${t.sessionPath} waiting on the holder`));
			} finally { t.cleanup(); }
		},
	},
	{
		name: "5179 a genuine open failure still drops the park after 8 attempts, held refusals before it spend none",
		async run(m) {
			const t = await parkedMain(m);
			try {
				const run = await watch(m, t, (n) => n <= 10 ? held : failed);
				strictEqual(run.opens, 18);
				deepStrictEqual(await m.records(t.daemon), []);
				ok(run.log.includes(`gave up reopening parked session ${t.sessionPath} after 8 attempts: RpcSessionRegistryError: open_failed: invalid_path`));
			} finally { t.cleanup(); }
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 session-held-reopen patch binds every target it touches to the manifest", run: ({ integrity }) => integrity() },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+const HELD_REFUSALS = new Set(", lines: 1 },
	{ file: PATCH, anchor: "+    if (!HELD_REFUSALS.has(refused.error))", lines: 1 },
	{ file: PATCH, anchor: "+        return new RpcSessionRegistryError(\"open_failed\", refused.error);", lines: 1 },
	{ file: PATCH, anchor: "+    const detail = typeof refused.errorData", lines: 1 },
	{ file: PATCH, anchor: "+    return new RpcSessionRegistryError(refused.error, undefined, detail);", lines: 1 },
	{ file: PATCH, anchor: "+        const heldByPredecessor = cause instanceof RpcSessionRegistryError && HELD_REFUSALS.has(cause.code);", lines: 1 },
];
// apply-patch checks hunk line counts, so every mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	// A dropped `return` after a brace-less if would leave a declaration as its body (a load error, not a behavior).
	{ name: "statement-dropped", pattern: /^\+ +(?! |\/\/|return new RpcSessionRegistryError\("open_failed")[^\n]*;$/g, replace: () => "+" },
	{ name: "held-code-dropped", pattern: /, "session_held"\]/g, replace: () => "]" },
	{ name: "in-use-code-dropped", pattern: /"session_path_in_use", /g, replace: () => "" },
	{ name: "held-check-negated", pattern: /HELD_REFUSALS\.has\(/g, replace: () => "!HELD_REFUSALS.has(" },
	{ name: "held-check-restored", pattern: /HELD_REFUSALS\.has\(cause\.code\)/g, replace: () => "cause.code === \"session_path_in_use\"" },
	{ name: "array-check-flipped", pattern: /!Array\.isArray\(/g, replace: () => "Array.isArray(" },
	{ name: "detail-dropped", pattern: /, undefined, detail\)/g, replace: () => ")" },
	{ name: "failure-code-kept", pattern: /new RpcSessionRegistryError\("open_failed", refused\.error\)/g, replace: () => "new RpcSessionRegistryError(refused.error)" },
];
