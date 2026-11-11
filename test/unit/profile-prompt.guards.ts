import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import type * as ProfilePrompt from "../../src/profile-prompt.ts";
import type agentControl from "../../host/omo-bridge/agent-control.ts";
import type taskControl from "../../host/omo-bridge/task-control.ts";
import { definition, FakeExtension, fakeSdk, promptEvent, promptOf } from "../fixtures/agent-control.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export type Modules = typeof ProfilePrompt & {
	readonly agentControl: typeof agentControl;
	readonly taskControl: typeof taskControl;
};
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/profile-prompt.ts", anchor: "export async function readPromptProfile" },
	{ file: "src/profile-prompt.ts", anchor: "function parseProfile" },
	{ file: "src/profile-prompt.ts", anchor: "export function nicknamePrompt" },
	{ file: "src/profile-prompt.ts", anchor: "export function agentNicknamePrompt" },
	{ file: "src/profile-prompt.ts", anchor: "function profileNicknamePrompt" },
	{ file: "src/profile-prompt.ts", anchor: "function promptName" },
	{ file: "src/profile-prompt.ts", anchor: "export async function readAgentPromptName" },
	{ file: "src/profile-prompt.ts", anchor: "export function agentNamePrompt" },
];

type Gateway = {
	readonly home: string; body: unknown; definition: unknown; status: number; invalidJson: boolean;
	requests: { path: string; auth: string | null }[];
};
async function withGateway(run: (gateway: Gateway) => Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-profile-guard-"));
	const saved = { HOME: process.env.HOME, ZIGMINI_HOME: process.env.ZIGMINI_HOME,
		ZGW_WORK_URL: process.env.ZGW_WORK_URL, ZGW_OMO_TOKEN_FILE: process.env.ZGW_OMO_TOKEN_FILE };
	const gateway: Gateway = { home, body: {}, definition: undefined, status: 200, invalidJson: false, requests: [] };
	const server = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch(request) {
			const path = new URL(request.url).pathname;
			gateway.requests.push({ path, auth: request.headers.get("authorization") });
			const body = path.startsWith("/internal/agent/") && gateway.definition !== undefined ? gateway.definition : gateway.body;
			return gateway.invalidJson ? new Response("{") : Response.json(body, { status: gateway.status });
		},
	});
	try {
		writeFileSync(join(home, "token"), "profile-guard-token");
		process.env.HOME = process.env.ZIGMINI_HOME = home;
		process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
		process.env.ZGW_OMO_TOKEN_FILE = join(home, "token");
		await run(gateway);
	} finally {
		server.stop(true);
		for (const [key, value] of Object.entries(saved)) {
			if (value === undefined) delete process.env[key]; else process.env[key] = value;
		}
		const trash = join(homedir(), ".Trash");
		mkdirSync(trash, { recursive: true });
		renameSync(home, join(trash, basename(home)));
	}
}

