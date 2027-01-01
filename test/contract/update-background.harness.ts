import { expect } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, watch, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import type { MainMove } from "../../src/omo/main-move.ts";
import type { Envelope } from "../../src/protocol.ts";
import type { RuntimeSlot } from "../../src/runtime/paths.ts";
import { activeRecord, otherSlot, type SlotRecord, type SlotRegistry, writeRegistry } from "../../src/runtime/slots.ts";
import { type BridgeGeneration, type HandoffDeps, type HandoffResult, runHandoff } from "../../src/update/handoff.ts";
import { generationHealth } from "../../src/update/handoff-system.ts";
import { type HeldPort, heldPort } from "../fixtures/held-port.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";
import { freePort, type Harness, isolatedBridgeEnvironment, startHarness, waitForLine, within } from "./harness.ts";
import { connectSocket, type SocketClient } from "./question-notifications.harness.ts";

// Bug 704: a gateway (src/main.ts), its bridges and OMOs on the fake model, and updates that run the real `runHandoff`: a new
// generation starts, the gateway restarts, main moves and is checked, then the old generation drains and goes. Only launchd and the
// package install are left out. A scenario can update more than once.

const ROOT = new URL("../..", import.meta.url).pathname;
export type Entry = { type: string; customType?: string; timestamp?: string; data?: Record<string, unknown>; message?: { role: string; content?: unknown; toolCallId?: string; stopReason?: string; isError?: boolean } };

/** Resolves when `read` gives a value; looked at now and after every change under `dirs`. */
export async function until<T>(label: string, dirs: readonly string[], read: () => T | undefined, timeoutMs: number): Promise<T> {
	const hit = Promise.withResolvers<T>();
	const look = () => {
		const value = read();
		if (value !== undefined) hit.resolve(value);
	};
	const watchers = dirs.map((dir) => watch(dir, look));
	try {
		look();
		return await within(hit.promise, label, timeoutMs);
	} finally {
		for (const watcher of watchers) watcher.close();
	}
}

export const readEntries = (path: string | undefined): Entry[] => path === undefined ? [] : readFileSync(path, "utf8").split("\n").flatMap((line) => {
	try {
		return line === "" ? [] : [JSON.parse(line) as Entry];
	} catch {
		return []; // The last line can still be in the middle of a write.
	}
});
export const resumesOf = (entries: readonly Entry[]) => entries.filter((entry) => entry.customType === "pi-rules.scan" && entry.data?.reason === "resume").length;

function event(web: SocketClient, label: string, predicate: (event: Envelope) => boolean, timeoutMs = 120_000): Promise<Envelope> {
	const seen = web.events.find(predicate);
	if (seen) return Promise.resolve(seen);
	const hit = Promise.withResolvers<Envelope>();
	const listener = () => {
		const last = web.events.at(-1);
		if (last !== undefined && predicate(last)) hit.resolve(last);
	};
	web.socket.addEventListener("message", listener);
	return within(hit.promise, label, timeoutMs).finally(() => web.socket.removeEventListener("message", listener));
}

export interface Update {
	/** Main was asked to leave the old generation. */
	readonly mainAsked: Promise<void>;
	/** Main has moved and was checked, and the old generation was asked to drain. */
	readonly draining: Promise<void>;
	/** The old generation is gone, or the update went back. */
	readonly done: Promise<HandoffResult>;
	readonly signals: readonly string[];
	/** What the gateway answered about main, in order. */
	readonly answers: readonly (MainMove | null)[];
}

export interface Scenario {
	readonly h: Harness;
	readonly probe: string;
	readonly workItem: () => Promise<{ kind: string; id: string; state: string } | undefined>;
	readonly say: (text: string) => Promise<void>;
	/** Sends without waiting for the turn. */
	readonly post: (text: string) => void;
	readonly events: () => readonly Envelope[];
	/** `refuseMain`: the check of main on the new engine fails after main moved there. `beforeAsk`: runs before the nth question about main. */
	readonly update: (options?: { readonly refuseMain?: boolean; readonly beforeAsk?: (question: number) => Promise<void> }) => Update;
	/** Starts the gateway again without its links to the engines; the answer lets the link to one slot come up and waits until it is there. For the last update of a scenario. */
	readonly restartWithoutLinks: () => Promise<(slot: RuntimeSlot) => Promise<void>>;
	/** What the helper does at the overlap deadline: ends the draining slot with the work it still holds. */
	readonly terminate: () => Promise<void>;
	readonly mark: (step: string) => void;
	readonly file: (name: string) => string | undefined;
	readonly ticks: (name: string) => number;
	readonly entries: () => Entry[];
	readonly mainEntries: () => Entry[];
	readonly said: (text: string) => boolean;
	readonly resumes: () => number;
	readonly outcome: (work: Promise<unknown>) => Promise<string>;
	readonly control: (operation: string, gate: string) => Promise<Response>;
	readonly api: (path: string, init?: RequestInit) => Promise<Response>;
	readonly cards: () => Promise<Card[]>;
	/** The first waiting decision card that is not one of `known`. */
	readonly nextCard: (known?: readonly string[]) => Promise<Card>;
	readonly allow: (card: Card) => Promise<number>;
	readonly log: () => string;
}

