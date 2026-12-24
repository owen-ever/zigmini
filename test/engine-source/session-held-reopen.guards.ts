import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import { fn, type Loose, make, within } from "../fixtures/engine-source-connection.ts";
import { mirrorSource, type Mirror } from "../fixtures/engine-source-mirror.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 562, the session-held-reopen patch. A successor host reopens the parks of the drain before it. While the gateway's
// other runtime slot still holds the session file the open is refused with session_held; that spent one of the 8 attempts,
// so the park was dropped after about 2 s. A held refusal now keeps its code and errorData and the watch waits on the holder,
// bounded by its own budget; any other refusal still spends an attempt. The guards run the patched watch, and the host that
// starts it, on temp daemon folders. No session is loaded.
const NAME = "session-held-reopen";
export const PATCH = patchFile("senpi", NAME);
const RPC = "modes/rpc";
const REOPEN = `${RPC}/host-handover-reopen.ts`;
const ENTRIES = [REOPEN, ...["host-daemon-paths.ts", "host-handover-parked.ts", "multi-session-host.ts", "session-event-writer.ts", "session-registry.ts"].map((name) => `${RPC}/${name}`)];
export type Modules = Mirror;
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> =>
	mirrorSource(src, root, NAME, ENTRIES, options.without === true ? "without" : "patched");

interface Refused { readonly success: false; readonly error: string; readonly errorData?: unknown }
interface RegistryError extends Error { readonly code: string; readonly detail?: unknown }
interface Park { readonly sessionPath: string }
const PREVIOUS = "previous-host";
const SUCCESSOR = "successor-host";
const HOLDERS = { holders: [{ pid: 4242, host_instance: "slot-b" }] };
const HELD: Refused = { success: false, error: "session_held", errorData: HOLDERS };
const IN_USE: Refused = { success: false, error: "session_path_in_use", errorData: { retry_after_ms: 50 } };
const FAILED: Refused = { success: false, error: "invalid_path" };

/** A temp agent folder with one live park of the previous host. Its session file proves no idle state, so it counts as work. */
async function parked(m: Modules) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-session-held-")));
	const socket = join(dir, "rpc.sock");
	const sessionPath = join(dir, "main.jsonl");
	const durableSessionId = crypto.randomUUID();
	writeFileSync(sessionPath, `${JSON.stringify({ type: "session", id: durableSessionId, cwd: dir, timestamp: "2026-12-23T00:00:00.000Z", version: 3 })}\n`);
	const daemon = (fn(m.at(`${RPC}/host-daemon-paths.ts`), "createHostDaemonPaths")({ socket, agentDir: dir }) as { readonly dir: string }).dir;
	await fn(m.at(`${RPC}/host-handover-parked.ts`), "recordHandoverParkedSession")(daemon, { sessionPath, retainOnDisconnect: true, parkedBy: PREVIOUS, durableSessionId, cwd: dir, live: true });
	const recordFile = join(daemon, "handover-parked", `${createHash("sha256").update(sessionPath, "utf8").digest("hex").slice(0, 16)}.json`);
	ok(existsSync(recordFile), "the park has no record file");
	return { dir, socket, sessionPath, recorded: () => existsSync(recordFile), close: () => rmSync(dir, { recursive: true, force: true }) };
}
type Parked = Awaited<ReturnType<typeof parked>>;
const onPark = (run: (m: Modules, t: Parked) => Promise<void>) => async (m: Modules) => {
	const t = await parked(m);
	try { await run(m, t); } finally { t.close(); }
};

/** Runs `run` with the watch's 250 ms poll firing at once, since the guards count opens and not time, and answers the log. */
async function polled(run: () => Promise<void>): Promise<string> {
	const log: string[] = [];
	const write = process.stderr.write;
	const timer = globalThis.setTimeout;
	process.stderr.write = ((chunk: string | Uint8Array) => { log.push(String(chunk)); return true; }) as typeof process.stderr.write;
	globalThis.setTimeout = Object.assign((callback: () => void, ms?: number, ...args: unknown[]) =>
		(timer as unknown as (...a: unknown[]) => unknown)(callback, ms === 250 ? 0 : ms, ...args), timer) as unknown as typeof setTimeout;
	try { await run(); } finally {
		process.stderr.write = write;
		globalThis.setTimeout = timer;
	}
	return log.join("");
}
/** More opens than any guard expects: a watch that never ends stops here instead of running out its 120 s budget. */
const MOST = 60;

