import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type * as Catalog from "../../src/agent/tool-catalog.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { bindCalls, load as loadHubModules, withHub, type Call } from "./agent-isolation-t02.guards.ts";

// Guards for plan agent-isolation-review-20261114 todo 16 (thread tools and relocation of a registered agent limited to what it owns).
// The gateway keeps no copy of these fences (final F2-B1): the engine's side is guarded in test/engine-source (agent-isolation-t16 and
// omo-agent-isolation-t16). GUARDS cover the catalog rows that let these tools reach the engine policy, HUB_GUARDS the Hub's identity
// check of an agent's session file. No guard starts a process.
export interface Modules {
	/** The tree the modules come from (the mutant's copy in a mutation run). */
	readonly root: string;
	readonly catalog: typeof Catalog;
}

export async function load(_src: string, root: string): Promise<Modules> {
	return { root, catalog: await import(join(root, "src/agent/tool-catalog.ts")) };
}

const CATALOG = "src/agent/tool-catalog.ts";

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: CATALOG, anchor: "const adapterReadyOf = ", lines: 2 },
];
/** F1b/F1c/F14/F15: the Hub's identity claim, admission, their calls around the open, and the recovery (killed by HUB_GUARDS). */
export const HUB_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "export function claimAgentSessionIdentity(" },
	{ file: "src/hub.ts", anchor: "export function admitAgentSessionIdentity(" },
	{ file: "src/hub.ts", anchor: "\t\tconst identity = managed && !resumed ? claimAgentSessionIdentity(", lines: 1 },
	{ file: "src/hub.ts", anchor: "\t\t\t\tconst refusal = managed && reported !== null ? admitAgentSessionIdentity(", lines: 2 },
	{ file: "src/hub.ts", anchor: "\tprivate unrecordedAgentFile(conv: ConversationInfo): boolean {" },
	{ file: "src/hub.ts", anchor: "\t\t\tif (this.unrecordedAgentFile(conv) || (from !== null && rt.identityRefused === from))", lines: 1 },
	{ file: "src/hub.ts", anchor: "\t\t\t\t\trt.identityRefused = sessionPath;", lines: 1 },
	{ file: "src/hub.ts", anchor: "\t\t\t\tif (error instanceof Error && (error.message === AGENT_SESSION_IDENTITY_MISMATCH", lines: 3 },
];

