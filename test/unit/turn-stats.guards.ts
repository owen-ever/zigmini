import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as StatsModule from "../../src/turn-stats.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

interface Modules {
	readonly stats: typeof StatsModule;
	readonly storage: typeof StoreModule;
}

const measured = {
	version: 1, turnId: "turn-one", finalMessageTimestamp: 1234, finalMessageIndex: 1,
	stats: { tokensPerSecond: 20.25, modelDurationMs: 2345.6, cacheHitPercent: 50 },
} as const;

function withStore(modules: Modules, check: (store: StoreModule.Store, dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-turn-stats-"));
	const store = new modules.storage.Store(dir);
	try {
		store.createConversation("other", "Other");
		check(store, dir);
	} finally {
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "native stats reject missing fractional and nonpositive message positions",
		run: ({ stats }) => {
			for (const finalMessageIndex of [undefined, 0, -1, 1.5, Infinity, NaN, "1"]) {
				strictEqual(stats.nativeTurnStats({ ...measured, finalMessageIndex }), null);
			}
		},
	},
	{
		name: "native stats preserve numeric precision and discard unrelated metadata",
		run: ({ stats }) => {
			deepStrictEqual(stats.nativeTurnStats({ ...measured, model: "ignored", stats: { ...measured.stats, secret: "ignored" } }), measured);
		},
	},
	{
		name: "missing metrics remain absent and measured zero cache remains valid",
		run: ({ stats }) => {
			for (const partial of [{ modelDurationMs: 1 }, { tokensPerSecond: 0.01 }, { cacheHitPercent: 0 }, { cacheHitPercent: 100 }]) {
				deepStrictEqual(stats.nativeTurnStats({ ...measured, stats: partial })?.stats, partial);
			}
			strictEqual(stats.nativeTurnStats({ ...measured, stats: {} }), null);
		},
	},
	{
		name: "native stats reject invalid version identity and timestamp",
		run: ({ stats }) => {
			for (const value of [null, [], {}, { ...measured, version: 2 }, { ...measured, turnId: "" },
				{ ...measured, turnId: "a/b" }, { ...measured, turnId: "x".repeat(129) },
				...[0, -1, 1.5, Infinity, NaN, "1234"].map((finalMessageTimestamp) => ({ ...measured, finalMessageTimestamp }))]) {
				strictEqual(stats.nativeTurnStats(value), null);
			}
			strictEqual(stats.nativeTurnStarted({ version: 1, turnId: "turn-one" }), "turn-one");
			for (const value of [null, [], { version: 2, turnId: "turn-one" }, { version: 1, turnId: "" }]) {
				strictEqual(stats.nativeTurnStarted(value), null);
			}
		},
	},
	{
		name: "native stats reject nonfinite negative zero rates and invalid cache percentages",
		run: ({ stats }) => {
			for (const field of ["tokensPerSecond", "modelDurationMs"] as const) {
				for (const value of [0, -1, Infinity, -Infinity, NaN, null, "1"]) {
					strictEqual(stats.nativeTurnStats({ ...measured, stats: { [field]: value } }), null);
				}
			}
			for (const value of [-0.1, 100.1, Infinity, NaN, "50", null]) {
				strictEqual(stats.nativeTurnStats({ ...measured, stats: { cacheHitPercent: value } }), null);
			}
		},
	},
	{
		name: "persisted stats bind exact conversation session turn timestamp and answer sequence",
		run: (modules) => withStore(modules, (store) => {
			const answer = store.appendEvent("main", "message.final", {
				itemId: "answer-one", text: "answer", engineTurn: { id: "turn-one", sessionId: "native-one", messageTimestamp: 1234, messageIndex: 1 },
			});
			for (const [conv, sessionId, data] of [
				["other", "native-one", measured], ["main", "native-two", measured],
				["main", "native-one", { ...measured, turnId: "turn-two" }],
				["main", "native-one", { ...measured, finalMessageTimestamp: 1235 }],
				["main", "native-one", { ...measured, finalMessageIndex: 2 }],
			] as const) strictEqual(store.appendTurnStats(conv, sessionId, data), null);
			const saved = store.appendTurnStats("main", "native-one", measured);
			deepStrictEqual(saved?.data, { itemId: "answer-one", messageSeq: answer.seq, turnId: "turn-one", stats: measured.stats });
			strictEqual(store.eventsAfter("main", 0, -1).filter((e) => e.type === "message.stats").length, 1);
		}),
	},
	{
		name: "replayed stats remain singular after opening another storage connection",
		run: (modules) => withStore(modules, (store, dir) => {
			store.appendEvent("main", "message.final", {
				itemId: "answer-one", text: "answer", engineTurn: { id: "turn-one", sessionId: "native-one", messageTimestamp: 1234, messageIndex: 1 },
			});
			store.appendTurnStats("main", "native-one", measured);
			const resumed = new modules.storage.Store(dir);
			try {
				strictEqual(resumed.appendTurnStats("main", "native-one", measured), null);
				strictEqual(resumed.eventsAfter("main", 0, -1).filter((e) => e.type === "message.stats").length, 1);
			} finally {
				resumed.close();
			}
		}),
	},
	{
		name: "gateway-authored publications and unmatched native stats never gain a metric row",
		run: (modules) => withStore(modules, (store) => {
			store.appendEvent("main", "message.final", { text: "published work report", work_update_ids: ["update-one"] });
			store.appendEvent("main", "message.final", { itemId: "legacy-answer", text: "old answer" });
			strictEqual(store.appendTurnStats("main", "native-one", measured), null);
			strictEqual(store.eventsAfter("main", 0, -1).length, 2);
		}),
	},
	{
		name: "two conversations retain independent statistics even with identical native turn identifiers",
		run: (modules) => withStore(modules, (store) => {
			for (const conv of ["main", "other"]) {
				store.appendEvent(conv, "message.final", {
					itemId: `${conv}-answer`, text: "answer", engineTurn: { id: "turn-one", sessionId: "native-one", messageTimestamp: 1234, messageIndex: 1 },
				});
				const saved = store.appendTurnStats(conv, "native-one", measured);
				strictEqual(saved?.conv, conv);
				strictEqual(store.eventsAfter(conv, 0, -1).filter((e) => e.type === "message.stats").length, 1);
			}
		}),
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/turn-stats.ts", anchor: "export function nativeTurnStats(" },
	{ file: "src/turn-stats.ts", anchor: "export function messageTimestamp(" },
	{ file: "src/turn-stats.ts", anchor: "export function nativeTurnStarted(" },
	{ file: "src/store.ts", anchor: "\tappendTurnStats(" },
];

export async function load(srcDir: string): Promise<Modules> {
	return { stats: await import(join(srcDir, "turn-stats.ts")), storage: await import(join(srcDir, "store.ts")) };
}
