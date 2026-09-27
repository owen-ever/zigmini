import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { TranscriptLog } from "../../src/transcript.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-transcript-"));
	dirs.push(dir);
	return dir;
}

const read = (file: string) =>
	readFileSync(file, "utf8")
		.trim()
		.split("\n")
		.map((l) => JSON.parse(l));

describe("TranscriptLog", () => {
	test("lines go to <conv>/<local date>.jsonl in the configured time zone", () => {
		const dir = tmp();
		const log = new TranscriptLog(dir, "Asia/Seoul");
		log.append({ ts: "2026-09-26T15:30:00.000Z", conv: "main", role: "user", text: "자정 넘어서", session: "/s/a.jsonl" });
		expect(readdirSync(join(dir, "main"))).toEqual(["2026-09-27.jsonl"]);
		expect(read(join(dir, "main", "2026-09-27.jsonl"))).toEqual([{ ts: "2026-09-26T15:30:00.000Z", conv: "main", role: "user", text: "자정 넘어서", session: "/s/a.jsonl" }]);
	});

	test("backfill writes the stored history once, following the session each line belonged to", () => {
		const data = tmp();
		const store = new Store(data);
		store.createConversation("main", "main");
		store.appendEvent("main", "conversation.thread", { threadId: "/s/one.jsonl" });
		store.appendEvent("main", "message.user", { text: "질문", src: { channel: "web" }, trust: "owner" });
		store.appendEvent("main", "progress.update", { itemId: "t1" });
		store.appendEvent("main", "message.final", { itemId: "m1", text: "답" });
		store.appendEvent("main", "session.rotated", { reason: "age", from: "/s/one.jsonl", to: "/s/two.jsonl" });
		store.appendEvent("main", "conversation.thread", { threadId: "/s/two.jsonl" });
		store.appendEvent("main", "message.user", { text: "다음" });
		const dir = join(data, "transcripts");
		const log = new TranscriptLog(dir, "Asia/Seoul");
		expect(log.backfill(store)).toBe(4);
		expect(log.backfill(store)).toBe(0);
		const file = readdirSync(join(dir, "main"))[0] ?? "";
		const lines = read(join(dir, "main", file));
		expect(lines.map((l) => [l.role, l.session])).toEqual([
			["user", "/s/one.jsonl"],
			["assistant", "/s/one.jsonl"],
			["system", "/s/one.jsonl"],
			["user", "/s/two.jsonl"],
		]);
		expect(lines[0]).toMatchObject({ text: "질문", src: { channel: "web" }, trust: "owner" });
	});
});
