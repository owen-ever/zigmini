import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Control from "../../host/omo-bridge/agent-control.ts";
import type * as StoreModule from "../../src/store.ts";
import { definition, promptEvent, promptOf, withAgent } from "../fixtures/agent-control.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

interface Modules { readonly store: typeof StoreModule; readonly control: typeof Control }
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: 'if (conv === undefined || query === "" || limit < 1)', lines: 1 },
	{ file: "src/store.ts", anchor: "const pattern = `%${query.replace", lines: 1 },
	{ file: "src/store.ts", anchor: 'const conv = this.db.query<{ id: string }, [string]>("SELECT id FROM conversations WHERE agent_id = ?")', lines: 1 },
	{ file: "src/store.ts", anchor: "if (found.length >= wanted || page.length < HISTORY_SEARCH_PAGE)", lines: 2 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "toolSettings.web === true ? [", lines: 1 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "if (toolSettings.web === true) sections.push", lines: 1 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: 'if (typeof params.query !== "string"', lines: 2 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "if (!response.ok) throw new Error(`agent_history_http_", lines: 1 },
];

async function withStore<T>(m: Modules, run: (store: StoreModule.Store) => Promise<T> | T): Promise<T> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-history-")));
	const store = new m.store.Store(dir);
	try {
		store.createConversation("main", "Main");
		store.createConversation("c-a", "A", "alpha");
		store.createConversation("c-b", "B", "beta");
		return await run(store);
	} finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
}
const texts = (rows: { text: string }[]) => rows.map(row => row.text);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "history search returns only the asking agent's conversation", run: m => withStore(m, async store => {
		// Given: three conversations that all contain the same word.
		store.appendEvent("c-a", "message.user", { text: "shared A-ONLY" });
		store.appendEvent("c-b", "message.user", { text: "shared B-ONLY" });
		store.appendEvent("main", "message.user", { text: "shared MAIN-ONLY" });
		store.appendEvent("c-a", "message.final", { text: "shared reply A" });
		// When/Then: each agent sees its own text, newest first, and never another conversation's.
		deepStrictEqual(texts(await store.searchAgentHistory("alpha", "shared", 10)), ["shared reply A", "shared A-ONLY"]);
		deepStrictEqual(texts(await store.searchAgentHistory("beta", "shared", 10)), ["shared B-ONLY"]);
		deepStrictEqual(await store.searchAgentHistory("missing", "shared", 10), []);
		deepStrictEqual(await store.searchAgentHistory("alpha", "MAIN-ONLY", 10), []);
	}) },
	{ name: "history search escapes percent underscore and backslash", run: m => withStore(m, async store => {
		// Given: text that a raw LIKE would match with wildcards.
		for (const text of ["100% sure", "1000 sure", "a_b", "axb", "back\\slash", "backslash"]) store.appendEvent("c-a", "message.user", { text });
		// When/Then: wildcard characters match only themselves.
		deepStrictEqual(texts(await store.searchAgentHistory("alpha", "100%", 10)), ["100% sure"]);
		deepStrictEqual(texts(await store.searchAgentHistory("alpha", "a_b", 10)), ["a_b"]);
		deepStrictEqual(texts(await store.searchAgentHistory("alpha", "k\\s", 10)), ["back\\slash"]);
		deepStrictEqual((await store.searchAgentHistory("alpha", "%", 10)).length, 1);
	}) },
	{ name: "history search limit is at least one and at most fifty, and an empty query matches nothing", run: m => withStore(m, async store => {
		// Given: sixty matching messages and one non-message event.
		for (let i = 0; i < 60; i++) store.appendEvent("c-a", "message.user", { text: `item ${i}` });
		store.appendEvent("c-a", "turn.started", { text: "item hidden" });
		// When/Then: bounds are exact.
		strictEqual((await store.searchAgentHistory("alpha", "item", 500)).length, 50);
		strictEqual((await store.searchAgentHistory("alpha", "item", 1)).length, 1);
		strictEqual((await store.searchAgentHistory("alpha", "item", 0)).length, 0);
		strictEqual((await store.searchAgentHistory("alpha", "item", 60))[0]?.text, "item 59");
		strictEqual((await store.searchAgentHistory("alpha", "", 10)).length, 0);
		strictEqual((await store.searchAgentHistory("alpha", "hidden", 10)).length, 0);
	}) },
	{ name: "history search goes on past its first page and returns each match once", run: m => withStore(m, async store => {
		// Given: 230 messages; the ones on both sides of the end of the first page (200 messages) match.
		const matching: number[] = [];
		for (let i = 0; i < 230; i++) {
			const match = i >= 20 && i < 40, { seq } = store.appendEvent("c-a", "message.user", { text: match ? "needle" : "other" });
			if (match) matching.unshift(seq);
		}
		// When/Then: none is missed and none comes twice.
		deepStrictEqual((await store.searchAgentHistory("alpha", "needle", 50)).map(hit => hit.seq), matching);
	}) },
	{ name: "research rule is in the system prompt only when web is enabled", run: m => withAgent(m.control, async f => {
		// Given: web off (default).
		strictEqual(promptOf(await f.api.emit("before_agent_start", promptEvent())).includes(m.control.RESEARCH_RULES), false);
		strictEqual(f.api.active.includes("webfetch"), false);
		strictEqual(f.api.active.includes("web_search"), false);
		// When: a new session of a web-enabled agent starts.
		f.settings.definition = definition("tools: { web: true }");
		await f.api.emit("session_shutdown");
		const web = await f.start("web");
		// Then: the rule names both storage locations.
		const prompt = promptOf(await web.emit("before_agent_start", promptEvent()));
		strictEqual(prompt.includes(m.control.RESEARCH_RULES), true);
		strictEqual(prompt.includes("notes/companies/<company>.md") && prompt.includes("notes/research/<topic>.md"), true);
		strictEqual(web.active.includes("webfetch"), true);
		strictEqual(web.active.includes("web_search"), true);
	}) },
	{ name: "history tool asks the gateway with the session's agent id and a bounded limit", run: m => withAgent(m.control, async f => {
		// Given: a gateway double that records history requests.
		const seen: URL[] = [];
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
			const url = new URL(req.url);
			if (url.pathname !== "/internal/agent-history") return new Response("no", { status: 404 });
			seen.push(url);
			if (req.headers.get("authorization") !== "Bearer agent-fixture-token") return new Response("{}", { status: 401 });
			return Response.json(url.searchParams.get("query") === "boom" ? { error: "x" } : { hits: [] }, { status: url.searchParams.get("query") === "boom" ? 500 : 200 });
		} });
		const saved = process.env.ZGW_WORK_URL;
		process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
		try {
			const tool = f.api.tools.get("zgw_agent_history_search");
			if (!tool) throw new Error("tool_missing");
			// When/Then: the id comes from the session, a huge limit is clamped, the default is 20, bad input is refused.
			await tool.execute("c1", { query: "hello", limit: 500, agent: "other" }, undefined);
			await tool.execute("c2", { query: "hello" }, undefined);
			await tool.execute("c3", { query: "hello", limit: 0 }, undefined);
			// Bug 243: a number that is not an integer falls back to the default instead of being sent as is.
			await tool.execute("c3b", { query: "hello", limit: 2.5 }, undefined);
			deepStrictEqual(seen.map(url => [url.searchParams.get("agent"), url.searchParams.get("query"), url.searchParams.get("limit")]),
				[["fixture", "hello", "50"], ["fixture", "hello", "20"], ["fixture", "hello", "1"], ["fixture", "hello", "20"]]);
			await rejects(tool.execute("c4", { query: "" }, undefined), /agent_history_query_required/);
			await rejects(tool.execute("c5", { query: 5 }, undefined), /agent_history_query_required/);
			await rejects(tool.execute("c6", { query: "boom" }, undefined), /agent_history_http_500/);
			strictEqual(seen.length, 5);
		} finally {
			server.stop(true);
			if (saved === undefined) delete process.env.ZGW_WORK_URL; else process.env.ZGW_WORK_URL = saved;
		}
	}) },
];
export async function load(src: string, root: string): Promise<Modules> {
	return { store: await import(join(src, "store.ts")), control: await import(join(root, "host/omo-bridge/agent-control.ts")) };
}
