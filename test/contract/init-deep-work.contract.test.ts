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
// advisor's follow-up read of the skill is refused (430), and the work's completed report is accepted. An answer during the
// turn of the explicit run joins that turn and is refused as well (784). In a work that never ran init-deep, Run now runs it.

const ROOT = join(import.meta.dir, "..", "..");
const GIT_ENV = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
	GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
}
const titleOf = (d: DecisionInfo) => String((d.payload as { title?: unknown }).title ?? "");

/** `first`: what the work's own turn does before the advisor's request. `answered`: when the user answers the card. */
async function runNow(first: "explicit" | "none", answered: "during" | "after"): Promise<void> {
	const temp = mkdtempSync(join(tmpdir(), "zgw-init-deep-e2e-"));
	const repo = join(temp, "repo"), go = join(temp, "go");
	mkdirSync(join(repo, "src"), { recursive: true });
	for (let index = 0; index < 8; index += 1) writeFileSync(join(repo, "src", `f${index}.js`), `export const v${index} = ${index};\n`);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, env: { ...process.env, ...GIT_ENV }, encoding: "utf8" });
	git("init", "-q", "-b", "main");
	git("add", ".");
	git("commit", "-q", "--no-verify", "-m", "init");
	// The scripted model holds the work's turn until this file exists.
	if (answered === "after") writeFileSync(go, "go\n");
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
	const evidence: Record<string, unknown> = { first, answered };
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
		const from = server.rpcEvents.length;
		const said = (marker: string) => server.waitRpc(marker, (e) => e.type === "message_end" &&
			JSON.stringify(e.message ?? "").includes(marker), from, 150_000).then((e) => JSON.stringify(e.message ?? ""));
		const readEnd = (id: string) => server.waitRpc(`${id} read`, (e) => e.type === "tool_execution_end" && e.toolCallId === id, from, 150_000);

		// 1. Main starts the work; the advisor's card opens in the work, and the work of an explicit run reads the skill.
		const card = socket.wait((e) => {
			const d = decisionOf(e);
			return d !== undefined && !d.permission && d.status === "pending" && titleOf(d) === "Init-deep" && d.scope.startsWith("work:");
		}, socket.events.length, 120_000).then((e) => decisionOf(e)!);
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_INIT_DEEP_WORK ${repo} ${skill} ${first} ${go}` } }));
		const proposed = await card;
		const workSession = (await server.waitRpc("work started", (e) => e.type === "message_start" && (e.message as { role?: unknown }).role === "user" &&
			JSON.stringify(e.message).includes("ZGW_INIT_DEEP_RUN "), from, 60_000)).sessionId;
		const ofWork = (type: string) => (e: { type?: unknown; sessionId?: unknown }) => e.type === type && e.sessionId === workSession;
		if (first === "explicit") await readEnd("idr1");
		if (answered === "after") {
			await said("ZGW_INIT_DEEP_FIRST_DONE");
			const settled = await server.waitWire("the first turn settled", ({ frame }) => ofWork("agent_settled")(frame), 0, 60_000);
			// The gateway now reads the session and doubts the receipt of an answer it sent meanwhile. Reading the card waits for that read.
			await server.waitWire("the gateway reads the ended turn", ({ frame }) => ofWork("get_state")(frame), server.rpcWire.indexOf(settled), 60_000);
			await detail(proposed.id);
		}

		// 2. The user answers Run now. The card is delivered by the engine's receipt.
		const beforeAnswer = socket.events.length;
		expect((await answer(proposed, "Run now")).status).toBe(200);
		const outcome = decisionOf(await socket.wait((e) => {
			const d = decisionOf(e);
			return d?.id === proposed.id && ["delivered", "needs_review", "closed"].includes(d.status);
		}, beforeAnswer, 60_000))!;
		evidence.card = { status: outcome.status, reason: outcome.reason };
		expect({ status: outcome.status, reason: outcome.reason }).toEqual({ status: "delivered", reason: "dialog_receipt" });

		// 3. The advisor's request runs in the turn that was running, or in one of its own.
		// The advisor writes this entry right after it sent the request.
		await server.waitRpc("Run now sent", (e) => ofWork("entry_appended")(e) &&
			(e.entry as { customType?: unknown }).customType === "omo-init-deep-advisor:proposed", from, 60_000);
		writeFileSync(go, "go\n");
		const requestRead = server.rpcEvents.indexOf(await readEnd("idr2"));
		const settledBefore = server.rpcEvents.slice(from, requestRead).some(ofWork("agent_settled"));
		expect(settledBefore).toBe(answered === "after");
		const firstSaid = await said("ZGW_INIT_DEEP_FIRST_DONE");
		evidence.child = firstSaid.match(/ZGW_INIT_DEEP_FIRST_DONE ([\w-]+)/)?.[1] ?? firstSaid.slice(0, 300);
		expect(evidence.child).toBe(first === "explicit" ? "child-done" : "no-run");

		// 4. Its read is refused after an explicit run, and only then; the completed report is accepted.
		const workSaid = await said("ZGW_INIT_DEEP_WORK_DONE");
		evidence.followUp = workSaid.match(/ZGW_INIT_DEEP_WORK_DONE \w+ \w+/)?.[0] ?? workSaid.slice(0, 300);
		expect(workSaid).toContain(`ZGW_INIT_DEEP_WORK_DONE ${first === "explicit" ? "blocked" : "ran"} accepted`);
		expect((await detail(proposed.id)).status).toBe("delivered");

		// 5. Exactly one Init-deep card was ever shown, none from the child session.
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
}

test("real gateway: a work's Init-deep card is delivered, a child shows none, and Run now after the explicit run is refused",
	() => runNow("explicit", "after"), 400_000);
test("real gateway: Run now answered during the turn of the explicit run joins that turn and is refused", () => runNow("explicit", "during"), 400_000);
test("real gateway: Run now runs init-deep in a work that never ran it, answered during its turn", () => runNow("none", "during"), 400_000);
test("real gateway: Run now runs init-deep in a work that never ran it, answered after its turn", () => runNow("none", "after"), 400_000);
