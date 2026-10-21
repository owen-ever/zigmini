import { fileURLToPath } from "node:url";
import { readRulesFile } from "./agent-rules.ts";

export const PACKAGE_REQUEST_RULES_FILE = fileURLToPath(new URL("../assets/agent/gateway-request-rules.md", import.meta.url));
export const REQUEST_RULES_TAG = "zigmini-request-rules";

export interface ProviderRequestEvent {
	readonly payload: unknown;
	readonly model?: { readonly api: string };
	readonly streamKind?: "main" | "auxiliary";
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** Captured by one extension instance. Updates take effect when a new instance loads. */
export function loadRequestRules(file = PACKAGE_REQUEST_RULES_FILE): string {
	return readRulesFile(file).text;
}

/** Changes only the final request payload. Never modifies the session's prompt or messages. */
export function applyRequestRules(event: ProviderRequestEvent, rules: string): unknown {
	const payload = event.payload;
	if (event.streamKind !== "main" || rules === "" || !record(payload)) return payload;
	const block = `<${REQUEST_RULES_TAG}>\n${rules}\n</${REQUEST_RULES_TAG}>`;
	const append = (text: string): string => text.includes(block) ? text : `${text}${text === "" ? "" : "\n\n"}${block}`;
	switch (event.model?.api) {
		case "openai-responses":
		case "openai-codex-responses":
		case "azure-openai-responses":
			return { ...payload, instructions: append(typeof payload.instructions === "string" ? payload.instructions : "") };
		case "openai-completions": {
			if (!Array.isArray(payload.messages)) return payload;
			const at = payload.messages.findIndex((message) => record(message) && (message.role === "system" || message.role === "developer"));
			if (at < 0) return { ...payload, messages: [{ role: "system", content: block }, ...payload.messages] };
			return {
				...payload,
				messages: payload.messages.map((message, index) => {
					if (index !== at || !record(message)) return message;
					if (typeof message.content === "string") return { ...message, content: append(message.content) };
					if (!Array.isArray(message.content)) return message;
					const present = message.content.some((part) => record(part) && part.type === "text" && part.text === block);
					return present ? message : { ...message, content: [...message.content, { type: "text", text: block }] };
				}),
			};
		}
		case "anthropic-messages": {
			if (!Array.isArray(payload.system)) return { ...payload, system: append(typeof payload.system === "string" ? payload.system : "") };
			const present = payload.system.some((part) => record(part) && part.type === "text" && part.text === block);
			return present ? payload : { ...payload, system: [...payload.system, { type: "text", text: block }] };
		}
		case "claude-sdk-oauth": {
			const system = payload.systemPrompt;
			// SDK snapshots are durable. Keep the same prompt prefix, but do not record this request decoration.
			if (typeof system === "string") return { ...payload, systemPrompt: { type: "custom", prompt: append(system), snapshot: false } };
			if (strings(system)) {
				return { ...payload, systemPrompt: { type: "custom", prompt: system.includes(block) ? system : [...system, block], snapshot: false } };
			}
			if (system === undefined) {
				return { ...payload, systemPrompt: { type: "custom", prompt: block, snapshot: false } };
			}
			if (!record(system)) return payload;
			if (system.type === "preset") {
				return { ...payload, systemPrompt: { ...system, append: append(typeof system.append === "string" ? system.append : ""), snapshot: false } };
			}
			if (system.type === "custom" && typeof system.prompt === "string") {
				return { ...payload, systemPrompt: { ...system, prompt: append(system.prompt), snapshot: false } };
			}
			if (system.type === "custom" && strings(system.prompt)) {
				return { ...payload, systemPrompt: { ...system, prompt: system.prompt.includes(block) ? system.prompt : [...system.prompt, block], snapshot: false } };
			}
			return payload;
		}
		default:
			return payload;
	}
}
