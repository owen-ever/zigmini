import taskControl from "../../host/omo-bridge/task-control.ts";

type Api = Parameters<typeof taskControl>[0];
type Tool = Parameters<Api["registerTool"]>[0];
type Context = Parameters<Tool["execute"]>[4];
const tools = new Map<string, Tool>();
const actor: unknown = JSON.parse(process.argv[5] ?? "{}");
if (typeof actor !== "object" || actor === null || !("role" in actor) ||
	!["main", "agent"].includes(String(actor.role)) || !("convId" in actor) || typeof actor.convId !== "string") {
	throw new TypeError("fixture_actor_required");
}
const sessionContext: Record<string, string> = { zgw_role: String(actor.role), zgw_conv: actor.convId };
if ("agentId" in actor && typeof actor.agentId === "string") sessionContext.zgw_agent = actor.agentId;
const context: Context = {
	sessionManager: { getSessionFile: () => process.env.T1_SESSION_PATH, getEntries: () => [] },
};
// This adapter only collects the production registrations. No tool response or HTTP is replaced.
const api: Api = {
	sessionKind: "interactive", sessionContext,
	on() {},
	rpc: { handle() {}, emit() {} },
	events: { emit() {}, on: () => () => {} }, sendMessage() {},
	registerTool(tool) { tools.set(tool.name, tool); },
	appendEntry() { throw new TypeError("fixture_durable_entry_not_supported"); },
};
taskControl(api);
const name = process.argv[2];
const tool = name ? tools.get(name) : undefined;
if (!tool) throw new TypeError("fixture_unregistered_tool");
const params: unknown = JSON.parse(process.argv[3] ?? "{}");
if (typeof params !== "object" || params === null || Array.isArray(params)) throw new TypeError("fixture_tool_params");
const key = process.argv[4];
if (!key) throw new TypeError("fixture_tool_key_required");
const result = await tool.execute(key, Object.fromEntries(Object.entries(params)),
	AbortSignal.timeout(10_000), undefined, context);
console.log(JSON.stringify(result));
