import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { captureOriginalInputs } from "../fixtures/compaction-original-input.ts";
import { startHarness } from "./harness.ts";

// 357 C1 (plan todo 6, R-17): the gateway's own receipt reaches the built zgw.8 engine over real RPC. The gateway half is the
// real Hub and Store over the recording capture (test/fixtures/compaction-original-input.ts); the engine half is the
// contract harness bridge and engine with a temp session file and the local scripted HTTP model (no network, no paid model).

type Entry = { type: string; id: string; message?: { role: string }; originalInput?: unknown; summary?: string;
	details?: { protectedOriginal?: { revision: number; records: { order: number; origin: string; inputId: string; textBlocks: string[] }[] } } };

const TEXT = "  keep <b>this</b> exact:\r\n원문 그대로 \u{1F9EA}\n" + "line of the original request\n".repeat(80) + "  ";
const OPEN = '<protected-original version="1"';
const CLOSE = "</protected-original>";

async function gatewayPrompt(): Promise<Record<string, unknown>> {
	const dir = mkdtempSync(join(tmpdir(), "zgw357-c1-gateway-"));
	const store = new Store(dir);
	const capture = captureOriginalInputs({ protection: 1 });
	const rpc = Object.assign(new OmoClient("ws://127.0.0.1:1", "fixture", { onEvent() {}, onStatus() {} }), { command: capture.command });
	const hub = new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "ko", rotation: { freshSessionCompactionFailures: 1 } },
		() => {});
	hub.attachOmo(rpc as never);
	try {
		if (!store.getConversation("main")) store.createConversation("main", "main");
		await hub.onOmoStatus("ready");
		await hub.sendText("main", TEXT, { channel: "web", adapter: "c1" }, "owner");
		const prompt = capture.prompts()[0];
		if (!prompt) throw new Error("c1_gateway_prompt_missing");
		return prompt;
	} finally {
		await hub.onOmoStatus("disconnected");
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const count = (text: string, part: string) => text.split(part).length - 1;

test("C1: a gateway-receipted input is stored, protected by compaction and sent once in the next provider request", async () => {
	// Given: the exact prompt the gateway sends for an accepted owner message (body trimmed, receipt beside clientInputId).
	const prompt = await gatewayPrompt();
	const receipt = prompt.originalInput as { version: number; inputId: string; origin: string; receiptId: string; textBlocks: string[] };
	expect(receipt).toMatchObject({ version: 1, origin: "human", inputId: prompt.clientInputId, textBlocks: [TEXT.trim()] });
	const h = await startHarness({ compactionSettings: { keepRecentTokens: 64, speculativeEnabled: false, idleCompactionEnabled: false } });
	try {
		const sessionPath = join(h.sessionDir, "c1-original.jsonl");
		const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath, cwd: h.workDir });
		expect(await h.omo.command("get_state", { sessionId })).toMatchObject({ originalInputProtectionVersion: 1 });
		const entries = () => readFileSync(sessionPath, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Entry);
		const turn = async (params: Record<string, unknown>, label: string) => {
			const mark = h.events.length;
			const ended = h.waitForEvent(label, (event) => event.sessionId === sessionId && h.events.indexOf(event) >= mark && event.type === "agent_end", 60_000);
			await h.omo.command("prompt", { ...params, sessionId });
			await ended;
		};

		// When: the engine runs that prompt.
		await turn(prompt, "receipted turn");
		// Then: the session file's user entry carries the receipt, byte for byte.
		const users = entries().filter((entry) => entry.type === "message" && entry.message?.role === "user");
		expect(users.map((entry) => entry.originalInput ?? null)).toEqual([receipt]);
		await turn({ message: "a short follow-up kept after the cut", clientInputId: crypto.randomUUID() }, "follow-up turn");

		// When: a manual compaction runs (the scripted model answers the summary request).
		const mark = h.events.length;
		const ended = h.waitForEvent("compaction end", (event) => event.sessionId === sessionId && h.events.indexOf(event) >= mark && event.type === "compaction_end", 60_000);
		await h.omo.command("compact", { sessionId });
		expect(await ended).toMatchObject({ accepted: true });
		// Then: the stored checkpoint starts with the code-owned region and records the receipt as the only original.
		const checkpoints = entries().filter((entry) => entry.type === "compaction");
		expect(checkpoints).toHaveLength(1);
		const [checkpoint] = checkpoints;
		expect(checkpoint!.details?.protectedOriginal).toMatchObject({ revision: 1,
			records: [{ order: 1, origin: "human", inputId: receipt.inputId, textBlocks: receipt.textBlocks }] });
		const summary = checkpoint!.summary ?? "";
		expect(summary.startsWith(OPEN)).toBe(true);
		const region = summary.slice(0, summary.indexOf(CLOSE) + CLOSE.length);
		expect(count(summary, OPEN)).toBe(1);
		const record = region.split("\n").find((line) => line.startsWith("{"));
		expect((JSON.parse(record ?? "null") as { textBlocks: string[] }).textBlocks).toEqual(receipt.textBlocks);

		// When: the next turn runs on the compacted context.
		const before = h.fakeModelRequests().length;
		await turn({ message: "continue with the next step", clientInputId: crypto.randomUUID() }, "next turn");
		// Then: the provider request carries the region exactly once and whole.
		const next = h.fakeModelRequests().slice(before);
		expect(next).toHaveLength(1);
		const sent = next[0]!.userMessages.join("\n");
		expect({ regions: count(sent, OPEN), whole: count(sent, region) }).toEqual({ regions: 1, whole: 1 });
		console.log("C1_ORIGINAL", JSON.stringify({ receiptStored: true, checkpointRevision: 1, regionBytes: Buffer.byteLength(region),
			providerRequests: h.fakeModelRequests().length, regionsInNextRequest: 1, network: false }));
	} finally { await h.stop(); }
}, 180_000);
