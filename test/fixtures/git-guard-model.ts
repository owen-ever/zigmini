import { appendFileSync, existsSync, watch } from "node:fs";
import { dirname } from "node:path";

// Deterministic provider for the git guard contract test (work 4e1eada5). "ZGW_GIT_GUARD_E2E <id> <repo>" asks for one eval
// cell that runs `git -C <repo> commit -m e2e` through tool.bash (the engine offers bash only inside eval), as a real
// model does; after its result the model answers "ZGW_GIT_GUARD_DONE <id> <kind>". "ZGW_GIT_GUARD_E2E <id> <repo> direct" runs the
// same commit straight from the eval cell (Bun.$ with the engine's environment, no bash tool), the way the engine's own
// memory code runs git: only the session hook sees it (improvement 398).
// The gateway's message to main with the owner's answer to a guard card (ZGW_DECISION_COMMAND) is answered with
// "ZGW_GIT_GUARD_FOLLOWUP <answer>".
// Bugs 399 and 401 (work session): "ZGW_GIT_GUARD_WORK <repo> <cwd> <go> <release>" makes main start a work
// (zgw_work_start) whose instructions are "ZGW_GIT_GUARD_WORK_COMMIT <repo> <go> <release>". This server holds the reply
// with the work's first eval cell until the <go> file exists; the cell commits straight from the eval cell (Bun.$ with the
// work kernel's environment, so only the session hook sees it and writes a denial; tool.bash would be refused earlier by
// the extension's own pre-commit scan, which writes no denial), then waits (at most 20 s, below the 30 s point where an
// eval cell detaches) for the <release> file before it ends, so the test can end a main call between the work's denial
// and the work's own tool result. It retries once if the result still
// carries GIT_GUARD_BLOCKED, reports kind=completed and answers "ZGW_GIT_GUARD_WORK_DONE <commit> <report>".
// "ZGW_GIT_GUARD_WAIT <marker> <dir>" makes main run one eval cell that waits until the marker file exists in <dir>, then
// answers "ZGW_GIT_GUARD_WAITED <seen|timeout> <blocked|clean>" from its tool result.
// Bug 419: "ZGW_GIT_GUARD_RECOMMIT_START <repo> <cwd> <report-go>" makes main start a work whose instructions are
// "ZGW_GIT_GUARD_RECOMMIT <repo> <report-go>". The work commits straight from an eval cell (the session hook refuses it and
// the card waits on the tool call until its deadline), then, when that result carries GIT_GUARD_BLOCKED, writes a clean
// file.txt, stages it and commits again. Its kind=completed report waits until the <report-go> file exists, so the test
// can read the card between the second commit and the report. It answers "ZGW_GIT_GUARD_RECOMMIT_DONE <commit> <report>".

const port = Number(process.env.FAKE_MODEL_PORT ?? 18994);
const logPath = process.env.FAKE_MODEL_LOG;
type Message = { role: string; content?: unknown; tool_call_id?: string };

