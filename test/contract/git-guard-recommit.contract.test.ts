import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { freePort } from "./harness.ts";

// Bug 419 end to end, in the order production met it: an isolated gateway, the real bridge (git guard extension and
// session hooks) and the native engine with a scripted model. A work's commit of a baseline value is refused and its card
// waits on the work's tool call. Nobody answers; the card's deadline passes and the tool call gets "not approved". The
// work fixes the file and commits again, and the guard passes. That card asked about a commit the work has since fixed and
// committed, so it closes (git_guard_cleared) without anyone deleting it, before the work reports, and the work completes.
// Before the fix the card stayed pending/expired with no way to close it until the work's completion closed it.

const ROOT = join(import.meta.dir, "..", "..");
const TERM = "zz-guard-e2e-recommit-419";
/** The deadline of every dialog in this gateway: the guard card must pass it unanswered; permission prompts are answered at once. */
const DEADLINE_MS = 15_000;
/** How long the card may take to close after the second commit's tool call ended (the guard's signal arrives before that end). */
const CLOSE_WAIT_MS = 30_000;

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
}
const guardTitle = (d: DecisionInfo) => String((d.payload as { title?: unknown }).title ?? "").startsWith("Git security check:");

test("real gateway: a work's expired guard card closes when the work fixes the file and the commit passes, and the work completes", async () => {
	const temp = mkdtempSync(join(tmpdir(), "zgw-git-guard-recommit-e2e-"));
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
	const reportGo = join(temp, "report-go");
	const server = await startInboxServer({
		modelFixture: join(ROOT, "test/fixtures/git-guard-model.ts"),
		approvalTimeoutMs: DEADLINE_MS,
		inheritedEnv: { ...process.env, ...gitEnv, ZGW_SECURITY_BASELINE_FILE: baseline, ZGW_PORT: String(freePort()) },
	});
	const sockets: InboxSocket[] = [];
	const evidence: Record<string, unknown> = {};
	let allowing = true;
	try {
		const device = await server.pair();
		const socket = await device.connect();
		sockets.push(socket);
		const detail = async (id: string) => (await (await device.request(`/api/decisions/${id}`)).json()) as DecisionInfo;
		// Native permission prompts (read-only preset: work start, eval, outside folder) are allowed once, in main and the work.
		const handled = new Set<string>();
		void (async () => {
			let from = socket.events.length;
			while (allowing) {
				const event = await socket.wait((e) => {
					const d = decisionOf(e);
					return d !== undefined && d.permission && d.status === "pending" && d.bindingState === "live" && !handled.has(d.id);
				}, from, 200_000).catch(() => null);
				if (event === null) return;
				const decision = decisionOf(event)!;
				handled.add(decision.id);
				from = socket.events.indexOf(event) + 1;
				if (allowing) {
					await device.request(`/api/decisions/${decision.id}/answer`, {
						method: "POST", headers: { "content-type": "application/json" },
						body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }),
					});
				}
			}
		})();
		const said = (marker: string) => server.waitRpc(marker, (e) => e.type === "message_end" &&
			JSON.stringify(e.message ?? "").includes(marker), server.rpcEvents.length, 180_000).then((e) => JSON.stringify(e.message ?? ""));

		// 1. Main starts the work; its first commit is refused by the session hook and the card waits on the work's tool call.
		const workCard = socket.wait((e) => {
			const d = decisionOf(e);
			return d !== undefined && !d.permission && d.status === "pending" && guardTitle(d) && d.scope.startsWith("work:");
		}, socket.events.length, 180_000).then((e) => decisionOf(e)!);
		const workDone = said("ZGW_GIT_GUARD_RECOMMIT_DONE");
		// A failed step skips its await; cleanup then rejects it, and that must not hide the step's own failure.
		workDone.catch(() => undefined);
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_GIT_GUARD_RECOMMIT_START ${leak} ${server.harness.workDir} ${reportGo}` } }));
		const card = await workCard;
		const workId = card.scope.slice("work:".length);
		expect((card.payload as { title: string }).title).toBe("Git security check: commit refused");
		expect(card.required).toBe(true);
		expect(lastSubject()).toBe("init");
		evidence.refused = { scope: card.scope, required: card.required, committed: false };

		// 2. Nobody answers. The deadline passes: the work's tool call gets "not approved" and the card is expired, still open.
		const expired = await socket.wait((e) => {
			const d = decisionOf(e);
			return d?.id === card.id && d.bindingState === "expired";
		}, socket.events.length, 120_000).then((e) => decisionOf(e)!);
		expect(expired.status).toBe("pending");
		evidence.expired = { status: expired.status, bindingState: expired.bindingState, reason: expired.reason };

		// 3. The work fixes the file and commits again; the guard passes and the card closes before the work reports.
		const closing = socket.wait((e) => decisionOf(e)?.id === card.id && decisionOf(e)!.status !== "pending", socket.events.length, 180_000)
			.then((e) => decisionOf(e)!, () => null);
		await server.waitRpc("second commit ended", (e) => e.type === "tool_execution_end" && String(e.toolCallId ?? "").startsWith("gc2_"),
			server.rpcEvents.length, 180_000);
		expect(lastSubject()).toBe("e2e-fixed");
		const settled = await Promise.race([closing, new Promise<null>((done) => setTimeout(() => done(null), CLOSE_WAIT_MS))]) ?? await detail(card.id);
		evidence.afterFix = { status: settled.status, reason: settled.reason, reported: false };
		expect({ status: settled.status, reason: settled.reason }).toEqual({ status: "closed", reason: "git_guard_cleared" });
		writeFileSync(reportGo, "go\n");
		const workSaid = await workDone;
		expect(workSaid).toContain("ZGW_GIT_GUARD_RECOMMIT_DONE committed accepted");

		// 4. The work's completed report was accepted.
		const get = await fetch(`${server.webUrl}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "get", sourceSessionPath: server.mainPath, requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]),
				payload: { work_id: workId } }),
			signal: AbortSignal.timeout(30_000),
		});
		expect(get.status).toBe(200);
		const state = await get.json() as { work: { status: string }; updates: { kind: string }[] };
		expect(state.work.status).toBe("completed");
		evidence.work = { status: state.work.status, reports: state.updates.map((u) => u.kind) };
		allowing = false;
		console.log(`GIT_GUARD_RECOMMIT_E2E ${JSON.stringify(evidence)}`);
	} catch (error) {
		const decisions = sockets[0]?.events.map(decisionOf).filter((d) => d !== undefined)
			.map((d) => ({ scope: d.scope, method: d.method, status: d.status, bindingState: d.bindingState, reason: d.reason, permission: d.permission,
				title: String((d.payload as { title?: unknown }).title ?? "").split("\n")[0] }));
		const spoken = server.rpcEvents.filter((e) => e.type === "message_end").map((e) => JSON.stringify(e.message ?? "").slice(0, 300));
		console.log(`GIT_GUARD_RECOMMIT_E2E_FAILURE ${JSON.stringify({ evidence, decisions, said: spoken })}`);
		console.log(server.log().slice(-6000));
		throw error;
	} finally {
		allowing = false;
		writeFileSync(reportGo, "go\n");
		try { await cleanupInbox(server, sockets); }
		finally { rmSync(temp, { recursive: true, force: true }); }
	}
	expect(existsSync(server.harness.home)).toBe(false);
	console.log("GIT_GUARD_RECOMMIT_E2E cleanup=gateway,bridge,native,fake-model,temp-repo");
}, 360_000);
