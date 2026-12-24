import { deepStrictEqual, ok } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";

// senpi#9477: the engine goes on without an extension's handler that does not answer in time. That is accepted for the handlers that
// prepare a turn (src/agent-request-rules.ts ends a turn whose instructions are missing). A `tool_call` handler decides whether a tool
// may run (host/omo-bridge/agent-authority-guard.ts, git-guard.ts), so it must never be passed over: runner.ts emitToolCall waits for it
// without a limit, and the turn's stop blocks the tool. These guards run the unmodified engine's own runner; no patch has lines here.
const CORE = "packages/coding-agent/src/core";
const FILES = { runner: `${CORE}/extensions/runner.ts`, loader: `${CORE}/extensions/loader.ts`, bus: `${CORE}/event-bus.ts` } as const;

type Handler = (event: unknown) => unknown;
interface Stall { readonly event: string; readonly stage: string }
interface Runner {
	setEventHandlerBudget(budget: () => { warnMs: number; timeoutMs: number }, onStall: (stall: Stall) => void, turn: () => number): void;
	emitInput(text: string, images: undefined, source: string): Promise<{ readonly action: string }>;
	emitToolCall(event: object, options: { readonly signal: AbortSignal }): Promise<{ readonly block?: boolean; readonly reason?: string } | undefined>;
	releaseHeldHandlers(turn: number): number;
	releaseStalledPreflightHandlers(): number;
}
export interface Modules {
	/** A runner with one extension that has these handlers; what the runner reported as stalled is in `stalls`. */
	readonly withHooks: (hooks: Readonly<Record<string, Handler>>, run: (runner: Runner, stalls: readonly Stall[]) => Promise<void>) => Promise<void>;
}

export async function load(): Promise<Modules> {
	const placed = await importPlaced(upstreamSource("senpi"), Object.values(FILES));
	const at = (file: keyof typeof FILES, name: string) => placed[FILES[file]]![name] as (...args: unknown[]) => unknown;
	return {
		async withHooks(hooks, run) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-stalled-hooks-"));
			try {
				const runtime = at("loader", "createExtensionRuntime")();
				const bus = at("bus", "createEventBus")();
				const factory = (pi: { on(event: string, handler: Handler): void }) => { for (const [event, handler] of Object.entries(hooks)) pi.on(event, handler); };
				const extension = await at("loader", "loadExtensionFromFactory")(factory, dir, bus, runtime, "<inline:stalled>");
				const ExtensionRunner = placed[FILES.runner]!.ExtensionRunner as new (...args: unknown[]) => Runner;
				const runner = new ExtensionRunner([extension], runtime, dir, undefined, {}, bus);
				const stalls: Stall[] = [];
				runner.setEventHandlerBudget(() => ({ warnMs: 1, timeoutMs: 5 }), (stall) => { stalls.push(stall); }, () => TURN);
				await run(runner, stalls);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	};
}

const TURN = 1;
const never = () => new Promise<never>(() => {});
const call = { type: "tool_call", toolName: "bash", toolCallId: "call-1", input: { command: "true" } };

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a tool_call handler that never answers is not passed over, and the turn's stop blocks the tool",
		async run({ withHooks }) {
			const asked = Promise.withResolvers<void>();
			await withHooks({ input: never, tool_call: () => { asked.resolve(); return never(); } }, async (runner, stalls) => {
				const stop = new AbortController();
				const verdict = runner.emitToolCall(call, { signal: stop.signal });
				await asked.promise;
				// The input handler starts later and runs out of the same budget: by then the tool_call handler is over it, too.
				deepStrictEqual((await runner.emitInput("hello", undefined, "interactive")).action, "continue");
				ok(stalls.some(({ event, stage }) => event === "input" && stage === "timeout"), JSON.stringify(stalls));
				runner.releaseStalledPreflightHandlers();
				runner.releaseHeldHandlers(TURN);
				stop.abort();
				// Had any of that let the call go on, the answer would be undefined.
				deepStrictEqual(await verdict, { block: true, reason: "Operation aborted" });
				deepStrictEqual(stalls.filter(({ event }) => event === "tool_call"), []);
			});
		},
	},
	{
		name: "a refusal still counts in a turn whose preparing handler was passed over",
		async run({ withHooks }) {
			await withHooks({ input: never, tool_call: () => ({ block: true, reason: "forbidden here" }) }, async (runner, stalls) => {
				await runner.emitInput("hello", undefined, "interactive");
				ok(stalls.some(({ event, stage }) => event === "input" && stage === "timeout"), JSON.stringify(stalls));
				deepStrictEqual(await runner.emitToolCall(call, { signal: new AbortController().signal }), { block: true, reason: "forbidden here" });
			});
		},
	},
];
