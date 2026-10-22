import { deepStrictEqual, strictEqual, ok } from "node:assert/strict";
import { ANCHOR, DIRECTION, LOCAL, OPAQUE, load, PATCH } from "../fixtures/engine-compaction-intent.ts";
import type { Modules, Scenario } from "../fixtures/engine-compaction-intent.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
export { load };
type Observation = Awaited<ReturnType<Modules["run"]>>;
const occurrences = (text: string, value: string) => text.split(value).length - 1;
function preserved(result: Observation, kind: string): void {
	strictEqual(result.accepted, false);
	strictEqual(result.failure?.kind, kind);
	deepStrictEqual(result.after, result.before);
	deepStrictEqual(result.sourceAfter, result.sourceBefore);
	deepStrictEqual(result.counts, { invalidate: 0, success: 0 });
}
const success = (result: Observation) => {
	strictEqual(result.accepted, true);
	strictEqual(result.counts.invalidate, 1);
	for (const entry of result.sourceBefore) deepStrictEqual(result.sourceAfter.find((source) => source.id === entry.id), entry);
};
export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "actual whole-turn geometry preserves original intent through convertToLlm", run: async (modules) => {
		const result = await modules.run({ whole: true });
		success(result);
		ok(result.geometry && "split" in result.geometry);
		strictEqual(result.geometry.split, false);
		strictEqual(occurrences(result.result?.summary ?? "", ANCHOR), 1);
		ok(JSON.stringify(result.payload).includes("PUBLIC_END_72"));
	} },
	...[2048, 8192, 22000].flatMap((keep) => ["default", "turn_prefix", "update"].map((variant) => ({
		name: `full original intent survives actual ${variant} and keep ${keep}`,
		run: async (modules: Modules) => {
			const result = await modules.run({ keep, variant });
			success(result);
			ok(Buffer.byteLength(ANCHOR) > 4096);
			ok(Buffer.byteLength(result.result?.details.taskIntent ?? "") <= 4096);
			strictEqual(occurrences(result.result?.summary ?? "", ANCHOR), 1);
			strictEqual(occurrences(JSON.stringify(result.llm).replaceAll("\\n", "\n"), ANCHOR), 1);
			strictEqual(occurrences(result.llm.map((message) => typeof message.content === "string" ? message.content : message.content.map((block) => block.text ?? "").join("\n")).join("\n"), "<task-intent>"), 1);
		},
	}))),
	{ name: "latest direction and answer-local restriction are distinct in the stored and outbound handoff", run: async (modules) => {
		const result = await modules.run();
		success(result);
		ok(result.result?.summary.includes(DIRECTION));
		ok(result.result?.summary.includes(LOCAL));
		const sent = result.requests.flatMap((request) => request.messages).map((message) => JSON.stringify(message.content)).join("\n");
		ok(sent.includes("PUBLIC_ATLAS_71") && sent.includes("PUBLIC_BEACON_74"));
		ok(JSON.stringify(result.payload).includes("PUBLIC_BEACON_74"));
	} },
	{ name: "restart and repeated summary keep the full body anchor rather than capped metadata", run: async (modules) => {
		const first = await modules.run();
		success(first);
		const second = await modules.run({ entries: first.sourceAfter, keep: 2048, response: `<summary>Public repeated handoff. ${DIRECTION}</summary>` });
		success(second);
		strictEqual(occurrences(second.result?.summary ?? "", ANCHOR), 1);
		ok(second.result?.summary.includes("PUBLIC_END_72"));
		strictEqual(second.requests[0]?.purpose, "auxiliary");
		const control = second.requests[0]?.messages.at(-1);
		const controlText = typeof control?.content === "string" ? control.content : control?.content.map((block) => block.text ?? "").join("\n") ?? "";
		const anchors = [...controlText.matchAll(/<task-intent>([\s\S]*?)<\/task-intent>/g)].map((match) => match[1]?.trim())
			.filter((text) => text?.includes("PUBLIC_END_72"));
		ok(anchors.length > 0);
		for (const anchor of anchors) strictEqual(anchor, ANCHOR);
	} },
	{ name: "altered inherited model anchor is terminal and preserves old records", run: async (modules) => {
		const first = await modules.run();
		preserved(await modules.run({ entries: first.sourceAfter, response: "<task-intent>PUBLIC_CHANGED_76</task-intent><summary>Public body</summary>" }), "incomplete");
	} },
	{ name: "duplicate equal model anchors store one protected block", run: async (modules) => {
		const result = await modules.run({ response: `<task-intent>${ANCHOR}</task-intent><task-intent>${ANCHOR}</task-intent><summary>Public body</summary>` });
		success(result);
		strictEqual(occurrences(result.result?.summary ?? "", ANCHOR), 1);
	} },
	...([
		{ name: "empty parsed body", response: `<task-intent>${ANCHOR}</task-intent><summary> </summary>`, kind: "empty" },
		{ name: "length", stop: "length", kind: "incomplete" },
		{ name: "partial", stop: "error", kind: "provider" },
		{ name: "oversize body", response: "<summary>" + "public oversized ".repeat(100000) + "</summary>", kind: "context_budget" },
		{ name: "full protection exceeds physical model budget", finalWindow: 17000, kind: "context_budget" },
	] satisfies readonly (Scenario & { readonly name: string; readonly kind: string })[]).map(({ name, kind, ...scenario }) => ({
		name: `${name} candidate is rejected without context deletion`,
		run: async (modules: Modules) => preserved(await modules.run(scenario), kind),
	})),
	...(["endpoint", "v2", "websocket"] as const).flatMap((remote) => [false, true].map((observed) => ({
		name: `native ${remote} keeps opaque bytes and post-rewrite provenance with observed=${observed}`,
		run: async (modules: Modules) => {
			const result = await modules.run({ remote, observed });
			success(result);
			strictEqual(result.remoteDispatches, 1);
			strictEqual(result.textDispatches, 0);
			ok(result.payload.input.some((item) => JSON.stringify(item) === JSON.stringify(result.encrypted)));
			strictEqual(occurrences(JSON.stringify(result.payload), OPAQUE), 1);
			ok(JSON.stringify(result.payload).includes("PUBLIC_ATLAS_71"));
			ok(JSON.stringify(result.payload).includes("PUBLIC_BEACON_74"));
			strictEqual(occurrences(JSON.stringify(result.payload), "PUBLIC_ATLAS_71"), 1);
			const sourceTexts = result.payload.input.flatMap((item) => "content" in item && Array.isArray(item.content)
				? item.content.filter((block) => block.type === "input_text").map((block) => String(block.text)) : []);
			const protectedText = sourceTexts.find((text) => text.includes("<source-user-text>\n"));
			ok(protectedText);
			const sourceJson = protectedText.split("<source-user-text>\n")[1]?.split("\n</source-user-text>")[0];
			ok(sourceJson);
			const sources: readonly { readonly id: string; readonly text: string }[] = JSON.parse(sourceJson);
			strictEqual(sources.find((source) => source.id === "public-source-1")?.text, ANCHOR);
			strictEqual(sources.find((source) => source.id === "public-source-3")?.text, DIRECTION);
			strictEqual(result.result?.details.requestedModel, "gpt-5.6-luna");
			strictEqual(result.result?.details.selectionMode, "auto");
			strictEqual(result.result?.details.observedModel, observed ? "public-observed-model" : undefined);
			if (remote !== "endpoint") strictEqual(result.requests[0]?.purpose, "auxiliary");
		},
	}))),
	{ name: "native retained source block is ID matched instead of duplicated in final protection", run: async (modules) => {
		const result = await modules.run({ remote: "endpoint", retained: true });
		success(result);
		strictEqual(occurrences(JSON.stringify(result.payload), "PUBLIC_ATLAS_71"), 1);
		strictEqual(result.result?.details.intentProtection?.sources.filter((source) => source.id === "public-source-1").length, 1);
	} },
	{ name: "native restart and recompaction deduplicate source IDs and retain full prior normal intent", run: async (modules) => {
		const text = await modules.run();
		const first = await modules.run({ entries: text.sourceAfter, remote: "endpoint" });
		success(first);
		const second = await modules.run({ entries: first.sourceAfter, remote: "endpoint" });
		success(second);
		strictEqual(occurrences(second.result?.summary ?? "", `<task-intent>\n${ANCHOR}\n</task-intent>`), 1);
		const ids = second.result?.details.intentProtection?.sources.map((source) => source.id) ?? [];
		strictEqual(ids.length, new Set(ids).size);
		strictEqual(occurrences(JSON.stringify(second.payload), OPAQUE), 1);
		const texts = second.payload.input.filter((item) => "role" in item && item.role === "user");
		strictEqual(texts.length, 1);
	} },
	...(["endpoint", "v2", "websocket"] as const).map((remote) => ({
		name: `native ${remote} after a normal checkpoint retains exactly one full body anchor`,
		run: async (modules: Modules) => {
			const normal = await modules.run();
			const result = await modules.run({ remote, entries: normal.sourceAfter });
			success(result);
			const wire = JSON.stringify(result.payload);
			strictEqual(occurrences(wire, "<task-intent>"), 1);
			strictEqual(occurrences(wire, OPAQUE), 1);
			strictEqual(occurrences(result.result?.summary ?? "", ANCHOR), 1);
		},
	})),
	{ name: "source-ID equality alone cannot discard a transformed retained user item", run: async (modules) => {
		const result = await modules.run({ remote: "websocket", alteredSource: true });
		success(result);
		strictEqual(occurrences(JSON.stringify(result.payload), "PUBLIC_TRANSFORMED_77"), 1);
		strictEqual(occurrences(JSON.stringify(result.payload), "PUBLIC_ATLAS_71"), 1);
	} },
	{ name: "equal text without source identity cannot discard a foreign retained user item", run: async (modules) => {
		const result = await modules.run({ remote: "endpoint", unprovenRetained: true });
		success(result);
		const foreign = result.payload.input.find((item) => "id" in item && item.id === "msg_public_other");
		deepStrictEqual(foreign, { type: "message", role: "user", id: "msg_public_other", content: [{ type: "input_text", text: ANCHOR }] });
		strictEqual(occurrences(JSON.stringify(result.payload), "PUBLIC_ATLAS_71"), 2);
		strictEqual(result.result?.details.intentProtection?.sources.filter((source) => source.id === "public-source-1").length, 1);
	} },
	...(["quota", "malformed", "timeout"] as const).map((remoteFailure) => ({
		name: `native after-dispatch ${remoteFailure} never dispatches text`,
		run: async (modules: Modules) => {
			const result = await modules.run({ remote: "endpoint", remoteFailure });
			preserved(result, remoteFailure === "malformed" ? "provider" : remoteFailure);
			strictEqual(result.remoteDispatches, 1);
			strictEqual(result.textDispatches, 0);
		},
	})),
	{ name: "native protection alone overflows before dispatch and only permitted text is considered", run: async (modules) => {
		const result = await modules.run({ remote: "endpoint", protectionOverflow: true });
		preserved(result, "context_budget");
		strictEqual(result.remoteDispatches, 0);
	} },
	{ name: "actual native envelope and protection size participate in physical model final fit", run: async (modules) => {
		const result = await modules.run({ remote: "endpoint", envelopeRepeats: 100000 });
		preserved(result, "context_budget");
		strictEqual(result.remoteDispatches, 1);
		strictEqual(result.textDispatches, 0);
	} },
	{ name: "native pending input remains exactly once after common apply", run: async (modules) => {
		const result = await modules.run({ remote: "endpoint", pending: true });
		success(result);
		strictEqual(result.after.filter((message) => JSON.stringify(message).includes("PUBLIC_PENDING_75")).length, 1);
		strictEqual(occurrences(JSON.stringify(result.payload), "PUBLIC_PENDING_75"), 1);
	} },
	{ name: "native final fit includes large pending input without losing its identity", run: async (modules) => {
		const result = await modules.run({ remote: "endpoint", pending: true, pendingRepeats: 150000 });
		strictEqual(result.accepted, false);
		strictEqual(result.failure?.kind, "context_budget");
		deepStrictEqual(result.after.slice(0, result.before.length), result.before);
		strictEqual(result.after.filter((message) => JSON.stringify(message).includes("PUBLIC_PENDING_75")).length, 1);
		deepStrictEqual(result.sourceAfter, result.sourceBefore);
		deepStrictEqual(result.counts, { invalidate: 0, success: 0 });
	} },
	{ name: "native source provenance survives reopening without summarized source entries", run: async (modules) => {
		const first = await modules.run({ remote: "endpoint" });
		success(first);
		const last = first.sourceAfter.at(-1);
		ok(last?.type === "compaction");
		const retainedAt = first.sourceAfter.findIndex((entry) => entry.id === last.firstKeptEntryId);
		const reopened = first.sourceAfter.slice(retainedAt);
		const second = await modules.run({ remote: "endpoint", entries: reopened });
		success(second);
		strictEqual(second.result?.details.intentProtection?.sources.filter((source) => source.id === "public-source-1").length, 1);
		strictEqual(occurrences(JSON.stringify(second.payload), "PUBLIC_ATLAS_71"), 1);
		const previousIds = first.result?.details.intentProtection?.sources.map((source) => source.id) ?? [];
		deepStrictEqual(second.result?.details.intentProtection?.sources.slice(0, previousIds.length).map((source) => source.id), previousIds);
	} },
];
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+        if (inheritedIntent &&", lines: 2 },
	{ file: PATCH, anchor: "+        const taskIntent = inheritedIntent ??", lines: 1 },
	{ file: PATCH, anchor: "+    if (model && protectionTokens >", lines: 2 },
	{ file: PATCH, anchor: "+    const budgetMessages = remote ?", lines: 5 },
	{ file: PATCH, anchor: "+        if (protection.sources.some", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "intent-choice", pattern: /\?\? parsedSummary\.taskIntent/g, replace: () => "&& parsedSummary.taskIntent" },
	{ name: "final-fit-input", pattern: /\.\.\.protectedRemoteInput\(remote\.replacementInput, remote\.intentProtection\)/g, replace: () => "...[]" },
	{ name: "source-proof", pattern: /source\.id === item\.__senpiCompactionSourceId && source\.text === text/g, replace: () => "source.id === item.__senpiCompactionSourceId" },
];
