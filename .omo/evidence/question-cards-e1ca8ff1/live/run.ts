/**
 * Bugs 845 to 849: one question card through its whole life in an isolated gateway (test/fixtures/inbox-server.ts: real
 * gateway, real bridge, pinned engine, temp home, own ports) with a scripted model. Evidence tool, not a test of the suite.
 *
 *   bun run heavy test --clean-env -- bun .omo/evidence/question-cards-e1ca8ff1/live/run.ts --out <result.json> [--hold <dir>]
 *
 * Every check is recorded as { name, pass, seen }; a failed one never stops the later steps. Exit code 0 only when all passed.
 * --hold <dir>: prints READY {"stage":...,"webUrl":...} at each stage and waits for <dir>/<stage>.go. The stage card-open uses a
 * card of its own that stays open for 20 minutes; its .go deletes it and the scenario starts with its 15 s card.
 * Prints CLEANED after the gateway, the bridge, the engine and the temp folders are gone (also after a failure and SIGTERM).
 */
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, watch, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../../../src/protocol.ts";
import type { WorkStatusData } from "../../../../src/work-status.ts";
import { within } from "../../../../test/contract/harness.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../../../../test/fixtures/inbox-server.ts";

const GATEWAY_LIMIT_MS = 5_000;
const CARD_MS = 15_000;
const SHORT_CARD_MS = 3_000;
const HOLD_CARD_MS = 20 * 60_000;
const SLACK_MS = 2_000;
/** Longer than the 30 s after which the gateway stops waiting for a recheck result. */
const RECHECK_MS = 45_000;
const STEP_MS = 90_000;
const STAGE_MS = 30 * 60_000;

const { values: args } = parseArgs({ options: { out: { type: "string" }, hold: { type: "string" } } });
const holdDir = args.hold === undefined ? null : resolve(args.hold);
if (holdDir !== null) mkdirSync(holdDir, { recursive: true });

type Seen = Record<string, unknown>;
interface Check { readonly name: string; readonly pass: boolean; readonly seen: Seen }
interface Step { readonly tool: string; readonly args: Seen; readonly gate?: string }
type Stage = "card-open" | "card-expired" | "recheck-refused" | "no-longer-needed";

const checks: Check[] = [];
const notes: Seen[] = [];
const scrub = (value: string) => value.replaceAll(realpathSync(tmpdir()), "<tmp>").replaceAll(tmpdir(), "<tmp>").replaceAll(homedir(), "~");
const errorText = (error: unknown) => scrub(error instanceof Error ? error.message : String(error)).slice(0, 400);

/** Runs one check. An error inside it is a failed check, not the end of the scenario. */
async function check(name: string, run: () => Promise<{ pass: boolean; seen: Seen }>): Promise<void> {
	const result = await run().catch((error: unknown) => ({ pass: false, seen: { error: errorText(error) } }));
	checks.push({ name, ...result });
	console.log((result.pass ? "PASS " : "FAIL ") + name + " " + JSON.stringify(result.seen));
}
/** Runs one step whose failure must not stop the later ones; it is recorded. */
async function step<T>(name: string, run: () => Promise<T>): Promise<T | null> {
	try { return await run(); }
	catch (error) {
		notes.push({ step: name, error: errorText(error) });
		console.log("STEP_FAILED " + name + " " + errorText(error));
		return null;
	}
}

function fileExists(file: string, timeoutMs: number): Promise<void> {
	return new Promise((done, reject) => {
		const end = (finish: () => void) => { watcher.close(); clearTimeout(timer); finish(); };
		const watcher = watch(dirname(file), () => { if (existsSync(file)) end(done); });
		const timer = setTimeout(() => end(() => reject(new Error("stage_not_released"))), timeoutMs);
		if (existsSync(file)) end(done);
	});
}

const decisionOf = (event: Envelope): DecisionInfo | undefined =>
	event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
const titleOf = (decision: DecisionInfo) => (decision.payload as { title?: unknown }).title;
const cardView = (d: DecisionInfo): Seen => ({ status: d.status, bindingState: d.bindingState, reason: d.reason, allowedActions: d.allowedActions });

