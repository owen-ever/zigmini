// Bug 718, fifth place: real engine and the gateway's own Hub (test/contract/agent-compaction.harness.ts), isolated homes, fake model.
// A finished work wakes main. One message is sent in the moment the notice was written, a second one once the notice's turn runs.
// usage: OUT=<file.json> [ROUNDS=5] bun test ./<this file> --timeout 600000
// For the "before", copy this file to the same path in a tree of dev 4b36e55ee and set BEFORE=1 there: it records and expects nothing.
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, expect, test } from "bun:test";
import { agentRig, data, text } from "../../../../test/contract/agent-compaction.harness.ts";
import { seedCompaction } from "../../../../test/fixtures/compaction-policy.ts";

const ROUNDS = Number(process.env.ROUNDS ?? 5), rows: Record<string, unknown>[] = [];
afterAll(() => writeFileSync(process.env.OUT!, `${JSON.stringify(rows, null, 1)}\n`));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (holds: () => boolean, ms = 30_000) => { for (const end = Date.now() + ms; !holds() && Date.now() < end;) await sleep(1); return holds(); };

test("messages sent while a work notice starts main's turn", async () => {
	for (let round = 0; round < ROUNDS; round++) {
		const t = await agentRig();
		try {
			const seeded = await seedCompaction(t.h, "zgw-main.jsonl", 40_000);
			t.db.rotateThread("main", seeded.path, new Date().toISOString(), null, null);
			await t.hub.commands("main");
			const say = (words: string) => { void t.hub.sendText("main", words, { channel: "web", adapter: "bug718" }, "owner").catch(() => {}); return Date.now(); };
			const starts = () => t.h.events.filter((event) => event.type === "agent_start").length;
			const prompts = () => t.calls.filter((call) => call.type === "prompt").map((call) => ({ message: String(call.params.message).slice(0, 5),
				answer: call.error ? String(call.error).slice(0, 120) : call.result === undefined ? "no answer yet" : (call.result as { disposition?: string }).disposition }));
			const file = () => readFileSync(seeded.path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
				.filter((entry) => entry.type === "message" && entry.message?.role === "user").map((entry) => /MSG_\w/.exec(text(entry.message.content))?.[0]).filter(Boolean);
			await t.control("/__main/hold");
			const { work, command } = t.db.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: t.h.workDir, sessionPath: "/sessions/w.jsonl",
				requestKey: `start-${round}`, sourceSessionPath: seeded.path, payload: { instructions: "go" } });
			t.db.recordWorkUpdate(work.id, { sourceKey: "done", kind: "completed", commandSeq: command.seq, summary: "done", details: {} });
			const before = starts();
			void t.hub.notifyWorkUpdates("main");
			await until(() => t.calls.some((call) => call.type === "send_custom_message"));
			const first = say("MSG_1");
			await until(() => starts() > before);
			const turnStartedAfterMs = Date.now() - first;
			say("MSG_2");
			// Longer than the line's answer limit, so a wrong "receipt unknown" would show.
			await sleep(12_000);
			const during = prompts();
			await t.control("/__main/release");
			await until(() => new Set(file()).size >= 2, 60_000);
			rows.push({ round, turnStartedAfterMs, whileTheNoticeRuns: during, after: prompts(), file: file(),
				shown: t.events.filter((event) => event.conv === "main" && (event.type === "error" || event.type === "notice"))
					.map((event) => `${event.type}: ${String(data(event.data).kind ?? data(event.data).message).slice(0, 110)}`) });
			console.log("ROW", JSON.stringify(rows.at(-1)));
			if (process.env.BEFORE) continue;
			expect(file()).toEqual(["MSG_1", "MSG_2"]);
			expect(during.map((prompt) => prompt.answer)).toEqual(["queued", "queued"]);
			expect(t.events.filter((event) => event.type === "notice" && data(event.data).kind === "user-input-receipt-unknown")).toEqual([]);
		} finally {
			await t.control("/__main/release").catch(() => {});
			await t.stop();
		}
	}
}, 600_000);
