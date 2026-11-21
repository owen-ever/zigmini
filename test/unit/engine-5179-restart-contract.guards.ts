import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// The restart-contract patch keeps the OMO 5.1.51 restart contract on 5.1.79 (senpi#6190 self-restore off): an open
// session is never recorded as resident, a stop records its park only while the host drains for a handoff, startup
// drops a resident record whose writer is gone instead of reopening it, and a successor's reopen leaves clearing the
// inherited park to reopenOne, and host gc keeps a dead endpoint while its handover-parked/ still holds a park. The guards
// run the patched modes/rpc modules against fake hosts and temp daemon dirs.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-restart-contract.patch`;
const RPC = `${SENPI}/modes/rpc`;
// The modules the behavior guards run; the binding guard covers every target the patch touches.
const GUARDED = ["host-handover-reopen.js", "session-router-close.js", "session-router-open.js", "session-router-residency.js", "host-gc.js"]
	.map((name) => `${RPC}/${name}`);

type Entry = { readonly sessionPath: string; readonly retainOnDisconnect: boolean; readonly parkedBy?: string; readonly residentWriter?: object;
	readonly durableSessionId?: string; readonly cwd?: string };
type Holder = { readonly hostInstance: string; readonly shouldReopen: () => boolean };
type Host = Record<string, unknown>;
export interface Modules {
	readonly open: (host: Host, command: object, owner: undefined, options: object) => Promise<unknown>;
	readonly reopenParked: (host: Host, entry: Entry) => Promise<unknown>;
	readonly dispose: (host: Host) => Promise<void>;
	readonly reopenParkedSessions: (open: (entry: Entry) => Promise<unknown>, agentDir: string, socket: string, holder: Holder) => Promise<void>;
	readonly gcEndpoint: (socket: string, dir: string, options: object) => Promise<{ readonly removed: boolean; readonly reason: string }>;
	readonly record: (daemonDir: string, entry: Entry) => Promise<void>;
	readonly records: (daemonDir: string) => Promise<Entry[]>;
	readonly daemonDir: (agentDir: string, socket: string) => string;
	readonly liveWriter: () => { readonly host: string; readonly pid: number; readonly bootAtMs: number; readonly processStartedAtMs: number };
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const placed = await importPlaced(patched, GUARDED);
	const [reopen, close, open, , gc] = GUARDED.map((path) => placed[path]!) as unknown as [
		{ reopenHandoverParkedSessions: Modules["reopenParkedSessions"] },
		{ dispose: Modules["dispose"] },
		{ open: Modules["open"]; reopenParked: Modules["reopenParked"] },
		unknown,
		{ gcEndpoint: Modules["gcEndpoint"] },
	];
	const targets = readFileSync(join(root, PATCH), "utf8").split("\n").filter((line) => line.startsWith("+++ b/")).map((line) => line.slice(6));
	const parked = await import(join(patched.candidate, RPC, "host-handover-parked.js"));
	const paths = await import(join(patched.candidate, RPC, "host-daemon-paths.js"));
	const writer = await import(join(patched.candidate, RPC, "host-handover-resident-writer.js"));
	return {
		open: open.open, reopenParked: open.reopenParked, dispose: close.dispose, reopenParkedSessions: reopen.reopenHandoverParkedSessions,
		gcEndpoint: gc.gcEndpoint,
		record: parked.recordHandoverParkedSession, records: parked.readHandoverParkedSessions,
		daemonDir: (agentDir, socket) => paths.createHostDaemonPaths({ socket, agentDir }).dir,
		liveWriter: () => writer.currentResidentWriter(),
		integrity: () => {
			deepStrictEqual(GUARDED.filter((path) => !targets.includes(path)), []);
			patched.integrity(targets);
		},
	};
}

const PREVIOUS = "previous-host";
const SUCCESSOR = "successor-host";

