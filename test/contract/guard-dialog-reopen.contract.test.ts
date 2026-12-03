import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { guardDirs } from "../../src/security/git-guard.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { freePort } from "./harness.ts";

// Bug 453 end to end: an isolated gateway, the real bridge (git guard extension) and the native engine with a scripted
// model. A work's commit is refused and its guard card (a select dialog) is raised while the gateway has no link to the
// session. "fail": the bridge fails the gateway's link (its fail(), which drops the link's retained dialogs) because the
// link stopped reading, as in production on 2026-11-26 (there: gateway_frontend_backpressure). "restart": the gateway stops and starts again, and the bridge keeps the link and
// replays the dialog. In both, reopening the work session must show exactly one card, and its answer must reach the work.

const ROOT = join(import.meta.dir, "..", "..");
const TERM = "zz-guard-e2e-work-453";

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
}
const guardTitle = (d: DecisionInfo) => String((d.payload as { title?: unknown }).title ?? "").startsWith("Git security check:");
const workGuardCard = (d: DecisionInfo | undefined): d is DecisionInfo => d !== undefined && !d.permission && guardTitle(d) && d.scope.startsWith("work:");

/** Resolves with check()'s value once it is non-null, re-checking on every change in `dir`; null after `ms`. */
function watchUntil<T>(dir: string, check: () => T | null, ms: number): Promise<T | null> {
	return new Promise((done) => {
		let settled = false;
		const finish = (value: T | null) => {
			if (settled) return;
			settled = true;
			watcher.close();
			clearTimeout(timer);
			done(value);
		};
		const run = () => { const value = check(); if (value !== null) finish(value); };
		const watcher = watch(dir, run);
		const timer = setTimeout(() => finish(null), ms);
		run();
	});
}

function workSessionFile(sessionDir: string): string | null {
	const name = readdirSync(sessionDir).find((n) => n.startsWith("zgw-work-") && n.endsWith(".jsonl"));
	return name ? join(sessionDir, name) : null;
}

/** The work session's latest lifecycle entry when it waits on a person's answer, else null. */
function waitingHuman(sessionDir: string): { at: string; requestId: string } | null {
	const file = workSessionFile(sessionDir);
	if (!file) return null;
	const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
	for (let i = lines.length - 1; i >= 0; i--) {
		const entry = JSON.parse(lines[i] as string) as {
			customType?: string; timestamp: string; data?: { state?: string; waitingOn?: { human?: { requestId: string }[] } };
		};
		if (entry.customType !== "session-lifecycle") continue;
		const human = entry.data?.waitingOn?.human ?? [];
		return entry.data?.state === "waiting_human" && human[0] ? { at: entry.timestamp, requestId: human[0].requestId } : null;
	}
	return null;
}

