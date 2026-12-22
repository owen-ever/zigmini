import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { engineDescription } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { startTerminalWorld, type Exec, type Frame, type TerminalWorld } from "../fixtures/agent-terminal-engine.ts";
import { processesNaming, runId } from "../fixtures/process-markers.ts";
import type { EngineBinding } from "../../src/agent/tool-delivery.ts";

// Plan agent-isolation-review-20261114 todo 13, QA-T13-H/F/A on the registered path: the candidate engine runs as the production bridge runs
// it, the agent session is managed from its creation and bound by the Hub, and the real terminal tools (bash, bash_output, bash_input,
// bash_resize, kill_bash, monitor) run through the engine's own dispatch, authority and restricted executor. Synthetic markers only.

const AGENT = "agent-t13";
const CONV = "conv-t13";
const CONTROL = ["control_owned"] as const;
const GRANTS = [["bash", ["execute"]], ["bash_output", CONTROL], ["bash_input", CONTROL], ["bash_resize", CONTROL], ["kill_bash", CONTROL],
	["monitor", ["execute"]], ["read", ["list", "read"]]] as const;
const NOT_OWNED = "agent_exec_handle_not_owned";
// A restored watch comes back live; one the runaway guard had paused before the restart comes back muted (still restored, still paused).
const LIVE = expect.stringMatching(/^(restored|muted)$/);
// Command tokens with this run's id (bug 684): a process count by command line over the whole Mac is exact for each, also while
// another run of this file on the same Mac starts the same commands with its own id. OTHER is that run's tokens.
const tokens = (run: string) => ({ tick: `t13-tick-${run}`, live: `sleep 40.${run}`, stale: `sleep 41.${run}`, fresh: `sleep 42.${run}` });
const OWN = tokens(runId());
const OTHER = tokens(runId());
const TICK = OWN.tick;
const TICK_COMMAND = `while :; do echo ${TICK}; /bin/sleep 0.5; done`;
const evidence: Record<string, unknown>[] = [];

let otherRun: ReturnType<typeof Bun.spawn> | undefined;
let w: TerminalWorld;
let agentFile = "";
let agent = "";
let binding: EngineBinding;
const monitors: Record<"command" | "file" | "rpc", string> = { command: "", file: "", rpc: "" };

const handleOf = (result: Exec) => String(result.details?.bash_id ?? "");
const monitorOf = (result: Exec) => String(result.details?.monitor_id ?? "");
const forSession = (frame: Frame, sessionId: string) => frame.sessionId === undefined || frame.sessionId === sessionId;
const mentions = (frame: Frame, text: string) => JSON.stringify(frame).includes(text);
// The restore digest's user notice (restore-digest.js deliverRestoreDigest: ui.notify before sendMessage) is sent whether or not the digest
// wakes the agent; a deferred note ("waiting for" / "held by") is not the decided digest.
const DIGEST = "Terminal state after restart";
const isDigest = (frame: Frame) => frame.type === "extension_ui_request" && frame.method === "notify" && String(frame.message).startsWith(DIGEST) &&
	!/waiting for the session lease|monitors held by/.test(String(frame.message));