/** A temp agent dir with session files and the daemon dir the record of its endpoint lives in. */
function endpoint(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-restart-contract-"));
	const socket = join(dir, "rpc.sock");
	const session = (name: string) => {
		const path = join(dir, `${name}.jsonl`);
		writeFileSync(path, `${JSON.stringify({ type: "session", id: `durable-${name}`, cwd: dir, timestamp: "2026-11-21T00:00:00.000Z", version: 3 })}\n`);
		return path;
	};
	const recordFile = (sessionPath: string) => join(m.daemonDir(dir, socket), "handover-parked",
		`${createHash("sha256").update(sessionPath, "utf8").digest("hex").slice(0, 16)}.json`);
	return { dir, socket, daemon: m.daemonDir(dir, socket), session, recordFile, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/**
 * The host members the open, stop and park paths read, around one session the registry opens or holds. `calls` lists
 * the writer's terminal records; any other writer member is an inert no-op.
 */
function fakeHost(daemon: string, sessionPath: string, options: { readonly draining?: boolean; readonly retained?: boolean } = {}) {
	const calls: string[] = [];
	const entry: Record<string, unknown> = {
		sessionId: "session-1", sessionPath, durableSessionId: "durable-1", retainOnDisconnect: options.retained ?? true, state: "open",
		kind: "interactive", cwd: daemon, profile: { cwd: daemon },
		worker: { snapshot: { state: { sessionId: "durable-1", sessionFile: sessionPath } }, exited: new Promise(() => {}) },
	};
	const writer = new Proxy({}, {
		get: (_target, key) => key === "then" ? undefined : key === "status" ? { publish() {} }
			: (...args: unknown[]) => { calls.push([String(key), ...args.filter((arg) => typeof arg === "string")].join(" ")); return undefined; },
	});
	const registry = {
		peek: (id: string) => id === entry.sessionId ? entry : undefined,
		getForCommand: () => entry,
		holderPids: async () => [],
		openSession: async (_profile: unknown, policy: { retainOnDisconnect: boolean }) => {
			entry.retainOnDisconnect = policy.retainOnDisconnect;
			return { sessionId: entry.sessionId, sessionPath, durableSessionId: entry.durableSessionId, attached: false };
		},
		beginClose: (_id: string, onRole: (finalizer: boolean) => void) => { onRole(true); entry.state = "closing"; return entry; },
		closeMarked: async () => { entry.state = "closed"; },
		close: async () => {},
		closeGraceMs: 1_000,
	};
	const host: Host = {
		registry, writer, handoverParkedDir: daemon, draining: options.draining ?? false,
		defaults: { hostContext: { host_instance: SUCCESSOR }, cwd: daemon },
		bindings: new Map([[entry.sessionId as string, { dispose: async () => {} }]]), finalizations: new Map(), sessionsByConnection: new Map(),
		pendingCapabilities: new Map(), releasedConnections: new Set(), opensByConnection: new Map(), connectionOptions: {},
		createBinding: async () => ({ dispose: async () => {} }), parks: { stop: async () => {} }, stopLimitBroadcast() {},
	};
	return { host, entry, calls };
}

const paths = (entries: readonly Entry[]) => entries.map((entry) => entry.sessionPath).sort();

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 an open retained session writes no record entry and clears an earlier park of its path",
		async run(m) {
			const t = endpoint(m);
			try {
				const sessionPath = t.session("main");
				await m.record(t.daemon, { sessionPath, retainOnDisconnect: true, parkedBy: PREVIOUS });
				const { host, entry } = fakeHost(t.daemon, sessionPath);
				const answer = await m.open(host, { type: "open_session", id: "open-1", sessionPath, retain_on_disconnect: true }, undefined, {});
				strictEqual(answer, undefined);
				strictEqual(entry.retainOnDisconnect, true);
				deepStrictEqual(await m.records(t.daemon), []);
				strictEqual(entry.recordedPath, undefined);
			} finally { t.cleanup(); }
		},
	},
	{
		name: "5179 a plain stop records no park while a draining stop records the successor's park",
		async run(m) {
			const t = endpoint(m);
			try {
				const sessionPath = t.session("main");
				const plain = fakeHost(t.daemon, sessionPath);
				await m.dispose(plain.host);
				deepStrictEqual(await m.records(t.daemon), []);
				deepStrictEqual(plain.calls.filter((call) => call.startsWith("parkSession")), [`parkSession session-1 ${sessionPath} host_shutdown`]);
				const draining = fakeHost(t.daemon, sessionPath, { draining: true });
				await m.dispose(draining.host);
				const [park, ...rest] = await m.records(t.daemon);
				deepStrictEqual(rest, []);
				strictEqual(park?.sessionPath, sessionPath);
				strictEqual(park?.parkedBy, SUCCESSOR);
				strictEqual(park?.residentWriter, undefined);
			} finally { t.cleanup(); }
		},
	},
	{
		name: "5179 startup drops a resident record whose writer is gone, skips a live writer's and reopens an unstamped park",
		async run(m) {
			const t = endpoint(m);
			try {
				const dead = t.session("dead"), live = t.session("live"), parkPath = t.session("park");
				// A writer of an earlier boot is gone whatever its pid is now. Its start time differs too: the probe remembers a
				// gone writer by host, pid and start time.
				await m.record(t.daemon, { sessionPath: dead, retainOnDisconnect: true, parkedBy: PREVIOUS,
					residentWriter: { ...m.liveWriter(), bootAtMs: 0, processStartedAtMs: 0 } });
				// A writer on another host cannot be probed from here, so it counts as live (the upstream skip). This process's
				// own writer is not used: under bun test (TZ=UTC) the engine reads its start time hours off and calls it gone.
				await m.record(t.daemon, { sessionPath: live, retainOnDisconnect: true, parkedBy: PREVIOUS,
					residentWriter: { ...m.liveWriter(), host: "another-mac" } });
				await m.record(t.daemon, { sessionPath: parkPath, retainOnDisconnect: true, parkedBy: PREVIOUS });
				const opened: string[] = [];
				let checks = 0;
				// Stops the watch once the park is consumed (its third check), or on the second pass without it.
				const holder = { hostInstance: SUCCESSOR, shouldReopen: () => ++checks < 4 && !(opened.length > 0 && !existsSync(t.recordFile(parkPath))) };
				await m.reopenParkedSessions(async (entry) => { opened.push(entry.sessionPath); }, t.dir, t.socket, holder);
				deepStrictEqual(opened, [parkPath]);
				deepStrictEqual(paths(await m.records(t.daemon)), [live]);
			} finally { t.cleanup(); }
		},
	},
	{
		name: "5179 a successor's reopen keeps the inherited park until reopenOne decides",
		async run(m) {
			const t = endpoint(m);
			try {
				const sessionPath = t.session("main");
				const park: Entry = { sessionPath, retainOnDisconnect: true, parkedBy: PREVIOUS, durableSessionId: "durable-main", cwd: t.dir };
				await m.record(t.daemon, park);
				strictEqual(await m.reopenParked(fakeHost(t.daemon, sessionPath).host, park), undefined);
				deepStrictEqual(await m.records(t.daemon), [park]);
				// The host began draining while the reopen was in flight: reopenOne keeps the park for the next generation.
				let reopened = false;
				await m.reopenParkedSessions(async (entry) => { await m.reopenParked(fakeHost(t.daemon, sessionPath).host, entry); reopened = true; },
					t.dir, t.socket, { hostInstance: SUCCESSOR, shouldReopen: () => !reopened });
				ok(reopened);
				deepStrictEqual(await m.records(t.daemon), [park]);
				// Not draining: reopenOne clears the predecessor's park after the open.
				let checks = 0;
				await m.reopenParkedSessions((entry) => m.reopenParked(fakeHost(t.daemon, sessionPath).host, entry), t.dir, t.socket,
					{ hostInstance: SUCCESSOR, shouldReopen: () => ++checks < 3 });
				deepStrictEqual(await m.records(t.daemon), []);
			} finally { t.cleanup(); }
		},
	},
	{
		name: "5179 host gc keeps a dead endpoint while handover-parked/ holds a park and collects it once the park is gone",
		async run(m) {
			const t = endpoint(m);
			try {
				const sessionPath = t.session("main");
				mkdirSync(t.daemon, { recursive: true });
				await m.record(t.daemon, { sessionPath, retainOnDisconnect: true, parkedBy: PREVIOUS });
				deepStrictEqual(await m.gcEndpoint(t.socket, t.daemon, {}), { removed: false, reason: "parked_sessions" });
				ok(existsSync(t.recordFile(sessionPath)));
				// The next host consumed the park: an empty handover-parked/ no longer holds the dead endpoint.
				rmSync(t.recordFile(sessionPath));
				strictEqual((await m.gcEndpoint(t.socket, t.daemon, {})).removed, true);
				strictEqual(existsSync(t.daemon), false);
			} finally { t.cleanup(); }
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 restart-contract patch binds every target it touches to the manifest", run: ({ integrity }) => integrity() },
];

const RESIDENT_WRITE = "const entry = host.registry.peek(sessionId); const sessionPath = entry === undefined ? undefined : currentPath(entry); "
	+ "if (entry?.retainOnDisconnect === true && sessionPath !== undefined) { await recordRetainedSession(host, entry, sessionPath, true)"
	+ ".catch(reportRecordFailure(sessionId)); if (requestedPath === undefined || requestedPath === sessionPath) return; }";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+        if (entry.residentWriter !== undefined) {", lines: 1 },
	{ file: PATCH, anchor: "+            await clearHandoverParkedSession(daemonDir, entry.sessionPath);", lines: 1 },
	{ file: PATCH, anchor: "+            continue;", lines: 1 },
	{ file: PATCH, anchor: "+            if (entry !== undefined && parkedPath !== undefined && host.draining)", lines: 1 },
	{ file: PATCH, anchor: "+        keepParkedRecord: true,", lines: 1 },
	{ file: PATCH, anchor: "+        await syncRetainedRecord(host, openedSession.sessionId, options?.keepParkedRecord === true", lines: 1 },
	{ file: PATCH, anchor: "+    // zigmini restart-contract: an open session is never recorded as resident", lines: 1 },
	{ file: PATCH, anchor: "+        if (await holdsHandoverParks(dir))", lines: 1 },
	{ file: PATCH, anchor: "+            return { removed: false, reason: \"parked_sessions\" };", lines: 1 },
	{ file: PATCH, anchor: "+    return names.some((name) => name.endsWith(\".json\"));", lines: 1 },
];
// apply-patch checks hunk line counts, so every mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	// A dropped `return {…};` after a brace-less if would leave a declaration as its body (a load error, not a behavior).
	{ name: "statement-dropped", pattern: /^\+ +(?! |\/\/|return \{)[^\n]*;$/g, replace: () => "+" },
	{ name: "parks-check-negated", pattern: /if \(await holdsHandoverParks\(dir\)\)/g, replace: () => "if (!(await holdsHandoverParks(dir)))" },
	{ name: "keep-reason-changed", pattern: /"parked_sessions"/g, replace: () => '"live_claim"' },
	{ name: "some-to-every", pattern: /names\.some\(/g, replace: () => "names.every(" },
	{ name: "record-suffix-changed", pattern: /\.endsWith\("\.json"\)/g, replace: () => '.endsWith(".tmp")' },
	{ name: "resident-drop-skipped", pattern: /if \(entry\.residentWriter !== undefined\) \{/g, replace: () => "if (false) {" },
	{ name: "drain-check-dropped", pattern: / && host\.draining/g, replace: () => "" },
	{ name: "drain-check-negated", pattern: /host\.draining/g, replace: () => "!host.draining" },
	{ name: "keep-ignored", pattern: /options\?\.keepParkedRecord === true \? undefined : command\.sessionPath/g, replace: () => "command.sessionPath" },
	{ name: "resident-write-restored", pattern: /^\+ {4}\/\/ zigmini restart-contract: an open session is never recorded as resident.*$/g,
		replace: () => `+    ${RESIDENT_WRITE}` },
];