function taskStart(m: Modules, role: "main" | "work"): () => Promise<string> {
	const handlers = new Map<string, unknown>();
	m.taskControl({
		sessionKind: role === "main" ? "interactive" : "worker",
		sessionContext: { zgw_role: role, zgw_conv: "fixture", zgw_work: "fixture" },
		rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } },
		on: (name, handler) => { handlers.set(name, handler); }, registerTool() {}, appendEntry() {},
	});
	return async () => {
		const handler = handlers.get("before_agent_start");
		if (typeof handler !== "function") throw new Error("before_agent_start_missing");
		return promptOf(await handler({ systemPrompt: "BASE_FIXTURE" }));
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "custom-nickname-is-quoted-as-data", run: m => {
		// Given: custom values differ from defaults and include quote delimiters.
		for (const nickname of ["CUSTOM_FIXTURE", 'A"\\B', "MeToo", "나나"]) {
			// When: format the nickname.
			const prompt = m.nicknamePrompt(nickname);
			// Then: the input survives as one JSON-quoted value, not the default branch.
			ok(prompt.includes(JSON.stringify(nickname)));
			notStrictEqual(prompt, m.nicknamePrompt("Me"));
		}
	} },
	{ name: "both-built-in-defaults-and-blank-mean-not-set", run: m => {
		// Given/When: format the two built-in defaults and blank input.
		const defaults = ["Me", "나", "", " \n "].map(value => m.nicknamePrompt(value));
		// Then: they share the not-set branch, distinct from an unavailable profile.
		ok(defaults.every(value => value === defaults[0]));
		ok(defaults.every(value => !value.includes('"Me"') && !value.includes('"나"')));
		notStrictEqual(defaults[0], m.nicknamePrompt(undefined));
	} },
	{ name: "nickname-controls-and-line-separators-are-removed", run: m => {
		// Given: controls from both control ranges and Unicode format/line separators.
		const controls = [...Array.from({ length: 32 }, (_, i) => String.fromCharCode(i)),
			...Array.from({ length: 33 }, (_, i) => String.fromCharCode(i + 127)), "\u200b", "\u2028", "\u2029"];
		for (const control of controls) {
			// When: format a nickname containing that character.
			const prompt = m.nicknamePrompt(` A${control}B `);
			// Then: the same safe input is shipped, without another prompt line.
			ok(prompt.includes(JSON.stringify("AB")));
			ok(!/[\r\n\u2028\u2029]/u.test(prompt));
		}
	} },
	{ name: "agent-nickname-line-yields-to-role-instructions-while-main-keeps-the-rules-sentence", run: m => {
		// agent-ux todo 9. Given: a custom nickname.
		const agent = m.agentNicknamePrompt("CUSTOM_FIXTURE");
		const main = m.nicknamePrompt("CUSTOM_FIXTURE");
		// Then: the agent line carries the same quoted name and ends with the role-instruction override; main's sentence is unchanged.
		strictEqual(main, 'The user\'s gateway profile nickname is "CUSTOM_FIXTURE". Address the user by it as the rules say.');
		strictEqual(agent, 'The user\'s gateway profile nickname is "CUSTOM_FIXTURE". Address the user by it unless your role instructions above set another form of address.');
		ok(agent.includes(JSON.stringify("CUSTOM_FIXTURE")) && !agent.includes("as the rules say"));
		// And an unavailable, blank or built-in default nickname keeps the existing sentence in both variants.
		for (const nickname of [undefined, "", " \n ", "Me", "나"]) strictEqual(m.agentNicknamePrompt(nickname), m.nicknamePrompt(nickname));
		notStrictEqual(m.agentNicknamePrompt(undefined), m.agentNicknamePrompt("Me"));
		ok(!m.agentNicknamePrompt(undefined).includes("unless your role instructions") && !m.agentNicknamePrompt("Me").includes("unless your role instructions"));
	} },
	{ name: "own-agent-name-is-quoted-twice-and-sanitized", run: m => {
		// Given/When: format a definition name with controls and quotes.
		const prompt = m.agentNamePrompt(' OWN\n\r\u0000\u2028\u200b"NAME ');
		// Then: both identity slots hold the same safe definition name.
		strictEqual(prompt.split(JSON.stringify('OWN"NAME')).length - 1, 2);
		ok(!/[\r\n\u2028\u2029]/u.test(prompt));
	} },
	{ name: "profile-reader-parses-both-names-from-the-gateway", run: m => withGateway(async gateway => {
		// Given: distinct nickname and assistant name, with assistant whitespace.
		gateway.body = { nickname: "USER_FIXTURE", agentName: "  MAIN\n FIXTURE  " };
		// When: read the gateway profile.
		const profile = await m.readPromptProfile({ nickname: undefined, agentName: "OLD_MAIN" });
		// Then: parsed data and the public endpoint are correct.
		deepStrictEqual(profile, { nickname: "USER_FIXTURE", agentName: "MAIN FIXTURE" });
		deepStrictEqual(gateway.requests, [{ path: "/api/profile", auth: null }]);
	}) },
	{ name: "invalid-profile-responses-retain-the-last-known-values", run: m => withGateway(async gateway => {
		const fallback = { nickname: "LAST_USER", agentName: "LAST_MAIN" };
		for (const body of [null, {}, { nickname: 7, agentName: "NEW" }, { nickname: "NEW", agentName: 7 },
			{ nickname: "NEW", agentName: " \n " }, { nickname: "NEW" }, { agentName: "NEW" }]) {
			// Given: malformed profile data.
			gateway.body = body;
			// When/Then: reading preserves the known profile.
			strictEqual(await m.readPromptProfile(fallback), fallback);
		}
	}) },
	{ name: "profile-http-and-json-failures-retain-known-values", run: m => withGateway(async gateway => {
		const fallback = { nickname: "LAST_USER", agentName: "LAST_MAIN" };
		gateway.body = { nickname: "NEW_USER", agentName: "NEW_MAIN" };
		for (const failure of ["http", "json"]) {
			// Given: either a failed HTTP status or invalid JSON.
			gateway.status = failure === "http" ? 503 : 200;
			gateway.invalidJson = failure === "json";
			// When/Then: the failure cannot replace either known name.
			strictEqual(await m.readPromptProfile(fallback), fallback);
		}
	}) },
	{ name: "own-agent-name-refreshes-with-authentication", run: m => withGateway(async gateway => {
		// Given: a renamed definition whose other fields are not needed for identity.
		gateway.body = { fields: { name: " NEW\nOWN " } };
		// When: refresh only the name.
		const name = await m.readAgentPromptName("fixture", "OLD_OWN");
		// Then: the sanitized definition name, not the main profile name, is returned.
		strictEqual(name, "NEWOWN");
		deepStrictEqual(gateway.requests, [{ path: "/internal/agent/fixture", auth: "Bearer profile-guard-token" }]);
	}) },
	{ name: "invalid-agent-name-refresh-retains-last-definition-name", run: m => withGateway(async gateway => {
		for (const body of [null, {}, { fields: null }, { fields: {} }, { fields: { name: 7 } }, { fields: { name: "\n " } }]) {
			// Given: a malformed definition-name response.
			gateway.body = body;
			// When/Then: refresh cannot erase the validated session name.
			strictEqual(await m.readAgentPromptName("fixture", "LAST_OWN"), "LAST_OWN");
		}
	}) },
	{ name: "agent-http-and-json-failures-retain-definition-name", run: m => withGateway(async gateway => {
		gateway.body = { fields: { name: "NEW_OWN" } };
		for (const failure of ["http", "json"]) {
			// Given: a failed status or unreadable JSON from the definition endpoint.
			gateway.status = failure === "http" ? 503 : 200;
			gateway.invalidJson = failure === "json";
			// When/Then: the last agent-specific name remains available.
			strictEqual(await m.readAgentPromptName("fixture", "LAST_OWN"), "LAST_OWN");
		}
	}) },
	{ name: "fresh-main-ships-profile-identity-and-renames-next-turn", run: m => withGateway(async gateway => {
		// Given: a fresh main without installation rules or global AGENTS.md.
		gateway.body = { nickname: "USER_FIXTURE", agentName: "FIRST_MAIN" };
		const start = taskStart(m, "main");
		ok((await start()).includes("FIRST_MAIN"));
		gateway.body = { nickname: "RENAMED_USER", agentName: "RENAMED_MAIN" };
		// When: the next main turn starts.
		const prompt = await start();
		// Then: only profile identities refresh.
		ok(prompt.includes(JSON.stringify("RENAMED_USER")) && prompt.includes("RENAMED_MAIN"));
		ok(!prompt.includes("FIRST_MAIN") && !prompt.includes("USER_FIXTURE"));
	}) },
	{ name: "fresh-work-ships-user-nickname-without-assistant-name", run: m => withGateway(async gateway => {
		// Given: a fresh work and a distinct main assistant name.
		gateway.body = { nickname: "USER_FIXTURE", agentName: "MAIN_FIXTURE" };
		// When: the work turn starts.
		const prompt = await taskStart(m, "work")();
		// Then: only the user nickname reaches the work prompt.
		ok(prompt.includes(JSON.stringify("USER_FIXTURE")));
		ok(!prompt.includes("MAIN_FIXTURE"));
	}) },
	{ name: "fresh-agent-ships-own-definition-name-and-renames-next-turn", run: m => withGateway(async gateway => {
		// Given: an agent with both rule toggles off and a name distinct from main.
		const snapshot = definition();
		gateway.body = { nickname: "USER_FIXTURE", agentName: "MAIN_FIXTURE" };
		gateway.definition = { ...snapshot, fields: { ...snapshot.fields, name: "FIRST_OWN" } };
		const knowledge = join(gateway.home, "agents/fixture/knowledge");
		mkdirSync(knowledge, { recursive: true });
		// A native session manager (292 collaboration capture) and the unit SDK fake: this home has no OMO install.
		const manager = { getSessionId: () => "guard-session", getSessionFile: () => join(gateway.home, "guard-session.jsonl"), getEntries: () => [] };
		const api = new FakeExtension({ cwd: knowledge, sessionManager: manager });
		m.agentControl(api, async () => fakeSdk);
		try {
			await api.emit("session_start");
			ok(promptOf(await api.emit("before_agent_start", promptEvent())).includes("FIRST_OWN"));
			gateway.definition = { ...snapshot, fields: { ...snapshot.fields, name: "RENAMED_OWN" } };
			// When: the next agent turn starts after the edit.
			const prompt = promptOf(await api.emit("before_agent_start", promptEvent()));
			// Then: its own renamed identity and the user nickname are shipped, not main's name.
			ok(prompt.includes("RENAMED_OWN") && prompt.includes(JSON.stringify("USER_FIXTURE")));
			ok(!prompt.includes("FIRST_OWN") && !prompt.includes("MAIN_FIXTURE"));
		} finally { await api.emit("session_shutdown"); }
	}) },
];

export const load = async (src: string, root: string): Promise<Modules> => ({
	...await import(join(src, "profile-prompt.ts")),
	agentControl: (await import(join(root, "host/omo-bridge/agent-control.ts"))).default,
	taskControl: (await import(join(root, "host/omo-bridge/task-control.ts"))).default,
});
