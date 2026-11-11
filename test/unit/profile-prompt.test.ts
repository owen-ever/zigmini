import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import agentControl from "../../host/omo-bridge/agent-control.ts";
import taskControl from "../../host/omo-bridge/task-control.ts";
import { definition, FakeExtension, fakeSdk, promptEvent, promptOf } from "../fixtures/agent-control.ts";
import * as profilePrompt from "../../src/profile-prompt.ts";
import { GUARDS } from "./profile-prompt.guards.ts";

for (const guard of GUARDS) test(`bug 265 guard: ${guard.name}`, () => guard.run({ ...profilePrompt, agentControl, taskControl }));

type Role = "main" | "work" | "agent";

async function freshInstall(role: Role, run: (fixture: {
	start(): Promise<string>;
	profile: { nickname: string; agentName: string; status: number };
	agent: { name: string; status: number };
	requests: string[];
}) => Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-profile-prompt-"));
	const saved = { HOME: process.env.HOME, ZIGMINI_HOME: process.env.ZIGMINI_HOME,
		ZGW_WORK_URL: process.env.ZGW_WORK_URL, ZGW_OMO_TOKEN_FILE: process.env.ZGW_OMO_TOKEN_FILE };
	const profile = { nickname: "PROFILE_NICKNAME_FIXTURE", agentName: "PROFILE_ASSISTANT_FIXTURE", status: 200 };
	const agent = { name: "OWN_AGENT_FIXTURE", status: 200 };
	const requests: string[] = [];
	const server = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch(request) {
			const path = new URL(request.url).pathname;
			requests.push(path);
			if (path === "/api/profile") return Response.json(profile, { status: profile.status });
			if (path === "/internal/agent/fixture") {
				expect(request.headers.get("authorization")).toBe("Bearer profile-fixture-token");
				const snapshot = definition();
				return Response.json({ ...snapshot, fields: { ...snapshot.fields, name: agent.name } }, { status: agent.status });
			}
			return new Response(null, { status: 404 });
		},
	});
	let shutdown = async () => {};
	try {
		// Given: a fresh isolated home, no installation rules and no global AGENTS.md hint.
		process.env.HOME = home;
		process.env.ZIGMINI_HOME = home;
		process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
		process.env.ZGW_OMO_TOKEN_FILE = join(home, "token");
		writeFileSync(join(home, "token"), "profile-fixture-token");
		expect(existsSync(join(home, "rules.md"))).toBe(false);
		expect(existsSync(join(home, ".omo/agent/AGENTS.md"))).toBe(false);
		let start: () => Promise<string>;
		switch (role) {
			case "agent": {
				const knowledge = join(home, "agents/fixture/knowledge");
				mkdirSync(knowledge, { recursive: true });
				// The native session manager always has these methods; the collaboration control captures it at session_start (292),
				// and the agent session installs its file boundary from the SDK, which this unit home has no OMO install for.
				const manager = { getSessionId: () => "profile-session", getSessionFile: () => join(home, "profile-session.jsonl"), getEntries: () => [] };
				const api = new FakeExtension({ cwd: knowledge, sessionManager: manager });
				agentControl(api, async () => fakeSdk);
				await api.emit("session_start");
				shutdown = async () => { await api.emit("session_shutdown"); };
				start = async () => promptOf(await api.emit("before_agent_start", promptEvent()));
				break;
			}
			case "main":
			case "work": {
				const handlers = new Map<string, unknown>();
				taskControl({
					sessionKind: role === "main" ? "interactive" : "worker",
					sessionContext: { zgw_role: role, zgw_conv: "fixture", zgw_work: "fixture" },
					rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } },
					on: (name, handler) => { handlers.set(name, handler); }, registerTool() {}, appendEntry() {},
				});
				start = async () => {
					const handler = handlers.get("before_agent_start");
					if (typeof handler !== "function") throw new Error("before_agent_start_missing");
					return promptOf(await handler({ systemPrompt: "BASE_FIXTURE" }));
				};
				break;
			}
			default: {
				const unreachable: never = role;
				throw new Error(`unknown_role:${unreachable}`);
			}
		}
		await run({ start, profile, agent, requests });
	} finally {
		await shutdown();
		server.stop(true);
		for (const [key, value] of Object.entries(saved)) {
			if (value === undefined) delete process.env[key]; else process.env[key] = value;
		}
		const trash = join(homedir(), ".Trash");
		mkdirSync(trash, { recursive: true });
		renameSync(home, join(trash, basename(home)));
	}
}

