import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mergeAgentDefinition, parseAgentDefinition } from "../../src/agent/definition.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import { type Harness, startHarness } from "./harness.ts";

// Improvement 474 in the production topology: the real bridge (its whole extension list, agent-control included), the
// real engine host and a scripted model. The engine runs the agent loop and the tool host apart, so this is where the guard
// must find the session's authority. No Hub runs here, so an agent session the test opens gets no policy push: the front
// check (the engine authority the Hub registers) is missing, as after a failed bind or policy push (src/hub.ts bindAgentTools).

setDefaultTimeout(90_000);

const AGENT = "guard-fixture";
let h: Harness;
let stub: ReturnType<typeof Bun.serve>;
let knowledge = "";
let managed = "";

beforeAll(async () => {
	// The gateway's /internal/agent/<id> answer (src/main.ts): the merged definition of the agent's files.
	stub = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
		const path = new URL(req.url).pathname;
		if (path !== `/internal/agent/${AGENT}`) return Response.json({ error: "not_found" }, { status: 404 });
		return Response.json(mergeAgentDefinition(parseAgentDefinition(readFileSync(join(h.home, "agents", AGENT, "agent.md"), "utf8"))));
	} });
	h = await startHarness({ modelFixture: join(import.meta.dir, "../fixtures/agent-authority-guard-model.ts"), workUrl: `http://127.0.0.1:${stub.port}` });
	knowledge = join(h.home, "agents", AGENT, "knowledge");
	mkdirSync(join(knowledge, "outputs"), { recursive: true });
	writeFileSync(join(h.home, "agents", AGENT, "agent.md"), "---\nname: Guard Fixture\ndescription: Authority guard contract\n---\nGuard fixture role.\n");
}, 120_000);
afterAll(async () => { await h?.stop(); stub?.stop(true); }, 180_000);

async function open(name: string, cwd: string, context: Record<string, string>): Promise<string> {
	const opened = await h.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, `${name}.jsonl`), cwd, kind: "interactive", retain_on_disconnect: true,
		permissionPreset: "full-access", context,
	});
	return opened.sessionId;
}
async function write(sessionId: string, id: string, path: string): Promise<OmoEvent> {
	// Both signals are unique to this call (the fixture names the call ag_<id>), so an earlier call's events never match.
	const done = h.waitForEvent(`${id} write`, (e) => e.type === "tool_execution_end" && e.sessionId === sessionId && (e as { toolCallId?: unknown }).toolCallId === `ag_${id}`);
	const idle = h.waitForEvent(`${id} reply`, (e) => e.type === "message_end" && e.sessionId === sessionId && JSON.stringify(e).includes(`ZGW_AUTHORITY_GUARD_DONE ${id}`));
	await h.omo.command("prompt", { sessionId, message: `ZGW_AUTHORITY_GUARD ${id} ${path}` });
	const ended = await done;
	await idle;
	return ended;
}
const resultText = (event: OmoEvent) => JSON.stringify((event as { result?: unknown }).result ?? null);

test("a managed agent session the Hub never governed cannot write, and the refusal is logged", async () => {
	// Given: a managed agent session under full-access with no policy pushed (the front check is missing).
	managed = await open("managed-ungoverned", knowledge, { zgw_conv: "conv-guard", zgw_role: "agent", zgw_agent: AGENT, zgw_tool_authority: "managed" });
	// When: the model writes into the agent's own outputs/ folder, which agent-control allows.
	const ended = await write(managed, "missing", "outputs/missing.txt");
	// Then: the guard refused the call before it ran.
	expect(resultText(ended)).toContain("agent_authority_missing");
	expect(existsSync(join(knowledge, "outputs/missing.txt"))).toBe(false);
	await h.waitForOutput(new RegExp(`agent authority guard: refused agent=${AGENT} conv=conv-guard tool=write call=\\S+ reason=agent_authority_missing$`, "m"), "guard log line");
});

test("after the engine applies a policy that grants write, the same session writes", async () => {
	// Given: the same session (agent-control lets one session hold the agent's knowledge folder); the policy the Hub would push, granting write.
	expect(await h.omo.command("zgw.agent_tool_policy", { sessionId: managed, policy: { revision: 1, grants: [{ toolName: "write" }], missing: "hold" } }))
		.toMatchObject({ revision: 1, grants: 1 });
	// When/Then: the call runs.
	const ended = await write(managed, "granted", "outputs/granted.txt");
	expect(existsSync(join(knowledge, "outputs/granted.txt")) ? readFileSync(join(knowledge, "outputs/granted.txt"), "utf8") : resultText(ended)).toBe("ran granted\n");
	expect(h.processLog()).not.toContain("call=ag_granted");
});

test("a main session on the same bridge keeps writing without any agent authority", async () => {
	const session = await open("main-guard", h.workDir, { zgw_conv: "main", zgw_role: "main" });
	await write(session, "main", "main-guard.txt");
	expect(readFileSync(join(h.workDir, "main-guard.txt"), "utf8")).toBe("ran main\n");
	expect(h.processLog()).not.toMatch(/agent authority guard: refused agent=\S+ conv=main /);
});
