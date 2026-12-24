import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { guardDirs } from "../../src/security/git-guard.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { freePort } from "./harness.ts";

// Bugs 401 and 399 end to end for a work session: an isolated gateway, the real bridge (git guard extension and session
// hooks) and the native engine with a scripted model. Main starts a work whose commit of a baseline value is refused. A main
// eval call that started before the work's denial and ends before the work's own tool result gets no guard denial (bug 399:
// before the fix it took the work's denial). The work's call then shows the card with the work's id. "Proceed this time"
// reaches the waiting work tool call: the card becomes delivered (bug 401, not needs_review/receipt_unknown), the same
// commit runs, and the work's completed report is accepted (no required_decisions_pending).

/** Resolves when a denial record appears in `dir`; rejects after a bounded wait. */
function denialAppears(dir: string, ms: number): Promise<void> {
	return new Promise((done, fail) => {
		const finish = () => { watcher.close(); clearTimeout(timer); };
		const check = () => { if (readdirSync(dir).some((name) => name.endsWith(".json"))) { finish(); done(); } };
		const watcher = watch(dir, check);
		const timer = setTimeout(() => { finish(); fail(new Error("no denial record within the wait")); }, ms);
		check();
	});
}

const ROOT = join(import.meta.dir, "..", "..");
const TERM = "zz-guard-e2e-work-401";

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
}
const guardTitle = (d: DecisionInfo) => String((d.payload as { title?: unknown }).title ?? "").startsWith("Git security check:");