test("bug 265: fresh-install agent receives its own definition name", async () => {
	await freshInstall("agent", async ({ start, agent, profile }) => {
		// Given: the definition name differs from the gateway assistant name.
		// When: the first turn starts.
		const prompt = await start();
		// Then: only the agent's own identity reaches the prompt.
		expect(prompt).toContain(agent.name);
		expect(prompt).not.toContain(profile.agentName);
	});
});

test("bug 265: an existing agent receives its renamed definition next turn", async () => {
	await freshInstall("agent", async ({ start, agent }) => {
		// Given: an agent has already taken a turn under its original name.
		await start();
		agent.name = "RENAMED_AGENT_FIXTURE";
		// When: the next turn starts after an edit.
		const prompt = await start();
		// Then: the new name reaches the existing session.
		expect(prompt).toContain(agent.name);
		expect(prompt).not.toContain("OWN_AGENT_FIXTURE");
	});
});

test("bug 265: the agent definition name loses control characters", async () => {
	await freshInstall("agent", async ({ start, agent }) => {
		// Given: an edited definition name contains prompt line controls.
		agent.name = "OWN\n\r\u0000\u2028\u200bSAFE";
		// When: a turn reads the edited name.
		const prompt = await start();
		// Then: both identity slots use the safe name.
		expect(prompt.split(JSON.stringify("OWNSAFE"))).toHaveLength(3);
	});
});

for (const role of ["main", "agent", "work"] as const) {
	test(`bug 265: fresh-install ${role} receives the profile nickname without rules hints`, async () => {
		await freshInstall(role, async ({ start, profile, requests }) => {
			// When: the first turn starts through the extension's real hook.
			const prompt = await start();
			// Then: the profile data, not any pinned prose, reaches the model.
			expect(prompt).toContain(JSON.stringify(profile.nickname));
			expect(requests.filter(path => path === "/api/profile")).toHaveLength(1);
		});
	});
	test(`bug 265: ${role} receives the nickname renamed between turns`, async () => {
		await freshInstall(role, async ({ start, profile }) => {
			// Given: the session has already read the previous nickname.
			await start();
			profile.nickname = "RENAMED_NICKNAME_FIXTURE";
			// When: the next turn starts.
			const prompt = await start();
			// Then: only the new nickname is present.
			expect(prompt).toContain(JSON.stringify(profile.nickname));
			expect(prompt).not.toContain("PROFILE_NICKNAME_FIXTURE");
		});
	});
	test(`bug 265: ${role} keeps the last profile when the gateway fails`, async () => {
		await freshInstall(role, async ({ start, profile, agent }) => {
			// Given: a successful turn followed by gateway failures for both endpoints.
			const previous = await start();
			profile.status = agent.status = 503;
			profile.nickname = agent.name = "UNAVAILABLE_NEW_VALUE";
			// When: a new turn starts during the outage.
			const prompt = await start();
			// Then: the last known identity remains intact.
			expect(prompt).toBe(previous);
		});
	});
	for (const nickname of ["Me", "나"]) test(`bug 265: ${role} treats default ${nickname} as not set`, async () => {
		await freshInstall(role, async ({ start, profile }) => {
			// Given: only a built-in nickname is set.
			profile.nickname = nickname;
			// When: the turn starts.
			const prompt = await start();
			// Then: the not-set builder output is shipped, not a quoted default name.
			expect(prompt).toContain(profilePrompt.nicknamePrompt(nickname));
			expect(prompt).not.toContain(JSON.stringify(nickname));
		});
	});
	test(`bug 265: ${role} strips nickname controls before prompt injection`, async () => {
		await freshInstall(role, async ({ start, profile }) => {
			// Given: profile data includes line separators and control characters.
			profile.nickname = "SAFE\n\r\u0000\u2028\u2029\u200bNAME";
			// When: the turn starts.
			const prompt = await start();
			// Then: a single safe data value reaches the prompt.
			expect(prompt).toContain(JSON.stringify("SAFENAME"));
			expect(prompt).not.toContain(JSON.stringify(profile.nickname));
		});
	});
}

