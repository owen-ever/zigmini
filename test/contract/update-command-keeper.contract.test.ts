import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { scenario, until, type Scenario } from "./update-background.harness.ts";

// Bug 704: a shell command that a work runs in the background goes on through updates in its keeper, and everything that ended it
// before still ends it: the work's own kill_bash, the operator's Stop, and the end of the bridge. The keeper ends with its last command.

const started = (s: Scenario) => until("the command runs and its work ended the turn", [s.h.sessionDir, s.probe], () => s.said("ZGW_BG_WAITING") && s.ticks("command.ticks") > 0 || undefined, 60_000);
const keepers = (s: Scenario) => existsSync(join(s.h.home, "run/keepers")) ? readdirSync(join(s.h.home, "run/keepers")) : [];
/** The command got its SIGTERM, nothing of it runs any more, and its keeper is gone. */
async function ended(s: Scenario): Promise<void> {
	await until("the command was stopped", [s.probe], () => s.file("command.term"), 30_000);
	await until("its keeper ended", [join(s.h.home, "run/keepers")], () => keepers(s).length === 0 || undefined, 30_000);
	const pid = Number(s.file("command.pid"));
	expect(() => process.kill(pid, 0)).toThrow();
	expect(s.file("command.done")).toBeUndefined();
}
/** Its ticks have no gap and no repeat: one process ran all the time. */
const unbroken = (s: Scenario) => {
	const seen = s.file("command.ticks")!.trim().split("\n").map(Number);
	expect(seen).toEqual(seen.map((_, index) => index + 1));
};

test("a command goes on through two updates in a row, and the work's kill_bash ends it on the third engine", () => scenario({
	instructions: (probe) => `fixture:command:${probe}`, foregroundSeconds: 20,
}, async (s) => {
	await started(s);
	const pid = s.file("command.pid");
	for (const round of [1, 2]) {
		expect(await s.update().done).toBe("promoted");
		await until(`the work opened on engine ${round + 1}`, [s.h.sessionDir], () => s.resumes() === round || undefined, 60_000);
		const now = s.ticks("command.ticks");
		await until("the command goes on", [s.probe], () => s.ticks("command.ticks") > now + 2 || undefined, 30_000);
	}
	expect([s.file("command.pid"), keepers(s).length]).toEqual([pid, 1]);
	unbroken(s);
	// The engine's proof of which session started a process (`session-of-pid`) still names this work, by the parent the process has now.
	const proof = join(s.h.agentDir, "session-spawns", `${Number(pid)}.json`);
	const { sessionId, hostPid } = JSON.parse(readFileSync(proof, "utf8")) as { sessionId: string; hostPid: number };
	const parent = Number(Bun.spawnSync(["ps", "-o", "ppid=", "-p", String(Number(pid))]).stdout.toString());
	const header = s.entries()[0] as { type?: string; id?: string };
	expect([header.type, header.id, hostPid]).toEqual(["session", sessionId, parent]);
	await s.say(`ZGW_TEST_TOOL ${JSON.stringify({ name: "zgw_work_send", id: "call_bg_kill", args: { work_id: (await s.workItem())!.id, instructions: `fixture:kill:${s.probe}` } })}`);
	await ended(s);
	await until("its proof went with it", [join(s.h.agentDir, "session-spawns")], () => !existsSync(proof) || undefined, 30_000);
}), 600_000);

test("the operator's Stop on the new engine ends a command that the old engine started", () => scenario({
	instructions: (probe) => `fixture:command:${probe}`, foregroundSeconds: 20,
}, async (s) => {
	await started(s);
	expect(await s.update().done).toBe("promoted");
	await until("the work opened on the new engine", [s.h.sessionDir], () => s.resumes() === 1 || undefined, 60_000);
	await s.say(`ZGW_TEST_TOOL ${JSON.stringify({ name: "zgw_work_cancel", id: "call_bg_cancel", args: { work_id: (await s.workItem())!.id, reason: "contract", mode: "interrupt" } })}`);
	await ended(s);
}), 600_000);

// Bug 747: a new engine counts its ids from 1 again. It started the watch first, waited two seconds for it to settle, and only then took the
// command back. The watch got `bash_1`: ending that id ended the watch, and later the command took the entry, so nothing could end the watch.
test("right after an update `bash_1` is still the command, and the watch beside it can be ended, too", () => scenario({
	instructions: (probe) => `fixture:paired:${probe}`, foregroundSeconds: 20,
}, async (s) => {
	await started(s);
	await until("the watch runs", [s.probe], () => s.ticks("watch.starts") === 1 || undefined, 30_000);
	expect(await s.update().done).toBe("promoted");
	await until("the watch started again", [s.probe], () => s.ticks("watch.starts") === 2 || undefined, 60_000);
	const watch = Number(s.file("watch.pid")), id = (await s.workItem())!.id;
	const tell = (kind: string) => s.say(`ZGW_TEST_TOOL ${JSON.stringify({ name: "zgw_work_send", id: `call_bg_${kind}`, args: { work_id: id, instructions: `fixture:${kind}:${s.probe}` } })}`);
	await tell("kill");
	await ended(s);
	expect(process.kill(watch, 0)).toBe(true);
	await tell("kill-watch");
	const gone = () => { try { process.kill(watch, 0); return undefined; } catch { return true; } };
	await until("the watch ended", [s.h.sessionDir], gone, 60_000);
}), 600_000);

test("the end of the bridge ends the command and its keeper", () => scenario({
	instructions: (probe) => `fixture:command:${probe}`, foregroundSeconds: 20,
}, async (s) => {
	await started(s);
	expect(keepers(s).length).toBe(1);
	await s.h.stopBridge();
	await ended(s);
}), 600_000);