async function scenario(server: InboxServer, socket: InboxSocket, control: string): Promise<void> {
	const { webUrl } = server;
	const file = (name: string) => join(control, name);
	/** The model may look at the file as soon as it exists, so it appears complete. */
	const put = (name: string, content: string) => { writeFileSync(file(name + ".part"), content); renameSync(file(name + ".part"), file(name)); };
	const json = async (response: Response) => ({ status: response.status, body: await response.json() as Seen });
	const get = (path: string) => fetch(webUrl + path, { signal: AbortSignal.timeout(40_000) }).then(json);
	const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(webUrl + path, {
		method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(40_000),
	}).then(json);
	const card = async (id: string) => (await get("/api/decisions/" + id)).body as unknown as DecisionInfo;
	const openIds = async () => ((await get("/api/decisions?limit=200")).body.decisions as DecisionInfo[]).map((d) => d.id);
	const cardWhen = async (label: string, id: string, predicate: (d: DecisionInfo) => boolean, after = 0, timeoutMs = STEP_MS) =>
		decisionOf(await socket.wait((event) => { const d = decisionOf(event); return d?.id === id && predicate(d); }, after, timeoutMs)
			.catch((error: unknown) => { throw new Error(label + ": " + errorText(error)); }))!;
	const newCard = (title: string) => socket.wait((event) => { const d = decisionOf(event); return d !== undefined && titleOf(d) === title; }, 0, STEP_MS)
		.then((event) => decisionOf(event)!);
	/** The end of one scripted call (qc_<key>_<step>) and what the tool answered the model. */
	const callEnded = async (key: string, index: number, timeoutMs = STEP_MS) => {
		const id = "qc_" + key + "_" + index;
		const event = await server.waitRpc(id, (e) => e.type === "tool_execution_end" && String(e.toolCallId ?? "").startsWith(id), 0, timeoutMs);
		const result = JSON.stringify(event.result ?? null);
		return { accepted: event.isError !== true, code: /work_http_\d+/.exec(result)?.[0] ?? null, error: /\\"error\\":\\"([a-z_]+)/.exec(result)?.[1] ?? null };
	};
	const main = (key: string, tool: string, toolArgs: Seen) => socket.socket.send(JSON.stringify({ type: "input.text", conv: "main",
		data: { text: "QC_LIVE_MAIN " + JSON.stringify({ key, steps: [{ tool, args: toolArgs }] }) } }));
	const forWork = (key: string, steps: readonly Step[]) => "QC_LIVE_WORK " + JSON.stringify({ key, control, steps });
	const ask = (title: string, timeoutMs: number): Step => ({ tool: "qc_ask", args: { title, options: ["Signed in", "Skip"], timeoutMs } });
	const report = (kind: string, summary: string, details: unknown, scope?: "instruction" | "work"): Step =>
		({ tool: "zgw_work_report", args: { kind, summary, details, ...(scope === undefined ? {} : { scope }) } });

	const storedStatus = async (workId: string) => {
		const { body } = await post("/internal/work", { operation: "get", sourceSessionPath: server.mainPath,
			requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]), payload: { work_id: workId } }, { authorization: "Bearer " + server.harness.token });
		return (body.work as { status: string }).status;
	};
	/** The state on the web's work card. The watcher judges again after a change, so a waiting_input card gets 15 s to change. */
	const webStatus = async (workId: string) => {
		const stateIn = (data: WorkStatusData) => data.items.find((item) => item.kind === "work" && item.id === workId)?.state ?? null;
		const after = socket.events.length;
		const now = stateIn((await get("/api/work-status")).body as unknown as WorkStatusData);
		if (now !== "waiting_input") return now;
		return await socket.wait((event) => event.type === "work.status" && ![null, "waiting_input"].includes(stateIn(event.data as WorkStatusData)), after, 15_000)
			.then((event) => stateIn(event.data as WorkStatusData), () => now);
	};
	/** Presses a button of the card; a card that changed in between is read again, as a user would press again. */
	const press = async (id: string, path: "/answer" | "/dismiss", body: Seen) => {
		for (let attempt = 1; ; attempt++) {
			const current = await card(id);
			const { status, body: answer } = await post("/api/decisions/" + id + path, { expectedRevision: current.revision, ...body });
			if (status === 200) return;
			if (status !== 409 || attempt === 3) throw new Error("card" + path + " " + status + " " + String(answer.error));
		}
	};
	/** Recheck; the work's result is what release() writes. The key of its calls is the submission id. */
	const recheck = async (id: string) => {
		const submissionId = crypto.randomUUID();
		const after = socket.events.length;
		await press(id, "/answer", { submissionId, mode: "recheck" });
		await cardWhen("recheck sent", id, (d) => d.status === "submitted", after);
		return {
			details: { replaces_decision_id: id, submission_id: submissionId },
			/** The gateway gave up waiting for the result: 30 s passed. */
			late: () => cardWhen("30 s passed", id, (d) => d.status === "needs_review" && d.reason === "recheck_incomplete", after, RECHECK_MS),
			release: (result: Step) => {
				const key = submissionId.replaceAll("-", "");
				put(submissionId + ".json", JSON.stringify({ key, steps: [result] }));
				return callEnded(key, 0);
			},
		};
	};
	const hold = async (stage: Stage) => {
		if (holdDir === null) return;
		console.log("READY " + JSON.stringify({ stage, webUrl }));
		await fileExists(join(holdDir, stage + ".go"), STAGE_MS);
	};

	// 1. The work opens a select with its own deadline and nobody answers.
	const held = holdDir !== null;
	const first: Step[] = [...(held ? [ask("Please sign in to the test site (held open)", HOLD_CARD_MS)] : []),
		{ ...ask("Please sign in to the test site", CARD_MS), gate: file("main-card.go") },
		report("waiting", "Nobody answered; waiting for the next instruction", { remaining: ["sign-in"] })];
	main("start", "zgw_work_start", { title: "Sign-in check", goal: "Check the test site", cwd: server.harness.workDir, instructions: forWork("first", first) });
	if (held) {
		const open = await newCard("Please sign in to the test site (held open)");
		await hold("card-open");
		await step("close the held card", () => press(open.id, "/dismiss", {}));
	}
	put("main-card.go", "go\n");
	const opened = await newCard("Please sign in to the test site");
	const id = opened.id;
	const workId = opened.workId!;
	const createdAt = Date.parse(opened.createdAt);

	await check("848a", async () => {
		const inbox = ((await get("/api/decisions?limit=200")).body.decisions as DecisionInfo[]).find((d) => d.id === id);
		const chat = (await socket.wait((event) => event.type === "action.request" && (event.data as { decisionId?: string }).decisionId === id, 0, STEP_MS))
			.data as { deadlineAt?: number };
		const inboxMs = inbox?.deadlineAt == null ? null : inbox.deadlineAt - createdAt;
		const chatMs = chat.deadlineAt === undefined ? null : chat.deadlineAt - createdAt;
		return { pass: inboxMs !== null && inboxMs === chatMs && Math.abs(inboxMs - CARD_MS) <= SLACK_MS,
			seen: { askedMs: CARD_MS, inboxDeadlineAfterMs: inboxMs, chatDeadlineAfterMs: chatMs } };
	});
	await check("848b", async () => {
		const ended = await cardWhen("the wait ends", id, (d) => d.bindingState !== "live");
		const endedAfterMs = Date.parse(ended.updatedAt) - createdAt;
		return { pass: ended.bindingState === "expired" && Math.abs(endedAfterMs - CARD_MS) <= SLACK_MS,
			seen: { gatewayLimitMs: GATEWAY_LIMIT_MS, cardDeadlineAfterMs: opened.deadlineAt === null ? null : opened.deadlineAt - createdAt, endedAfterMs, ...cardView(ended) } };
	});
	await step("the work goes on without an answer", () => callEnded("first", first.length - 1));
	// The cause of bug 847 alone: here the work reported "waiting", so only the open card can make the web say waiting_input.
	await check("847 before the new instruction", async () => {
		const seen = { web: await webStatus(workId), stored: await storedStatus(workId), card: cardView(await card(id)) };
		return { pass: seen.web !== null && seen.web !== "waiting_input", seen };
	});
	await hold("card-expired");

	// 2. A new instruction, which the work finishes.
	main("send2", "zgw_work_send", { work_id: workId, instructions: forWork("second", [report("completed", "The instruction is done", { remaining: [] }, "instruction")]) });
	const done = await step("the work finishes the new instruction", () => callEnded("second", 0));
	await check("846a", async () => {
		const seen = { report: done, card: cardView(await card(id)), stored: await storedStatus(workId) };
		return { pass: done?.accepted === true && seen.card.status === "needs_review" && seen.card.reason === "context_changed" && seen.stored !== "waiting_input", seen };
	});
	await check("847", async () => {
		const seen = { web: await webStatus(workId), stored: await storedStatus(workId) };
		return { pass: seen.web !== null && seen.web !== "waiting_input", seen };
	});

	// 3. Recheck; the refused result comes after the 30 s.
	await check("849", async () => {
		const pressed = await recheck(id);
		const late = await pressed.late();
		const answer = await pressed.release(report("question", "Same question", { ...pressed.details, replacement: { method: "none", payload: {} } }));
		const seen = { afterThirtySeconds: late.reason, report: answer, card: cardView(await card(id)) };
		return { pass: !answer.accepted && seen.card.status === "needs_review" && seen.card.reason === "replacement_rejected", seen };
	});
	await hold("recheck-refused");

	// 4. Recheck; the question is no longer needed.
	await check("845", async () => {
		const pressed = await recheck(id);
		const answer = await pressed.release(report("progress", "The question is no longer needed", { ...pressed.details, no_longer_needed: "the sign-in is done" }));
		const seen = { report: answer, card: cardView(await card(id)), inOpenList: (await openIds()).includes(id) };
		return { pass: answer.accepted && seen.card.status === "closed" && seen.card.reason === "no_longer_needed" && !seen.inOpenList, seen };
	});
	await hold("no-longer-needed");
	await step("clear the first card", async () => {
		if (!(await openIds()).includes(id)) return;
		if ((await card(id)).status === "submitted") await cardWhen("the recheck ends", id, (d) => d.status === "needs_review", socket.events.length, RECHECK_MS);
		await press(id, "/dismiss", {});
		notes.push({ step: "clear the first card", did: "deleted from the inbox, because check 845 left it open" });
	});

	// 5. A second card: no new instruction, only a recheck without a result in 30 s, then the work ends.
	main("send5", "zgw_work_send", { work_id: workId, instructions: forWork("fifth", [ask("Pick the test account", SHORT_CARD_MS),
		report("waiting", "Nobody answered the second question", { remaining: ["account"] })]) });
	await check("846b", async () => {
		const second = await newCard("Pick the test account");
		await cardWhen("the second wait ends", second.id, (d) => d.bindingState === "expired");
		await callEnded("fifth", 1);
		const pressed = await recheck(second.id);
		const late = await pressed.late();
		const answer = await pressed.release(report("completed", "The work is done", { remaining: [] }, "work"));
		const seen = { afterThirtySeconds: late.reason, report: answer, stored: await storedStatus(workId), card: cardView(await card(second.id)) };
		return { pass: answer.accepted && seen.stored === "completed" && seen.card.status === "closed", seen };
	});
}

