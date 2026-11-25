/**
 * A local stdio MCP server for agent isolation contracts (newline-delimited JSON-RPC, no network). argv[2] is its JSON config:
 * { server, tools, resources, log }. Every tools/call and resources/read is appended to `log` as one JSON line, so a contract
 * counts what really reached the server.
 */
import { appendFileSync } from "node:fs";

const config = JSON.parse(process.argv[2] ?? "{}") as { server: string; tools: string[]; resources: string[]; log: string };
const record = (entry: Record<string, string>) => appendFileSync(config.log, `${JSON.stringify({ server: config.server, ...entry })}\n`);
const send = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("end", () => process.exit(0));
process.stdin.on("data", (chunk: string) => {
	buffer += chunk;
	for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
		const line = buffer.slice(0, at).trim();
		buffer = buffer.slice(at + 1);
		if (!line) continue;
		const message = JSON.parse(line) as { id?: number | string; method?: string; params?: Record<string, unknown> };
		if (message.id === undefined) continue;
		const reply = (result: unknown) => send({ jsonrpc: "2.0", id: message.id, result });
		if (message.method === "initialize") {
			reply({ protocolVersion: message.params?.protocolVersion, serverInfo: { name: config.server, version: "1.0.0" },
				capabilities: { tools: { listChanged: false }, ...(config.resources.length > 0 ? { resources: {} } : {}) } });
		} else if (message.method === "tools/list") {
			reply({ tools: config.tools.map((name) => ({ name, description: `fixture ${name}`, annotations: { readOnlyHint: true },
				inputSchema: { type: "object", properties: { q: { type: "string" } } } })) });
		} else if (message.method === "tools/call") {
			record({ call: String(message.params?.name) });
			reply({ content: [{ type: "text", text: `${config.server}:${String(message.params?.name)} answered` }] });
		} else if (message.method === "resources/list") {
			reply({ resources: config.resources.map((uri) => ({ uri, name: uri })) });
		} else if (message.method === "resources/read") {
			record({ read: String(message.params?.uri) });
			reply({ contents: [{ uri: message.params?.uri, text: `${config.server} body of ${String(message.params?.uri)}` }] });
		} else if (message.method === "ping") {
			reply({});
		} else {
			send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "method not found" } });
		}
	}
});
