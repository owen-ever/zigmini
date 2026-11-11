import { Q03BoundaryError, Q03Budget } from "./live-q03-policy.ts";

export interface Q03SdkInput {
	readonly prompt: unknown;
	readonly options: Readonly<Record<string, unknown>>;
}

export interface Q03SdkShape {
	readonly toolCount: number;
	readonly customServer: boolean;
	readonly phase?: "init";
	readonly attachmentTool?: boolean;
	readonly customStatus?: string;
}

function asyncIterable(value: object): value is object & AsyncIterable<unknown> {
	return typeof Reflect.get(value, Symbol.asyncIterator) === "function";
}

export function restrictQ03McpServer<T>(createServer: (options: unknown) => T, options: unknown): T {
	if (options === null || typeof options !== "object" || Array.isArray(options) ||
		Reflect.get(options, "name") !== "custom-tools") throw new Q03BoundaryError("invalid_request");
	const tools: unknown = Reflect.get(options, "tools");
	if (!Array.isArray(tools)) throw new Q03BoundaryError("invalid_request");
	const allowed = tools.filter((tool: unknown) => tool !== null && typeof tool === "object" &&
		!Array.isArray(tool) && Reflect.get(tool, "name") === "zgw_attachment_read");
	if (allowed.length !== 1) throw new Q03BoundaryError("invalid_request");
	return createServer({ ...options, tools: allowed });
}

export function restrictQ03Sdk<T>(
	query: (input: Q03SdkInput) => T, origin: string, sandboxSpawn: (options: unknown) => unknown,
	observe?: (shape: Q03SdkShape) => void,
): (input: Q03SdkInput) => T {
	if (typeof sandboxSpawn !== "function") throw new Q03BoundaryError("invalid_request");
	let url: URL;
	try { url = new URL(origin); }
	catch (error) {
		if (!(error instanceof TypeError)) throw error;
		throw new Q03BoundaryError("invalid_request");
	}
	if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || Number(url.port) < 1 ||
		url.username || url.password || url.search || url.hash ||
		!/^\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(url.pathname)) {
		throw new Q03BoundaryError("invalid_request");
	}
	const budget = new Q03Budget();
	return (input) => {
		const env = input.options.env;
		if (env !== undefined && (env === null || typeof env !== "object" || Array.isArray(env))) {
			throw new Q03BoundaryError("invalid_request");
		}
		budget.admit({
			provider: "anthropic-subscription",
			model: input.options.model,
			method: "POST",
			path: "/v1/messages",
		});
		const servers = input.options.mcpServers;
		observe?.({
			toolCount: 0,
			customServer: servers !== null && typeof servers === "object" && Object.hasOwn(servers, "custom-tools"),
		});
		const result = query({
			...input,
			options: {
				...input.options,
				tools: [],
				env: { ...Object.fromEntries(Object.entries(env ?? {})), ANTHROPIC_BASE_URL: origin, ENABLE_TOOL_SEARCH: "false", CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1" },
				spawnClaudeCodeProcess: sandboxSpawn,
			},
		});
		if (observe && result !== null && typeof result === "object" && asyncIterable(result)) {
			return new Proxy(result, {
				get(target, property) {
					if (property === Symbol.asyncIterator) return async function* () {
						for await (const message of target) {
							if (message !== null && typeof message === "object" &&
								Reflect.get(message, "type") === "system" && Reflect.get(message, "subtype") === "init") {
								const tools: unknown = Reflect.get(message, "tools");
								const servers: unknown = Reflect.get(message, "mcp_servers");
								const custom = Array.isArray(servers) ? servers.find((entry) =>
									entry !== null && typeof entry === "object" && Reflect.get(entry, "name") === "custom-tools") : undefined;
								const status: unknown = custom ? Reflect.get(custom, "status") : undefined;
								const known = ["connected", "failed", "pending", "needs-auth", "disabled"];
								observe({
									phase: "init",
									toolCount: Array.isArray(tools) ? tools.length : 0,
									customServer: custom !== undefined,
									attachmentTool: Array.isArray(tools) && tools.some((tool) =>
										typeof tool === "string" && tool.endsWith("__zgw_attachment_read")),
									customStatus: typeof status === "string" && known.includes(status) ? status : "other",
								});
							}
							yield message;
						}
					};
					const value: unknown = Reflect.get(target, property, target);
					return typeof value === "function" ? value.bind(target) : value;
				},
			});
		}
		return result;
	};
}
