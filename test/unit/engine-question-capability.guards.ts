import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

/**
 * Engine patch omo-5.1.35-question-capability.patch (bug 151): a session the new engine host reopened after a handoff
 * has a binding made without a connection, so its questions were degraded to a select plus a required
 * "Anything else? (optional)" input although the gateway advertised "question".
 */
export const PATCH = "host/omo-check/patches/omo-5.1.35-question-capability.patch";
const DIR = "@code-yeongyu/senpi/dist/modes/rpc/";
const FILES = ["connection-handler.js", "connection-question-bridge.js", "session-command-router.js"] as const;

type Router = {
	sessionsByConnection: Map<string, Map<string, number>>;
	releasedConnections: Set<string>;
	pendingCapabilities: Map<string, string[]>;
	writer: { hasRegisteredConnectionCapabilities(id: string): boolean };
};
type Ui = { select: (title: string, options: string[], opts?: object) => Promise<string | undefined>; input: (title: string, placeholder?: string, opts?: object) => Promise<string | undefined> };
export interface Modules {
	readonly advertises: (router: Router, sessionId: string, capability: string) => boolean;
	readonly asksStructured: (clientCapabilities: string[] | undefined, options: { clientInfo?: { sessionHasCapability?: (capability: string) => boolean } }) => boolean;
	readonly degrade: (ui: Ui, request: { questions: { id: string; question: string; options: { label: string }[] }[] }, opts?: object) => Promise<unknown>;
	readonly routerText: string;
}

const router = (attached: Record<string, string[]>, others: Record<string, string[]> = {}, released: string[] = [], unregistered: string[] = []): Router => ({
	sessionsByConnection: new Map(Object.keys(attached).map((id) => [id, new Map([["s1", 1]])])),
	releasedConnections: new Set(released),
	pendingCapabilities: new Map(Object.entries({ ...attached, ...others })),
	writer: { hasRegisteredConnectionCapabilities: (id) => !unregistered.includes(id) },
});

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an attached connection that advertised question makes the session ask structured questions", run: ({ advertises }) => {
		strictEqual(advertises(router({ gw: ["question", "extension_events"] }), "s1", "question"), true);
	} },
	{ name: "attached connections decide: one without question is not overruled by another host connection", run: ({ advertises }) => {
		strictEqual(advertises(router({ cli: [] }, { gw: ["question"] }), "s1", "question"), false);
	} },
	{ name: "with no connection attached (a handoff reopen), a live host connection that advertised question decides", run: ({ advertises }) => {
		strictEqual(advertises(router({}, { gw: ["question"] }), "s1", "question"), true);
		strictEqual(advertises(router({}, { gw: ["extension_events"] }), "s1", "question"), false);
	} },
	{ name: "released or unregistered connections never count", run: ({ advertises }) => {
		strictEqual(advertises(router({ gw: ["question"] }, {}, ["gw"]), "s1", "question"), false);
		strictEqual(advertises(router({}, { gw: ["question"] }, ["gw"]), "s1", "question"), false);
		strictEqual(advertises(router({}, { gw: ["question"] }, [], ["gw"]), "s1", "question"), false);
	} },
	{ name: "a connection attached to another session does not count as attached", run: ({ advertises }) => {
		const r = router({ cli: [] }, { gw: ["question"] });
		strictEqual(advertises(r, "s2", "question"), true);
	} },
	{ name: "the binding's question asks the session's connections when its own capabilities lack question", run: ({ asksStructured, routerText }) => {
		strictEqual(asksStructured(undefined, { clientInfo: { sessionHasCapability: (c) => c === "question" } }), true);
		strictEqual(asksStructured(["question"], {}), true);
		strictEqual(asksStructured([], { clientInfo: { sessionHasCapability: () => false } }), false);
		strictEqual(asksStructured(undefined, {}), false);
		strictEqual(routerText.includes("sessionHasCapability: (capability) => this.sessionAdvertises(openedSession.sessionId, capability)"), true);
	} },
	{ name: "a degraded question never marks the optional 'Anything else?' input required", run: async ({ degrade }) => {
		const inputs: [string, object | undefined][] = [];
		const ui: Ui = { select: async () => "A", input: async (title, _placeholder, opts) => { inputs.push([title, opts]); return undefined; } };
		const result = await degrade(ui, { questions: [{ id: "q", question: "Pick", options: [{ label: "A" }] }] }, { required: true, timeout: 5 });
		deepStrictEqual(inputs, [["Anything else? (optional)", { required: false, timeout: 5 }]]);
		strictEqual((result as { status: string }).status, "answered");
		inputs.length = 0;
		await degrade(ui, { questions: [] });
		deepStrictEqual(inputs, [["Anything else? (optional)", undefined]]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+    sessionAdvertises(sessionId, capability) {" },
	{ file: PATCH, anchor: "+        question: (request, opts) => clientCapabilities", lines: 1 },
	{ file: PATCH, anchor: "+    const comment = await ui.input(", lines: 1 },
];

/** Applies the repo's patch to fixture copies of the engine files with the gateway's own patcher. */
export const load = async (src: string, root: string): Promise<Modules> => {
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	const fixtures = join(root, "test/fixtures/engine/question-capability");
	const changes: Map<string, string> = applyPatch(readFileSync(join(root, PATCH), "utf8"), (path: string) => {
		const name = path.slice(DIR.length);
		if (!path.startsWith(DIR) || !(FILES as readonly string[]).includes(name)) throw new Error(`unexpected_patch_path:${path}`);
		return readFileSync(join(fixtures, name), "utf8");
	});
	const text = (name: string) => changes.get(DIR + name) ?? "";
	const routerText = text("session-command-router.js");
	const method = /\n {4}sessionAdvertises\(sessionId, capability\) \{\n[\s\S]*?\n {4}\}\n/.exec(routerText)?.[0];
	if (!method) throw new Error("sessionAdvertises_missing");
	const holder = new Function(`return {${method}};`)() as { sessionAdvertises: (this: Router, sessionId: string, capability: string) => boolean };
	const condition = /question: \(request, opts\) => ([^\n]*)\n\s*\? questions\.ask/.exec(text("connection-handler.js"))?.[1];
	if (!condition) throw new Error("question_condition_missing");
	const asksStructured = new Function("clientCapabilities", "options", "QUESTION_CAPABILITY", `return Boolean(${condition});`) as
		(caps: string[] | undefined, options: object, capability: string) => boolean;
	const dir = mkdtempSync(join(tmpdir(), "zgw-question-capability-"));
	try {
		writeFileSync(join(dir, "connection-question-bridge.js"), text("connection-question-bridge.js"));
		copyFileSync(join(fixtures, "extension-ui-response.js"), join(dir, "extension-ui-response.js"));
		const bridge = await import(join(dir, "connection-question-bridge.js"));
		return {
			advertises: (r, sessionId, capability) => holder.sessionAdvertises.call(r, sessionId, capability),
			asksStructured: (caps, options) => asksStructured(caps, options, "question"),
			degrade: bridge.degradeQuestion,
			routerText,
		};
	} finally {
		rmSync(dir, { recursive: true });
	}
};
