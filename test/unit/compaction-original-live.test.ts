import { expect, test } from "bun:test";
import { LiveBudget, LiveFailure, parseLiveArgs } from "../fixtures/compaction-live.ts";
import { LiveObserver } from "../fixtures/compaction-live-boundaries.ts";
import { gatewayPrompt, ORIGINAL_357, REGION_OPEN, regionCounts, ROUND1, ROUND2, runOriginal357Sequence,
	STEERING_357, type OriginalInputV1, type OriginalLiveDriver } from "../fixtures/compaction-live-original.ts";

// 357 plan todo 7: the original357 state machine against a fake provider (no network). Sends go through the real
// LiveBudget admissions and the real LiveObserver payload receipt, so the limits and region counts are the live ones.

const ARGS = ["--provider", "chatgpt-subscription", "--max-dispatches", "6", "--max-queries", "6", "--deadline-ms", "360000",
	"--max-input-tokens", "60000", "--evidence-dir", "public-evidence", "--scenario", "original357"];
const scenarioOptions = (overrides: Record<string, number> = {}) => ({ ...parseLiveArgs(ARGS, "public-candidate"), ...overrides });

type Fault = "hidden-send" | "lost-record" | "lost-payload-region" | "interrupt";
type Entry = Record<string, unknown>;

const render = (stored: unknown) => {
	const value = stored as { revision: number; records: Entry[] };
	return `${REGION_OPEN}${value.revision}" digest="public">\n${value.records.map((row) => JSON.stringify(row)).join("\n")}\n</protected-original>\n\n`;
};

function fakeRun(fault?: Fault, overrides: Record<string, number> = {}) {
	const budget = new LiveBudget(scenarioOptions(overrides), () => 0);
	const observer = new LiveObserver(budget);
	const controller = new AbortController();
	const entries: Entry[] = [];
	let sent = 0, closes = 0, compactions = 0, followups = 0;
	const send = (messages: unknown[]) => {
		budget.dispatch(budget.options.provider);
		budget.query();
		observer.payload({ model: "public-model", input: messages }, "offline-fake-provider");
		sent++;
	};
	const lastCompaction = () => entries.map((entry) => entry.type).lastIndexOf("compaction");
	const context = () => {
		const latest = entries[lastCompaction()];
		const tail = entries.slice(lastCompaction() + 1)
			.map((entry) => ({ role: (entry.message as Entry).role, content: (entry.message as Entry).content }));
		return latest && fault !== "lost-payload-region" ? [{ role: "user", content: [{ type: "input_text", text: latest.summary }] }, ...tail] : tail;
	};
	const driver: OriginalLiveDriver = {
		async prompt(text, params) {
			if (controller.signal.aborted) throw controller.signal.reason;
			const receipt = params.originalInput as OriginalInputV1;
			expect(receipt.inputId).toBe(params.clientInputId as string);
			entries.push({ type: "message", message: { role: "user", content: text }, originalInput: receipt });
			send(context());
			const followup = text.startsWith("Check ");
			if (followup) followups++;
			if (fault === "hidden-send" && followups === 2) send(context());
			const answer = followup ? JSON.stringify(followups === 1 ? ROUND1 : ROUND2) : "ACK";
			entries.push({ type: "message", message: { role: "assistant", content: answer } });
			return answer;
		},
		prepare() { observer.phase = "compact"; return {}; },
		inspect() {
			const start = lastCompaction() + 1;
			return { summarized: entries.slice(start, -1), retained: entries.slice(-1), inputTokens: 100 };
		},
		async compact() {
			send(context());
			compactions++;
			if (fault === "interrupt" && compactions === 2) {
				controller.abort(new LiveFailure("interrupted"));
				throw controller.signal.reason;
			}
			let records = entries.filter((entry) => entry.originalInput !== undefined).map((entry, index) => {
				const receipt = entry.originalInput as OriginalInputV1;
				return { order: index + 1, origin: receipt.origin, inputId: receipt.inputId, textBlocks: [...receipt.textBlocks] };
			});
			if (fault === "lost-record" && compactions === 2) records = records.slice(0, -1);
			const stored = { revision: compactions, records, digest: "public" };
			entries.push({ type: "compaction", summary: `${render(stored)}model summary`, details: { protectedOriginal: stored } });
			observer.phase = "continuation";
		},
		entries: () => structuredClone(entries),
		render,
		async close() { closes++; await observer.close(); },
	};
	const report: Record<string, unknown> = {};
	return { budget, observer, report, run: () => runOriginal357Sequence(driver, budget, observer, report),
		get counts() { return { sent, closes, compactions, followups }; } };
}

