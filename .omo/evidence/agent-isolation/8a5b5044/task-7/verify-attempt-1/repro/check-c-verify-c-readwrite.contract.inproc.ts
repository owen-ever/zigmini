/** Verifier scratch (never committed): owner-granted read/write on the registered managed path at HEAD 6f449242. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OWNER, object, startAgentToolEngine, type AgentToolEngine } from "../fixtures/agent-tool-engine.ts";
const AGENT = "agent-vc"; const CONV = "conv-vc";
let h: AgentToolEngine; let inputs = 0;
const agent = () => h.registeredAgent();
async function callTool(tool: string, args: Record<string, unknown>): Promise<string> {
	const inputId = `vc-input-${++inputs}`;
	const seq = h.store.appendEvent(CONV, "message.user", { text: `${tool}` }).seq;
	h.store.appendEvent(CONV, "main.input", { origin: "user", input_ref: { message_seq: seq }, session_path: h.manager.getSessionFile(), handoff: null, input_id: inputId, wire_message: inputId, native_identity: true });
	const before = h.toolResults().length;
	await h.turn(`CALL ${tool} ${JSON.stringify(args)}`, inputId);
	const results = h.toolResults().slice(before);
	return results.map((r) => (object(r).content as unknown[]).map(object).map((p) => String(p.text ?? "")).join("\n")).join(" | ");
}
async function open(tools: readonly ("read" | "write")[]) {
	for (const grant of h.store.toolPermissions.grants(AGENT).filter((row) => row.state === "active")) h.store.toolPermissions.revokeGrant(AGENT, grant.id, { operationId: randomUUID(), expectedRevision: grant.revision }, OWNER);
	for (const tool of tools) h.store.toolPermissions.ownerGrant(AGENT, { operationId: randomUUID(), toolName: tool, operations: tool === "read" ? ["list", "read"] : ["write"] }, OWNER);
	await h.restartEngine({ fresh: true, sessionContext: agent().context });
	await h.ok("set_client_info", { width: 100, capabilities: ["question", "extension_events"] });
	const opened = await agent().bindOpen();
	return opened.pushed.state;
}
const out: Record<string, unknown> = {};
beforeAll(async () => {
	h = await startAgentToolEngine("verify-c-", { registered: { agentId: AGENT, convId: CONV } });
	h.store.createConversation(CONV, "agent", AGENT);
	h.store.toolPermissions.startManaged(AGENT);
	writeFileSync(join(agent().knowledge, "MEMORY.md"), "memo-vc\n");
}, 180_000);
afterAll(async () => { console.log(`VERIFY_C ${JSON.stringify(out)}`); if (h && !h.disposed) await h.dispose({ file: "verify-c.json", body: out }); }, 60_000);
test("C: owner-granted read and write on the registered managed path", async () => {
	out.pushed = await open(["read", "write"]);
	const tools = (h.session as unknown as { getActiveToolNames?: () => string[] }).getActiveToolNames?.() ?? null;
	out.activeHasRead = tools?.includes("read") ?? null;
	out.registration = (h.session as unknown as { getAllTools?: () => { name: string; sourceInfo?: unknown }[] }).getAllTools?.().filter((t) => ["read", "write"].includes(t.name)).map((t) => ({ name: t.name, sourceInfo: t.sourceInfo })) ?? null;
	const card = h.waitForGateway((call) => call.path === "/internal/agent-tools/request", "card:read");
	out.readGranted = (await callTool("read", { path: "MEMORY.md" })).slice(0, 300);
	out.writeGranted = (await callTool("write", { path: "outputs/vc.txt", content: "vc" })).slice(0, 300);
	out.writeLanded = existsSync(join(agent().knowledge, "outputs/vc.txt"));
	const raced = await Promise.race([card.promise.then((a) => ({ card: a.status })), new Promise((r) => setTimeout(() => r({ card: "none-within-3s" }), 3000))]);
	card.cancel();
	out.cardAfterGrantedCalls = raced;
	expect(out.pushed).toBe("applied");
}, 240_000);

test("C2: ungranted read/write on the registered managed path: held call and owner card", async () => {
	out.pushed2 = await open([]);
	const card = h.waitForGateway((call) => call.path === "/internal/agent-tools/request", "card:read-ungranted");
	out.readUngranted = (await callTool("read", { path: "MEMORY.md" })).slice(0, 400);
	const raced = await Promise.race([card.promise.then((a) => ({ card: a.status, body: a.body })), new Promise((r) => setTimeout(() => r({ card: "none-within-3s" }), 3000))]);
	card.cancel();
	out.cardForUngrantedRead = raced;
	const card2 = h.waitForGateway((call) => call.path === "/internal/agent-tools/request", "card:web-ungranted");
	out.webUngranted = (await callTool("webfetch", { url: "http://127.0.0.1:9/x" })).slice(0, 300);
	const raced2 = await Promise.race([card2.promise.then((a) => ({ card: a.status })), new Promise((r) => setTimeout(() => r({ card: "none-within-3s" }), 3000))]);
	card2.cancel();
	out.cardForUngrantedWebfetch = raced2;
	out.warnings = h.entries("agent_tool_card_refused").map((e: unknown) => object(e).data).slice(0, 3);
}, 240_000);