const HUB_CAPABILITIES = { capabilities: ["multi_session", "agent_tool_authority_binding"] };
export const HUB_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T16 Hub identity (F14, F15): a new file gets the id the Hub chose and recorded before the open; a file planted in that gap, an edited file and a pre-change file are refused; a rotation recovers without opening the refused file", run: async (m) => {
		const modules = await loadHubModules(join(m.root, "src"), m.root);
		const mismatch = "Error: agent_session_identity_mismatch", unrecorded = "Error: agent_session_identity_unrecorded";
		let handles = 0, plant: { path: string; id: string } | null = null;
		const recordAtOpen: unknown[] = [];
		let hub: Parameters<Parameters<typeof withHub>[3]>[0] | undefined;
		/** The engine's open: an existing file keeps its header id; a new one is created with the requested durableSessionId. */
		const engineOpen = (params: Record<string, unknown>) => {
			const path = String(params.sessionPath);
			recordAtOpen.push(hub?.store.getLedger(hub.convId)?.durableId ?? null);
			if (plant?.path === path) writeFileSync(path, `${JSON.stringify({ id: plant.id })}\n`);
			plant = null;
			if (!existsSync(path)) {
				mkdirSync(dirname(path), { recursive: true });
				writeFileSync(path, `${JSON.stringify({ id: typeof params.durableSessionId === "string" ? params.durableSessionId : `engine-${handles}` })}\n`);
			}
			return { sessionId: `rpc-${++handles}`, state: { sessionId: (JSON.parse(readFileSync(path, "utf8")) as { id: string }).id } };
		};
		await withHub(modules, HUB_CAPABILITIES, () => ({}), async (h) => {
			hub = h;
			const opens = () => h.calls.filter((call) => call.type === "open_session");
			const attempt = async (convId: string) => {
				await h.hub.onOmoStatus("disconnected");
				await h.hub.onOmoStatus("ready");
				const from = h.calls.length;
				const out = await h.hub.commands(convId).then(() => "opened", (error: unknown) => String(error));
				const calls = h.calls.slice(from);
				return [out, bindCalls(calls).length, calls.filter((call) => call.type === "close_session").length];
			};
			// No ledger row exists: the first open asks the engine to create the session with the id the Hub recorded just before.
			strictEqual(h.store.getLedger(h.convId), null);
			await h.hub.commands(h.convId);
			const first = opens()[0]!.params;
			const path = String(first.sessionPath);
			deepStrictEqual([typeof first.durableSessionId, recordAtOpen[0], h.store.getLedger(h.convId)?.durableId, h.store.getLedger(h.convId)?.sessionPath === path, bindCalls(h.calls).length],
				["string", first.durableSessionId, first.durableSessionId, true, 1]);
			deepStrictEqual(await attempt(h.convId), ["opened", 1, 0]);
			// A rotation's new file, with a copy of another session's file planted between the Hub's check and the engine's open: refused.
			const rotated = join(dirname(path), "t16-rotated.jsonl");
			h.store.setThread(h.convId, rotated);
			plant = { path: rotated, id: "durable-x" };
			deepStrictEqual(await attempt(h.convId), [mismatch, 0, 1]);
			const claimed = h.store.getLedger(h.convId);
			deepStrictEqual([claimed?.sessionPath === rotated, typeof claimed?.durableId, claimed?.durableId === "durable-x"], [true, "string", false]);
			const refusals = (code: string) => h.store.eventsAfter(h.convId, 0, -1).filter((event) => event.type === "error" && (event.data as { code?: string }).code === code);
			ok(String((refusals("agent_session_identity_mismatch")[0]?.data as { message?: string })?.message).includes("another identity"));
			// Recovery: the rotation starts a new file without opening the refused one again; the planted id never becomes an identity.
			const opened = opens().length;
			await h.hub.rotateSession(h.convId, "manual");
			deepStrictEqual([opens().length, h.store.getConversation(h.convId)?.threadId === rotated, existsSync(rotated)], [opened, false, true]);
			deepStrictEqual(await attempt(h.convId), ["opened", 1, 0]);
			ok(h.store.getLedger(h.convId)?.durableId !== "durable-x");
			// A file from before the check (it exists, no identity record): refused as unrecorded, with a message saying so.
			const old = join(dirname(path), "t16-pre-change.jsonl");
			writeFileSync(old, `${JSON.stringify({ id: "durable-old" })}\n`);
			h.store.setThread(h.convId, old);
			deepStrictEqual(await attempt(h.convId), [unrecorded, 0, 1]);
			ok(String((refusals("agent_session_identity_unrecorded")[0]?.data as { message?: string })?.message).includes("no identity record"));
			// Its recovery never opens the old file: one open of it (the refused one) before and after the rotation.
			const oldOpens = () => opens().filter((call) => call.params.sessionPath === old).length;
			await h.hub.rotateSession(h.convId, "manual");
			deepStrictEqual([oldOpens(), h.store.getConversation(h.convId)?.threadId === old], [1, false]);
			deepStrictEqual(await attempt(h.convId), ["opened", 1, 0]);
			deepStrictEqual([oldOpens(), h.store.getLedger(h.convId)?.durableId === "durable-old"], [1, false]);
			// An ordinary conversation (main, work) is not checked: no chosen id, no record, its open is unchanged.
			const main = h.hub.createConversation("Main");
			writeFileSync(join(dirname(path), `zgw-${main.id}.jsonl`), `${JSON.stringify({ id: "durable-main" })}\n`);
			deepStrictEqual(await attempt(main.id), ["opened", 0, 0]);
			deepStrictEqual([opens().at(-1)?.params.durableSessionId, h.store.getLedger(main.id)], [undefined, null]);
		}, engineOpen);
	} },
	{ name: "T16 Hub recovery (F15): an unrecorded file is retired without any open; a mismatched one through its refused open; a genuine file and other failures are never retired", run: async (m) => {
		const modules = await loadHubModules(join(m.root, "src"), m.root);
		/** The engine's open over real files: an existing file keeps its id; a new one takes the requested durableSessionId. */
		let handles = 0;
		const fileEngine = (params: Record<string, unknown>) => {
			const path = String(params.sessionPath);
			if (!existsSync(path)) {
				mkdirSync(dirname(path), { recursive: true });
				writeFileSync(path, `${JSON.stringify({ id: typeof params.durableSessionId === "string" ? params.durableSessionId : `engine-${handles}` })}\n`);
			}
			return { sessionId: `rpc-${++handles}`, state: { sessionId: (JSON.parse(readFileSync(path, "utf8")) as { id: string }).id } };
		};
		const opensOf = (calls: Call[], path: string) => calls.filter((call) => call.type === "open_session" && call.params.sessionPath === path).length;
		const sessionDir = (h: { hub: unknown }) => (h.hub as { options: { sessionDir: string } }).options.sessionDir;
		const reconnect = async (h: { hub: { onOmoStatus(status: "ready" | "disconnected"): Promise<unknown> } }) => { await h.hub.onOmoStatus("disconnected"); await h.hub.onOmoStatus("ready"); };
		// Unrecorded (a file from before the check), never opened by this gateway: the rotation retires it with no open at all.
		await withHub(modules, HUB_CAPABILITIES, () => ({}), async (h) => {
			const old = join(sessionDir(h), "t16-pre-change.jsonl");
			mkdirSync(dirname(old), { recursive: true });
			writeFileSync(old, `${JSON.stringify({ id: "durable-old" })}\n`);
			h.store.setThread(h.convId, old);
			await h.hub.rotateSession(h.convId, "manual");
			deepStrictEqual([opensOf(h.calls, old), h.store.getConversation(h.convId)?.threadId === old], [0, false]);
			await h.hub.commands(h.convId);
			deepStrictEqual([opensOf(h.calls, old), bindCalls(h.calls).length, h.store.getLedger(h.convId)?.durableId === "durable-old"], [0, 1, false]);
		}, fileEngine);
		// Mismatch found by the rotation's own open (no earlier refusal known): refused, then retired; the tampered id gains nothing.
		await withHub(modules, HUB_CAPABILITIES, () => ({}), async (h) => {
			await h.hub.commands(h.convId);
			const path = String(h.store.getConversation(h.convId)?.threadId);
			writeFileSync(path, `${JSON.stringify({ id: "durable-x" })}\n`);
			await reconnect(h);
			await h.hub.rotateSession(h.convId, "manual");
			deepStrictEqual([opensOf(h.calls, path), h.store.getConversation(h.convId)?.threadId === path, h.store.getLedger(h.convId)?.durableId === "durable-x"], [2, false, false]);
		}, fileEngine);
		// A genuine file: the identity recovery never retires it (this scripted engine is not ready to rotate, so the rotation fails as before).
		await withHub(modules, HUB_CAPABILITIES, () => ({}), async (h) => {
			await h.hub.commands(h.convId);
			const path = String(h.store.getConversation(h.convId)?.threadId);
			await reconnect(h);
			const out = await h.hub.rotateSession(h.convId, "manual").then(() => "rotated", (error: unknown) => String(error));
			deepStrictEqual([out.startsWith("Error: session_ownership_unknown"), h.store.getConversation(h.convId)?.threadId === path], [true, true]);
			// Its next file chosen but not created yet (the record still names the old one): opened and created, never retired.
			const next = join(dirname(path), "t16-next.jsonl");
			h.store.setThread(h.convId, next);
			await reconnect(h);
			const nextOut = await h.hub.rotateSession(h.convId, "manual").then(() => "rotated", (error: unknown) => String(error));
			deepStrictEqual([nextOut.startsWith("Error: session_ownership_unknown"), h.store.getConversation(h.convId)?.threadId === next, opensOf(h.calls, next)], [true, true, 1]);
			// An ordinary conversation (main, work) with a file and no record is never retired by the identity recovery.
			const main = h.hub.createConversation("Main");
			const mainFile = join(dirname(path), "t16-main.jsonl");
			writeFileSync(mainFile, `${JSON.stringify({ id: "durable-main" })}\n`);
			h.store.setThread(main.id, mainFile);
			const mainOut = await h.hub.rotateSession(main.id, "manual").then(() => "rotated", (error: unknown) => String(error));
			deepStrictEqual([mainOut.startsWith("Error: session_ownership_unknown"), h.store.getConversation(main.id)?.threadId === mainFile], [true, true]);
		}, fileEngine);
		// Another failure of the rotation's open is reported, never turned into a retirement.
		await withHub(modules, { capabilities: ["multi_session"] }, () => ({}), async (h) => {
			const before = h.store.getConversation(h.convId)?.threadId ?? null;
			const out = await h.hub.rotateSession(h.convId, "manual").then(() => "rotated", (error: unknown) => String(error));
			deepStrictEqual([out, h.store.getConversation(h.convId)?.threadId ?? null], ["Error: agent_authority_unsupported", before]);
		}, fileEngine);
	} },
	{ name: "T16 Hub identity (F14, F15): the recorded id is the one the gateway chose; admission names unrecorded and mismatched files apart", run: async (m) => {
		const { hub } = await (await loadHubModules(join(m.root, "src"), m.root)).hub();
		const rows = new Map<string, { sessionPath: string; durableId: string }>();
		const store = { getLedger: (conv: string) => rows.get(conv) ?? null,
			rebuildLedger: (conv: string, sessionPath: string, durableId: string) => { rows.set(conv, { sessionPath, durableId }); } } as never;
		const admit = (conv: string, path: string, id: string) => hub.admitAgentSessionIdentity(store, conv, path, id);
		const U = "agent_session_identity_unrecorded", M = "agent_session_identity_mismatch";
		deepStrictEqual(admit("c-a", "/s/a.jsonl", "id-a"), U);
		const id = hub.claimAgentSessionIdentity(store, "c-a", "/s/a.jsonl");
		ok(/^[0-9a-f-]{36}$/.test(id));
		// The same file keeps the id already chosen for it (a reopen before the engine wrote it, an attach to its live session).
		strictEqual(hub.claimAgentSessionIdentity(store, "c-a", "/s/a.jsonl"), id);
		deepStrictEqual([rows.get("c-a"), admit("c-a", "/s/a.jsonl", id), admit("c-a", "/s/a.jsonl", "id-planted"), admit("c-a", "/s/other.jsonl", id), admit("c-b", "/s/a.jsonl", id)],
			[{ sessionPath: "/s/a.jsonl", durableId: id }, null, M, U, U]);
		const next = hub.claimAgentSessionIdentity(store, "c-a", "/s/a2.jsonl");
		deepStrictEqual([next === id, admit("c-a", "/s/a.jsonl", id), admit("c-a", "/s/a2.jsonl", id), admit("c-a", "/s/a2.jsonl", next)], [false, U, M, null]);
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T16 catalog: thread_close, thread_archive and the relocation tools have their adapter and reach the engine policy", run: (m) => {
		const c = m.catalog;
		const rows = c.toolContract().filter((row) => ["thread_close", "thread_archive", "list_relocation_targets", "relocate_session", "computer", "thread_bind"].includes(row.name));
		deepStrictEqual(Object.fromEntries(rows.map((row) => [row.name, row.adapterReady])),
			{ thread_close: true, thread_archive: true, list_relocation_targets: true, relocate_session: true, computer: false, thread_bind: false });
		const key = (name: string) => ({ sourceKind: "builtin", ownerId: "engine", originalName: name });
		deepStrictEqual(["thread_close", "thread_archive", "relocate_session", "thread_bind", "js_kernel_guard"].map((name) => c.policyExclusion(key(name))),
			[null, null, null, "not_provided", "role_only"]);
		ok(!c.toolContract().some((row) => row.restrictionAdapter === "owned_thread" && !row.adapterReady));
	} },
];
