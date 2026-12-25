import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GIT_GUARD_REPLACED } from "../../src/decisions.ts";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { freePort } from "./harness.ts";

// Improvement 822 (before it bugs 812 and 406) end to end: an isolated gateway, the real bridge (git guard extension and
// session hooks) and the native engine with a scripted model. Main's refused commit leaves a card that has no time limit.
// First test: main's session is replaced, then the gateway restarts; the same card takes its answer, main's new session runs
// the same commit once through its bash tool, and changed content asks again in a new card that takes the place of the old one.
// Second test: every dialog's time limit (short here) passes, and the card still takes its answer.

const ROOT = join(import.meta.dir, "..", "..");
const TERM = "zz-guard-e2e-812";
const PROCEED = "Proceed this time";

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
}
const guardCard = (d: DecisionInfo | undefined): d is DecisionInfo => d !== undefined && !d.permission && d.scope === "conv:main" &&
	String((d.payload as { title?: unknown }).title ?? "").startsWith("Git security check:");
const shown = ({ status, reason, allowedActions, deadlineAt }: DecisionInfo) => ({ status, reason, allowedActions, deadlineAt });
const HELD: ReturnType<typeof shown> = { status: "pending", reason: "main_released", allowedActions: ["resume"], deadlineAt: null };

async function withGateway(approvalTimeoutMs: number | undefined, body: (t: Awaited<ReturnType<typeof rig>>) => Promise<void>): Promise<void> {
	const temp = mkdtempSync(join(tmpdir(), "zgw-guard-idle-main-"));
	const sockets: InboxSocket[] = [];
	let t: Awaited<ReturnType<typeof rig>> | undefined;
	try {
		t = await rig(temp, sockets, approvalTimeoutMs);
		await body(t);
	} catch (error) {
		const seen = sockets.flatMap((socket) => socket.events).map(decisionOf).filter((d) => d !== undefined)
			.map((d) => [d.id.slice(0, 8), String((d.payload as { title?: unknown }).title ?? d.method).split("\n")[0], d.status, d.reason, d.bindingState].join(" | "));
		const refusals = sockets.flatMap((socket) => socket.events).filter((e) => e.type === "error").map((e) => e.data);
		console.log(`GUARD_IDLE_MAIN_FAILURE ${JSON.stringify({ seen, refusals }, null, 1)}`);
		console.log(t?.server.log().split("\n").filter((line) => !line.startsWith("zgw.")).join("\n").slice(-6000));
		throw error;
	} finally {
		if (t) t.stopAllowing();
		try { if (t) await cleanupInbox(t.server, sockets); }
		finally { rmSync(temp, { recursive: true, force: true }); }
	}
}

