import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { guardDirs, guardEnv } from "../../src/security/git-guard.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { freePort } from "./harness.ts";

// Work 4e1eada5 end to end: an isolated gateway, the real bridge (git guard extension and session hooks) and the native
// engine with a scripted model. Main tries to commit a file with a baseline value: the commit is refused, the inbox gets
// the git guard card, and the "proceed this time" answer reaches main and lets the same content through once. A clean
// commit passes. Improvement 398: the same value committed in the engine's memory store (OMO_MEMORY_HOME of the harness)
// passes without a card, through the bash tool (PreToolUse and hook) and straight from the engine process (hook only).
// Bug 399: main's approval is bound to main's session file (another session's git does not get it), and git with no
// session (the engine process itself) reaches main as an inbox card with no main tool call; its approval is engine git's.

const ROOT = join(import.meta.dir, "..", "..");
const TERM = "zz-guard-e2e-4e1e";

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
}

test("real gateway: a main commit with a baseline value is refused with an inbox card; proceed passes once; a clean commit runs", async () => {
	const temp = mkdtempSync(join(tmpdir(), "zgw-git-guard-e2e-"));
	const baseline = join(temp, "baseline.json");
	writeFileSync(baseline, JSON.stringify({ schemaVersion: 1, baselineId: "e2e", revision: 1, terms: [TERM], home: "/var/empty/fixture-owner",
		user: "fixture-owner", allow: [], exportedAt: new Date(0).toISOString(), gatewayVersion: "0.0.0" }), { mode: 0o600 });
	chmodSync(baseline, 0o600);
	const closedPort = freePort();
	const gitEnv = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
		GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
	const repo = (name: string, content: string, dir = join(temp, name)) => {
		mkdirSync(dir, { recursive: true });
		const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, env: { ...process.env, ...gitEnv } });
		git("init", "-q", "-b", "dev");
		writeFileSync(join(dir, "README.md"), "fixture\n");
		git("add", ".");
		git("commit", "-q", "--no-verify", "-m", "init");
		writeFileSync(join(dir, "file.txt"), content);
		git("add", "file.txt");
		return dir;
	};
	const leak = repo("leak", `value ${TERM}\n`);
	const clean = repo("clean", "clean\n");
	const server = await startInboxServer({
		modelFixture: join(ROOT, "test/fixtures/git-guard-model.ts"),
		inheritedEnv: { ...process.env, ...gitEnv, ZGW_SECURITY_BASELINE_FILE: baseline },
		gatewayPort: closedPort,
	});
	const sockets: InboxSocket[] = [];
	const evidence: Record<string, unknown> = {};
	try {
		const device = await server.pair();
		const socket = await device.connect();
		sockets.push(socket);
		const answer = (decision: DecisionInfo, value: string) => device.request(`/api/decisions/${decision.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: decision.allowedActions[0], response: { value } }),
		});
		// Native permission prompts (read-only preset: eval, bash, outside folder) are allowed once, for the whole test.
		const handled = new Set<string>();
		let allowing = true;
		const allowPermissions = (async () => {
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
		const guardCard = socket.wait((e) => {
			const d = decisionOf(e);
			return d !== undefined && !d.permission && d.status === "pending" && String((d.payload as { title?: unknown }).title ?? "").startsWith("Git security check:");
		}, socket.events.length, 90_000).then((e) => decisionOf(e)!);
		const doneLeak = server.waitRpc("leak turn done", (e) => e.type === "message_end" &&
			JSON.stringify(e.message ?? "").includes("ZGW_GIT_GUARD_DONE leak blocked"), server.rpcEvents.length, 90_000);
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_GIT_GUARD_E2E leak ${leak}` } }));
		const card = await guardCard;
		await doneLeak;
		// Bug 812, improvement 822: the owner answers after main's turn is over. The gateway keeps the card, and nothing waits on it.
		await socket.wait((e) => e.type === "activity.updated" && e.conv === "main" && (e.data as { state?: unknown }).state === "idle",
			socket.events.findIndex((e) => decisionOf(e)?.id === card.id), 60_000);
		const listed = await (await device.request("/api/decisions")).json() as { decisions: DecisionInfo[] };
		const shown = listed.decisions.find((d) => d.id === card.id);
		expect({ status: shown?.status, reason: shown?.reason, allowedActions: shown?.allowedActions, deadlineAt: shown?.deadlineAt })
			.toEqual({ status: "pending", reason: "main_released", allowedActions: ["resume"], deadlineAt: null });
		const payload = card.payload as { title: string; detail: string; options: string[] };
		expect(payload.title).toBe("Git security check: commit refused");
		// Work 5e22b96e: the card shows the found text in its line; the agent's tool results and replies never hold it.
		expect(payload.detail).toContain("**file.txt:1** · private-list");
		expect(payload.detail).toContain(`+ 1 | value ${TERM}\n${" ".repeat("+ 1 | value ".length)}${"^".repeat(TERM.length)}`);
		expect(JSON.stringify(card)).not.toMatch(/zgw-git-guard-(allow|card):/);
		expect(payload.options).toEqual(["Fix and try again", "Proceed this time", "Allow and proceed"]);
		expect(JSON.stringify(server.rpcEvents.filter((e) => e.type === "tool_execution_end" || e.type === "message_end"))).not.toContain(TERM);
		expect(execFileSync("git", ["-C", leak, "log", "--format=%s", "-n", "1"], { encoding: "utf8" }).trim()).toBe("init");
		evidence.refused = { title: payload.title, detail: payload.detail, options: payload.options, committed: false };

		const followUp = server.waitRpc("guard follow-up reached main", (e) => e.type === "message_end" &&
			JSON.stringify(e.message ?? "").includes("ZGW_GIT_GUARD_FOLLOWUP"), server.rpcEvents.length, 90_000);
		const delivered = socket.wait((e) => decisionOf(e)?.id === card.id && decisionOf(e)?.status === "delivered", socket.events.length, 60_000);
		expect((await answer(card, "Proceed this time")).status).toBe(200);
		await followUp;
		await delivered;
		const { hooks, state } = guardDirs(server.harness.home);
		const hookEnv: NodeJS.ProcessEnv = { ...process.env, ...gitEnv, ...guardEnv({}, hooks, state, ROOT), ZIGMINI_HOME: server.harness.home, ZGW_HOME: server.harness.home,
			ZGW_SECURITY_BASELINE_FILE: baseline, ZGW_PORT: String(closedPort) };
		delete hookEnv.PI_SESSION_FILE;
		// The engine's bash tool and eval kernels give their git the calling session's file as PI_SESSION_FILE.
		const mainFile = join(server.harness.sessionDir, "zgw-main.jsonl");
		const asSession = (file: string) => ({ ...hookEnv, PI_SESSION_FILE: file });
		expect(spawnSync("git", ["-C", leak, "commit", "-q", "-m", "approved"], { env: asSession(join(temp, "other-session.jsonl")) }).status).not.toBe(0);
		// Bug 406: main runs the same commit again through its bash tool, as the follow-up message tells it to.
		const doneAgain = server.waitRpc("approved commit turn done", (e) => e.type === "message_end" &&
			JSON.stringify(e.message ?? "").includes("ZGW_GIT_GUARD_DONE again "), server.rpcEvents.length, 90_000);
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_GIT_GUARD_E2E again ${leak}` } }));
		expect(JSON.stringify((await doneAgain).message ?? "")).toContain("ZGW_GIT_GUARD_DONE again ran");
		expect(execFileSync("git", ["-C", leak, "log", "--format=%s", "-n", "1"], { encoding: "utf8" }).trim()).toBe("e2e");
		writeFileSync(join(leak, "file.txt"), `again ${TERM}\n`);
		execFileSync("git", ["-C", leak, "add", "file.txt"], { env: { ...process.env, ...gitEnv } });
		expect(spawnSync("git", ["-C", leak, "commit", "-q", "-m", "second"], { env: asSession(mainFile) }).status).not.toBe(0);
		evidence.proceed = { cardDelivered: true, followUp: true, otherSessionRefused: true, approvedOnceForMain: true, nextContentRefused: true };

		const engine = repo("engine", `engine ${TERM}\n`);
		const engineCard = socket.wait((e) => {
			const d = decisionOf(e);
			return d !== undefined && d.id !== card.id && !d.permission && d.status === "pending" &&
				String((d.payload as { title?: unknown }).title ?? "").startsWith("Git security check:");
		}, socket.events.length, 60_000).then((e) => decisionOf(e)!);
		expect(spawnSync("git", ["-C", engine, "commit", "-q", "-m", "e2e"], { env: hookEnv }).status).not.toBe(0);
		const second = await engineCard;
		const secondPayload = second.payload as { title: string; detail: string; options: string[] };
		expect(secondPayload.title).toBe("Git security check: commit refused");
		expect(secondPayload.detail).toContain("Repository: engine");
		expect(secondPayload.detail).toContain(`+ 1 | engine ${TERM}`);
		const engineDelivered = socket.wait((e) => decisionOf(e)?.id === second.id && decisionOf(e)?.status === "delivered", socket.events.length, 60_000);
		expect((await answer(second, "Proceed this time")).status).toBe(200);
		await engineDelivered;
		// Main got both answers, and neither message held the found value.
		expect(JSON.stringify(server.rpcEvents.filter((e) => e.type === "message_end" || e.type === "message_start"))).not.toContain(TERM);
		expect(spawnSync("git", ["-C", engine, "commit", "-q", "-m", "e2e"], { env: asSession(mainFile) }).status).not.toBe(0);
		expect(spawnSync("git", ["-C", engine, "commit", "-q", "-m", "e2e"], { env: hookEnv }).status).toBe(0);
		evidence.engineGit = { mainCardWithoutToolCall: true, delivered: true, mainSessionRefused: true, approvedOnceForEngine: true };

		const doneClean = server.waitRpc("clean turn done", (e) => e.type === "message_end" &&
			JSON.stringify(e.message ?? "").includes("ZGW_GIT_GUARD_DONE clean ran"), server.rpcEvents.length, 90_000);
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_GIT_GUARD_E2E clean ${clean}` } }));
		await doneClean;
		expect(execFileSync("git", ["-C", clean, "log", "--format=%s", "-n", "1"], { encoding: "utf8" }).trim()).toBe("e2e");
		evidence.clean = { committed: true };

		// The harness gives the bridge OMO_MEMORY_HOME=<root>/omo-memory; the engine's memory store lives under it.
		const memoryRoot = join(dirname(server.harness.home), "omo-memory");
		const denials = () => existsSync(join(state, "denials")) ? readdirSync(join(state, "denials")).length : 0;
		const cardsBefore = socket.events.filter((e) => String((decisionOf(e)?.payload as { title?: unknown } | undefined)?.title ?? "").startsWith("Git security check:")).length;
		const denialsBefore = denials();
		for (const [id, direct] of [["memtool", false], ["memdirect", true]] as const) {
			const store = repo(id, `fact ${TERM}\n`, join(memoryRoot, "agents", `e2e-${id}`, "repo"));
			const done = server.waitRpc(`${id} turn done`, (e) => e.type === "message_end" &&
				JSON.stringify(e.message ?? "").includes(`ZGW_GIT_GUARD_DONE ${id} `), server.rpcEvents.length, 90_000);
			socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_GIT_GUARD_E2E ${id} ${store}${direct ? " direct" : ""}` } }));
			const said = JSON.stringify((await done).message ?? "");
			expect(said).toContain(`ZGW_GIT_GUARD_DONE ${id} ran`);
			expect(execFileSync("git", ["-C", store, "log", "--format=%s", "-n", "1"], { encoding: "utf8" }).trim()).toBe("e2e");
		}
		const cardsAfter = socket.events.filter((e) => String((decisionOf(e)?.payload as { title?: unknown } | undefined)?.title ?? "").startsWith("Git security check:")).length;
		expect(cardsAfter).toBe(cardsBefore);
		expect(denials()).toBe(denialsBefore);
		evidence.memoryStore = { bashTool: "ran", engineProcess: "ran", newCards: cardsAfter - cardsBefore, newDenials: denials() - denialsBefore };
		allowing = false;
		console.log(`GIT_GUARD_E2E ${JSON.stringify(evidence)}`);
		void allowPermissions;
	} catch (error) {
		const decisions = sockets[0]?.events.map(decisionOf).filter((d) => d !== undefined)
			.map((d) => ({ method: d.method, status: d.status, permission: d.permission, title: String((d.payload as { title?: unknown }).title ?? "").split("\n")[0] }));
		const ui = server.rpcEvents.filter((e) => e.type === "extension_ui_request").map((e) => ({ method: e.method, title: String(e.title ?? "").split("\n")[0] }));
		const said = server.rpcEvents.filter((e) => e.type === "message_end").map((e) => JSON.stringify(e.message ?? "").slice(0, 300));
		console.log(`GIT_GUARD_E2E_FAILURE ${JSON.stringify({ evidence, decisions, ui, said, socket: sockets[0]?.events.map((e) => e.type) })}`);
		console.log(server.log().slice(-6000));
		throw error;
	} finally {
		try { await cleanupInbox(server, sockets); }
		finally { rmSync(temp, { recursive: true, force: true }); }
	}
	expect(existsSync(server.harness.home)).toBe(false);
	console.log("GIT_GUARD_E2E cleanup=gateway,bridge,native,fake-model,temp-repos");
}, 240_000);
