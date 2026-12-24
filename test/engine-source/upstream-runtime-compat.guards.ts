import { ok, strictEqual } from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";

// runtime-compat (OMO 5.1.48 to 5.1.79) made two changes. (1) A compaction summary request carries the session's working
// folder (`cwd: options.context.cwd` in speculative-summary.js), so a provider that runs a CLI there (the Claude
// subscription lane) works in the session's folder. (2) A generation handoff park ends each parked connection's socket
// gracefully: the flushed bytes go out, then FIN, instead of `socket.destroy()` (multi-session-host.js `finish`).
// Upstream senpi 2026.12.23-4 does both: `summarizationStream` adds `cwd: context.cwd` to every summary request
// (speculative-summary.ts:214), and a handoff close calls `sink.close()` for every peer, compact or not
// (multi-session-host.ts:731-732), which is `socket.end()` with a 5 s destroy grace (socket-sink.ts:35-41). These guards
// run the unmodified source. The host closure itself (multi-session-host.ts:731-732) sits inside the host's connection
// handler and is reached only by a running host: upstream test/suite/regressions/5322-socket-closing-host.test.ts and the
// gateway's test/contract/generation-handoff.contract.test.ts drive it.
const CORE = "packages/coding-agent/src";
const SUMMARY = `${CORE}/core/extensions/builtin/compaction/speculative-summary.ts`;
const SINK = `${CORE}/modes/rpc/socket-sink.ts`;

type StreamOptions = Record<string, unknown>;
type Stream = AsyncIterable<unknown> & { result(): Promise<unknown> };
interface EventStream extends Stream {
	push(event: unknown): void;
	end(): void;
}
interface Summary {
	generateSummaryMessage(options: Record<string, unknown>): Promise<unknown>;
}
interface Sink {
	writeRaw(chunk: string): void;
	close?(): void;
}
export interface Modules {
	readonly summary: Summary;
	readonly createStream: () => EventStream;
	readonly socketSink: (socket: Socket) => Sink;
}

export async function load(): Promise<Modules> {
	const source = upstreamSource("senpi");
	const summary = (await importPlaced(source, [SUMMARY]))[SUMMARY] as unknown as Summary;
	const sink = (await importPlaced(source, [SINK]))[SINK] as { socketSink: (socket: Socket) => Sink };
	// The same pi-ai module the summary file imports, resolved from its folder in the checkout.
	const ai = await import(Bun.resolveSync("@earendil-works/pi-ai", join(source.tree, CORE))) as { createAssistantMessageEventStream: () => EventStream };
	return { summary, createStream: ai.createAssistantMessageEventStream, socketSink: sink.socketSink };
}

const WORK = "/zgw-compat/work";
const MODEL = {
	id: "claude-sonnet-4-6", name: "Claude test", api: "claude-sdk-oauth", provider: "anthropic-subscription", baseUrl: "claude-sdk-oauth",
	reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 8_192,
};
const USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };

/** One summary request through a fake model runtime; returns the stream options the runtime got. */
async function summaryRequest({ summary, createStream }: Modules): Promise<StreamOptions[]> {
	const calls: StreamOptions[] = [];
	const modelRuntime = {
		stream(_model: unknown, _context: unknown, options: StreamOptions): Stream {
			calls.push(options);
			const response = createStream();
			const message = { role: "assistant", content: [{ type: "text", text: "summary" }], api: MODEL.api, provider: MODEL.provider,
				model: MODEL.id, usage: USAGE, stopReason: "stop", timestamp: Date.now() };
			response.push({ type: "done", reason: "stop", message });
			response.end();
			return response;
		},
	};
	await summary.generateSummaryMessage({
		context: { cwd: WORK, modelRegistry: { modelRuntime } },
		snapshot: { model: MODEL, contextWindow: 200_000, systemPrompt: "system", tools: [] },
		messages: [], prompt: { system: "system", user: "summarize" }, auth: {},
	});
	return calls;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		// Fails if speculative-summary.ts:214 stops adding the context's cwd to the summary request.
		name: "upstream runtime-compat: a compaction summary request carries the session's working folder",
		async run(modules) {
			const calls = await summaryRequest(modules);
			strictEqual(calls.length, 1);
			strictEqual(calls[0]!.cwd, WORK);
		},
	},
	{
		// Fails if socket-sink.ts:35-41 destroys the socket instead of ending it: the peer would not get every byte written
		// before the close, and the socket would be destroyed at once.
		name: "upstream runtime-compat: closing a connection's sink sends the written bytes, then FIN, and does not destroy the socket",
		async run({ socketSink }) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-rc-"));
			const path = join(dir, "s.sock");
			const server = createServer();
			try {
				const served = new Promise<{ destroyedAtClose: boolean; serverSocket: Socket }>((resolve) => {
					server.once("connection", (socket: Socket) => {
						const sink = socketSink(socket);
						sink.writeRaw("{\"type\":\"session_parked\"}\n");
						sink.writeRaw("{\"type\":\"socket_closing\",\"code\":\"host_handoff\"}\n");
						sink.close?.();
						// Past the close a write is dropped, not raised.
						sink.writeRaw("late\n");
						resolve({ destroyedAtClose: socket.destroyed, serverSocket: socket });
					});
				});
				server.listen(path);
				await once(server, "listening");
				const client = createConnection(path);
				const errors: unknown[] = [];
				client.on("error", (error) => errors.push(error));
				let text = "";
				let endedBeforeClose = false;
				client.on("data", (chunk: Buffer) => { text += chunk.toString("utf8"); });
				client.once("end", () => { endedBeforeClose = true; });
				const { destroyedAtClose, serverSocket } = await served;
				await once(client, "close");
				if (!serverSocket.destroyed) await once(serverSocket, "close");
				strictEqual(destroyedAtClose, false);
				strictEqual(text, "{\"type\":\"session_parked\"}\n{\"type\":\"socket_closing\",\"code\":\"host_handoff\"}\n");
				ok(endedBeforeClose, "the peer read FIN (end) before the close");
				strictEqual(errors.length, 0);
			} finally {
				server.close();
				rmSync(dir, { recursive: true, force: true });
			}
		},
	},
];
