import { afterAll, afterEach, expect, test } from "bun:test";
import taskControl, { AGENT_NAME_TIMEOUT_MS } from "../../host/omo-bridge/task-control.ts";
import * as profile from "../../src/profile.ts";
import { getLanguage, setLanguage } from "../../web/i18n.js";
import * as web from "../../web/profile.js";
import { GUARDS } from "./agent-name.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`improvement 59 guard: ${guard.name}`, () => guard.run(profile));

type Api = Parameters<typeof taskControl>[0];
type BeforeAgentStart = (event: { systemPrompt: string }) => Promise<{ systemPrompt: string }>;

function bridge(sessionKind: string, sessionContext: Record<string, string>): BeforeAgentStart {
	let handler: BeforeAgentStart | undefined;
	const api = {
		sessionKind, sessionContext,
		rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } },
		on(event: string, fn: unknown) { if (event === "before_agent_start") handler = fn as BeforeAgentStart; },
		registerTool() {}, appendEntry() {},
	} as unknown as Api;
	taskControl(api);
	if (!handler) throw new Error("before_agent_start_missing");
	return handler;
}

const gateway = { status: 200, agentName: "자비스" as unknown, requests: 0, hold: null as Promise<void> | null };
const server = Bun.serve({
	hostname: "127.0.0.1", port: 0,
	async fetch(req) {
		gateway.requests++;
		if (gateway.hold) await gateway.hold;
		if (new URL(req.url).pathname !== "/api/profile") return new Response("not found", { status: 404 });
		return Response.json({ nickname: "redacted", agentName: gateway.agentName }, { status: gateway.status });
	},
});
const oldUrl = process.env.ZGW_WORK_URL;
process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
afterEach(() => { gateway.status = 200; gateway.agentName = "자비스"; gateway.requests = 0; gateway.hold = null; });
afterAll(() => {
	server.stop(true);
	if (oldUrl === undefined) delete process.env.ZGW_WORK_URL; else process.env.ZGW_WORK_URL = oldUrl;
});

const named = (name: string) => `You are the gateway main assistant. Your name is ${name}. The user calls you ${name}. Route`;

test("the main role text names the agent with the gateway's name, read again at the start of every turn", async () => {
	const start = bridge("interactive", { zgw_role: "main", zgw_conv: "main" });
	expect((await start({ systemPrompt: "base" })).systemPrompt).toStartWith(`base\n\n${named("자비스")}`);
	gateway.agentName = "지그 봇";
	expect((await start({ systemPrompt: "base" })).systemPrompt).toContain(named("지그 봇"));
	expect(gateway.requests).toBe(2);
});

test("the main keeps its last name when the gateway does not answer, and starts as 지그", async () => {
	const start = bridge("interactive", { zgw_role: "main", zgw_conv: "main" });
	gateway.status = 503;
	expect((await start({ systemPrompt: "" })).systemPrompt).toContain(named("지그"));
	gateway.status = 200;
	expect((await start({ systemPrompt: "" })).systemPrompt).toContain(named("자비스"));
	gateway.agentName = 7;
	expect((await start({ systemPrompt: "" })).systemPrompt).toContain(named("자비스"));
});

test("a gateway that does not answer delays the main turn by at most the 1 s bound and keeps the last name", async () => {
	const start = bridge("interactive", { zgw_role: "main", zgw_conv: "main" });
	expect((await start({ systemPrompt: "" })).systemPrompt).toContain(named("자비스"));
	let release = () => {};
	gateway.hold = new Promise((resolve) => { release = resolve; });
	gateway.agentName = "새이름";
	try {
		const started = performance.now();
		const { systemPrompt } = await start({ systemPrompt: "" });
		expect(systemPrompt).toContain(named("자비스"));
		expect(AGENT_NAME_TIMEOUT_MS).toBeLessThanOrEqual(1_000);
		expect(performance.now() - started).toBeLessThan(AGENT_NAME_TIMEOUT_MS + 2_000);
	} finally {
		release();
	}
});

test("a work session's role text has no agent name but reads the user profile", async () => {
	const start = bridge("worker", { zgw_role: "work", zgw_work: "w1" });
	const { systemPrompt } = await start({ systemPrompt: "base" });
	expect(systemPrompt).toStartWith("base\n\nYou own gateway work w1.");
	expect(systemPrompt).not.toContain("Your name is");
	expect(gateway.requests).toBe(1);
});

test("the web applies the gateway's width rule to the agent name", () => {
	const before = getLanguage();
	setLanguage("en");
	try {
		sameRules();
	} finally {
		setLanguage(before);
	}
});