function text(message: Message | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}
function chunk(delta: Record<string, unknown>, finish: string | null): string {
	return `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const usage = `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [],
	usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
const say = (value: string) => chunk({ role: "assistant", content: value }, null) + chunk({}, "stop");
const call = (id: string, name: string, args: unknown) => chunk({ role: "assistant", tool_calls: [{ index: 0, id, type: "function",
	function: { name, arguments: JSON.stringify(args) } }] }, null) + chunk({}, "tool_calls");
const evalCall = (id: string, code: string) => call(id, "eval", { language: "js", summary: "git commit", code });
const bashCommit = (repo: string | undefined) =>
	`try { const r = await tool.bash({ command: ${JSON.stringify(`git -C ${repo} commit -m e2e`)} }); print("RAN " + JSON.stringify(r)); } catch (e) { print("ERR " + String(e && e.message || e)); }`;
const directCommit = (repo: string) =>
	`const r = await Bun.$\`git -C ${repo} commit -q -m e2e\`.nothrow().quiet(); print("EXIT " + r.exitCode + " " + r.stderr.toString());`;
/** Eval code that waits (at most 20 s) until `file` exists, watching its folder. */
const waitFile = (file: string) => `await (async () => { const fs = await import("node:fs"); const path = await import("node:path");
const file = ${JSON.stringify(file)};
await new Promise((resolve) => {
	const done = () => { watcher.close(); clearTimeout(timer); resolve(); };
	const watcher = fs.watch(path.dirname(file), () => { if (fs.existsSync(file)) done(); });
	const timer = setTimeout(done, 20000);
	if (fs.existsSync(file)) done();
}); })();
`;
/** A file the next reply waits for (at most 120 s) before the server sends it; set by the turn that needs it. */
let gate: string | null = null;
function fileExists(file: string, ms: number): Promise<void> {
	return new Promise((resolve) => {
		const done = () => { watcher.close(); clearTimeout(timer); resolve(); };
		const watcher = watch(dirname(file), () => { if (existsSync(file)) done(); });
		const timer = setTimeout(done, ms);
		if (existsSync(file)) done();
	});
}

/** Bug 419: the refused commit, the fix and second commit, and the completed report of a recommit work. */
function recommitReply(messages: Message[], repo: string, reportGo: string, suffix: string, seq: number): string {
	const result = (id: string) => messages.find((message) => message.role === "tool" && message.tool_call_id === id);
	const first = result(`gc1_${suffix}`), fixed = result(`gc2_${suffix}`), report = result(`gcr_${suffix}`);
	if (!first) return evalCall(`gc1_${suffix}`, directCommit(repo));
	if (text(first).includes("GIT_GUARD_BLOCKED") && !fixed) {
		return evalCall(`gc2_${suffix}`, [
			`const fs = await import("node:fs"); fs.writeFileSync(${JSON.stringify(`${repo}/file.txt`)}, "value clean\\n");`,
			`await Bun.$\`git -C ${repo} add file.txt\`.quiet();`,
			`const r = await Bun.$\`git -C ${repo} commit -q -m e2e-fixed\`.nothrow().quiet(); print("EXIT " + r.exitCode + " " + r.stderr.toString());`,
		].join("\n"));
	}
	const last = text(fixed ?? first);
	const commit = last.includes("GIT_GUARD_BLOCKED") ? "blocked" : /EXIT 0\b/.test(last) ? "committed" : "failed";
	if (!report) {
		gate = reportGo;
		return call(`gcr_${suffix}`, "zgw_work_report", { kind: "completed", scope: "work", command_seq: seq,
			summary: "Work commit finished", details: { commit, remaining: [] } });
	}
	const accepted = !/"error"|required_decisions_pending/.test(text(report));
	return say(`ZGW_GIT_GUARD_RECOMMIT_DONE ${commit} ${accepted ? "accepted" : `refused ${text(report).slice(0, 200)}`}`);
}

/** The work session's turns for a ZGW_WORK_COMMAND envelope whose instructions name a commit; undefined for any other envelope. */
function workReply(messages: Message[], envelope: string): string | undefined {
	const command = JSON.parse(envelope.slice("ZGW_WORK_COMMAND ".length)) as {
		command_id: string; command_seq: number; payload: { instructions?: string };
	};
	const recommit = /^ZGW_GIT_GUARD_RECOMMIT (\S+) (\S+)$/.exec(command.payload.instructions ?? "");
	if (recommit !== null) {
		return recommitReply(messages, recommit[1] as string, recommit[2] as string, command.command_id.replaceAll("-", ""), command.command_seq);
	}
	const match = /^ZGW_GIT_GUARD_WORK_COMMIT (\S+) (\S+) (\S+)$/.exec(command.payload.instructions ?? "");
	if (match === null) return undefined;
	const [, repo, go, release] = match as unknown as [string, string, string, string];
	const suffix = command.command_id.replaceAll("-", "");
	const result = (id: string) => messages.find((message) => message.role === "tool" && message.tool_call_id === id);
	const first = result(`gw1_${suffix}`), retry = result(`gw2_${suffix}`), report = result(`gwr_${suffix}`);
	if (!first) { gate = go; return evalCall(`gw1_${suffix}`, directCommit(repo) + "\n" + waitFile(release)); }
	if (text(first).includes("GIT_GUARD_BLOCKED") && !retry) return evalCall(`gw2_${suffix}`, directCommit(repo));
	const last = text(retry ?? first);
	const commit = last.includes("GIT_GUARD_BLOCKED") ? "blocked" : /EXIT 0\b/.test(last) ? "committed" : "failed";
	if (!report) return call(`gwr_${suffix}`, "zgw_work_report", { kind: "completed", scope: "work", command_seq: command.command_seq,
		summary: "Work commit finished", details: { commit, remaining: [] } });
	const accepted = !/"error"|required_decisions_pending/.test(text(report));
	return say(`ZGW_GIT_GUARD_WORK_DONE ${commit} ${accepted ? "accepted" : `refused ${text(report).slice(0, 200)}`}`);
}

function reply(messages: Message[]): string {
	const lastUser = [...messages].reverse().find((message) => message.role === "user");
	const userText = text(lastUser);
	const envelope = userText.split("\n").find((line) => line.startsWith("ZGW_WORK_COMMAND "));
	if (envelope !== undefined) {
		const work = workReply(messages, envelope);
		if (work !== undefined) return work;
	}
	const decision = userText.split("\n").find((line) => line.startsWith("ZGW_DECISION_COMMAND "));
	if (decision !== undefined) {
		const command = JSON.parse(decision.slice("ZGW_DECISION_COMMAND ".length)) as { response?: { value?: string } };
		return say(`ZGW_GIT_GUARD_FOLLOWUP ${command.response?.value ?? "none"}`);
	}
	const recommit = /ZGW_GIT_GUARD_RECOMMIT_START (\S+) (\S+) (\S+)/.exec(userText);
	if (recommit) {
		if (!messages.some((message) => message.role === "tool" && message.tool_call_id === "gg_recommit_start")) {
			return call("gg_recommit_start", "zgw_work_start", { title: "git-guard-recommit", goal: "commit a fixture file", cwd: recommit[2],
				instructions: `ZGW_GIT_GUARD_RECOMMIT ${recommit[1]} ${recommit[3]}` });
		}
		return say("ZGW_GIT_GUARD_RECOMMIT_STARTED");
	}
	const start = /ZGW_GIT_GUARD_WORK (\S+) (\S+) (\S+) (\S+)/.exec(userText);
	if (start) {
		if (!messages.some((message) => message.role === "tool" && message.tool_call_id === "gg_work_start")) {
			return call("gg_work_start", "zgw_work_start", { title: "git-guard-work", goal: "commit a fixture file", cwd: start[2],
				instructions: `ZGW_GIT_GUARD_WORK_COMMIT ${start[1]} ${start[3]} ${start[4]}` });
		}
		return say("ZGW_GIT_GUARD_WORK_STARTED");
	}
	const wait = /ZGW_GIT_GUARD_WAIT (\S+) (\S+)/.exec(userText);
	if (wait) {
		const result = messages.find((message) => message.role === "tool" && message.tool_call_id === "gg_wait");
		if (!result) {
			const code = `const fs = await import("node:fs"); const marker = ${JSON.stringify(wait[1])};
const seen = await new Promise((resolve) => {
	const watcher = fs.watch(${JSON.stringify(wait[2])}, () => { if (fs.existsSync(marker)) done(true); });
	const timer = setTimeout(() => done(false), 25000);
	function done(value) { watcher.close(); clearTimeout(timer); resolve(value); }
	if (fs.existsSync(marker)) done(true);
});
print("WAITED " + (seen ? "seen" : "timeout"));`;
			return call("gg_wait", "eval", { language: "js", summary: "wait for the marker", code });
		}
		const body = text(result);
		return say(`ZGW_GIT_GUARD_WAITED ${body.includes("WAITED seen") ? "seen" : "timeout"} ${body.includes("GIT_GUARD_BLOCKED") ? "blocked" : "clean"}`);
	}
	const ask = /ZGW_GIT_GUARD_E2E (\S+) (\S+)( direct)?/.exec(userText);
	if (!ask) return say("ok");
	const callId = `gg_${ask[1]}`;
	const result = messages.find((message) => message.role === "tool" && message.tool_call_id === callId);
	if (!result) {
		const code = ask[3]
			? `const r = await Bun.$\`git -C ${ask[2]} commit -q -m e2e\`.nothrow().quiet(); print("EXIT " + r.exitCode + " " + r.stderr.toString());`
			: bashCommit(ask[2]);
		return evalCall(callId, code);
	}
	const body = text(result);
	const kind = body.includes("GIT_GUARD_BLOCKED") ? "blocked" : body.includes("GIT_GUARD_BYPASS") ? "bypass" : /EXIT [1-9]/.test(body) ? "failed" : "ran";
	return say(`ZGW_GIT_GUARD_DONE ${ask[1]} ${kind}`);
}

Bun.serve({
	port, hostname: "127.0.0.1", idleTimeout: 0,
	async fetch(req) {
		if (new URL(req.url).pathname !== "/v1/chat/completions") return new Response("not found", { status: 404 });
		const body = await req.json() as { messages?: Message[] };
		const messages = body.messages ?? [];
		if (logPath) appendFileSync(logPath, `${JSON.stringify({ at: Date.now(), count: messages.length, roles: messages.map((m) => m.role) })}\n`);
		gate = null;
		const out = reply(messages);
		if (gate !== null) await fileExists(gate, 120_000);
		return new Response(out + usage + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
	},
});
console.log(`fake model listening on ${port}`);
