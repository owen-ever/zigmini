import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GIT_GUARD_EXPIRED } from "../../src/decisions.ts";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { freePort } from "./harness.ts";

// Bugs 812 and 406 end to end: an isolated gateway, the real bridge (git guard extension and session hooks) and the native
// engine with a scripted model. Main's refused commit leaves a card that outlives main's turn. First test: the gateway alone
// restarts, the card takes its answer, main runs the same commit once through its bash tool, and changed content asks again.
// Second test: nobody answers and the card's time (short here) runs out.

const ROOT = join(import.meta.dir, "..", "..");
const TERM = "zz-guard-e2e-812";
const PROCEED = "Proceed this time";

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
}
const guardCard = (d: DecisionInfo | undefined): d is DecisionInfo => d !== undefined && !d.permission && d.scope === "conv:main" &&
	String((d.payload as { title?: unknown }).title ?? "").startsWith("Git security check:");

async function withGateway(approvalTimeoutMs: number | undefined, body: (t: Awaited<ReturnType<typeof rig>>) => Promise<void>): Promise<void> {
	const temp = mkdtempSync(join(tmpdir(), "zgw-guard-idle-main-"));
	const sockets: InboxSocket[] = [];
	let t: Awaited<ReturnType<typeof rig>> | undefined;
	try {
		t = await rig(temp, sockets, approvalTimeoutMs);
		await body(t);
	} catch (error) {
		const seen = sockets.flatMap((socket) => socket.events).map(decisionOf).filter((d) => d !== undefined)
			.map((d) => [d.method, d.permission, d.status, d.reason, d.bindingState]);
		console.log(`GUARD_IDLE_MAIN_FAILURE ${JSON.stringify(seen)}`);
		console.log(t?.server.log().slice(-6000));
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
		body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value } }),
	});
	let allowing = true;
	/** A client connection that allows every native permission prompt (read-only preset: eval, bash, outside folder) once. */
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
				if (allowing) await answer(decision, "Allow once").catch(() => null);
			}
		})();
		return socket;
	};
	const open = async () => (await (await device.request("/api/decisions")).json() as { decisions: DecisionInfo[] }).decisions;
	/** The open decision `id` once `ready` accepts it, read again at every change the socket reports. */
	const listed = async (socket: InboxSocket, id: string, ready: (d: DecisionInfo) => boolean) => {
		for (;;) {
			const from = socket.events.length, found = (await open()).find((d) => d.id === id);
			if (found && ready(found)) return found;
			await socket.wait((e) => decisionOf(e)?.id === id, from, 60_000);
		}
	};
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
		return socket.wait((e) => { const d = decisionOf(e); return guardCard(d) && d.status === "pending" && !known.has(d.id); }, socket.events.length, 90_000)
			.then((e) => decisionOf(e)!);
	};
	/** Answers "proceed" and waits until the guard took the answer and told main. */
	const proceed = async (socket: InboxSocket, card: DecisionInfo) => {
		const told = said("ZGW_GIT_GUARD_FOLLOWUP"), from = socket.events.length;
		const delivered = socket.wait((e) => decisionOf(e)?.id === card.id && decisionOf(e)?.status === "delivered", from, 60_000);
		expect((await answer(card, PROCEED)).status).toBe(200);
		await told;
		await delivered;
		await turnOver(socket, from);
	};
	return { server, repo, connect, open, listed, mainCommits, nextCard, proceed, answer, stopAllowing: () => { allowing = false; } };
}

test("main's card takes its answer after the turn and a gateway restart; the same commit passes once, changed content asks again", () => withGateway(undefined, async (t) => {
	const leak = t.repo("leak", `one ${TERM}\n`);
	let socket = await t.connect();
	const raised = t.nextCard(socket);
	expect(await t.mainCommits(socket, "first", leak.dir)).toBe("blocked");
	const card = await raised;

	// Only the gateway restarts; the engine and its waiting guard live on.
	await t.server.restart();
	socket = await t.connect();
	const back = await t.listed(socket, card.id, (d) => d.bindingState === "live");
	expect({ status: back.status, allowedActions: back.allowedActions }).toEqual({ status: "pending", allowedActions: ["answer"] });
	await t.proceed(socket, back);

	expect(await t.mainCommits(socket, "again", leak.dir)).toBe("ran");
	expect(leak.subjects()).toEqual(["e2e", "init"]);

	leak.stage(`two ${TERM}\n`);
	const secondRaised = t.nextCard(socket);
	expect(await t.mainCommits(socket, "second", leak.dir)).toBe("blocked");
	const second = await secondRaised;
	// The file changes while the card is open: the approval covers what the card showed, not this.
	leak.stage(`three ${TERM}\n`);
	await t.proceed(socket, await t.listed(socket, second.id, (d) => d.allowedActions.includes("answer")));
	const thirdRaised = t.nextCard(socket);
	expect(await t.mainCommits(socket, "third", leak.dir)).toBe("blocked");
	expect((await thirdRaised).id).not.toBe(second.id);
	expect(leak.subjects()).toEqual(["e2e", "init"]);
	console.log(`GUARD_IDLE_MAIN ${JSON.stringify({ afterRestart: { status: back.status, bindingState: back.bindingState, sameCard: back.id === card.id }, commits: leak.subjects() })}`);
}), 300_000);

test("main's card nobody answers closes when its time runs out, says why in the inbox and the chat, and main is not told", () => withGateway(4_000, async (t) => {
	const leak = t.repo("leak", `one ${TERM}\n`), clean = t.repo("clean", "clean\n");
	const socket = await t.connect();
	const raised = t.nextCard(socket);
	expect(await t.mainCommits(socket, "first", leak.dir)).toBe("blocked");
	const card = await raised;
	const closed = decisionOf(await socket.wait((e) => decisionOf(e)?.id === card.id && decisionOf(e)?.status === "closed", 0, 60_000))!;
	expect({ reason: closed.reason, bindingState: closed.bindingState, allowedActions: closed.allowedActions })
		.toEqual({ reason: "git_guard_expired", bindingState: "expired", allowedActions: [] });
	expect((await t.open()).some((d) => d.id === card.id)).toBe(false);
	const chat = await socket.wait((e) => e.type === "action.resolved" && (e.data as { decisionId?: unknown }).decisionId === card.id, 0, 60_000);
	expect((chat.data as { answer: unknown }).answer).toEqual({ kind: "cancel", reason: GIT_GUARD_EXPIRED.en, supersededBy: null });
	expect((await t.answer(closed, PROCEED)).status).toBe(409);
	// Main's next turn runs after everything the guard could have told it.
	expect(await t.mainCommits(socket, "clean", clean.dir)).toBe("ran");
	const told = t.server.rpcEvents.filter((e) => e.type === "message_end" && JSON.stringify(e.message ?? "").includes("[git guard]"));
	expect(told).toEqual([]);
	expect(leak.subjects()).toEqual(["init"]);
	console.log(`GUARD_CARD_EXPIRED ${JSON.stringify({ inboxOpen: false, reason: closed.reason, chat: (chat.data as { answer: unknown }).answer, mainTold: told.length })}`);
}), 240_000);
