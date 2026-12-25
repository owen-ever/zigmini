// Bug 809 on the real web page. An isolated gateway (temp home, own ports, fake model) with the real bridge and engine: a work asks a
// required question, the engine's limit for one turn passes, and then a person answers the card in the browser.
// The limit is LIMIT_MS instead of six hours. That it has passed is told by the engine: a second session, whose turn starts after the
// question's turn, is stopped by the same limit.
//
//   bun run heavy test --clean-env -- env ZGW_OMO_BIN=<omo of the engine> bun .omo/evidence/f4429d19/screens/question-limit-qa.ts <results>
//
// Lines: QA_ASKED {webUrl} (the card is up), QA_LIMIT_PASSED {state of the card} (answer it now), QA_ANSWERED {what became of it}.
// Ends when <results>/stop exists, at the latest after 25 minutes, and prints QA_CLEANED.
import { existsSync, mkdirSync, readFileSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../../../src/protocol.ts";
import { within } from "../../../../test/contract/harness.ts";
import { cleanupInbox, startInboxServer } from "../../../../test/fixtures/inbox-server.ts";

const LIMIT_MS = 30_000, WAIT_MS = 25 * 60_000;
const [results] = process.argv.slice(2);
if (!results) throw new Error("usage: question-limit-qa.ts <results>");
mkdirSync(results, { recursive: true });
const lines: string[] = [];
const say = (name: string, value: unknown) => {
	const line = `${name} ${JSON.stringify(value)}`;
	lines.push(line);
	console.log(line);
	writeFileSync(join(results, "run.txt"), `${lines.join("\n")}\n`);
};
const decisionOf = (event: Envelope) => event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
const card = (decision: DecisionInfo) => ({ status: decision.status, bindingState: decision.bindingState, reason: decision.reason, allowedActions: decision.allowedActions });

const server = await startInboxServer({ omoBin: process.env.ZGW_OMO_BIN, env: { ZGW_OMO_PERMISSION_PRESET: "full-access" } });
const { harness } = server;
const stop = join(results, "stop");
const stopped = within(new Promise<void>((resolve) => {
	const watcher = watch(results, () => { if (existsSync(stop)) { watcher.close(); resolve(); } });
	if (existsSync(stop)) { watcher.close(); resolve(); }
}), "the stop file", WAIT_MS);
const device = await server.pair();
const web = await device.connect();
try {
	const settings = join(harness.agentDir, "settings.json");
	writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), turn_max_runtime_ms: LIMIT_MS }));
	const asked = web.wait((event) => { const d = decisionOf(event); return d?.workId != null && d.method === "question" && d.bindingState === "live"; }, web.events.length, 120_000);
	web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_TEST_TOOL ${JSON.stringify({
		id: "call_start_qa", name: "zgw_work_start",
		args: { title: "Install the fixture", goal: "ask the owner", cwd: harness.workDir, instructions: "fixture:ask-wait:qa" },
	})}` } }));
	const question = decisionOf(await asked)!;
	const detail = async () => await (await device.request(`/api/decisions/${question.id}`)).json() as DecisionInfo;
	say("QA_ASKED", { webUrl: server.webUrl, limitMs: LIMIT_MS, card: card(question) });

	const { sessionId } = await harness.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(harness.sessionDir, "limit-clock.jsonl"), cwd: harness.workDir, permissionPreset: "full-access", kind: "interactive", auto_title: false,
	});
	const passed = harness.waitForEvent("the limit", (event) => event.type === "turn_deadline_stop" && event.sessionId === sessionId, LIMIT_MS + 60_000);
	await fetch(`${harness.fakeModelUrl}/__control/hold/limit-clock`, { method: "POST" });
	await harness.omo.command("prompt", { sessionId, message: "ZGW_TEST_WRITE_HOLD limit-clock" });
	const { deadline } = await passed;
	await fetch(`${harness.fakeModelUrl}/__control/release/limit-clock`, { method: "POST" });
	const entries = () => readFileSync(question.sourceSessionPath!, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { customType?: string; message?: { role?: string; content?: unknown } });
	say("QA_LIMIT_PASSED", { deadline, card: card(await detail()), workStoppedByLimit: entries().some((entry) => entry.customType === "deadline-stop") });

	const delivered = web.wait((event) => { const d = decisionOf(event); return d?.id === question.id && d.status === "delivered"; }, web.events.length, WAIT_MS);
	const ended = web.wait((event) => event.type === "work.status" && ((event.data as { items?: { kind?: string; id?: string; state?: string }[] }).items ?? [])
		.some((item) => item.kind === "work" && item.id === question.workId && item.state === "completed"), web.events.length, WAIT_MS);
	const done = Promise.all([delivered, ended]).then(async () => {
		const last = entries().filter((entry) => entry.message?.role === "assistant").at(-1);
		say("QA_ANSWERED", { card: card(await detail()), work: "completed", lastAnswerOfWork: last?.message?.content });
	});
	done.catch(() => {}); // Without an answer in the browser only the stop file ends the run.
	await Promise.race([stopped, done]);
	await stopped;
} finally {
	await cleanupInbox(server, [web]);
	say("QA_CLEANED", {});
}
process.exit(0);
