import { expect } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub, type HubOptions } from "../../src/hub.ts";
import { mergePersonaDefinition } from "../../src/persona/definition.ts";
import { PersonaFileStore } from "../../src/persona/files.ts";
import type { Envelope } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { candidatePolicy, seedCompaction } from "../fixtures/compaction-policy.ts";
import { startHarness, within } from "./harness.ts";

export const ROLE = "PERSONA_ROLE_V1";
export const MEMORY = "PERSONA_MEMORY_V1";
export const definition = (body = ROLE, extra = "") => `---
name: Compaction fixture
description: Isolated compaction contract
model: { provider: fake, modelId: fake-1 }
rules: { gateway: false, install: false }
${extra}
---
${body}
`;
export type Call = { readonly type: string; readonly params: Record<string, unknown>; result?: unknown; error?: unknown };
export type RequestLog = { readonly summary: boolean; readonly messages: readonly { readonly role: string; readonly content?: unknown }[] };
function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function data(value: unknown): Record<string, unknown> {
	if (!record(value)) throw new TypeError("fixture_record_required");
	return value;
}
export function text(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.filter(record).flatMap(part => typeof part.text === "string" ? [part.text] : []).join("\n");
}
export const system = (request: RequestLog | undefined) => (request?.messages ?? [])
	.filter(message => message.role === "system" || message.role === "developer").map(message => text(message.content)).join("\n");