/** A decision card that waits for its answer. */
export interface Card {
	readonly id: string;
	readonly status: string;
	readonly revision: number;
	readonly workId: string | null;
}

export interface ScenarioOptions {
	readonly instructions: (probe: string) => string;
	/** After this many seconds an eval cell detaches by itself; 600 keeps a running cell in the foreground. */
	readonly foregroundSeconds?: number;
	readonly env?: Readonly<Record<string, string>>;
	readonly permissionPreset?: string;
	/** A small context whose compaction keeps little, so a short conversation compacts. */
	readonly compacts?: boolean;
}

/** A gateway on slot a with one work started from `instructions`; `run` drives the updates. Everything it starts ends with it. */
export async function scenario(options: ScenarioOptions, run: (s: Scenario) => Promise<void>): Promise<void> {
	const port = freePort();
	const lanPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	const h = await startHarness({ workUrl: base, inheritedEnv: { ...process.env, SENPI_CODEMODE_FOREGROUND_SECONDS: String(options.foregroundSeconds ?? 1), ...options.env },
		extensions: [join(ROOT, "test/fixtures/hold-turn-start.ts")],
		...(options.compacts ? { modelGeometry: { contextWindow: 64_000, maxTokens: 4_096 }, compactionSettings: { keepRecentTokens: 500, speculativeEnabled: false, idleCompactionEnabled: false } } : {}) });
	const root = dirname(h.home);
	const gatewayHome = join(root, "gateway-home");
	for (const dir of ["data", "transcripts", "media", "run"]) mkdirSync(join(gatewayHome, dir), { recursive: true });
	mkdirSync(join(h.home, "run"), { recursive: true });
	const probe = join(root, "probe");
	mkdirSync(probe);
	const ports: Record<RuntimeSlot, number> = { a: Number(new URL(h.url).port), b: 0 };
	const stops: Partial<Record<RuntimeSlot, () => Promise<void>>> = { a: h.stopBridge };
	let bridges = 0;
	let registry: SlotRegistry = { schema: 1, slots: [{ slot: "a", state: "active", port: ports.a, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() }] };
	/** The ports a gateway started by restartWithoutLinks finds its engines on. */
	const fronts = new Map<RuntimeSlot, HeldPort>();
	const setRegistry = (next: SlotRegistry) => {
		registry = next;
		const write = (home: string, port: (slot: RuntimeSlot) => number) => writeRegistry(join(home, "run", "runtime-slots.json"),
			{ schema: 1, slots: next.slots.map((record) => ({ ...record, port: port(record.slot) })) });
		write(h.home, (slot) => ports[slot]);
		write(gatewayHome, (slot) => fronts.get(slot)?.port ?? ports[slot]);
	};
	const internal = (url: string, path: string, body: unknown) => fetch(new URL(path, url), {
		method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
		body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
	});
	const generation = async (slot: RuntimeSlot, action: string): Promise<BridgeGeneration | null> => {
		const res = await internal(`http://127.0.0.1:${ports[slot]}`, "/internal/generation", { action }).catch(() => null);
		return res?.ok ? await res.json() as BridgeGeneration : null;
	};
	const logs: string[] = [];
	const logged = new Set<() => void>();
	const t0 = Date.now();
	const mark = (step: string) => console.log(`BG704 T+${Date.now() - t0}ms ${step}`);
	const file = (name: string) => existsSync(join(probe, name)) ? readFileSync(join(probe, name), "utf8") : undefined;
	const ticks = (name: string) => file(name)?.trim().split("\n").length ?? 0;
	const sessionFiles = (work: boolean) => readdirSync(h.sessionDir).filter((name) => name.endsWith(".jsonl") && !name.includes("handoff-health") && name.startsWith("zgw-work-") === work).map((name) => join(h.sessionDir, name));
	const entries = () => readEntries(sessionFiles(true)[0]);
	const said = (text: string) => entries().some((entry) => entry.message?.role === "assistant" && JSON.stringify(entry.message.content).includes(text));
	const control = (operation: string, gate: string) => fetch(`${h.fakeModelUrl}/__control/${operation}/${gate}`, { method: operation === "entered" ? "GET" : "POST", signal: AbortSignal.timeout(60_000) });
	const outcome = async (work: Promise<unknown>) => work.then(() => "yes", (error: Error) => `no (${error.message})`);
	const env = {
		...Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key))),
		HOME: join(root, "home"), ZIGMINI_HOME: gatewayHome, ZGW_HOME: gatewayHome, ZIGMINI_LAUNCHD_PREFIX: "zgw-test-704",
		ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lanPort),
		ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_OMO_PERMISSION_PRESET: options.permissionPreset ?? "full-access",
		ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000",
		ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", ...testTrashEnv(join(root, "test-trash")),
	};
	let gateway: { proc: Subprocess<"ignore", "pipe", "pipe">; drained: Promise<void> } | null = null;
	let web: SocketClient | null = null;
	const stopGateway = async () => {
		await web?.close().catch(() => {});
		web = null;
		if (gateway === null) return;
		if (gateway.proc.exitCode === null) gateway.proc.kill("SIGTERM");
		await within(gateway.proc.exited, "gateway exit", 30_000);
		await within(gateway.drained, "gateway output drained", 30_000);
		gateway = null;
	};
	const startGateway = async ({ linked = true } = {}) => {
		const proc = Bun.spawn(["bun", "src/main.ts"], { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = waitForLine(proc, /zigmini-gateway listening on/, "gateway", 120_000, (text) => {
			logs.push(text);
			for (const look of logged) look();
		});
		gateway = { proc, drained: watched.drained };
		await watched.ready;
		web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
		if (linked) await event(web, "gateway OMO ready", (e) => (e.type === "state.snapshot" && (e.data as { omo?: string }).omo === "ready") ||
			(e.type === "omo.status" && (e.data as { status?: string }).status === "ready"));
	};
	const restartWithoutLinks: Scenario["restartWithoutLinks"] = async () => {
		await stopGateway();
		for (const { slot } of registry.slots) fronts.set(slot, await heldPort(ports[slot]));
		setRegistry(registry);
		const from = logs.length;
		const links = () => logs.slice(from).join("").match(/zgw\.native_lifecycle [^\n]*"event":"ready"/g)?.length ?? 0;
		await startGateway({ linked: false });
		return async (slot) => {
			const before = links();
			const up = Promise.withResolvers<void>();
			const look = () => { if (links() > before) up.resolve(); };
			logged.add(look);
			fronts.get(slot)!.open();
			await within(up.promise, `the link to slot ${slot}`, 60_000).finally(() => logged.delete(look));
		};
	};
	const post = (text: string) => web!.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
	const say = async (text: string) => {
		const client = web!;
		const from = client.events.length;
		post(text);
		await event(client, "main turn", (e) => client.events.indexOf(e) >= from && e.type === "turn.completed" && e.conv === "main");
	};
	const reload = async () => {
		const res = await internal(base, "/internal/runtime", { action: "reload" }).catch(() => null);
		return res?.ok ? null : String((await res?.json().catch(() => null) as { error?: unknown } | null)?.error ?? "no answer");
	};
	const update: Scenario["update"] = ({ refuseMain = false, beforeAsk } = {}) => {
		const draining = Promise.withResolvers<void>();
		draining.promise.catch(() => {});
		const mainAsked = Promise.withResolvers<void>();
		const signals: string[] = [];
		const answers: (MainMove | null)[] = [];
		let refused = !refuseMain;
		const deps: HandoffDeps = {
			version: "contract", legacyPort: ports.a, readRegistry: () => registry, writeRegistry: (next) => { if (next !== null) setRegistry(next); },
			snapshot: () => {
				ports[otherSlot(activeRecord(registry).slot)] = freePort();
				return { name: "contract", dir: root };
			},
			engineFolder: () => null, preflight: () => null, startRefusal: () => null,
			// Both slots run the engine under test, so this update never raises the shared store (engine-store-rollback has that case).
			store: { interrupted: () => false, copy: async () => null, checked: () => {}, promoted: () => {}, putBack: async () => ({ note: null, full: false }) },
			startBridge: async ({ slot }) => {
				const bridge = await h.spawnBridge({ ZGW_RUNTIME_SLOT: slot, ZGW_OMO_PORT: String(ports[slot]) }, `bridge-${slot}-${++bridges}`);
				stops[slot] = bridge.stop;
				return null;
			},
			stopBridge: async (slot) => { await stops[slot]?.(); delete stops[slot]; },
			generation: async (record, action) => {
				const answer = await generation(record.slot, action);
				if (action === "drain") {
					mark(`slot ${record.slot} drains`);
					draining.resolve();
				}
				return answer;
			},
			healthCheck: (record) => generationHealth({ ...record, port: ports[record.slot] }, h.token, h.sessionDir, h.workDir),
			nextPort: (old) => ports[otherSlot(old.slot)],
			restartGateway: async () => { await stopGateway(); await startGateway(); return null; },
			undoGateway: async () => {},
			gatewayReady: async () => ((await (await fetch(`${base}/api/health`)).json()) as { omo?: string }).omo === "ready",
			reload,
			moveMain: async () => {
				await beforeAsk?.(answers.length + 1);
				const res = await internal(base, "/internal/runtime", { action: "move-main" }).catch(() => null);
				const main = res?.ok ? (await res.json() as { main: MainMove }).main : null;
				answers.push(main);
				if (main !== null) mainAsked.resolve();
				if (main === null || main.state === "moving") return main;
				mark(`main: ${JSON.stringify(main)}`);
				if (refused) return main;
				refused = true;
				return { state: "failed", reason: "contract" };
			},
			overlap: { start: async (now) => ({ deadline: now + 3_600_000, reason: "contract" }), check: async (now) => ({ deadline: now + 3_600_000, reason: null }) },
			cleanup: async () => {}, notify: async () => {}, signal: (line) => { signals.push(line); }, log: (line) => { logs.push(`handoff: ${line}\n`); },
			now: () => Date.now(), sleep: (ms) => Bun.sleep(Math.min(ms, 100)),
		};
		const done = runHandoff(deps);
		done.then((result) => { mark(`update ${result}`); draining.reject(new Error(`the update ended without a drain: ${signals.join(" ")}`)); }, draining.reject);
		return { mainAsked: mainAsked.promise, draining: draining.promise, done, signals, answers };
	};
	const cards = async () => ((await (await api("/api/decisions")).json()) as { decisions: Card[] }).decisions.filter((card) => card.status === "pending");
	const nextCard = async (known: readonly string[] = []): Promise<Card> => {
		const client = web!;
		const found = Promise.withResolvers<Card>();
		const look = () => void cards().then((all) => {
			const card = all.find((item) => !known.includes(item.id));
			if (card) found.resolve(card);
		}, found.reject);
		client.socket.addEventListener("message", look);
		look();
		return within(found.promise, "a decision card", 60_000).finally(() => client.socket.removeEventListener("message", look));
	};
	const allow = async (card: Card) => (await api(`/api/decisions/${card.id}/answer`, { method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }) })).status;
	const api = (path: string, init?: RequestInit) => fetch(`${base}${path}`, { signal: AbortSignal.timeout(30_000), ...init });
	try {
		setRegistry(registry);
		console.log(`BG704_ENV ${JSON.stringify({ HOME: env.HOME, ZIGMINI_HOME: env.ZIGMINI_HOME, prefix: env.ZIGMINI_LAUNCHD_PREFIX, ports: [port, lanPort, ports.a], launchctl: Bun.which("launchctl", { PATH: (env as Record<string, string>).PATH }), zigmini: Bun.which("zigmini", { PATH: (env as Record<string, string>).PATH }) })}`);
		for (const used of [port, lanPort, ports.a]) expect([8700, 8701, 18990]).not.toContain(used);
		await startGateway();
		for (const gate of ["bg-peer", "bg-cut"]) expect((await control("hold", gate)).ok).toBe(true);
		const started = say(`ZGW_TEST_TOOL ${JSON.stringify({ name: "zgw_work_start", id: "call_bg_start", args: { title: "background", goal: "bug 704", cwd: h.workDir, instructions: options.instructions(probe) } })}`);
		if (options.permissionPreset !== undefined) expect(await allow(await nextCard())).toBe(200);
		await started;
		await run({ h, probe, say, post, update, restartWithoutLinks, mark, file, ticks, entries, said, outcome, control, api, cards, nextCard, allow,
			events: () => web?.events ?? [],
			workItem: async () => ((await (await api("/api/work-status")).json()) as { items: { kind: string; id: string; state: string }[] }).items.find((item) => item.kind === "work"),
			terminate: async () => { expect((await generation(registry.slots.find((record) => record.state === "draining")!.slot, "terminate"))).not.toBeNull(); },
			mainEntries: () => sessionFiles(false).flatMap(readEntries),
			resumes: () => resumesOf(entries()),
			log: () => logs.join("") });
	} catch (error) {
		const tail = (list: readonly Entry[]) => list.slice(-25).map((entry) => `${entry.timestamp?.slice(11, 23)} ${entry.customType ?? entry.message?.role ?? entry.type} ${entry.message?.toolCallId ?? ""} ${entry.message?.stopReason ?? ""} ${JSON.stringify(entry.message?.content ?? entry.data ?? "").slice(0, 160)}`).join("\n");
		console.log(`BG704_WORK\n${tail(entries())}\nBG704_MAIN\n${tail(sessionFiles(false).flatMap(readEntries))}`);
		console.log(`BG704_LOGS\n${logs.join("").slice(-6000)}\n--- processes ---\n${h.processLog().slice(-6000)}`);
		throw error;
	} finally {
		for (const gate of ["bg-peer", "bg-cut"]) await control("release", gate).catch(() => undefined);
		await stopGateway().catch(() => {});
		for (const front of fronts.values()) front.stop();
		await h.stop();
	}
}