test("original357 runs the fixed sequence in exactly six admitted sends and proves both regions", async () => {
	// Given a fake provider behind the real admissions; when the scenario runs, then both rounds pass in six sends.
	const fake = fakeRun();
	await fake.run();
	expect(fake.counts).toEqual({ sent: 6, closes: 1, compactions: 2, followups: 2 });
	expect({ dispatches: fake.budget.dispatches, queries: fake.budget.queries, exhausted: fake.budget.exhausted })
		.toEqual({ dispatches: 6, queries: 6, exhausted: null });
	const rounds = fake.report.rounds as { stored: { records: number }; answer: { exact: boolean }; finalRequest: { regionCount: number } }[];
	expect(rounds.map((row) => [row.stored.records, row.answer.exact, row.finalRequest.regionCount])).toEqual([[1, true, 1], [3, true, 1]]);
	expect(JSON.stringify(fake.report)).not.toContain(ROUND2.goal);
	expect(fake.budget.inputTotal).toBeGreaterThan(0);
});

test("a hidden seventh send is refused before it starts and cleanup runs", async () => {
	const fake = fakeRun("hidden-send");
	await expect(fake.run()).rejects.toThrow("dispatch_budget");
	expect(fake.counts.sent).toBe(6);
	expect(fake.budget.dispatches).toBe(6);
	expect(fake.budget.exhausted).toBe("dispatch");
	expect(fake.counts.closes).toBe(1);
});

test("a stored region that lost a receipted original fails closed", async () => {
	const fake = fakeRun("lost-record");
	await expect(fake.run()).rejects.toThrow("region_records_not_byte_equal");
	expect(fake.counts).toMatchObject({ sent: 5, closes: 1, compactions: 2 });
});

test("a final provider request without the region fails closed", async () => {
	const fake = fakeRun("lost-payload-region");
	await expect(fake.run()).rejects.toThrow("final_request_region_not_once");
	expect(fake.counts).toMatchObject({ sent: 3, closes: 1, followups: 1 });
});

test("an interruption stops the sequence without another send and cleanup runs", async () => {
	const fake = fakeRun("interrupt");
	await expect(fake.run()).rejects.toThrow("interrupted");
	expect(fake.counts).toEqual({ sent: 5, closes: 1, compactions: 2, followups: 1 });
});

test("cumulative input tokens are refused before the request that would exceed them", async () => {
	const fake = fakeRun(undefined, { maxInputTokens: 300 });
	await expect(fake.run()).rejects.toThrow("input_total_budget");
	expect(fake.budget.exhausted).toBe("input");
	expect(fake.budget.inputTotal).toBeLessThanOrEqual(300);
	expect(fake.counts.closes).toBe(1);
});

test("Claude SDK HTTP admission refuses the seventh request; the default scenario is unchanged", () => {
	const budget = new LiveBudget(scenarioOptions(), () => 0);
	for (let i = 0; i < 6; i++) budget.httpStart();
	expect(() => budget.httpStart()).toThrow("http_budget");
	expect(budget.http).toBe(6);
	const plain = parseLiveArgs(ARGS.slice(0, -2), "public-candidate");
	expect("scenario" in plain).toBe(false);
	const unbounded = new LiveBudget(plain, () => 0);
	for (let i = 0; i < 8; i++) { unbounded.httpStart(); unbounded.charge(1_000_000); }
	expect({ http: unbounded.http, inputTotal: unbounded.inputTotal }).toEqual({ http: 0, inputTotal: 0 });
	expect(() => parseLiveArgs([...ARGS.slice(0, -1), "other"], "public-candidate")).toThrow("invalid_scenario");
});

test("receipts match the gateway shape and region counting is structural", () => {
	const { params, receipt } = gatewayPrompt(ORIGINAL_357, 1);
	expect(receipt).toEqual({ version: 1, inputId: params.clientInputId, origin: "human", receiptId: "zgw:message:1", textBlocks: [ORIGINAL_357] });
	const region = render({ revision: 2, records: [{ order: 1, textBlocks: [STEERING_357] }] });
	expect(regionCounts({ input: [{ text: `prefix ${region}` }, { text: "no region" }] }, region)).toEqual({ regionCount: 1, openCount: 1 });
	expect(regionCounts({ a: region, b: [region] }, region)).toEqual({ regionCount: 2, openCount: 2 });
	expect(regionCounts({ a: region.slice(0, -3) }, region)).toEqual({ regionCount: 0, openCount: 1 });
});
