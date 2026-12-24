import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { freePort } from "./harness.ts";

// Bugs 426, 429 and 430 end to end: an isolated gateway, the real bridge and the native engine (with its stock init-deep
// advisor) and a scripted model. Main starts a work in a repository without AGENTS.md, as the instruction "run init-deep".
// The advisor shows its Init-deep card in the work; the work reads the init-deep skill (the explicit run) and runs one
// isolated child task in a copy of the repository. After that read the user answers "Run now". Expected: the card is
// delivered by the engine's receipt (426, not needs_review), the child shows no "scan-c1: Init-deep" card (429), the
// advisor's follow-up read of the skill is refused (430), and the work's completed report is accepted.

const ROOT = join(import.meta.dir, "..", "..");
const GIT_ENV = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
	GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
}
const titleOf = (d: DecisionInfo) => String((d.payload as { title?: unknown }).title ?? "");

test("real gateway: a work's Init-deep card is delivered, a child shows none, and Run now after the explicit run is refused", async () => {
	const temp = mkdtempSync(join(tmpdir(), "zgw-init-deep-e2e-"));
	const repo = join(temp, "repo");
	mkdirSync(join(repo, "src"), { recursive: true });
	for (let index = 0; index < 8; index += 1) writeFileSync(join(repo, "src", `f${index}.js`), `export const v${index} = ${index};\n`);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, env: { ...process.env, ...GIT_ENV }, encoding: "utf8" });
	git("init", "-q", "-b", "main");
	git("add", ".");
	git("commit", "-q", "--no-verify", "-m", "init");
	const skill = join(dirname(dirname(omoUnderTest())), "omo-ai", "plugin", "skills", "init-deep", "SKILL.md");
	const server = await startInboxServer({
		modelFixture: join(ROOT, "test/fixtures/init-deep-model.ts"),
		omoConfig: { agents: { explore: { model: "fake/fake-1" } } },
		inheritedEnv: { ...process.env, ...GIT_ENV },
		gatewayPort: freePort(),
		// The advisor proposes only after onboarding finished before the engine started.
		prepare: (harness) => {
			const state = join(harness.agentDir, "omo-senpi", "omo-native");
			mkdirSync(state, { recursive: true });
			const done = join(state, "onboarding-completed");
			writeFileSync(done, "{}\n");
			utimesSync(done, new Date(2026, 0, 1), new Date(2026, 0, 1));
		},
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
			JSON.stringify(e.message ?? "").includes(marker), server.rpcEvents.length, 150_000).then((e) => JSON.stringify(e.message ?? ""));

		// 1. Main starts the work; the advisor's card opens in the work and the work reads the skill.
		const card = socket.wait((e) => {
			const d = decisionOf(e);
			return d !== undefined && !d.permission && d.status === "pending" && titleOf(d) === "Init-deep" && d.scope.startsWith("work:");
		}, socket.events.length, 120_000).then((e) => decisionOf(e)!);
		const explicitRead = server.waitRpc("explicit read", (e) => e.type === "tool_execution_end" && e.toolCallId === "idr1", server.rpcEvents.length, 120_000);
		const explicitDone = said("ZGW_INIT_DEEP_EXPLICIT_DONE");
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_INIT_DEEP_WORK ${repo} ${skill}` } }));
		const proposed = await card;
		const workSession = (await explicitRead).sessionId, afterRead = server.rpcEvents.length;
		const explicitSaid = await explicitDone;
		// A Run now that arrives before this turn ends joins it as a follow-up, and the advisor refuses only a turn of its own (bug 784).
		await server.waitRpc("the explicit turn settled", (e) => e.type === "agent_settled" && e.sessionId === workSession, afterRead, 60_000);
		evidence.child = explicitSaid.includes("child-done") ? "done" : explicitSaid.slice(0, 300);
		expect(explicitSaid).toContain("child-done");

		// 2. The user answers Run now. The card is delivered by the engine's receipt.
		const settled = socket.wait((e) => {
			const d = decisionOf(e);
			return d?.id === proposed.id && ["delivered", "needs_review", "closed"].includes(d.status);
		}, socket.events.length, 60_000).then((e) => decisionOf(e)!);
		const workDone = said("ZGW_INIT_DEEP_WORK_DONE");
		expect((await answer(proposed, "Run now")).status).toBe(200);
		const outcome = await settled;
		evidence.card = { status: outcome.status, reason: outcome.reason };
		expect({ status: outcome.status, reason: outcome.reason }).toEqual({ status: "delivered", reason: "dialog_receipt" });

		// 3. The advisor's follow-up read is refused; the completed report is accepted.
		const workSaid = await workDone;
		evidence.followUp = workSaid.match(/ZGW_INIT_DEEP_WORK_DONE \w+ \w+/)?.[0] ?? workSaid.slice(0, 300);
		expect(workSaid).toContain("ZGW_INIT_DEEP_WORK_DONE blocked accepted");
		expect((await detail(proposed.id)).status).toBe("delivered");

		// 4. Exactly one Init-deep card was ever shown, none from the child session.
		const cards = new Map(socket.events.map(decisionOf).filter((d): d is DecisionInfo => d !== undefined && titleOf(d).endsWith("Init-deep"))
			.map((d) => [d.id, titleOf(d)]));
		evidence.cards = [...cards.values()];
		expect([...cards.values()]).toEqual(["Init-deep"]);
		allowing = false;
		console.log(`INIT_DEEP_WORK_E2E ${JSON.stringify(evidence)}`);
	} catch (error) {
		const decisions = sockets[0]?.events.map(decisionOf).filter((d) => d !== undefined)
			.map((d) => ({ scope: d.scope.slice(0, 13), method: d.method, status: d.status, reason: d.reason, permission: d.permission, title: titleOf(d).split("\n")[0] }));
		const spoken = server.rpcEvents.filter((e) => e.type === "message_end").map((e) => JSON.stringify(e.message ?? "").slice(0, 300));
		console.log(`INIT_DEEP_WORK_E2E_FAILURE ${JSON.stringify({ evidence, decisions, said: spoken })}`);
		console.log(server.log().slice(-6000));
		throw error;
	} finally {
		allowing = false;
		try { await cleanupInbox(server, sockets); }
		finally { rmSync(temp, { recursive: true, force: true }); }
	}
	console.log("INIT_DEEP_WORK_E2E cleanup=gateway,bridge,native,fake-model,temp-repo");
}, 400_000);