test("agent-ux todo 9: the agent's nickname line yields to a form of address in its role instructions; main and work keep the rules sentence", async () => {
	const RULES = 'The user\'s gateway profile nickname is "PROFILE_NICKNAME_FIXTURE". Address the user by it as the rules say.';
	const OVERRIDE = 'The user\'s gateway profile nickname is "PROFILE_NICKNAME_FIXTURE". Address the user by it unless your role instructions above set another form of address.';
	await freshInstall("agent", async ({ start, profile }) => {
		// When: the first agent turn starts (no daily reminder yet, so the nickname line closes the prompt).
		const prompt = await start();
		// Then: the role instructions (earlier in the prompt) may override the address; main's rules sentence is absent.
		expect(prompt.endsWith(OVERRIDE)).toBe(true);
		expect(prompt.endsWith(profilePrompt.agentNicknamePrompt(profile.nickname))).toBe(true);
		expect(prompt).not.toContain("as the rules say");
	});
	for (const role of ["main", "work"] as const) {
		await freshInstall(role, async ({ start }) => {
			const prompt = await start();
			expect(prompt).toContain(RULES);
			expect(prompt).not.toContain("unless your role instructions");
		});
	}
});

test("agent-ux todo 9: without a usable nickname the agent variant keeps the existing sentences", () => {
	for (const nickname of [undefined, "", " \n ", "Me", "나"]) expect(profilePrompt.agentNicknamePrompt(nickname)).toBe(profilePrompt.nicknamePrompt(nickname));
	expect(profilePrompt.agentNicknamePrompt("CUSTOM")).toBe('The user\'s gateway profile nickname is "CUSTOM". Address the user by it unless your role instructions above set another form of address.');
	expect(profilePrompt.nicknamePrompt("CUSTOM")).toBe('The user\'s gateway profile nickname is "CUSTOM". Address the user by it as the rules say.');
});

test("bug 265: main refreshes its profile agentName without using the agent definition", async () => {
	await freshInstall("main", async ({ start, profile, requests }) => {
		// Given: an open main session and an edited gateway assistant name.
		expect(await start()).toContain(profile.agentName);
		profile.agentName = "RENAMED_MAIN_FIXTURE";
		// When: another turn starts.
		const prompt = await start();
		// Then: main uses only the new profile name, not an agent definition.
		expect(prompt).toContain(profile.agentName);
		expect(prompt).not.toContain("PROFILE_ASSISTANT_FIXTURE");
		expect(requests.every(path => path === "/api/profile")).toBe(true);
	});
});

test("bug 265: work gets the user nickname but neither assistant identity", async () => {
	await freshInstall("work", async ({ start, profile, agent, requests }) => {
		// Given/When: a work turn starts with distinct assistant names in the endpoints.
		const prompt = await start();
		// Then: neither assistant name is injected into the work role.
		expect(prompt).toContain(JSON.stringify(profile.nickname));
		expect(prompt).not.toContain(profile.agentName);
		expect(prompt).not.toContain(agent.name);
		expect(requests).toEqual(["/api/profile"]);
	});
});
