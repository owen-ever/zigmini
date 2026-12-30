// Work 5417268e: how long the first page of a work's conversation takes, and what it reads and keeps in memory. Usage: bun measure-session.ts <scratch folder>
import { closeSync, openSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { defaultChecker } from "../../../src/security-check.ts";
import { readWorkChatPage } from "../../../src/work-chat.ts";

const folder = process.argv[2]!, SIZE = 200 * 1024 * 1024;
const text = "The quick brown fox reads one more file and writes down what it found. ".repeat(110);
/** usual: questions, answers and tool results of 8 KB. sparse: only every 5000th entry is one the page shows. */
function write(path: string, shown: (n: number) => boolean): void {
	const fd = openSync(path, "w");
	let size = 0, parentId: string | null = null, n = 0;
	for (; size < SIZE; n++) {
		const id = `e${n}`, timestamp = new Date(1_800_000_000_000 + n * 1000).toISOString();
		const entry = !shown(n) ? { type: "custom", id, parentId, timestamp, customType: "note", data: { text } }
			: n % 2 ? { type: "message", id, parentId, timestamp, message: { role: "toolResult", toolCallId: `t${n - 1}`, toolName: "read", content: [{ type: "text", text }], isError: false } }
			: { type: "message", id, parentId, timestamp, message: { role: "assistant", content: [{ type: "text", text: `Step ${n}` }, { type: "toolCall", id: `t${n}`, name: "read", arguments: { path: "a.txt" } }] } };
		size += writeSync(fd, JSON.stringify(entry) + "\n");
		parentId = id;
	}
	closeSync(fd);
}
const privacy = { checker: defaultChecker(), home: "/home/somebody" };
privacy.checker.runtimeOccurrences(["warm"]);
for (const [name, shown] of [["usual", () => true], ["sparse", (n: number) => n % 5000 < 2]] as const) {
	const path = join(folder, `measure-${name}.jsonl`);
	write(path, shown);
	try {
		Bun.gc(true);
		let before: string | null = null;
		for (const page of ["first", "older"]) {
			let bytes = 0, reads = 0;
			const rss = process.memoryUsage().rss, began = performance.now();
			const answer = readWorkChatPage(path, privacy, before, ((fd: number, buffer: Buffer, ...rest: [number, number, number]) => {
				const got = (require("node:fs") as typeof import("node:fs")).readSync(fd, buffer, ...rest);
				bytes += got; reads++;
				return got;
			}) as never);
			console.log(JSON.stringify({ session: name, page, fileMiB: Math.round(statSync(path).size / 1048576), ms: Number((performance.now() - began).toFixed(1)), rows: answer.rows.length,
				readMiB: Number((bytes / 1048576).toFixed(2)), reads, rssGrowthMiB: Number(((process.memoryUsage().rss - rss) / 1048576).toFixed(1)), answerKiB: Math.round(JSON.stringify(answer).length / 1024), more: answer.before !== null }));
			before = answer.before;
			if (!before) break;
		}
	} finally { rmSync(path); }
}
