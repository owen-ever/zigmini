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
	if (event.streamKind !== "main" || rules === "") return event.payload;
	return appendToSystemPrompt(event, `<${REQUEST_RULES_TAG}>\n${rules}\n</${REQUEST_RULES_TAG}>`);
}

/** The error of a refused turn. The Hub shows its own words for it (HUB_TEXT.instructionsMissing). */
export const INSTRUCTIONS_MISSING = "zgw_instructions_missing";

/**
 * Work 0d5f1d7d, operator decision: a model never answers without the role, rules and memory a bridge extension adds in
 * before_agent_start. Engine 5.1.188 goes on without a call that hung for 60 s (senpi #9477), and any engine goes on without one
 * that threw. That turn is refused: the engine knows the refusal by the error name (senpi provider-request-refusal.ts); 5.1.79
 * reports the error and sends the request. When another model takes a turn over (a fallback after a limit), the engine sends its own
 * prompt for that model, without what the extensions added, so the turn's instructions are added to the request again. A model
 * chosen between two steps of a turn keeps them.
 */
export class TurnInstructions {
	private turn: { text?: string } | undefined;

	/** A turn starts; the returned call takes the instructions made for exactly this turn. Not for a preview, which starts none. */
	begin(): (text: string) => void {
		const turn: { text?: string } = {};
		this.turn = turn;
		return (text) => { turn.text = text; };
	}

	apply(event: ProviderRequestEvent, systemPrompt: () => string): unknown {
		if (this.turn === undefined || event.streamKind !== "main") return event.payload;
		const { text } = this.turn;
		if (text !== undefined) {
			if (systemPrompt().includes(text)) return event.payload;
			const payload = appendToSystemPrompt(event, text);
			if (payload !== event.payload) return payload;
		}
		throw Object.assign(new Error(INSTRUCTIONS_MISSING), { name: "ProviderRequestRefusedError" });
	}
}

/** The payload with `block` at the end of its system prompt; the same payload when it is there or the shape is unknown. */
function appendToSystemPrompt(event: ProviderRequestEvent, block: string): unknown {
	const payload = event.payload;
	if (!record(payload)) return payload;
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
