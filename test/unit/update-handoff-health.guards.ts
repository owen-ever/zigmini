import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as HandoffSystemModule from "../../src/update/handoff-system.ts";
import type * as TextModule from "../../src/server-text.ts";
import type { SlotRecord } from "../../src/runtime/slots.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { koreanGuards } from "./update-text.guards.ts";

// Bug 512 guard tests for the update handoff's new-generation check (`generationHealth`, src/update/handoff-system.ts).
// They drive the real OmoClient against a loopback engine host, so each reconnect waits for the client's own 1 s backoff;
// they live apart from the fast handoff guards so the mutation run can give them a longer mutant limit.

export interface Modules { readonly system: typeof HandoffSystemModule; readonly text: typeof TextModule }

type Link = "drop" | "drop_on_open" | "refuse_open" | "no_session" | "ok";

/**
 * Bug 512: a loopback engine host for generationHealth. `plan(n)` decides connection n (1-based): `drop` closes the link
 * as soon as it opens (the bridge's omo_requester_unavailable after the engine's 2 s authentication limit), `drop_on_open`
 * answers the handshake and drops the link at open_session, `refuse_open` answers open_session with an error.
 */
interface EngineHost {
	readonly record: SlotRecord;
	readonly dir: string;
	readonly links: () => number;
	readonly commands: string[];
	/** The open_session requests as sent. */
	readonly opens: Record<string, unknown>[];
	/** Resolves when link n is closed; rejects after `ms`. */
	readonly closed: (n: number, ms: number) => Promise<void>;
}

async function withEngineHost(plan: (n: number) => Link, run: (host: EngineHost) => Promise<void>): Promise<void> {
	let links = 0;
	const commands: string[] = [];
	const opens: Record<string, unknown>[] = [];
	const ends = new Map<number, ReturnType<typeof Promise.withResolvers<void>>>();
	const end = (n: number) => ends.get(n) ?? ends.set(n, Promise.withResolvers<void>()).get(n)!;
	const server = Bun.serve<{ n: number }>({
		hostname: "127.0.0.1", port: 0,
		fetch(request, server) {
			if (server.upgrade(request, { data: { n: ++links } })) return;
			return new Response("upgrade required", { status: 400 });
		},
		websocket: {
			open(ws) {
				if (plan(ws.data.n) === "drop") ws.close(1011, "omo_requester_unavailable");
			},
			close(ws) {
				end(ws.data.n).resolve();
			},
			message(ws, message) {
				const request: { readonly id: string; readonly type: string } = JSON.parse(String(message));
				commands.push(`${ws.data.n}:${request.type}`);
				if (request.type === "open_session") opens.push(request);
				const link = plan(ws.data.n);
				const answer = (data: unknown) => ws.send(JSON.stringify({ type: "response", id: request.id, success: true, data }));
				if (request.type === "get_protocol_info") answer({ mode: "multi" });
				else if (request.type === "open_session" && link === "drop_on_open") ws.close(1011, "omo_requester_unavailable");
				else if (request.type === "open_session" && link === "refuse_open") ws.send(JSON.stringify({ type: "response", id: request.id, success: false, error: "session_refused" }));
				else if (request.type === "open_session" && link === "no_session") answer({});
				else if (request.type === "open_session") answer({ sessionId: `s${ws.data.n}` });
				else answer({});
			},
		},
	});
	const dir = mkdtempSync(join(tmpdir(), "zgw-handoff-health-"));
	try {
		const record: SlotRecord = { slot: "a", state: "starting", port: server.port!, version: "0.8.1", snapshot: null, engine: null, since: "" };
		const closed = async (n: number, ms: number) => {
			let timer: ReturnType<typeof setTimeout> | undefined;
			const limit = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`link ${n} still open after ${ms} ms`)), ms); });
			try {
				await Promise.race([end(n).promise, limit]);
			} finally {
				clearTimeout(timer);
			}
		};
		await run({ record, dir, links: () => links, commands, opens, closed });
	} finally {
		server.stop(true);
		rmSync(dir, { recursive: true, force: true });
	}
}

const KO_GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug-512-the-generation-check-waits-for-the-reconnect-after-the-first-link-drops", run: async (m) => {
		await withEngineHost((n) => n === 1 ? "drop" : "ok", async (host) => {
			const result = await m.system.generationHealth(host.record, "t", host.dir, host.dir, 8000);
			strictEqual(result, null);
			strictEqual(host.links(), 2, "one reconnect");
			deepStrictEqual(host.commands, ["2:get_protocol_info", "2:set_client_info", "2:open_session", "2:close_session"]);
			const { sessionPath, cwd, retain_on_disconnect, auto_title } = host.opens[0] as { sessionPath: string; cwd: string; retain_on_disconnect: unknown; auto_title: unknown };
			deepStrictEqual([sessionPath.startsWith(join(host.dir, "zgw-handoff-health-")), cwd, retain_on_disconnect, auto_title], [true, host.dir, false, false], "a throwaway session that is not kept");
			deepStrictEqual(readdirSync(host.dir), [], "the throwaway session file is removed");
		});
	} },
	{ name: "bug-512-a-link-lost-at-open-session-opens-again-but-a-refused-open-fails-at-once", run: async (m) => {
		await withEngineHost((n) => n === 1 ? "drop_on_open" : "ok", async (host) => {
			strictEqual(await m.system.generationHealth(host.record, "t", host.dir, host.dir, 8000), null);
			deepStrictEqual(host.commands.filter((command) => command.endsWith("open_session")), ["1:open_session", "2:open_session"]);
		});
		await withEngineHost(() => "refuse_open", async (host) => {
			const result = await m.system.generationHealth(host.record, "t", host.dir, host.dir, 8000);
			ok(result !== null && result.includes("session_refused"), String(result));
			deepStrictEqual([host.links(), host.commands.filter((command) => command.endsWith("open_session")).length], [1, 1]);
			await host.closed(1, 5000);
		});
	} },
	// Todo 30: an open that names no session is a failed check with its own message, and nothing is closed.
	{ name: "an-open-session-answer-without-a-session-id-fails-the-check-and-closes-nothing", run: async (m) => {
		await withEngineHost(() => "no_session", async (host) => {
			const result = await m.system.generationHealth(host.record, "t", host.dir, host.dir, 8000);
			ok(result !== null && /temporary session|임시 세션/.test(result), String(result));
			deepStrictEqual(host.commands.filter((command) => command.endsWith("close_session")), []);
		});
	} },
	{ name: "bug-512-a-generation-that-never-gets-ready-fails-at-the-limit-and-stops-reconnecting", run: async (m) => {
		strictEqual(m.system.GENERATION_CHECK_MS, 60_000);
		await withEngineHost(() => "drop", async (host) => {
			const started = performance.now();
			const result = await m.system.generationHealth(host.record, "t", host.dir, host.dir, 1500);
			const ms = performance.now() - started;
			strictEqual(result, "슬롯 a에 연결하지 못했습니다");
			ok(ms >= 1400, `ended after ${Math.round(ms)} ms, before the limit`);
			deepStrictEqual(host.commands, [], "no link got far enough to open a session");
		});
	} },
];

export const GUARDS = koreanGuards(KO_GUARDS);

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/update/handoff-system.ts", anchor: "export async function generationHealth(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	system: await import(join(src, "update", "handoff-system.ts")) as Modules["system"],
	text: await import(join(src, "server-text.ts")) as Modules["text"],
});