const stopped = Promise.withResolvers<never>();
stopped.promise.catch(() => undefined);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stopped.reject(new Error("stopped_by_" + signal)));

const control = realpathSync(mkdtempSync(join(tmpdir(), "zgw-qc-live-")));
const sockets: InboxSocket[] = [];
let failure: string | null = null;
const starting = startInboxServer({
	modelFixture: join(import.meta.dir, "model.ts"), extensions: [join(import.meta.dir, "ask-extension.ts")],
	approvalTimeoutMs: GATEWAY_LIMIT_MS, env: { ZGW_OMO_PERMISSION_PRESET: "full-access" },
	// The fixture's three display cards have nothing to do with this scenario; the gateway has not opened the database yet.
	prepare(_harness, dataDir) {
		const db = new Database(join(dataDir, "gateway.sqlite"));
		try { db.run("DELETE FROM decisions"); } finally { db.close(); }
	},
});
starting.catch(() => undefined);
const run = async () => {
	const server = await starting;
	const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	sockets.push(socket);
	socket.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
	await scenario(server, socket, control);
};
try {
	await Promise.race([run(), stopped.promise]);
} catch (error) {
	failure = errorText(error);
	console.log("SCENARIO_FAILED " + failure);
	const server = await starting.catch(() => null);
	if (server !== null) console.log(scrub(server.log()).slice(-6000));
} finally {
	const server = await starting.catch(() => null);
	const roots = [control, ...(server === null ? [] : [dirname(server.dataDir), dirname(server.harness.home)])];
	try { if (server !== null) await within(cleanupInbox(server, sockets), "cleanup", 120_000); }
	catch (error) { failure ??= "cleanup: " + errorText(error); }
	rmSync(control, { recursive: true, force: true });
	const table = await Bun.$`ps -axo pid=,command=`.text();
	const left = { processes: table.split("\n").filter((line) => roots.some((root) => line.includes(root))).length, folders: roots.filter((root) => existsSync(root)).length };
	const passed = failure === null && checks.length > 0 && checks.every((one) => one.pass) && left.processes === 0 && left.folders === 0;
	const result = JSON.stringify({ passed, failure, checks, notes, left }, null, "\t") + "\n";
	if (args.out !== undefined) writeFileSync(args.out, result);
	console.log("RESULT " + JSON.stringify({ passed, failure, checks: Object.fromEntries(checks.map((one) => [one.name, one.pass])), left }));
	console.log(left.processes === 0 && left.folders === 0 ? "CLEANED" : "NOT_CLEANED");
	process.exitCode = passed ? 0 : 1;
}
process.exit();
