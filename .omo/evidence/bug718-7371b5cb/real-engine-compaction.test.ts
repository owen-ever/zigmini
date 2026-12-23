// Bug 718, real engine and the gateway's own Hub (test/contract/agent-compaction.harness.ts), isolated homes, fake model.
// Main's messages that arrive while the conversation is being compacted, and messages the engine holds when the owner presses Stop.
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, test } from "bun:test";
import { agentRig, data, text } from "../../../test/contract/agent-compaction.harness.ts";
import { candidatePolicy, seedCompaction } from "../../../test/fixtures/compaction-policy.ts";
const OUT = process.env.OUT!, out: Record<string, unknown> = {};
afterAll(() => writeFileSync(OUT, JSON.stringify(out, null, 1)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const src = { channel: "web" as const, adapter: "bug718" };
async function mainRig(size: "large" | "small") {
	const t = await agentRig();
	const policy = await candidatePolicy();
	const tokens = size === "large" ? 131_072 - Math.min(policy.settings.reserveTokens, 131_072) + 1024 : 40_000;
	const seeded = await seedCompaction(t.h, "zgw-main.jsonl", tokens);
	t.db.rotateThread("main", seeded.path, new Date().toISOString(), null, null);
	await t.hub.commands("main");
	const say = (words: string) => { void t.hub.sendText("main", words, src, "owner").catch(() => {}); };
	const prompts = () => t.calls.filter((c) => c.type === "prompt").map((c) => ({ message: String(c.params.message).slice(0, 12), id: c.params.clientInputId,
		answer: c.error ? String(c.error instanceof Error ? c.error.message : c.error).slice(0, 140) : c.result === undefined ? "no answer yet" : (c.result as any)?.disposition }));
	const file = () => readFileSync(seeded.path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.type === "message" && r.message?.role === "user")
		.map((r) => /MSG_\w/.exec(text(r.message.content))?.[0]).filter(Boolean);
	const shown = () => t.events.filter((e) => e.conv === "main" && (e.type === "error" || e.type === "notice")).map((e) => `${e.type}: ${String(data(e.data).message).slice(0, 110)}`);
	const until = async (test: () => boolean, ms = 30_000) => { for (const end = Date.now() + ms; !test() && Date.now() < end;) await sleep(50); return test(); };
	const ended = () => t.h.events.filter((e) => e.type === "compaction_end").length;
	return { t, say, prompts, file, shown, until, ended };
}
/** After the compaction: the refused messages sent again in their order with their own ids, as a line would do. */
async function again(r: Awaited<ReturnType<typeof mainRig>>) {
	const refused = r.t.calls.filter((c) => c.type === "prompt" && c.error); const answers = [];
	for (const c of refused) answers.push(await r.t.command<any>("prompt", c.params).then((v) => v?.disposition, (e) => `refused again: ${String(e.message).slice(0, 80)}`));
	await r.until(() => new Set(r.file()).size >= 3, 20_000); return { sentAgain: refused.length, answers, file: r.file() };
}
test("the first message starts a compaction, two more arrive during it", async () => {
	const r = await mainRig("large");
	try {
		await r.t.control("/__mode/normal?hold"); r.say("MSG_1"); await r.t.control("/__entered"); r.say("MSG_2"); r.say("MSG_3"); await sleep(1000);
		const during = r.prompts(); await r.t.control("/__release"); await r.until(() => r.ended() > 0); await sleep(3000);
		out["pre-prompt compaction"] = { during, after: r.prompts(), file: r.file(), stillPending: r.t.db.pendingMainUsers("main").length, shown: r.shown(), lineWouldDo: await again(r) };
	} finally { await r.t.control("/__release").catch(() => {}); await r.t.stop(); }
}, 180_000);
test("a manual /compact runs, three messages arrive during it", async () => {
	const r = await mainRig("small");
	try {
		await r.t.control("/__mode/normal?hold"); r.say("/compact"); await r.t.control("/__entered"); r.say("MSG_1"); r.say("MSG_2"); r.say("MSG_3"); await sleep(1000);
		const during = r.prompts(); await r.t.control("/__release"); await r.until(() => r.ended() > 0); await sleep(3000);
		out["manual compaction"] = { during, after: r.prompts(), file: r.file(), stillPending: r.t.db.pendingMainUsers("main").length, shown: r.shown(), lineWouldDo: await again(r) };
	} finally { await r.t.control("/__release").catch(() => {}); await r.t.stop(); }
}, 180_000);
test("Stop while two messages wait in the engine's queue", async () => {
	const r = await mainRig("small");
	try {
		await r.t.control("/__main/hold"); r.say("MSG_1"); await r.t.control("/__main/entered"); r.say("MSG_2"); r.say("MSG_3");
		await r.until(() => r.prompts().filter((p) => p.answer === "queued").length === 2); const queued = r.prompts();
		await r.t.hub.interrupt("main"); await r.t.control("/__main/release"); await sleep(6000);
		out["stop with two queued"] = { queued, commandsAfterStop: r.t.calls.slice(r.t.calls.findIndex((c) => c.type === "abort")).map((c) => c.type), file: r.file(), shown: r.shown(),
			modelSaw: (await r.t.requests()).map((q) => q.messages.filter((m) => m.role === "user").map((m) => /MSG_\w/.exec(text(m.content))?.[0]).filter(Boolean)) };
	} finally { await r.t.control("/__main/release").catch(() => {}); await r.t.stop(); }
}, 180_000);
