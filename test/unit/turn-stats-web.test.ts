import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { setLanguage } from "../../web/i18n.js";
import * as turnStats from "../../web/turn-stats.js";
import { referenceSource } from "../../web/reference.js";
import { emptyCards } from "../../web/collaboration.js";
import { Body, final, GUARDS, stats } from "./turn-stats-web.guards.ts";

// The guards compare the Korean statistics line.
setLanguage("ko");

for (const guard of GUARDS) test(`turn statistics web guard: ${guard.name}`, () => guard.run(turnStats));

const app = readFileSync(new URL("../../web/app.js", import.meta.url), "utf8");
function appFunction(name: string): string {
	const start = app.search(new RegExp(`^function ${name}\\(`, "m"));
	const end = app.indexOf("\n}", start) + 2;
	if (start < 0 || end <= start) throw new Error(`missing_complete_function:${name}`);
	return app.slice(start, end);
}

test("the actual final and stats renderer keeps answer and reference payloads unchanged", () => {
	const tracker = turnStats.createTurnStats();
	tracker.reset("main");
	const bodies: Body[] = [];
	const texts: string[] = [];
	const references: unknown[] = [];
	const render: (event: unknown, history?: boolean) => void = runInNewContext(
		`${appFunction("renderEvent")}; renderEvent`,
		{
			turnStats: tracker, renderSeq: null, hist: { newest: 0 }, sink: null, agentName: "Agent",
			state: { liveItems: new Map() },
			botRow: () => { const body = new Body(); bodies.push(body); return body; },
			textBlock: (_body: Body, text: string) => texts.push(text),
			referenceSource,
			markReferenceable: (_row: unknown, source: unknown) => references.push(source), bookmark: { offer: () => {} },
			scrollToBottom: () => {}, arrangeRows: () => {},
		},
	);
	render(final(), true);
	render(stats(), true);
	render(stats());
	expect(bodies).toHaveLength(1);
	expect(bodies[0]?.lines).toHaveLength(1);
	expect(bodies[0]?.parentElement.dataset).toEqual({ answered: "" });
	expect(texts).toEqual(["Ordinary answer."]);
	expect(references).toEqual([{ seq: 10, role: "assistant", text: "Ordinary answer.", images: [] }]);
	expect(referenceSource(stats())).toBeNull();
});

test("the actual renderer binds statistics received before an older final page", () => {
	const tracker = turnStats.createTurnStats();
	tracker.reset("main");
	const body = new Body();
	const render: (event: unknown, history?: boolean) => void = runInNewContext(
		`${appFunction("renderEvent")}; renderEvent`,
		{
			turnStats: tracker, renderSeq: null, hist: { newest: 99 }, sink: {}, agentName: "Agent",
			state: { liveItems: new Map() }, botRow: () => body, textBlock: () => {},
			referenceSource: () => null,
		},
	);
	render(stats());
	expect(body.lines).toHaveLength(0);
	render(final(), true);
	expect(body.lines).toHaveLength(1);
});

test("the actual transcript reset discards pending stats even when reopening the same conversation", () => {
	const tracker = turnStats.createTurnStats();
	tracker.reset("main");
	tracker.accept(stats());
	let securityRenders = 0;
	const clear: (conv: string) => void = runInNewContext(
		// clearMessages also resets the open conversation's collaboration cards (292 task 11); the real reset runs here.
		`${appFunction("resetCollaboration")}; ${appFunction("clearMessages")}; clearMessages`,
		{
			collab: { conv: null, cards: emptyCards(), lines: new Map(), listing: 0 }, emptyCards,
			turnStats: tracker, els: { messages: { innerHTML: "old" } }, setLastSent: () => {},
			recall: { sent: [], rec: {} }, resetRecall: () => {}, scroll: {},
			state: { liveItems: new Map() }, progressEls: new Map(), resolvedSeen: new Map(), hist: {},
			renderSecuritySurfaces: () => { securityRenders++; },
		},
	);
	clear("main");
	const body = new Body();
	tracker.accept(final(), body);
	expect(body.lines).toHaveLength(0);
	expect(securityRenders).toBe(1);
});