async function rig(temp: string, sockets: InboxSocket[], approvalTimeoutMs: number | undefined) {
	const baseline = join(temp, "baseline.json");
	writeFileSync(baseline, JSON.stringify({ schemaVersion: 1, baselineId: "e2e", revision: 1, terms: [TERM], home: "/var/empty/fixture-owner",
		user: "fixture-owner", allow: [], exportedAt: new Date(0).toISOString(), gatewayVersion: "0.0.0" }), { mode: 0o600 });
	chmodSync(baseline, 0o600);
	const gitEnv = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
		GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
	const repo = (name: string, content: string) => {
		const dir = join(temp, name);
		mkdirSync(dir);
		const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, env: { ...process.env, ...gitEnv }, encoding: "utf8" }).trim();
		const stage = (text: string) => { writeFileSync(join(dir, "file.txt"), text); git("add", "file.txt"); };
		git("init", "-q", "-b", "dev");
		writeFileSync(join(dir, "seed.txt"), "fixture\n");
		git("add", ".");
		git("commit", "-q", "--no-verify", "-m", "init");
		stage(content);
		return { dir, stage, subjects: () => git("log", "--format=%s").split("\n") };
	};
	const server = await startInboxServer({
		modelFixture: join(ROOT, "test/fixtures/git-guard-model.ts"),
		inheritedEnv: { ...process.env, ...gitEnv, ZGW_SECURITY_BASELINE_FILE: baseline },
		gatewayPort: freePort(),
		...(approvalTimeoutMs === undefined ? {} : { approvalTimeoutMs }),
	});
	const device = await server.pair();
	const answer = (decision: DecisionInfo, value: string) => device.request(`/api/decisions/${decision.id}/answer`, {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: decision.allowedActions[0] ?? "resume", response: { value } }),
	});
	let allowing = true;
	let hold: ((decision: DecisionInfo) => void) | null = null;
	/** Allows every native permission prompt (read-only preset: eval, bash, outside folder) once, but leaves the one `hold` waits for open. */
	const connect = async () => {
		const socket = await device.connect();
		sockets.push(socket);
		const handled = new Set<string>();
		void (async () => {
			let from = 0;
			while (allowing) {
				const event = await socket.wait((e) => {
					const d = decisionOf(e);
					return d !== undefined && d.permission && d.status === "pending" && !handled.has(d.id);
				}, from, 200_000).catch(() => null);
				if (event === null) return;
				const decision = decisionOf(event)!;
				handled.add(decision.id);
				from = socket.events.indexOf(event) + 1;
				if (hold) { hold(decision); hold = null; continue; }
				if (allowing) await answer(decision, "Allow once").catch(() => null);
			}
		})();
		return socket;
	};
	const open = async () => (await (await device.request("/api/decisions")).json() as { decisions: DecisionInfo[] }).decisions;
	const card = async (id: string) => await (await device.request(`/api/decisions/${id}`)).json() as DecisionInfo;
	const said = (marker: string) => server.waitRpc(marker, (e) => e.type === "message_end" && JSON.stringify(e.message ?? "").includes(marker), server.rpcEvents.length, 90_000);
	const activity = (state: string) => (e: Envelope) => e.type === "activity.updated" && e.conv === "main" && (e.data as { state?: unknown }).state === state;
	/** Resolves when the turn main starts after event `from` is over. */
	const turnOver = async (socket: InboxSocket, from: number) => {
		const busy = await socket.wait(activity("busy"), from, 60_000);
		await socket.wait(activity("idle"), socket.events.indexOf(busy), 90_000);
	};
	/** Main runs `git commit` on `dir` through its bash tool; resolves with what became of it when main's turn is over. */
	const mainCommits = async (socket: InboxSocket, id: string, dir: string) => {
		const done = said(`ZGW_GIT_GUARD_DONE ${id} `), from = socket.events.length;
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_GIT_GUARD_E2E ${id} ${dir}` } }));
		const text = JSON.stringify((await done).message ?? "");
		await turnOver(socket, from);
		return new RegExp(`ZGW_GIT_GUARD_DONE ${id} (\\w+)`).exec(text)?.[1];
	};
	const nextCard = (socket: InboxSocket) => {
		const known = new Set(sockets.flatMap((s) => s.events).map(decisionOf).filter(guardCard).map((d) => d.id));
		return socket.wait((e) => { const d = decisionOf(e); return guardCard(d) && d.status === "pending" && d.reason === "main_released" && !known.has(d.id); }, socket.events.length, 90_000)
			.then((e) => decisionOf(e)!);
	};
	/** Answers "proceed" and waits until main heard it and its turn is over. */
	const proceed = async (socket: InboxSocket, id: string) => {
		const told = said(`ZGW_GIT_GUARD_FOLLOWUP ${PROCEED}`), from = socket.events.length;
		const delivered = socket.wait((e) => decisionOf(e)?.id === id && decisionOf(e)?.status === "delivered", from, 60_000);
		expect((await answer(await card(id), PROCEED)).status).toBe(200);
		await told;
		await delivered;
		await turnOver(socket, from);
	};
	/** The web's "New session" for main; resolves with the old and the new session file. */
	const rotate = async (socket: InboxSocket) => {
		const from = socket.events.length;
		socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main", open: true }));
		const answer = await socket.wait((e) => (e.type === "session.rotated" || e.type === "error") && e.conv === "main", from, 60_000);
		expect(answer).toMatchObject({ type: "session.rotated" });
		return answer.data as { from: string; to: string };
	};
	return { server, repo, connect, open, card, mainCommits, nextCard, proceed, rotate, answer,
		holdNextPermission: () => new Promise<DecisionInfo>((resolve) => { hold = resolve; }), stopAllowing: () => { allowing = false; } };
}

test("main's card takes its answer after a new session and a gateway restart; the same commit passes once there, changed content asks again", () => withGateway(undefined, async (t) => {
	const leak = t.repo("leak", `one ${TERM}\n`);
	let socket = await t.connect();
	const raised = t.nextCard(socket);
	expect(await t.mainCommits(socket, "first", leak.dir)).toBe("blocked");
	const { id } = await raised;

	const session = await t.rotate(socket);
	expect(session.to).not.toBe(session.from);
	expect(shown(await t.card(id))).toEqual(HELD);
	await t.server.restart();
	socket = await t.connect();
	expect(shown(await t.card(id))).toEqual(HELD);
	await t.proceed(socket, id);
	expect(await t.mainCommits(socket, "again", leak.dir)).toBe("ran");
	expect(leak.subjects()).toEqual(["e2e", "init"]);

	leak.stage(`two ${TERM}\n`);
	const secondRaised = t.nextCard(socket);
	expect(await t.mainCommits(socket, "second", leak.dir)).toBe("blocked");
	const second = await secondRaised;
	// The file changes while the card is open: a new card takes its place, and only the new content's approval counts.
	leak.stage(`three ${TERM}\n`);
	const thirdRaised = t.nextCard(socket), from = socket.events.length;
	expect(await t.mainCommits(socket, "third", leak.dir)).toBe("blocked");
	const third = await thirdRaised;
	const replaced = await t.card(second.id);
	expect({ status: replaced.status, reason: replaced.reason, allowedActions: replaced.allowedActions }).toEqual({ status: "closed", reason: "git_guard_replaced", allowedActions: [] });
	const chat = await socket.wait((e) => e.type === "action.resolved" && (e.data as { decisionId?: unknown }).decisionId === second.id, from, 60_000);
	expect((chat.data as { answer: unknown }).answer).toEqual({ kind: "cancel", reason: GIT_GUARD_REPLACED.en, supersededBy: null });
	expect((await t.answer(replaced, PROCEED)).status).toBe(409);
	expect((await t.open()).filter(guardCard).map((d) => d.id)).toEqual([third.id]);
	expect(leak.subjects()).toEqual(["e2e", "init"]);
	console.log(`GUARD_IDLE_MAIN ${JSON.stringify({ sameCard: true, sessionChanged: session.to !== session.from, commits: leak.subjects(), replaced: replaced.reason })}`);
}), 300_000);

test("main's card outlives the time limit of every other dialog, and its answer then lets the commit run", () => withGateway(4_000, async (t) => {
	const leak = t.repo("leak", `one ${TERM}\n`);
	const socket = await t.connect();
	const raised = t.nextCard(socket);
	expect(await t.mainCommits(socket, "first", leak.dir)).toBe("blocked");
	const { id } = await raised;
	// A permission prompt raised after the card runs out of time, so the card's own time would have passed too.
	const held = t.holdNextPermission();
	const other = t.repo("other", "clean\n");
	const failed = t.mainCommits(socket, "late", other.dir);
	const permission = await held;
	await socket.wait((e) => decisionOf(e)?.id === permission.id && decisionOf(e)?.bindingState === "expired", 0, 60_000);
	await failed;
	expect(shown(await t.card(id))).toEqual(HELD);
	await t.proceed(socket, id);
	expect(await t.mainCommits(socket, "again", leak.dir)).toBe("ran");
	expect(leak.subjects()).toEqual(["e2e", "init"]);
	console.log(`GUARD_CARD_NO_LIMIT ${JSON.stringify({ otherDialog: "expired", card: "answered", commits: leak.subjects() })}`);
}), 240_000);