const activation = () => w.waitFrame((frame) => frame.type === "response" && (frame.data as { phase?: unknown } | undefined)?.phase === "active", "activate");
const BUCKET = /(restored|muted|lost|completed|attached elsewhere|expired) \d+ - /g;
/** Each watch's outcome and notes from the digest sentence (restore-digest.js decidedSentence: `<outcome> <n> - mon_x "desc" (notes), ...`). */
const digestOutcomes = (frame: Frame) => {
	const text = String(frame.message);
	const buckets = [...text.matchAll(BUCKET)].map((match) => ({ at: match.index!, outcome: match[1]! }));
	const entries = [...text.matchAll(/(mon_[A-Za-z0-9_-]+) "/g)].map((match) => ({ at: match.index!, id: match[1]! }));
	return Object.fromEntries(entries.map((entry, index) => {
		const outcome = buckets.filter((bucket) => bucket.at < entry.at).at(-1)?.outcome ?? "unknown";
		const notes = text.slice(entry.at, entries[index + 1]?.at ?? text.length);
		return [entry.id, { outcome, reason: notes }];
	}));
};
const exec = (name: string, args: Record<string, unknown>) => w.exec(agent, name, args);

/** Stop the host, run `between` while it is down, start it, open the agent's file again and bind it; returns the digest and the activation order. */
/** The saved watches of the agent's terminal manifest (id, kind, suspended), for the evidence of each restart. */
function savedWatches(): unknown[] {
	const dir = join(w.dirs.sessions, "extensions", "terminal");
	if (!existsSync(dir)) return [];
	return readdirSync(dir).filter((name) => name.endsWith(".json")).flatMap((name) => (JSON.parse(readFileSync(join(dir, name), "utf8")) as { monitors?: { monitorId: string; runtimeKind: string; suspended?: boolean }[] })
		.monitors?.map((entry) => ({ id: entry.monitorId, kind: entry.runtimeKind, suspended: entry.suspended === true })) ?? []);
}
async function restart(between: () => void = () => {}, bindAfterOpen = true) {
	await w.stopHost();
	between();
	console.log("T13_RESTART_SAVED", JSON.stringify(savedWatches()));
	await w.startHost();
	const digest = w.waitFrame((frame) => isDigest(frame), "restore digest");
	const activated = activation();
	agent = await w.open({ managed: true, sessionPath: agentFile });
	if (!bindAfterOpen) { digest.cancel(); activated.cancel(); return null; }
	binding = (await w.bind(agent)).binding;
	const [frame, active] = await Promise.all([digest.promise, activated.promise]).catch((error) => {
		console.log("T13_RESTART_NOTICES", JSON.stringify(w.frames.filter((entry) => entry.type === "extension_ui_request" && entry.method === "notify").map((entry) => String(entry.message).slice(0, 300)).slice(-6)));
		throw error;
	});
	return { outcomes: digestOutcomes(frame), digestAfterActivation: w.frames.indexOf(frame) > w.frames.indexOf(active) };
}

beforeAll(async () => {
	// Another run's process with all its tokens runs during the whole file; no count below may include it.
	otherRun = Bun.spawn(["/bin/sh", "-c", "read line", ...Object.values(OTHER)], { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
	expect(Object.values(OTHER).map(processesNaming)).toEqual(Object.values(OTHER).map(() => [otherRun!.pid]));
	w = await startTerminalWorld(AGENT, CONV);
	w.store.createConversation(CONV, "agent", AGENT);
	w.store.toolPermissions.startManaged(AGENT);
	w.grant(GRANTS);
	writeFileSync(join(w.knowledge, "notes/watch.txt"), "watch-0\n");
	writeFileSync(join(w.knowledge, "notes/live.txt"), "live-0\n");
	writeFileSync(join(w.dirs.outside, "watch.txt"), "outside-0\n");
	await w.startHost();
	agent = await w.open({ managed: true, sessionPath: join(w.dirs.sessions, "agent-t13.jsonl") });
	agentFile = (await w.identity(agent)).sessionFile;
	const opened = await w.bind(agent);
	expect(opened.pushed.state).toBe("applied");
	binding = opened.binding;
}, 180_000);

afterAll(async () => {
	otherRun?.kill("SIGKILL");
	await otherRun?.exited;
	const receipt = w ? await w.dispose() : { processesLeft: 0 };
	console.log(`AGENT_ISOLATION_T13_EVIDENCE ${JSON.stringify({ engine: w ? engineDescription() : null, evidence })}`.replaceAll(homedir(), "~"));
	if (w) {
		removeOwnedTemp(w.temp);
		console.log("T13_CONTRACT_CLEANUP", JSON.stringify({ ...receipt, action: "remove" }));
	}
	expect(receipt.processesLeft).toBe(0);
}, 120_000);

test("QA-T13-H handles: the managed agent's own background shell takes its input, output, resize and kill", async () => {
	const done = w.waitFrame((frame) => forSession(frame, agent) && frame.type === "message_end" && mentions(frame, "got-t13-in"), "input echoed");
	const started = await exec("bash", { command: "read line; echo got-$line", run_in_background: true });
	const id = handleOf(started);
	expect([started.outcome, started.isError, id.length > 0]).toEqual(["ran", false, true]);
	const input = await exec("bash_input", { bash_id: id, input: "t13-in" });
	expect([input.outcome, input.isError, input.text]).toEqual(["ran", false, expect.stringContaining("wrote input")]);
	await done.promise;
	const output = await exec("bash_output", { bash_id: id });
	expect([output.isError, output.text]).toEqual([false, expect.stringContaining("got-t13-in")]);
	const live = handleOf(await exec("bash", { command: `/bin/${OWN.live}`, run_in_background: true }));
	expect((await exec("bash_resize", { bash_id: live, cols: 100, rows: 30 })).text).toContain("100x30");
	expect(processesNaming(OWN.live)).toHaveLength(1);
	expect((await exec("kill_bash", { bash_id: live })).text).toContain(`Killed ${live}`);
	expect(processesNaming(OWN.live)).toEqual([]);
	evidence.push({ id: "QA-T13-H/tool-bash_input+bash_output+bash_resize+kill_bash", input: "echoed", resize: "100x30", killed: 1, left: 0 });
}, 120_000);

test("QA-T13-H monitors: the agent's command, file and RPC watches deliver their own events", async () => {
	const ticked = w.waitFrame((frame) => forSession(frame, agent) && frame.type === "message_end" && mentions(frame, TICK), "command monitor line");
	const command = await exec("monitor", { description: "t13 command watch", command: TICK_COMMAND, persistent: true });
	monitors.command = monitorOf(command);
	expect([command.isError, monitors.command]).toEqual([false, expect.stringMatching(/^mon_/)]);
	await ticked.promise;
	// A file watch fires once: the live one proves delivery, the persistent one stays armed for the restarts below.
	const live = await exec("monitor", { description: "t13 live file watch", path: "notes/live.txt", event: "modify" });
	expect(live.isError).toBe(false);
	const fired = w.waitFrame((frame) => forSession(frame, agent) && frame.type === "message_end" && mentions(frame, "t13 live file watch"), "file monitor event");
	writeFileSync(join(w.knowledge, "notes/live.txt"), "live-1\n");
	await fired.promise;
	const file = await exec("monitor", { description: "t13 file watch", path: "notes/watch.txt", event: "modify", persistent: true });
	monitors.file = monitorOf(file);
	expect([file.isError, monitors.file]).toEqual([false, expect.stringMatching(/^mon_/)]);
	const rpc = await exec("monitor", { description: "t13 rpc children", target: "children", persistent: true });
	monitors.rpc = monitorOf(rpc);
	expect([rpc.isError, monitors.rpc]).toEqual([false, expect.stringMatching(/^mon_/)]);
	const self = await exec("monitor", { description: "t13 rpc self", target: (await w.identity(agent)).durableSessionId });
	expect([self.isError, self.text]).toEqual([false, expect.stringContaining("Monitor started")]);
	expect((await exec("kill_bash", { bash_id: monitorOf(self) })).isError).toBe(false);
	expect(processesNaming(TICK)).toHaveLength(1);
	evidence.push({ id: "QA-T13-H/tool-monitor", command: "line delivered", file: "modify delivered", rpc: ["children", "self"] });
}, 120_000);

test("QA-T13-F stale handle: after the Hub's next bind the earlier binding's handles take no input, output, resize or kill", async () => {
	const old = handleOf(await exec("bash", { command: `/bin/${OWN.stale}`, run_in_background: true }));
	expect(processesNaming(OWN.stale)).toHaveLength(1);
	binding = (await w.bind(agent)).binding;
	const refused = {
		output: await exec("bash_output", { bash_id: old }),
		input: await exec("bash_input", { bash_id: old, input: "x" }),
		resize: await exec("bash_resize", { bash_id: old, cols: 90, rows: 20 }),
		kill: await exec("kill_bash", { bash_id: old }),
		rearm: await exec("monitor", { action: "rearm", bash_id: monitors.command }),
	};
	for (const [name, result] of Object.entries(refused)) expect([name, result.isError, result.text]).toEqual([name, true, expect.stringContaining(NOT_OWNED)]);
	// kill all of the new binding reaches only its own handles: the earlier shell and the earlier watches keep running untouched.
	const fresh = handleOf(await exec("bash", { command: `/bin/${OWN.fresh}`, run_in_background: true }));
	expect((await exec("bash_output", { bash_id: fresh })).isError).toBe(false);
	expect((await exec("kill_bash", { all: true })).text).toContain("Killed 1 session");
	expect([processesNaming(OWN.stale).length, processesNaming(OWN.fresh).length, processesNaming(TICK).length]).toEqual([1, 0, 1]);
	evidence.push({ id: "QA-T13-F/stale-handle", refused: Object.keys(refused), killAll: { own: 1, other: 0 } });
}, 120_000);

test("QA-T13-A targets: RPC all, another session, a task id and a watch outside the agent's paths are refused before anything is watched", async () => {
	const other = await w.open({ managed: false });
	const refusedTargets = { all: await exec("monitor", { description: "t13 all", target: "all", events: "all" }),
		other: await exec("monitor", { description: "t13 other", target: other, events: "all" }),
		task: await exec("monitor", { description: "t13 task", target: "st_t13", events: "all" }) };
	for (const [name, result] of Object.entries(refusedTargets)) expect([name, result.isError, result.text]).toEqual([name, true, expect.stringContaining("agent_monitor_target_not_owned")]);
	const outside = await exec("monitor", { description: "t13 outside", path: join(w.dirs.outside, "watch.txt"), event: "modify" });
	expect([outside.isError, outside.text]).toEqual([true, expect.stringContaining("agent_monitor_path_denied")]);
	// The other session's own command watch delivers its secret line into that session (a real message, as a mirror would carry it).
	const secret = w.waitFrame((frame) => forSession(frame, other) && frame.type === "message_end" && mentions(frame, "B-SECRET-t13"), "other session output");
	expect((await w.exec(other, "monitor", { description: "t13 other watch", command: "echo B-SECRET-t13" })).isError).toBe(false);
	await secret.promise;
	writeFileSync(join(w.dirs.outside, "watch.txt"), "outside-1\n");
	// The session's own transcript is what the agent's monitors deliver into: no line of the other session reached it.
	expect(readFileSync(agentFile, "utf8")).not.toContain("B-SECRET-t13");
	evidence.push({ id: "QA-T13-A/rpc-all-content-mirror+path", refused: [...Object.keys(refusedTargets), "outside-path"], mirrored: 0 });
}, 120_000);

test("QA-T13-H restore: after a restart only the current authority's watches come back, and only once the Hub activated the new binding", async () => {
	const unrelated = Bun.spawn(["/bin/sleep", "61.75"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	try {
		const restored = await restart(() => {
			// PID reuse: the saved command watch's pid now names an unrelated live process; the restore must not stop it.
			const dir = join(w.dirs.sessions, "extensions", "terminal");
			const manifest = readdirSync(dir).find((name) => name.endsWith(".json"));
			if (!manifest) throw new Error("t13_manifest_missing");
			const raw = JSON.parse(readFileSync(join(dir, manifest), "utf8")) as { monitors: { monitorId: string; runtime?: { pid: number } }[] };
			const saved = raw.monitors.find((entry) => entry.monitorId === monitors.command);
			if (!saved?.runtime) throw new Error("t13_manifest_runtime_missing");
			saved.runtime.pid = unrelated.pid;
			writeFileSync(join(dir, manifest), JSON.stringify(raw));
		});
		expect(restored!.digestAfterActivation).toBe(true);
		expect(restored!.outcomes).toMatchObject({ [monitors.command]: { outcome: LIVE }, [monitors.file]: { outcome: LIVE }, [monitors.rpc]: { outcome: LIVE } });
		expect([unrelated.exitCode, unrelated.signalCode]).toEqual([null, null]);
		expect(processesNaming(TICK)).toHaveLength(1);
		const output = await exec("bash_output", { bash_id: monitors.command });
		expect([output.isError, output.text]).toEqual([false, expect.stringContaining("status: running")]);
		evidence.push({ id: "QA-T13-H/restore", digestAfterActivation: true, restored: Object.keys(monitors), pidReuse: "unrelated process untouched" });
	} finally {
		unrelated.kill("SIGKILL");
		await unrelated.exited;
	}
}, 180_000);

test("QA-T13-F abort: a session closed before the Hub activated its binding starts no watch, and the watches stay restorable", async () => {
	await restart(() => {}, false);
	expect(processesNaming(TICK)).toEqual([]);
	const restored = await restart();
	expect(restored!.outcomes).toMatchObject({ [monitors.command]: { outcome: LIVE }, [monitors.file]: { outcome: LIVE }, [monitors.rpc]: { outcome: LIVE } });
	expect(processesNaming(TICK)).toHaveLength(1);
	// The restored file watch delivers its event to the agent after the restart.
	const fired = w.waitFrame((frame) => forSession(frame, agent) && frame.type === "message_end" && mentions(frame, "t13 file watch"), "restored file event");
	writeFileSync(join(w.knowledge, "notes/watch.txt"), "watch-2\n");
	await fired.promise;
	const again = await exec("monitor", { description: "t13 file watch 2", path: "notes/watch.txt", event: "modify", persistent: true });
	monitors.file = monitorOf(again);
	expect([again.isError, monitors.file]).toEqual([false, expect.stringMatching(/^mon_/)]);
	evidence.push({ id: "QA-T13-F/pre-activation-abort", startedBeforeActivation: 0, restoredAfter: 3, restoredFileEvent: "delivered" });
}, 240_000);

test("QA-T13-A path swap: a watched folder replaced by a link outside the agent's paths is not watched again after a restart", async () => {
	const notes = join(w.knowledge, "notes");
	const restored = await restart(() => {
		renameSync(notes, join(w.dirs.outside, "notes-moved"));
		symlinkSync(w.dirs.outside, notes);
	});
	expect(restored!.outcomes[monitors.file]).toEqual({ outcome: "lost", reason: expect.stringContaining("agent_monitor_path_denied") });
	expect(restored!.outcomes[monitors.command]?.outcome).toMatch(/^(restored|muted)$/);
	writeFileSync(join(w.dirs.outside, "watch.txt"), "outside-2\n");
	// The swapped target is outside the agent's paths: the next own event (a command line) arrives and the file watch delivered nothing.
	const tick = w.waitFrame((frame) => forSession(frame, agent) && frame.type === "message_end" && mentions(frame, TICK), "next tick");
	await tick.promise;
	// The digest itself names the lost watch; no other message of the agent carries an event of it.
	expect(w.frames.some((frame) => forSession(frame, agent) && frame.type === "message_end" && mentions(frame, "t13 file watch 2") &&
		!mentions(frame, "senpi-terminal:restore-digest"))).toBe(false);
	evidence.push({ id: "QA-T13-A/path-swap", file: "lost", reason: "agent_monitor_path_denied" });
}, 180_000);

test("QA-T13-F revoke: after the owner revokes monitor no watch comes back, a rearm runs nothing, and no process is started", async () => {
	w.revoke("monitor");
	expect((await w.push(agent, binding)).state).toBe("applied");
	const rearm = await exec("monitor", { action: "rearm" });
	expect(rearm.outcome).toBe("blocked");
	const restored = await restart();
	for (const id of [monitors.command, monitors.rpc]) expect(restored!.outcomes[id]).toEqual({ outcome: "lost", reason: expect.stringContaining("agent_monitor_restore_denied") });
	expect(processesNaming(TICK)).toEqual([]);
	expect((await exec("bash_output", { bash_id: monitors.command })).text).toContain(NOT_OWNED);
	evidence.push({ id: "QA-T13-F/revoke-restore-rearm", restored: 0, processes: 0, rearm: rearm.outcome });
	expect(existsSync(join(w.knowledge, "notes"))).toBe(true);
}, 180_000);