function sameRules(): void {
	const names = ["", "  ", "지그", "Zig", "지그Zig", "가".repeat(10), "가".repeat(11), "z".repeat(20), "z".repeat(21),
		`${"가".repeat(9)}ab`, `${"가".repeat(9)}abc`, " 지그   봇 ", "ＺＩＧ", "漢字", "\u{1f600}", "ｱ"];
	for (const name of names) {
		const server = profile.saveProfile({ getSetting: () => null, setSetting() {} }, { agentName: name });
		expect([web.normalizeAgentName(name), web.agentNameFits(name), web.displayWidth(name)])
			.toEqual([profile.normalizeAgentName(name), !("error" in server), profile.displayWidth(name)]);
	}
	expect([web.DEFAULT_AGENT_NAME, web.AGENT_NAME_WIDTH]).toEqual([profile.defaultAgentName(), profile.AGENT_NAME_WIDTH]);
}

test("the agent name survives a reload in the browser's storage and a cached name that does not fit reads as the default", () => {
	const items = new Map<string, string>();
	const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); } };
	expect(web.readAgentName(storage)).toBe(web.DEFAULT_AGENT_NAME);
	expect(web.writeAgentName(storage, "  자비스  봇 ")).toBe("자비스 봇");
	expect(web.readAgentName(storage)).toBe("자비스 봇");
	items.set(web.AGENT_NAME_KEY, "가".repeat(11));
	expect(web.readAgentName(storage)).toBe(web.DEFAULT_AGENT_NAME);
});

const restoreDocument: (() => void)[] = [];
afterEach(() => { for (const restore of restoreDocument.splice(0).reverse()) restore(); });

function editor(current: string, options: Parameters<typeof web.editNickname>[3]) {
	const listeners = new Map<string, (event: { key?: string; preventDefault(): void }) => void>();
	const attributes = new Map<string, string>();
	const input = {
		className: "", value: "", maxLength: 0,
		setAttribute: (name: string, value: string) => { attributes.set(name, value); },
		addEventListener: (type: string, fn: (event: { key?: string; preventDefault(): void }) => void) => { listeners.set(type, fn); },
		focus() {}, select() {},
	};
	let shown: unknown[] = [];
	const nameEl = { querySelector: () => (shown[0] === input ? input : null), replaceChildren: (...nodes: unknown[]) => { shown = nodes; } };
	const saves: string[] = [];
	const doc = globalThis as { document?: unknown };
	const before = doc.document;
	doc.document = { createElement: () => input, createTextNode: (text: string) => ({ text }) };
	restoreDocument.push(() => { doc.document = before; });
	web.editNickname(nameEl as unknown as HTMLElement, current, (value) => { saves.push(value); return value.trim(); }, options);
	const fire = (type: string, key?: string) => listeners.get(type)?.({ key, preventDefault() {} });
	const type = (value: string) => { input.value = value; fire("input"); };
	return { input, attributes, saves, fire, type, shown: () => shown };
}

test("the web agent name field marks a name that does not fit, keeps Enter from saving it and keeps the old name on leaving", () => {
	const rejected: string[] = [];
	const edit = editor("지그", { label: "에이전트 이름", fits: web.agentNameFits, onReject: (value) => rejected.push(value) });
	expect(edit.attributes.get("aria-label")).toBe("에이전트 이름");
	expect(edit.attributes.get("aria-invalid")).toBe("false");
	edit.type("가".repeat(11));
	expect(edit.attributes.get("aria-invalid")).toBe("true");
	edit.fire("keydown", "Enter");
	expect(edit.shown()).toEqual([edit.input]);
	edit.fire("blur");
	expect(edit.saves).toEqual([]);
	expect(rejected).toEqual(["가".repeat(11)]);
	expect(edit.shown()).toEqual([{ text: "지그" }]);
});

test("the web agent name field saves a fitting name on Enter and cancels on Escape", () => {
	const saved = editor("지그", { fits: web.agentNameFits });
	saved.type(" 자비스 ");
	saved.fire("keydown", "Enter");
	saved.fire("blur");
	expect(saved.saves).toEqual([" 자비스 "]);
	expect(saved.shown()).toEqual([{ text: "자비스" }]);
	const cancelled = editor("지그", { fits: web.agentNameFits });
	cancelled.type("자비스");
	cancelled.fire("keydown", "Escape");
	expect(cancelled.saves).toEqual([]);
	expect(cancelled.shown()).toEqual([{ text: "지그" }]);
});
