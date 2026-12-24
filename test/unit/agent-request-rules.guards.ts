import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as RequestRules from "../../src/agent-request-rules.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export type Modules = typeof RequestRules;
const RULE = "REQUEST_RULE_FIXTURE";
const BASE = "BASE_SYSTEM_FIXTURE";
const TURN = "TURN_INSTRUCTIONS_FIXTURE";
const request = (api: string, payload: unknown): RequestRules.ProviderRequestEvent => ({ model: { api }, streamKind: "main", payload });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "auxiliary and unclassified requests preserve the original payload", run: (m) => {
		const payload = Object.freeze({ instructions: BASE });
		for (const streamKind of [undefined, "auxiliary"] as const) {
			strictEqual(m.applyRequestRules({ payload, model: { api: "openai-responses" }, streamKind }, RULE), payload);
		}
		strictEqual(m.applyRequestRules(request("openai-responses", payload), ""), payload);
		strictEqual(m.applyRequestRules(request("unhandled-api", payload), RULE), payload);
	} },
	{ name: "responses requests preserve the prefix and never accumulate on repeated hooks", run: (m) => {
		const payload = Object.freeze({ instructions: BASE, input: Object.freeze([{ role: "user", content: "TURN" }]) });
		const block = `<${m.REQUEST_RULES_TAG}>\n${RULE}\n</${m.REQUEST_RULES_TAG}>`;
		for (const api of ["openai-responses", "openai-codex-responses", "azure-openai-responses"]) {
			const first = m.applyRequestRules(request(api, payload), RULE);
			deepStrictEqual(first, { ...payload, instructions: `${BASE}\n\n${block}` });
			deepStrictEqual(m.applyRequestRules(request(api, first), RULE), first);
		}
		deepStrictEqual(payload, { instructions: BASE, input: [{ role: "user", content: "TURN" }] });
	} },
	{ name: "a later hook suffix does not duplicate the request block on replay", run: (m) => {
		const block = `<${m.REQUEST_RULES_TAG}>\n${RULE}\n</${m.REQUEST_RULES_TAG}>`;
		const payload = Object.freeze({ instructions: `${BASE}\n\n${block}\nANOTHER_HOOK_FIXTURE` });
		deepStrictEqual(m.applyRequestRules(request("openai-codex-responses", payload), RULE), payload);
	} },
	{ name: "chat completion replaces only the instruction entry and preserves user history", run: (m) => {
		const system = Object.freeze({ role: "developer", content: BASE });
		const user = Object.freeze({ role: "user", content: "TURN" });
		const payload = Object.freeze({ messages: Object.freeze([system, user]) });
		const block = `<${m.REQUEST_RULES_TAG}>\n${RULE}\n</${m.REQUEST_RULES_TAG}>`;
		const first = m.applyRequestRules(request("openai-completions", payload), RULE);
		deepStrictEqual(first, { messages: [{ role: "developer", content: `${BASE}\n\n${block}` }, user] });
		deepStrictEqual(m.applyRequestRules(request("openai-completions", first), RULE), first);
		deepStrictEqual(payload.messages, [system, user]);
	} },
	{ name: "chat completion adds a system entry only to the transient request without one", run: (m) => {
		const payload = Object.freeze({ messages: Object.freeze([{ role: "user", content: "TURN" }]) });
		const block = `<${m.REQUEST_RULES_TAG}>\n${RULE}\n</${m.REQUEST_RULES_TAG}>`;
		const first = m.applyRequestRules(request("openai-completions", payload), RULE);
		deepStrictEqual(first, { messages: [{ role: "system", content: block }, ...payload.messages] });
		deepStrictEqual(m.applyRequestRules(request("openai-completions", first), RULE), first);
		strictEqual(payload.messages.length, 1);
	} },
	{ name: "block-based instruction payloads get one added block without touching cache controls", run: (m) => {
		const part = Object.freeze({ type: "text", text: BASE, cache_control: Object.freeze({ type: "ephemeral" }) });
		const content = Object.freeze([part]);
		const block = { type: "text", text: `<${m.REQUEST_RULES_TAG}>\n${RULE}\n</${m.REQUEST_RULES_TAG}>` };
		for (const [api, payload, expected] of [
			["openai-completions", { messages: [{ role: "system", content }] }, { messages: [{ role: "system", content: [part, block] }] }],
			["anthropic-messages", { system: content }, { system: [part, block] }],
		] as const) {
			const first = m.applyRequestRules(request(api, payload), RULE);
			deepStrictEqual(first, expected);
			deepStrictEqual(m.applyRequestRules(request(api, first), RULE), expected);
		}
		deepStrictEqual(content, [part]);
	} },
	{ name: "plain and absent provider instruction slots receive exactly one request block", run: (m) => {
		const block = `<${m.REQUEST_RULES_TAG}>\n${RULE}\n</${m.REQUEST_RULES_TAG}>`;
		for (const [api, payload, expected] of [
			["anthropic-messages", { system: BASE }, { system: `${BASE}\n\n${block}` }],
			["anthropic-messages", {}, { system: block }],
			["openai-responses", {}, { instructions: block }],
			["claude-sdk-oauth", {}, { systemPrompt: { type: "custom", prompt: block, snapshot: false } }],
			["claude-sdk-oauth", { systemPrompt: { type: "preset", preset: "claude_code" } }, { systemPrompt: { type: "preset", preset: "claude_code", append: block, snapshot: false } }],
		] as const) {
			const first = m.applyRequestRules(request(api, payload), RULE);
			deepStrictEqual(first, expected);
			deepStrictEqual(m.applyRequestRules(request(api, first), RULE), expected);
		}
	} },
	{ name: "unknown payload shapes remain unchanged at the provider boundary", run: (m) => {
		for (const [api, payload] of [
			["openai-responses", null],
			["openai-completions", {}],
			["openai-completions", { messages: [{ role: "system", content: null }] }],
			["claude-sdk-oauth", { systemPrompt: null }],
			["claude-sdk-oauth", { systemPrompt: { type: "future" } }],
			["claude-sdk-oauth", { systemPrompt: { type: "future", prompt: [BASE] } }],
			["claude-sdk-oauth", { systemPrompt: { type: "custom", prompt: null } }],
		] as const) deepStrictEqual(m.applyRequestRules(request(api, payload), RULE), payload);
	} },
	{ name: "Claude custom instructions remain stable but are not snapshotted", run: (m) => {
		const block = `<${m.REQUEST_RULES_TAG}>\n${RULE}\n</${m.REQUEST_RULES_TAG}>`;
		for (const systemPrompt of [BASE, { type: "custom", prompt: BASE, snapshot: true }]) {
			const payload = Object.freeze({ systemPrompt, model: "fixture" });
			const first = m.applyRequestRules(request("claude-sdk-oauth", payload), RULE);
			deepStrictEqual(first, { model: "fixture", systemPrompt: { type: "custom", prompt: `${BASE}\n\n${block}`, snapshot: false } });
			deepStrictEqual(m.applyRequestRules(request("claude-sdk-oauth", first), RULE), first);
			strictEqual(payload.systemPrompt, systemPrompt);
		}
	} },
	{ name: "Claude preset and array forms retain their original configuration", run: (m) => {
		const block = `<${m.REQUEST_RULES_TAG}>\n${RULE}\n</${m.REQUEST_RULES_TAG}>`;
		const variants = [
			{ before: { type: "preset", preset: "claude_code", append: BASE, excludeDynamicSections: true }, after: { type: "preset", preset: "claude_code", append: `${BASE}\n\n${block}`, excludeDynamicSections: true, snapshot: false } },
			{ before: [BASE], after: { type: "custom", prompt: [BASE, block], snapshot: false } },
			{ before: { type: "custom", prompt: [BASE] }, after: { type: "custom", prompt: [BASE, block], snapshot: false } },
		];
		for (const variant of variants) {
			const payload = Object.freeze({ systemPrompt: variant.before });
			const first = m.applyRequestRules(request("claude-sdk-oauth", payload), RULE);
			deepStrictEqual(first, { systemPrompt: variant.after });
			deepStrictEqual(m.applyRequestRules(request("claude-sdk-oauth", first), RULE), first);
		}
	} },
	{ name: "a turn whose instructions were never made is refused by the engine's error name", run: (m) => {
		const instructions = new m.TurnInstructions();
		const payload = Object.freeze({ instructions: BASE });
		const main = request("openai-responses", payload);
		strictEqual(instructions.apply(main, () => BASE), payload, "a run without before_agent_start stays as it is");
		const made = instructions.begin();
		throws(() => instructions.apply(main, () => BASE), { name: "ProviderRequestRefusedError", message: m.INSTRUCTIONS_MISSING });
		for (const streamKind of [undefined, "auxiliary"] as const) strictEqual(instructions.apply({ ...main, streamKind }, () => BASE), payload);
		made(TURN);
		strictEqual(instructions.apply(main, () => `${BASE}\n\n${TURN}`), payload);
	} },
	{ name: "a turn that lost its instructions on the way gets them back, or is refused", run: (m) => {
		const instructions = new m.TurnInstructions();
		instructions.begin()(TURN);
		const payload = Object.freeze({ instructions: BASE });
		deepStrictEqual(instructions.apply(request("openai-responses", payload), () => BASE), { instructions: `${BASE}\n\n${TURN}` });
		for (const lost of [request("unhandled-api", payload), request("openai-responses", null)]) {
			throws(() => instructions.apply(lost, () => BASE), { name: "ProviderRequestRefusedError", message: m.INSTRUCTIONS_MISSING });
		}
	} },
	{ name: "a late answer of an earlier turn never stands for the turn that runs now", run: (m) => {
		const instructions = new m.TurnInstructions();
		const payload = Object.freeze({ instructions: BASE });
		const late = instructions.begin(), made = instructions.begin();
		late("EARLIER_TURN_FIXTURE");
		throws(() => instructions.apply(request("openai-responses", payload), () => BASE), { message: m.INSTRUCTIONS_MISSING });
		made(TURN);
		deepStrictEqual(instructions.apply(request("openai-responses", payload), () => BASE), { instructions: `${BASE}\n\n${TURN}` });
	} },
	{ name: "request file loading drops comments and captures only that file", run: (m) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-request-rules-"));
		try {
			const file = join(root, "request.md");
			writeFileSync(file, `<!-- fixture -->\n${RULE}\n`);
			const captured = m.loadRequestRules(file);
			strictEqual(captured, RULE);
			writeFileSync(file, "NEXT_FIXTURE");
			strictEqual(captured, RULE);
			strictEqual(m.loadRequestRules(file), "NEXT_FIXTURE");
			strictEqual(m.loadRequestRules(join(root, "missing.md")), "");
		} finally { rmSync(root, { recursive: true, force: true }); }
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent-request-rules.ts", anchor: "export function applyRequestRules" },
	{ file: "src/agent-request-rules.ts", anchor: "export class TurnInstructions" },
	{ file: "src/agent-request-rules.ts", anchor: "function appendToSystemPrompt" },
];

export const load = async (src: string): Promise<Modules> => import(join(src, "agent-request-rules.ts"));
