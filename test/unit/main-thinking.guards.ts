import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { B, main, Y, scoped, wire } from "./agent-model-web.guards.ts";

export { load } from "./agent-model-web.guards.ts";

const offered = { ...main, thinkingLevels: ["high", "medium", "low"] };
export const GUARDS: readonly Guard<string>[] = [
	{ name: "main shows only a useful choice and keeps engine order", async run(app) {
		const rig = wire(app, "main");
		await rig.read(offered);
		deepStrictEqual(rig.thinking.options.map(option => option.value), offered.thinkingLevels);
		strictEqual(rig.choice.hidden, false);
		strictEqual(rig.thinking.value, "medium");
		await rig.read({ ...main, thinkingLevels: ["medium", "low"] });
		strictEqual(rig.choice.hidden, false);
		await rig.read({ ...main, thinkingLevels: ["medium"] });
		strictEqual(rig.choice.hidden, true);
		rig.state.current = "agent-a";
		await rig.read({ ...scoped("agent-a", "global"), thinkingLevels: offered.thinkingLevels });
		strictEqual(rig.choice.hidden, true);
	} },
	{ name: "thinking PUT locks both controls and a newer broadcast wins", async run(app) {
		const rig = wire(app, "main");
		await rig.read(offered);
		rig.thinking.value = "low";
		if (!rig.thinking.onchange) throw new TypeError("missing thinking change");
		const saving = rig.thinking.onchange();
		const put = rig.requests[1];
		if (!put) throw new TypeError("missing thinking PUT");
		deepStrictEqual([put.url, put.init?.method, JSON.parse(String(put.init?.body))],
			["/api/model/thinking", "PUT", { level: "low" }]);
		deepStrictEqual([rig.select.disabled, rig.thinking.disabled], [true, true]);
		rig.header.onServerEvent({ type: "model.changed", conv: "*", data: { ...offered, thinkingLevel: "high" } });
		put.answer({ ...offered, thinkingLevel: "low" });
		await saving;
		deepStrictEqual([rig.thinking.value, rig.thinking.disabled, rig.pending.hidden], ["high", false, true]);
		rig.header.setOmo("connecting");
		strictEqual(rig.thinking.disabled, true);
		// A redraw while the engine is away locks it as it locks the model.
		rig.header.onServerEvent({ type: "model.changed", conv: "*", data: offered });
		deepStrictEqual([rig.select.disabled, rig.thinking.disabled], [true, true]);
	} },
	{ name: "a refused level shows the real one and says so without a code", async run(app) {
		const rig = wire(app, "main");
		await rig.read(offered);
		rig.thinking.value = "low";
		if (!rig.thinking.onchange) throw new TypeError("missing thinking change");
		const saving = rig.thinking.onchange();
		(await rig.requestAt(1)).answer({ error: "unknown_thinking_level" }, 400);
		const reread = await Promise.race([rig.requestAt(2), saving.then(() => null)]);
		if (!reread) throw new TypeError("missing read after a refusal");
		reread.answer(offered);
		await saving;
		deepStrictEqual([rig.thinking.value, rig.thinking.disabled, rig.select.disabled, rig.pending.hidden], ["medium", false, false, false]);
		deepStrictEqual(JSON.parse(rig.pending.textContent), { key: "model.thinkingFailed" });
	} },
	{ name: "another conversation hides the level at once and a level without a name leaves no empty control", async run(app) {
		const rig = wire(app, "main");
		await rig.read(offered);
		rig.state.current = "agent-a";
		void rig.header.loadModels();
		strictEqual(rig.choice.hidden, true);
		const other = wire(app, "main");
		await other.read({ ...offered, thinkingLevel: "invented" });
		const [first] = other.thinking.options;
		deepStrictEqual([other.thinking.value, first?.disabled, JSON.parse(first?.textContent ?? "{}").key], ["", true, "model.thinking.tip"]);
	} },
	{ name: "a model clamp announces the effective level even when only one level remains", async run(app) {
		const rig = wire(app, "main");
		await rig.read(offered);
		rig.header.onServerEvent({ type: "model.changed", conv: "*",
			data: { ...main, current: B, thinkingLevels: ["low"], thinkingLevel: "low" } });
		strictEqual(rig.choice.hidden, true);
		strictEqual(rig.pending.hidden, false);
		deepStrictEqual(JSON.parse(rig.pending.textContent),
			{ key: "model.thinkingChanged", args: { level: JSON.stringify({ key: "model.thinking.low" }) } });
	} },
	{ name: "the changed level is said once: it outlives a repeat and a redraw, and ends with the next read", async run(app) {
		const rig = wire(app, "main");
		await rig.read(offered);
		const clamped = { ...offered, current: B, thinkingLevels: ["low", "high"], thinkingLevel: "high" };
		const changed = (data: unknown) => rig.header.onServerEvent({ type: "model.changed", conv: "*", data });
		changed(clamped);
		const repeated = { ...clamped };
		changed(repeated);
		rig.header.renderModels(repeated);
		strictEqual(rig.pending.hidden, false);
		await rig.read(clamped);
		strictEqual(rig.pending.hidden, true);
		// Another level of the same model, and a model that keeps or still offers the level, are no news.
		changed({ ...clamped, thinkingLevels: ["low", "medium"], thinkingLevel: "low" });
		strictEqual(rig.pending.hidden, true);
		changed({ ...offered, current: Y, thinkingLevel: "low" });
		strictEqual(rig.pending.hidden, true);
		changed({ ...offered, current: B, thinkingLevel: "high" });
		strictEqual(rig.pending.hidden, true);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "thinkingChoice.hidden = levels.length", lines: 1 },
	{ file: "web/app.js", anchor: 'saveModelChange("/api/model/thinking"', lines: 1 },
	{ file: "web/app.js", anchor: "thinkingSelect.disabled = modelSelect.disabled;", lines: 1 },
	{ file: "web/app.js", anchor: "const sameModel = before.current?.provider", lines: 2 },
	{ file: "web/app.js", anchor: "if (thinkingMoved) notices.push", lines: 1 },
	{ file: "web/app.js", anchor: "const levels = state.current === \"main\" ? info.thinkingLevels", lines: 1 },
];