export async function personaRig(options: {
	readonly model?: "runtime" | "deadlock" | "default";
	readonly seed?: "large" | "small";
	readonly extra?: string;
	readonly memory?: string;
	readonly rotation?: HubOptions["rotation"];
} = {}) {
	let hub: Hub | undefined;
	let files: PersonaFileStore | undefined;
	let token = "";
	const endpoint = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
		if (!files || req.headers.get("authorization") !== `Bearer ${token}`) return new Response(null, { status: 403 });
		const id = new URL(req.url).pathname.match(/^\/internal\/persona\/([a-f0-9]{8})$/)?.[1];
		if (req.method !== "GET" || !id) return new Response(null, { status: 404 });
		return Response.json(mergePersonaDefinition(files.read(id), files.readDefaults()));
	} });
	const events: Envelope[] = [];
	const calls: Call[] = [];
	const signals = new EventEmitter();
	let store: Store | undefined;
	const model = options.model ?? "runtime";
	const h = await startHarness({
		modelGeometry: { contextWindow: 131_072, maxTokens: 4096 },
		secondModelGeometry: { contextWindow: 2_000_000, maxTokens: 4096 },
		compactionSettings: { model: "fake/fake-2", speculativeEnabled: false, idleCompactionEnabled: false },
		...(model === "default" ? {} : { modelFixture: new URL(`../fixtures/compaction-${model === "deadlock" ? "deadlock" : "runtime"}-model.ts`, import.meta.url).pathname }),
		extensions: [new URL("../fixtures/compaction-runtime-probe.ts", import.meta.url).pathname],
		workUrl: `http://127.0.0.1:${endpoint.port}`,
		onEvent(event) { hub?.onEvent(event); },
	}).catch(error => { endpoint.stop(true); throw error; });
	const command = h.omo.command.bind(h.omo);
	h.omo.command = async <T>(type: string, params: Record<string, unknown> = {}): Promise<T> => {
		const call: Call = { type, params };
		calls.push(call);
		try { const result = await command<T>(type, params); call.result = result; return result; }
		catch (error) { call.error = error; throw error; }
		finally { signals.emit("rpc", call); }
	};
	const wait = <T>(channel: string, label: string, predicate: (value: T) => boolean) => {
		const pending = Promise.withResolvers<T>();
		const receive = (value: T) => { if (predicate(value)) pending.resolve(value); };
		signals.on(channel, receive);
		const promise = within(pending.promise, label, 60_000).finally(() => signals.off(channel, receive));
		void promise.catch(() => {});
		return promise;
	};
	const makeHub = (db: Store) => new Hub(db, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
		cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "full-access", sttLanguage: "en",
		personas: files, rotation: options.rotation,
	}, event => { events.push(event); signals.emit("hub", event); });
	try {
		token = h.token;
		const personaFiles = new PersonaFileStore({ ZIGMINI_HOME: h.home });
		files = personaFiles;
		store = new Store(join(h.home, "persona-compaction-db"));
		hub = makeHub(store);
		const id = files.create(definition(ROLE, options.extra));
		const conv = hub.createConversation("Compaction fixture", id).id;
		const knowledge = join(files.root, id, "knowledge");
		writeFileSync(join(knowledge, "MEMORY.md"), options.memory ?? MEMORY);
		if (options.seed) {
			const policy = await candidatePolicy();
			const target = options.seed === "large" ? 131_072 - Math.min(policy.settings.reserveTokens, 131_072) + 1024 : 40_000;
			const seeded = await seedCompaction({ ...h, workDir: knowledge }, `persona-${id}.jsonl`, target);
			store.rotateThread(conv, seeded.path, new Date().toISOString(), null);
		}
		hub.attachOmo(h.omo);
		await hub.onOmoStatus("ready");
		const db = () => { if (!store) throw new TypeError("fixture_store_closed"); return store; };
		const active = () => { if (!hub) throw new TypeError("fixture_hub_closed"); return hub; };
		return {
			h, files, conv, id, knowledge, events, calls, command,
			get hub() { return active(); }, get db() { return db(); },
			sha: () => mergePersonaDefinition(personaFiles.read(id), personaFiles.readDefaults()).sha,
			control: async (path: string) => {
				const response = await fetch(`${h.fakeModelUrl}${path}`, { method: "POST", signal: AbortSignal.timeout(60_000) });
				expect(response.ok).toBe(true);
			},
			requests: async (): Promise<RequestLog[]> => {
				if (model !== "default") return (await fetch(`${h.fakeModelUrl}/__requests`, { signal: AbortSignal.timeout(10_000) })).json();
				return h.fakeModelRequests().map(request => ({ summary: false,
					messages: [{ role: "system", content: request.system }, ...request.userMessages.map(content => ({ role: "user", content }))] }));
			},
			wait: (type: string, predicate: (event: Envelope) => boolean = () => true) =>
				wait<Envelope>("hub", type, event => event.conv === conv && event.type === type && predicate(event)),
			rpc: (type: string) => wait<Call>("rpc", type, call => call.type === type),
			send: (text: string) => active().sendText(conv, text, { channel: "web", adapter: "persona-compaction-contract" }, "owner"),
			async open() {
				await active().commands(conv);
				const opened = calls.filter(call => call.type === "open_session").at(-1);
				const result = data(opened?.result);
				if (typeof result.sessionId !== "string") throw new TypeError("fixture_session_missing");
				return result.sessionId;
			},
			lock: () => data(JSON.parse(readFileSync(join(knowledge, ".lock"), "utf8"))),
			async restart() {
				await active().onOmoStatus("disconnected");
				store?.close();
				store = new Store(join(h.home, "persona-compaction-db"));
				hub = makeHub(store);
				hub.attachOmo(h.omo);
				await hub.onOmoStatus("ready");
			},
			async stop() {
				const errors: unknown[] = [];
				for (const close of [() => active().onOmoStatus("disconnected"), () => h.stop(), () => store?.close()]) {
					try { await close(); } catch (error) { errors.push(error); }
				}
				endpoint.stop(true);
				signals.removeAllListeners();
				expect(existsSync(dirname(h.home))).toBe(false);
				if (errors.length) throw new AggregateError(errors, "persona compaction cleanup failed");
				console.log("PERSONA_COMPACTION_CLEANUP hub-disconnected,store-closed,http-stopped,native-processes-drained,temp-root-removed");
			},
		};
	} catch (error) {
		await h.stop();
		store?.close();
		endpoint.stop(true);
		throw error;
	}
}