test("real gateway: a work commit card is delivered after proceed, main gets no work denial, and the work completes", async () => {
	const temp = mkdtempSync(join(tmpdir(), "zgw-git-guard-work-e2e-"));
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
	const lastSubject = () => git("log", "--format=%s", "-n", "1").trim();
	const markers = join(temp, "markers");
	mkdirSync(markers);
	const server = await startInboxServer({
		modelFixture: join(ROOT, "test/fixtures/git-guard-model.ts"),
		// The bridge has to win over this limit of the engine: step 4 answers the card after it.
		inheritedEnv: { ...process.env, ...gitEnv, SENPI_TOOL_RESULT_HANDLER_TIMEOUT_MS: "1000", ZGW_SECURITY_BASELINE_FILE: baseline, ZGW_PORT: String(freePort()) },
	});
	const sockets: InboxSocket[] = [];
	const evidence: Record<string, unknown> = {};
	let allowing = true;
	try {
		const device = await server.pair();
		const socket = await device.connect();
		sockets.push(socket);
		const answer = (decision: DecisionInfo, value: string) => device.request(`/api/decisions/${decision.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value } }),
		});
		const detail = async (id: string) => (await (await device.request(`/api/decisions/${id}`)).json()) as DecisionInfo;
		// Native permission prompts (read-only preset: work start, eval, bash, outside folder) are allowed once, in main and the work.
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
				if (allowing) await answer(decision, "Allow once");
			}
		})();
		const said = (marker: string) => server.waitRpc(marker, (e) => e.type === "message_end" &&
			JSON.stringify(e.message ?? "").includes(marker), server.rpcEvents.length, 120_000).then((e) => JSON.stringify(e.message ?? ""));

		// 1. Main starts the work. The work's first eval cell waits for the go file before its commit.
		const go = join(markers, "work-go"), release = join(markers, "work-release"), mainEnd = join(markers, "main-end");
		const started = said("ZGW_GIT_GUARD_WORK_STARTED");
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_GIT_GUARD_WORK ${leak} ${server.harness.workDir} ${go} ${release}` } }));
		await started;

		// 2. Bug 399: a main eval call starts, the work's commit is refused while it runs, and the main call ends before the
		// work's own tool result. Before the fix main took the work's denial (its result carried GIT_GUARD_BLOCKED).
		const denials = join(guardDirs(server.harness.home).state, "denials");
		mkdirSync(denials, { recursive: true });
		const mainEvalStarted = server.waitRpc("main eval started", (e) => e.type === "tool_execution_start" && e.toolCallId === "gg_wait",
			server.rpcEvents.length, 120_000);
		const waited = said("ZGW_GIT_GUARD_WAITED");
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_GIT_GUARD_WAIT ${mainEnd} ${markers}` } }));
		await mainEvalStarted;
		const denied = denialAppears(denials, 120_000);
		writeFileSync(go, "go\n");
		await denied;
		writeFileSync(mainEnd, "end\n");
		const mainSaid = await waited;
		expect(mainSaid).toContain("ZGW_GIT_GUARD_WAITED seen clean");
		expect(lastSubject()).toBe("init");
		evidence.mainBetweenWorkDenialAndResult = { mainCallSpannedWorkDenial: true, guardDenial: false };

		// 3. The work's own tool result shows the card with the work's id.
		const workCard = socket.wait((e) => {
			const d = decisionOf(e);
			return d !== undefined && !d.permission && d.status === "pending" && guardTitle(d) && d.scope.startsWith("work:");
		}, socket.events.length, 120_000).then((e) => decisionOf(e)!);
		writeFileSync(release, "release\n");
		const card = await workCard;
		const workId = card.scope.slice("work:".length);
		const payload = card.payload as { title: string; detail: string; options: string[] };
		expect(payload.title).toBe("Git security check: commit refused");
		// Work 5e22b96e: the card shows the found text in its line; the agent's tool results and replies never hold it.
		expect(payload.detail).toContain(`+ 1 | value ${TERM}`);
		expect(payload.options).toEqual(["Fix and try again", "Proceed this time", "Allow and proceed"]);
		expect(JSON.stringify(card)).not.toContain("zgw-git-guard-allow:");
		expect(JSON.stringify(server.rpcEvents.filter((e) => e.type === "tool_execution_end" || e.type === "message_end"))).not.toContain(TERM);
		expect(lastSubject()).toBe("init");
		evidence.refused = { scope: card.scope, title: payload.title, committed: false };

		// 4. A person takes time: the answer comes after the engine's limit for the waiting tool call (omo#14354).
		// A work that did not wait says so before the answer, so it is listened to from here.
		const workDone = said("ZGW_GIT_GUARD_WORK_DONE");
		await Bun.sleep(3000);
		expect(lastSubject()).toBe("init");
		// Bug 401: "Proceed this time" reaches the work's waiting tool call and the card is delivered, not left to review.
		const settled = socket.wait((e) => {
			const d = decisionOf(e);
			return d?.id === card.id && ["delivered", "needs_review", "closed"].includes(d.status);
		}, socket.events.length, 90_000).then((e) => decisionOf(e)!);
		expect((await answer(card, "Proceed this time")).status).toBe(200);
		const outcome = await settled;
		expect({ status: outcome.status, reason: outcome.reason }).toMatchObject({ status: "delivered" });
		const workSaid = await workDone;
		expect(workSaid).toContain("ZGW_GIT_GUARD_WORK_DONE committed accepted");
		expect(lastSubject()).toBe("e2e");
		evidence.proceed = { cardStatus: outcome.status, commit: "e2e" };

		// 5. The work's completed report was accepted and the work is completed.
		const get = await fetch(`${server.webUrl}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "get", sourceSessionPath: server.mainPath, requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]),
				payload: { work_id: workId } }),
			signal: AbortSignal.timeout(30_000),
		});
		expect(get.status).toBe(200);
		const state = await get.json() as { work: { status: string }; updates: { kind: string }[] };
		expect(state.work.status).toBe("completed");
		expect(state.updates.map((u) => u.kind)).toContain("completed");
		expect((await detail(card.id)).status).toBe("delivered");
		evidence.work = { status: state.work.status, reports: state.updates.map((u) => u.kind) };
		allowing = false;
		console.log(`GIT_GUARD_WORK_E2E ${JSON.stringify(evidence)}`);
	} catch (error) {
		const decisions = sockets[0]?.events.map(decisionOf).filter((d) => d !== undefined)
			.map((d) => ({ scope: d.scope, method: d.method, status: d.status, reason: d.reason, permission: d.permission,
				title: String((d.payload as { title?: unknown }).title ?? "").split("\n")[0] }));
		const ui = server.rpcEvents.filter((e) => e.type === "extension_ui_request").map((e) => ({ method: e.method, title: String(e.title ?? "").split("\n")[0] }));
		const spoken = server.rpcEvents.filter((e) => e.type === "message_end").map((e) => JSON.stringify(e.message ?? "").slice(0, 300));
		console.log(`GIT_GUARD_WORK_E2E_FAILURE ${JSON.stringify({ evidence, decisions, ui, said: spoken })}`);
		console.log(server.log().slice(-6000));
		throw error;
	} finally {
		allowing = false;
		try { await cleanupInbox(server, sockets); }
		finally { rmSync(temp, { recursive: true, force: true }); }
	}
	expect(existsSync(server.harness.home)).toBe(false);
	console.log("GIT_GUARD_WORK_E2E cleanup=gateway,bridge,native,fake-model,temp-repo");
}, 300_000);
