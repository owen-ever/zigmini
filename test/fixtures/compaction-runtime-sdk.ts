import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { FACTS } from "./compaction-policy.ts";
import { engineExports } from "./engine-exports.ts";
import { REQUEST_RULES_TAG } from "../../src/agent-request-rules.ts";

type User = { readonly uuid?: string; readonly message: { readonly role: string; readonly content: unknown } };
type Query = { readonly prompt: AsyncIterable<User>; readonly options: {
	readonly sessionId?: string; readonly resume?: string; readonly extraArgs?: Readonly<Record<string, unknown>>;
	readonly systemPrompt?: unknown; readonly env?: Readonly<Record<string, string | undefined>>;
} };
type Context = { readonly sessionManager: { getSessionId(): string } };
type Api = {
	on(name: "session_start", handler: (event: unknown, ctx: Context) => void): void;
	readonly rpc: { handle(name: string, handler: (data: unknown) => unknown): void };
};
type Resident = { readonly generation: number; readonly sdkSessionId: string; readonly state: string;
	readonly pendingForkReason: string | null; readonly taintedReason: string | null; readonly sentCount: number };

/** The conversation a query resumes: engine 5.1.188 writes the earlier messages to Claude Code's transcript and sends only the last one. */
function resumedText({ resume, env }: Query["options"]): string {
	const root = env?.CLAUDE_CONFIG_DIR ?? join(env?.HOME ?? "", ".claude");
	if (resume === undefined || !existsSync(root)) return "";
	const [file] = new Bun.Glob(`projects/*/${resume}.jsonl`).scanSync({ cwd: root, absolute: true });
	return file === undefined ? "" : readFileSync(file, "utf8");
}

/** Narrow SDK seam only: CLI factory, auth preparation, adapter and resident registry stay real. */
export default async function sdkProbe(pi: Api): Promise<void> {
	const binary = process.env.ZGW_OMO_BIN;
	if (!binary) throw new TypeError("candidate_binary_required");
	const dist = join(dirname(dirname(realpathSync(binary))), "../@code-yeongyu/senpi/dist");
	const { getSdkBoundary, getSession } = await engineExports(dist, "getSdkBoundary", "getSession");
	let context: Context | undefined;
	let mode = "normal";
	let held = false;
	let entered = Promise.withResolvers<void>();
	let released = Promise.withResolvers<void>();
	const requests: { readonly resident: boolean; readonly resumed: string; readonly content: unknown; readonly ruleCount: number; readonly snapshot: unknown }[] = [];
	let starts = 0;
	let closes = 0;
	Object.assign(getSdkBoundary(), {
		query(input: Query) {
			starts += 1;
			const resident = Object.hasOwn(input.options.extraArgs ?? {}, "replay-user-messages");
			const closed = Promise.withResolvers<void>();
			let stopped = false;
			return {
				close() { if (!stopped) { stopped = true; closes += 1; closed.resolve(); } },
				async interrupt() { stopped = true; closed.resolve(); },
				async *[Symbol.asyncIterator]() {
					const iterator = input.prompt[Symbol.asyncIterator]();
					for (;;) {
						const next = await Promise.race([iterator.next(), closed.promise.then(() => ({ done: true as const }))]);
						if (next.done || stopped) return;
						const user = next.value;
						const prompt = input.options.systemPrompt;
						requests.push({ resident, resumed: resumedText(input.options), content: user.message.content,
							ruleCount: JSON.stringify([prompt, user.message.content]).split(`<${REQUEST_RULES_TAG}>`).length - 1,
							snapshot: typeof prompt === "object" && prompt !== null && "snapshot" in prompt ? prompt.snapshot : null });
						if (resident) yield { ...user, type: "user", isReplay: true };
						else {
							entered.resolve();
							if (held) await released.promise;
							if (mode === "refusal") {
								yield { type: "assistant", message: { stop_reason: "refusal",
									stop_details: { explanation: "public fixture refusal with 429 connection", category: "public-fixture" } } };
								return;
							}
						}
						const result = resident ? "PUBLIC_SDK_READY" :
							`<task-intent>Build the public ledger. ${FACTS.join("\n")}</task-intent><summary>Public ledger progress.</summary>`;
						yield { type: "result", subtype: "success", result,
							session_id: (input.options.sessionId ?? input.options.resume ?? "public-auxiliary"),
							user_message_uuid: user.uuid, stop_reason: "end_turn",
							usage: { input_tokens: 0, output_tokens: 0 } };
						if (!resident) return;
					}
				},
			};
		},
	});
	pi.on("session_start", (_event, ctx) => { context = ctx; });
	pi.rpc.handle("zgw.compaction.sdk", (data) => {
		if (typeof data !== "object" || data === null || !("op" in data)) throw new TypeError("invalid_sdk_probe_request");
		switch (data.op) {
			case "arm":
				mode = "mode" in data && data.mode === "refusal" ? "refusal" : "normal";
				held = "held" in data && data.held === true;
				entered = Promise.withResolvers<void>(); released = Promise.withResolvers<void>();
				return { mode, held };
			case "entered": return entered.promise.then(() => ({ entered: true }));
			case "release": released.resolve(); return { released: true };
			case "state":
				if (!context) throw new TypeError("sdk_probe_context_unavailable");
				const entry: Resident | undefined = getSession(context.sessionManager.getSessionId());
				return { starts, closes, requests, resident: entry ? { generation: entry.generation,
					sdkSessionId: entry.sdkSessionId, state: entry.state, sentCount: entry.sentCount,
					pendingForkReason: entry.pendingForkReason, taintedReason: entry.taintedReason } : null };
			default: throw new TypeError("unknown_sdk_probe_operation");
		}
	});
}