async function run(mode: "fail" | "restart"): Promise<void> {
	const temp = mkdtempSync(join(tmpdir(), "zgw-guard-reopen-"));
	const baseline = join(temp, "baseline.json");
	writeFileSync(baseline, JSON.stringify({ schemaVersion: 1, baselineId: "e2e", revision: 1, terms: [TERM], home: "/var/empty/fixture-owner",
		user: "fixture-owner", allow: [], exportedAt: new Date(0).toISOString(), gatewayVersion: "0.0.0" }), { mode: 0o600 });
	chmodSync(baseline, 0o600);
	const gitEnv = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
		GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
	const leak = join(temp, "leak");
	mkdirSync(leak);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: leak, env: { ...process.env, ...gitEnv }, encoding: "utf8" });
	git("init", "-q", "-b", "dev");
	writeFileSync(join(leak, "README.md"), "fixture\n");
	git("add", ".");
	git("commit", "-q", "--no-verify", "-m", "init");
	writeFileSync(join(leak, "file.txt"), `value ${TERM}\n`);
	git("add", "file.txt");
	const markers = join(temp, "markers");
	mkdirSync(markers);
	const server = await startInboxServer({
		modelFixture: join(ROOT, "test/fixtures/git-guard-model.ts"),
		inheritedEnv: { ...process.env, ...gitEnv, ZGW_SECURITY_BASELINE_FILE: baseline, ZGW_PORT: String(freePort()) },
		rpcRelay: mode === "fail",
	});
	const sockets: InboxSocket[] = [];
	const evidence: Record<string, unknown> = { mode };
	let allowing = true;
	try {
		const device = await server.pair();
		// Native permission prompts (read-only preset: work start, eval, outside folder) are allowed once.
		const allowLoop = (socket: InboxSocket) => {
			const handled = new Set<string>();
			void (async () => {
				let from = socket.events.length;
				while (allowing) {
					const event = await socket.wait((e) => {
						const d = decisionOf(e);
						return d !== undefined && d.permission && d.status === "pending" && !handled.has(d.id);
					}, from, 200_000).catch(() => null);
					if (event === null) return;
					const decision = decisionOf(event)!;
					handled.add(decision.id);
					from = socket.events.indexOf(event) + 1;
					if (allowing) await device.request(`/api/decisions/${decision.id}/answer`, { method: "POST", headers: { "content-type": "application/json" },
						body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }) })
						.catch(() => null);
				}
			})();
		};
		const socket = await device.connect();
		sockets.push(socket);
		allowLoop(socket);
		const said = (marker: string) => server.waitRpc(marker, (e) => e.type === "message_end" &&
			JSON.stringify(e.message ?? "").includes(marker), server.rpcEvents.length, 120_000).then((e) => JSON.stringify(e.message ?? ""));

		// 1. Main starts the work. The work's eval cell commits once the go file exists (the session hook refuses it), then
		// waits for the release file; the guard raises its card when that call ends.
		const go = join(markers, "work-go"), release = join(markers, "work-release");
		const started = said("ZGW_GIT_GUARD_WORK_STARTED");
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_GIT_GUARD_WORK ${leak} ${server.harness.workDir} ${go} ${release}` } }));
		await started;
		const denials = join(guardDirs(server.harness.home).state, "denials");
		mkdirSync(denials, { recursive: true });
		writeFileSync(go, "go\n");
		expect(await watchUntil(denials, () => readdirSync(denials).some((n) => n.endsWith(".json")) ? true : null, 120_000)).toBe(true);

		// 2. The card is raised while the gateway has no link to the work session.
		const sessionDir = server.harness.sessionDir;
		const raiseDetached = async () => {
			writeFileSync(release, "release\n");
			const waiting = await watchUntil(sessionDir, () => waitingHuman(sessionDir), 60_000);
			evidence.raisedWhileDetached = waiting;
			expect(waiting).not.toBeNull();
		};
		let live = socket;
		if (mode === "fail") {
			evidence.bridgeLoss = await server.failRpcLink(raiseDetached);
		} else {
			await server.restart(raiseDetached);
			live = await device.connect();
			sockets.push(live);
			allowLoop(live);
		}

		// 3. Reopening the work session shows the card, bound to the live session.
		const card = await live.wait((e) => { const d = decisionOf(e); return workGuardCard(d) && d.status === "pending"; }, 0, 60_000)
			.then((e) => decisionOf(e)!);
		expect(card.bindingState).toBe("live");
		expect((card.payload as { options: string[] }).options).toEqual(["Fix and try again", "Proceed this time", "Allow and proceed"]);
		evidence.card = { status: card.status, bindingState: card.bindingState };

		// 4. The answer reaches the waiting tool call: the card is delivered, the commit runs and the work completes.
		const settled = live.wait((e) => { const d = decisionOf(e); return d?.id === card.id && ["delivered", "needs_review", "closed"].includes(d.status); },
			live.events.length, 90_000).then((e) => decisionOf(e)!);
		const workDone = said("ZGW_GIT_GUARD_WORK_DONE");
		const answered = await device.request(`/api/decisions/${card.id}/answer`, { method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Proceed this time" } }) });
		expect(answered.status).toBe(200);
		expect((await settled).status).toBe("delivered");
		expect(await workDone).toContain("ZGW_GIT_GUARD_WORK_DONE committed accepted");
		expect(git("log", "--format=%s", "-n", "1").trim()).toBe("e2e");
		const cards = new Set(live.events.map(decisionOf).filter(workGuardCard).map((d) => d.id));
		expect([...cards]).toEqual([card.id]);
		evidence.outcome = { delivered: true, cards: cards.size };
		allowing = false;
		console.log(`GUARD_REOPEN_E2E ${JSON.stringify(evidence)}`);
	} catch (error) {
		const sessions = await server.harness.omo.command<{ sessions: { sessionId: string; sessionPath?: string }[] }>("list_sessions", { include_workers: true })
			.catch(() => ({ sessions: [] }));
		const workFile = workSessionFile(server.harness.sessionDir);
		const worker = sessions.sessions.find((s) => s.sessionPath === workFile);
		const state = worker
			? await server.harness.omo.command<{ pendingDialogs?: { id: string; method: string; title?: string }[] }>("get_state", { sessionId: worker.sessionId }).catch(() => null)
			: null;
		evidence.enginePendingDialogs = state?.pendingDialogs?.map((d) => ({ id: d.id, method: d.method, title: String(d.title ?? "").split("\n")[0] })) ?? null;
		evidence.lifecycleNow = waitingHuman(server.harness.sessionDir);
		evidence.gatewayCards = sockets.flatMap((s) => s.events.map(decisionOf).filter(workGuardCard).map((d) => ({ id: d.id, status: d.status, bindingState: d.bindingState })));
		evidence.workDecisions = sockets.flatMap((s) => s.events.map(decisionOf).filter((d): d is DecisionInfo => d !== undefined && d.scope.startsWith("work:"))
			.map((d) => ({ source: d.sourceRequestId, permission: d.permission, status: d.status, reason: d.reason, bindingState: d.bindingState })));
		evidence.dialogFrames = server.rpcEvents.filter((e) => e.type === "extension_ui_request").map((e) => ({ id: e.id, method: e.method, title: String(e.title ?? "").split("\n")[0] }));
		console.log(`GUARD_REOPEN_E2E_FAILURE ${JSON.stringify(evidence)}`);
		console.log(server.log().slice(-6000));
		throw error;
	} finally {
		allowing = false;
		try { await cleanupInbox(server, sockets); }
		finally { rmSync(temp, { recursive: true, force: true }); }
	}
	expect(existsSync(server.harness.home)).toBe(false);
}

test("a guard card raised after the bridge failed the gateway link opens when the work session is reopened", async () => {
	await run("fail");
}, 300_000);

test("a guard card raised while the gateway restarts opens once from the bridge replay and the engine state", async () => {
	await run("restart");
}, 300_000);
