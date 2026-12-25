import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { cleanupInbox, startInboxServer, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { freePort } from "./harness.ts";

// Bug 430 end to end: one init-deep run claim per repository. An isolated gateway, the real bridge and native engine and a
// scripted model (test/fixtures/init-deep-model.ts). Work A starts init-deep in a repository (by its instruction, or by the
// advisor's Run now); the scripted model holds its next reply until the test creates the go file. Meanwhile work B in the same repository
// reads the init-deep skill. Expected: B does not start a second run; it waits, and when A wrote AGENTS.md and the
// snapshot of the same HEAD, B's read returns the handover ("init-deep already finished") instead of the skill.

const ROOT = join(import.meta.dir, "..", "..");
const GIT_ENV = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
	GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };

const decisionOf = (event: Envelope): DecisionInfo | undefined =>
	event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
const titleOf = (d: DecisionInfo) => String((d.payload as { title?: unknown }).title ?? "");

async function scenario(advisor: boolean, run: (s: {
	server: InboxServer; socket: InboxSocket; repo: string; skill: string; go: string; head: string;
	main: (text: string) => void; said: (marker: string) => Promise<string>;
	answer: (decision: DecisionInfo, value: string) => Promise<Response>;
}) => Promise<void>): Promise<void> {
	const temp = mkdtempSync(join(tmpdir(), "zgw-init-deep-claim-e2e-"));
	const repo = join(temp, "repo");
	mkdirSync(join(repo, "src"), { recursive: true });
	for (let index = 0; index < 8; index += 1) writeFileSync(join(repo, "src", `f${index}.js`), `export const v${index} = ${index};\n`);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, env: { ...process.env, ...GIT_ENV }, encoding: "utf8" }).trim();
	git("init", "-q", "-b", "main");
	git("add", ".");
	git("commit", "-q", "--no-verify", "-m", "init");
	const head = git("rev-parse", "HEAD");
	const skill = join(dirname(dirname(omoUnderTest())), "omo-ai", "plugin", "skills", "init-deep", "SKILL.md");
	const server = await startInboxServer({
		modelFixture: join(ROOT, "test/fixtures/init-deep-model.ts"),
		omoConfig: { agents: { explore: { model: "fake/fake-1" } } },
		inheritedEnv: { ...process.env, ...GIT_ENV },
		gatewayPort: freePort(),
		// The advisor proposes only after onboarding finished before the engine started; without it there is no card.
		prepare: (harness) => {
			if (!advisor) return;
			const state = join(harness.agentDir, "omo-senpi", "omo-native");
			mkdirSync(state, { recursive: true });
			const done = join(state, "onboarding-completed");
			writeFileSync(done, "{}\n");
			utimesSync(done, new Date(2026, 0, 1), new Date(2026, 0, 1));
		},
	});
	const sockets: InboxSocket[] = [];
	let allowing = true;
	try {
		const device = await server.pair();
		const socket = await device.connect();
		sockets.push(socket);
		const answer = (decision: DecisionInfo, value: string) => device.request(`/api/decisions/${decision.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value } }),
		});
		const handled = new Set<string>();
		void (async () => {
			let from = socket.events.length;
			while (allowing) {
				const event = await socket.wait((e) => {
					const d = decisionOf(e);
					return d !== undefined && d.permission && d.status === "pending" && !handled.has(d.id);
				}, from, 300_000).catch(() => null);
				if (event === null) return;
				const decision = decisionOf(event)!;
				handled.add(decision.id);
				from = socket.events.indexOf(event) + 1;
				if (allowing) await answer(decision, "Allow once");
			}
		})();
		const said = (marker: string) => server.waitRpc(marker, (e) => e.type === "message_end" &&
			JSON.stringify(e.message ?? "").includes(marker), server.rpcEvents.length, 200_000).then((e) => JSON.stringify(e.message ?? ""));
		const main = (text: string) => socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
		await run({ server, socket, repo, skill, go: join(temp, "go"), head, main, said, answer });
	} catch (error) {
		const decisions = sockets[0]?.events.map(decisionOf).filter((d) => d !== undefined)
			.map((d) => ({ scope: d.scope.slice(0, 13), status: d.status, reason: d.reason, permission: d.permission, title: titleOf(d).split("\n")[0] }));
		const spoken = server.rpcEvents.filter((e) => e.type === "message_end").map((e) => JSON.stringify(e.message ?? "").slice(0, 300));
		console.log(`INIT_DEEP_RUN_CLAIM_E2E_FAILURE ${JSON.stringify({ decisions, said: spoken })}`);
		console.log(server.log().slice(-6000));
		throw error;
	} finally {
		allowing = false;
		try { await cleanupInbox(server, sockets); }
		finally { rmSync(temp, { recursive: true, force: true }); }
	}
	console.log("INIT_DEEP_RUN_CLAIM_E2E cleanup=gateway,bridge,native,fake-model,temp-repo");
}

async function lateWork(s: Parameters<Parameters<typeof scenario>[1]>[0], holder: "hold" | "idle"): Promise<string> {
	await s.server.waitRpc(`${holder} read`, (e) => e.type === "tool_execution_end" && e.toolCallId === `${holder}_r`, 0, 200_000);
	const lateCall = s.server.waitRpc("late read call", (e) => e.type === "message_end" && JSON.stringify(e.message ?? "").includes("late_r"),
		s.server.rpcEvents.length, 200_000);
	const holderDone = s.said(`ZGW_INIT_DEEP_${holder.toUpperCase()}_DONE`);
	const lateDone = s.said("ZGW_INIT_DEEP_LATE_DONE");
	s.main(`ZGW_INIT_DEEP_START LATE ${s.repo} ${s.skill}`);
	await lateCall;
	writeFileSync(s.go, "go\n");
	await holderDone;
	const verdict = (await lateDone).match(/ZGW_INIT_DEEP_LATE_DONE (\w+)/)?.[1] ?? "missing";
	console.log(`INIT_DEEP_RUN_CLAIM_E2E ${JSON.stringify({ holder, late: verdict })}`);
	return verdict;
}

test("real gateway: an explicit init-deep run that starts while another explicit run holds the repository waits and takes its result", async () => {
	await scenario(false, async (s) => {
		s.main(`ZGW_INIT_DEEP_START HOLD ${s.repo} ${s.skill} ${s.go} ${s.head}`);
		expect(await lateWork(s, "hold")).toBe("handover");
	});
}, 500_000);

test("real gateway: an explicit init-deep run that starts while the advisor's Run now run holds the repository waits and takes its result", async () => {
	await scenario(true, async (s) => {
		const card = s.socket.wait((e) => {
			const d = decisionOf(e);
			return d !== undefined && !d.permission && d.status === "pending" && titleOf(d) === "Init-deep" && d.scope.startsWith("work:");
		}, s.socket.events.length, 200_000).then((e) => decisionOf(e)!);
		const before = s.server.rpcEvents.length;
		const ready = s.server.waitRpc("idle ready", (e) => e.type === "message_end" && JSON.stringify(e.message ?? "").includes("ZGW_INIT_DEEP_IDLE_READY"), before, 150_000);
		s.main(`ZGW_INIT_DEEP_START IDLE ${s.repo} ${s.skill} ${s.go} ${s.head}`);
		const proposed = await card;
		const workSession = (await ready).sessionId;
		// The advisor's own run needs a turn of its own: an answer before the first turn ends would join that turn (bug 784).
		await s.server.waitRpc("the first turn settled", (e) => e.type === "agent_settled" && e.sessionId === workSession, before, 60_000);
		expect((await s.answer(proposed, "Run now")).status).toBe(200);
		expect(await lateWork(s, "idle")).toBe("handover");
	});
}, 500_000);
