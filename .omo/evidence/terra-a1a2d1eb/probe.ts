// Live probe: gpt-6.1-terra over the chatgpt-subscription (openai-codex-responses) path.
// Prints statuses only; never prints credentials.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const engine = process.argv[2];
const ids = process.argv.slice(3);
const mod = (p: string) => import(pathToFileURL(join(engine, "node_modules", p)).href);
const ai = "@earendil-works/pi-ai/dist";
const auth = await mod("@code-yeongyu/senpi/dist/core/auth-storage.js");
const codex = await mod(`${ai}/api/openai-codex-responses.js`);
const catalog = (await Bun.file(join(engine, "node_modules", ai, "providers/data/chatgpt-subscription.json")).json())["openai-codex-responses"];
const store = new auth.ReadOnlyAuthStorage(join(process.env.HOME!, ".omo/agent/auth.json"));
const cred = await store.read("chatgpt-subscription");
if (!cred?.access) { console.log(JSON.stringify({ fatal: "no_chatgpt_subscription_credential" })); process.exit(2); }
console.log(JSON.stringify({ credentialExpired: typeof cred.expires === "number" ? cred.expires < Date.now() : "unknown" }));
const base = catalog["chat:gpt-6.1-sol"];
const tool = { name: "get_weather", description: "Get weather for a city", parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"], additionalProperties: false } };
const user = (text: string) => ({ role: "user", content: text, timestamp: Date.now() });
async function run(id: string, name: string, context: object, options: object) {
	const model = { ...(catalog[`chat:${id}`] ?? base), id, name: id };
	const started = Date.now();
	let deltas = 0, text = "", toolCalls: string[] = [], thinking = 0, error: string | undefined, stop: string | undefined, usage: unknown;
	try {
		const s = codex.streamSimple(model, context, { apiKey: cred.access, signal: AbortSignal.timeout(90_000), ...options });
		for await (const ev of s) {
			if (ev.type === "text_delta") { deltas++; text += ev.delta; }
			if (ev.type === "thinking_delta" || ev.type === "thinking_start") thinking++;
			if (ev.type === "toolcall_end") toolCalls.push(`${ev.toolCall?.name}(${JSON.stringify(ev.toolCall?.arguments)})`);
			if (ev.type === "done") { stop = ev.reason; usage = ev.message?.usage && { input: ev.message.usage.input, output: ev.message.usage.output }; }
			if (ev.type === "error") { error = String(ev.error?.errorMessage ?? "error").slice(0, 300); stop = ev.reason; }
		}
	} catch (e) { error = String((e as Error).message).slice(0, 300); }
	console.log(JSON.stringify({ model: id, case: name, ok: !error, stop, error, textDeltas: deltas, text: text.slice(0, 80), toolCalls, thinkingEvents: thinking, usage, ms: Date.now() - started }));
}
const only = process.env.PROBE_ONLY;
for (const id of ids) {
	if (only === "tool") { await run(id, "tool", { messages: [{ role: "system", content: "Use tools when helpful.", toolsAdded: [tool], timestamp: Date.now() }, user("What is the weather in Seoul? Use the tool.")] }, {}); continue; }
	await run(id, "plain", { systemPrompt: "Answer briefly.", messages: [user("Reply with exactly: TERRA_OK")] }, {});
	await run(id, "stream", { systemPrompt: "Answer briefly.", messages: [user("Count from 1 to 20 separated by spaces.")] }, {});
	await run(id, "tool", { messages: [{ role: "system", content: "Use tools when helpful.", toolsAdded: [tool], timestamp: Date.now() }, user("What is the weather in Seoul? Use the tool.")] }, {});
	await run(id, "reasoning-low", { systemPrompt: "Answer briefly.", messages: [user("What is 17*23? Answer with the number only.")] }, { reasoning: "low" });
	await run(id, "reasoning-high", { systemPrompt: "Answer briefly.", messages: [user("What is 17*23? Answer with the number only.")] }, { reasoning: "high" });
}
codex.closeChatGptSubscriptionWebSocketSessions();
process.exit(0);