/** The watch, with `answer(n)` deciding the n-th open (from 1). It ends once the park's record is gone. */
async function watch(m: Modules, t: Parked, answer: (n: number) => Refused | undefined) {
	let opens = 0;
	const log = await polled(() => fn(m.at(REOPEN), "reopenHandoverParkedSessions")(async (_park: Park) => {
		const refused = answer(++opens);
		if (refused !== undefined) {
			const held = refused !== FAILED;
			throw make(m.at(`${RPC}/session-registry.ts`), "RpcSessionRegistryError", held ? refused.error : "open_failed", held ? undefined : refused.error, refused.errorData);
		}
	}, t.dir, t.socket, { hostInstance: SUCCESSOR, shouldReopen: () => opens < MOST && t.recorded() }) as Promise<void>);
	return { opens, log };
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a held refusal keeps its code and errorData, and any other refusal is an open failure that names its code",
		run(m) {
			const refusal = (refused: Refused) => {
				const { name, code, message, detail } = fn(m.at(REOPEN), "parkedReopenRefusal")(refused) as RegistryError;
				return { name, code, message, detail };
			};
			const name = "RpcSessionRegistryError";
			deepStrictEqual(refusal(HELD), { name, code: "session_held", message: "session_held", detail: HOLDERS });
			deepStrictEqual(refusal(IN_USE), { name, code: "session_path_in_use", message: "session_path_in_use", detail: IN_USE.errorData });
			for (const errorData of [[4242], null, "slot-b", undefined]) strictEqual(refusal({ ...HELD, errorData }).detail, undefined);
			deepStrictEqual(refusal({ ...FAILED, errorData: HOLDERS }), { name, code: "open_failed", message: "open_failed: invalid_path", detail: undefined });
		},
	},
	{
		name: "the watch waits on session_held past the 8 attempts and reopens once the holder lets go",
		run: onPark(async (m, t) => {
			const { opens, log } = await watch(m, t, (n) => n <= 12 ? HELD : undefined);
			strictEqual(opens, 13);
			strictEqual(t.recorded(), false);
			strictEqual(log.includes("gave up reopening parked session"), false);
			ok(log.includes(`reopen parked session ${t.sessionPath} waiting on the holder`));
		}),
	},
	{
		name: "held refusals before a genuine failure spend none of its 8 attempts",
		run: onPark(async (m, t) => {
			const { opens, log } = await watch(m, t, (n) => n <= 10 ? HELD : FAILED);
			strictEqual(opens, 18);
			strictEqual(t.recorded(), false);
			ok(log.includes(`gave up reopening parked session ${t.sessionPath} after 8 attempts: RpcSessionRegistryError: open_failed: invalid_path`));
		}),
	},
	{
		name: "a host's own watch keeps the park while its open is refused with session_held",
		run: onPark(async (m, t) => {
			let opens = 0;
			const ended = Promise.withResolvers<void>();
			await polled(async () => {
				const { router } = fn(m.at(`${RPC}/multi-session-host.ts`), "createHostCore")(
					{ agentDir: t.dir, cwd: t.dir, listen: `unix://${t.socket}`, createRuntime: async () => { throw new Error("the guard loads no session"); } },
					make(m.at(`${RPC}/session-event-writer.ts`), "SessionEventWriter", () => {}), [], {}, undefined,
					{ shouldReopenParked: () => { const on = opens < MOST && t.recorded(); if (!on) ended.resolve(); return on; } },
				) as { readonly router: Loose & { dispose(): Promise<void> } };
				// The watch opens through the router, whose answer the guard gives.
				router.reopenParked = async () => ++opens <= 10 ? HELD : undefined;
				try { await within("the end of the reopen watch", ended.promise); } finally { await router.dispose(); }
			});
			strictEqual(opens, 11);
			strictEqual(t.recorded(), false);
		}),
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the watch still waits on session_path_in_use",
		run: onPark(async (m, t) => {
			const { opens, log } = await watch(m, t, (n) => n <= 12 ? IN_USE : undefined);
			strictEqual(opens, 13);
			strictEqual(t.recorded(), false);
			strictEqual(log.includes("gave up reopening parked session"), false);
		}),
	},
	{
		name: "a genuine open failure still drops the park after 8 attempts",
		run: onPark(async (m, t) => {
			strictEqual((await watch(m, t, () => FAILED)).opens, 8);
			strictEqual(t.recorded(), false);
		}),
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes only the watch and the host that starts it",
		run: ({ targets }) => deepStrictEqual(targets, ["host-handover-reopen.ts", "multi-session-host.ts"].map((name) => `packages/coding-agent/src/${RPC}/${name}`)),
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ anchor: '+\treturn code === "session_path_in_use" || code === "session_held";', lines: 1 },
	{ anchor: "+\tif (!isHeldRefusal(error)) return", lines: 1 },
	{ anchor: '+\t\ttypeof errorData === "object" &&', lines: 1 },
	{ anchor: "+\treturn new RpcSessionRegistryError(error, undefined, detail);", lines: 1 },
	{ anchor: "+\t\tconst heldByPredecessor = cause instanceof RpcSessionRegistryError &&", lines: 1 },
	{ anchor: "+\t\t\t\tthrow parkedReopenRefusal(refused);", lines: 1 },
].map((region) => ({ file: PATCH, ...region }));
// apply-patch checks hunk line counts and the leading "+", so every mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "statement-dropped", pattern: /(?<=^\+\t+)(?:if \(!isHeldRefusal.*|throw parkedReopenRefusal.*);$/g, replace: () => "" },
	{ name: "held-check-restored", pattern: /isHeldRefusal\(cause\.code\)/g, replace: () => 'cause.code === "session_path_in_use"' },
	{ name: "detail-dropped", pattern: /, undefined, detail\)/g, replace: () => ")" },
	{ name: "failure-code-lost", pattern: /\("open_failed", error\)/g, replace: () => '("open_failed")' },
];
