import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, watch, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { stopSession } from "../../src/engine/owned-execution.ts";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { writeRegistry, type SlotRecord } from "../../src/runtime/slots.ts";
import { compactionThreshold } from "../fixtures/compaction-threshold.ts";
import { contractEngineRoot, omoUnderTest } from "../fixtures/contract-engine.ts";
import { freePort, startHarness, within, type Harness } from "./harness.ts";

// Bug 448 across a real generation handoff: slot a drains, the parent is reopened on slot b, and there its category children are paused under
// its run fence and resumed. A child whose resume turn waited behind a compaction for over 30 s went on and finished, but its record in the
// parent stayed `paused`: task_send was refused and the parent never got the result. The hold behind that pause came from the drain, and
// it stayed. Engine 5.1.188 writes the drain's hold under a key of its own, and the engine that opens the parent next releases exactly that one (senpi#7020),
// which is checked here. Slot b opens the parent unattended instead, as a successor host opens a parked session.
const WINDOW = 64_000;
const MODEL = new URL("../fixtures/handoff-paused-child-model.ts", import.meta.url).pathname;
const GC = new URL("../../host/omo-bridge/rpc-host-gc.ts", import.meta.url).pathname;
const PARENT = "handoff448.jsonl";
const RECOVERED = { status: "completed", paused: false, delivered: true, send: "Revived" };
type Json = Record<string, any>;
type Mode = {
	readonly children?: readonly string[];
	/** No Stop at all. Every other parent was stopped once before: it owns a pause registry, which its reopen reads (omo-task.js, tie.restore). */
	readonly neverStopped?: boolean;
	readonly secondOpen?: boolean;
	readonly compactFirst?: boolean;
};

// The parent's task records, pause registry and session file on disk. One pair of watchers stays open for the whole test: a change right after one was closed
// and another opened was lost in 4 of 80 tries.
function taskState(h: Harness) {
	// The engine keys the state folder by the project path (omo-task.js LI, qI).
	const project = realpathSync(h.workDir);
	const state = join(h.agentDir, "projects", `${basename(project)}-${createHash("sha256").update(project).digest("hex").slice(0, 12)}`, "senpi-task");
	const dirs = ["tasks", "pause"].map((name) => join(state, name)) as [string, string];
	for (const dir of dirs) mkdirSync(dir, { recursive: true });
	const read = (dir: string): Json[] => readdirSync(dir).filter((name) => name.endsWith(".json")).map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")));
	const children = () => read(dirs[0]);
	const child = (name: string) => children().find((task) => JSON.stringify(task).includes(`RESUME448_CHILD_${name}`));
	const registry = () => read(dirs[1])[0];
	let look = () => {};
	const watchers = [...dirs, h.sessionDir].map((dir) => watch(dir, () => look()));
	const until = async (label: string, pred: () => boolean) => {
		const hit = Promise.withResolvers<void>();
		look = () => { if (pred()) hit.resolve(); };
		look();
		await within(hit.promise, label, 45_000).finally(() => { look = () => {}; });
	};
	return { child, children, registry, until, close: () => { for (const watcher of watchers) watcher.close(); } };
}

async function openParent(h: Harness, url: string, unattended = false) {
	const ready = Promise.withResolvers<void>();
	let onEvent = (_event: OmoEvent) => {};
	const omo = new OmoClient(url, h.token, {
		onEvent: (event) => onEvent(event),
		onStatus: (status) => { if (status === "ready") ready.resolve(); },
	});
	omo.start();
	await within(ready.promise, "gateway connection", 30_000);
	const { sessionId } = await within(omo.command<{ sessionId: string }>("open_session", {
		...(unattended ? { attended: false } : {}), sessionPath: join(h.sessionDir, PARENT), cwd: h.workDir, kind: "interactive", retain_on_disconnect: true, auto_title: false,
		context: { zgw_role: "main", zgw_conv: "main" }, permissionPreset: "full-access",
	}), "open_session", 120_000);
	/** Sends `message` and waits for the idle after the tool call `callId`: a held completion can run a turn of its own first. */
	const turn = async (message: string, callId: string) => {
		let called = false;
		const idle = new Promise<void>((resolve) => { onEvent = (event) => {
			called ||= JSON.stringify(event).includes(callId);
			if (called && event.type === "agent_idle") resolve();
		}; });
		await omo.command("prompt", { sessionId, message, streamingBehavior: "followUp" });
		await within(idle, "parent idle", 60_000);
	};
	return { omo, sessionId, turn };
}

function steps(h: Harness, state: ReturnType<typeof taskState>) {
	const control = async (path: string) => {
		const answer = fetch(`${h.fakeModelUrl}/__control/${path}`, { method: "POST" }).then((response) => response.json() as Promise<{ waiting: number }>);
		return within(answer, path, 60_000).catch((error: Error) => {
			const children = state.children().map(({ status, paused, residency_state, error_message }) => ({ status, paused, residency_state, error_message }));
			throw new Error(`${error.message}: ${JSON.stringify({ children, participants: state.registry()?.participants })}`);
		});
	};
	const slots = (...states: [SlotRecord["state"], number][]) => writeRegistry(join(h.home, "run", "runtime-slots.json"), { schema: 1, slots: states.map(([state, port], index) =>
		({ slot: index === 0 ? "a" : "b", state, port, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() })) });
	/** Ends a generation as an update does and waits until its engine is gone. */
	const drain = async (url: string) => {
		const exited = h.waitForOutput(/after a generation drain; not restarting/, "drained OMO exit", 90_000);
		const drained = await fetch(new URL("/internal/generation", url.replace(/^ws/, "http")), { method: "POST",
			headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "drain" }) });
		expect(drained.status).toBe(200);
		await exited;
	};
	return { control, slots, drain };
}

async function run(mode: Mode): Promise<void> {
	const names = mode.children ?? ["high"];
	const h = await startHarness({ modelFixture: MODEL, modelGeometry: { contextWindow: WINDOW, maxTokens: 4_096 }, compactionSettings: { keepRecentTokens: 500 },
		// Built-in subagents are pinned in-process; category children run on the task host, as in the incident.
		omoConfig: { categories: { quick: { model: "fake/fake-1" } } } });
	const state = taskState(h);
	const clients: OmoClient[] = [];
	const open = async (...args: [url: string, unattended?: boolean]) => { const parent = await openParent(h, ...args); clients.push(parent.omo); return parent; };
	const { control, slots, drain } = steps(h, state);
	try {
		writeFileSync(join(h.workDir, "resume448.txt"), "fixture line for the compaction summary\n".repeat(200));
		await control(`usage/${(await compactionThreshold(WINDOW)) + 500}`);
		const [aPort, bPort] = [Number(new URL(h.url).port), freePort()];
		slots(["active", aPort], ["starting", bPort]);
		const b = await h.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort) }, "bridge-b");
		let parent = await open(h.url);
		if (!mode.neverStopped) {
			await stopSession(parent.omo, parent.sessionId, "session");
			await state.until("the earlier Stop", () => state.registry()?.phase === "applied");
			await parent.omo.command("resume_session", { sessionId: parent.sessionId, mode: "release" });
			await state.until("the release of the earlier Stop", () => state.registry()?.phase === "resumed");
		}
		await parent.turn(`RESUME448_SETUP:${names.join(",")}`, `task_${names[0]}`);
		await Promise.all(names.map((name) => control(`entered/tool-${name}`)));
		expect(names.map((name) => state.child(name)?.execution_mode)).toEqual(names.map(() => "process"));
		if (mode.compactFirst) {
			await control("overflow/on");
			await control("release/tool-high");
			await control("entered/summary");
		}
		slots(["draining", aPort], ["active", bPort]);
		parent.omo.stop();
		await drain(h.url);
		if (mode.compactFirst) {
			expect([state.child("high")?.status, (await control("entered/summary")).waiting]).toEqual(["running", 1]);
			await control("rearm/summary");
		}
		/** The unattended holds in the parent's file that nothing has released. The last line can be half written. */
		const unattended = () => {
			const holds = new Set<string>();
			for (const line of readFileSync(join(h.sessionDir, PARENT), "utf8").split("\n").slice(0, -1)) {
				if (!line.includes('"session-hold"')) continue;
				const { op, kind, key, keys } = JSON.parse(line).data as Json;
				if (op === "release") for (const released of keys) holds.delete(released);
				else if (kind === "unattended") holds.add(key);
			}
			return [...holds];
		};
		expect(unattended()).toEqual(["host-drain"]);
		parent = await open(b.url, !mode.neverStopped);
		await state.until("the release of the drain's hold", () => !unattended().includes("host-drain"));
		if (!mode.neverStopped) {
			await control("entered/summary");
			if (mode.secondOpen) { parent.omo.stop(); parent = await open(b.url); }
			// The summary stays held until the parent's Resume of every child is answered or has timed out (30 s).
			const participant = (name: string) => state.registry()?.participants[state.child(name)?.task_id]?.state;
			await state.until("the run Resume", () => names.every((name) => ["lost", "resumed", "held_by_user"].includes(participant(name))));
		}
		await control("release/summary");
		for (const name of names) await control(`release/tool-${name}`);
		await Promise.all(names.map((name) => control(`entered/final-${name}`)));
		const outcome = async () => {
			const rows: Json[] = [];
			for (const name of names) {
				await state.until("the record settles", () => !["running", "paused"].includes(state.child(name)?.status)).catch(() => {});
				const { task_id: id, status, paused } = state.child(name)!;
				const callId = `send_${id}`;
				await parent.turn(`RESUME448_SEND:${id}`, callId);
				const { entries } = await parent.omo.command<{ entries: Json[] }>("get_entries", { sessionId: parent.sessionId });
				const sent = entries.findIndex((entry) => entry.message?.toolCallId === callId);
				const answer = JSON.stringify(entries[sent]?.message.content);
				// Only a result that came before this task_send counts: the revived child answers again.
				rows.push({ status, paused: paused === true, delivered: JSON.stringify(entries.slice(0, sent)).includes(`RESUME448_DONE_${name}`),
					send: /Revived|paused and can no longer be continued/.exec(answer)?.[0] ?? answer });
			}
			console.log(`HANDOFF448 ${JSON.stringify({ mode, rows })}`);
			return rows;
		};
		expect(await outcome()).toEqual(names.map(() => RECOVERED));
	} finally {
		state.close();
		for (const client of clients) client.stop();
		// Slot a has exited, so the harness cannot list sessions there and reports that; its processes are stopped all the same.
		await h.stop().catch((error) => console.log(`HANDOFF448 teardown ${error instanceof AggregateError ? error.errors.map(String).join(" | ") : String(error)}`));
	}
}

test("seq1 a child of a parent that was never stopped runs on through the handoff", () => run({ neverStopped: true }), 300_000);
test("seq1p a resumed child that compacts first is not left paused", () => run({}), 300_000);
test("seq2 nor when the parent is opened again while the child compacts", () => run({ secondOpen: true }), 300_000);
// The pause ends a compaction between two runs here: that Stop once marked the next run, and the finished child was recorded as interrupted.
test("seq3 nor when the child already compacted before the handoff", () => run({ compactFirst: true }), 300_000);
test("seq4 nor next to a child below the threshold", () => run({ children: ["low", "high"] }), 300_000);

// Bug 704: an update cleans up the task hosts of the old engine right after that engine ended. A child that still works there has no client
// until its parent opens on the new engine, and the cleanup took such a host for an idle one and stopped the child in its work. The child is
// thinking here, before its first eval cell: the kernel of a cell is a process of its own that counts as a client and would keep the host.
test("the cleanup after an update spares a task host whose child works", async () => {
	const h = await startHarness({ modelFixture: MODEL, omoConfig: { categories: { quick: { model: "fake/fake-1" } } } });
	const state = taskState(h);
	const { control, slots, drain } = steps(h, state);
	const clients: OmoClient[] = [];
	const open = async (url: string) => { const parent = await openParent(h, url); clients.push(parent.omo); return parent; };
	const gc = async (...args: string[]) => {
		const proc = Bun.spawn([process.execPath, GC, ...args], { env: { ...process.env, ZGW_HOME: h.home, ZIGMINI_HOME: h.home, ZGW_OMO_AGENT_DIR: h.agentDir }, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
		const [output, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
		expect(code).toBe(0);
		return output;
	};
	const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
	try {
		// The cleanup knows an engine by its folder in the gateway home, so the old generation runs from a copy there.
		const engines = join(h.home, "omo");
		mkdirSync(engines, { recursive: true });
		const copied = Bun.spawnSync(["cp", process.platform === "darwin" ? "-cR" : "-R", contractEngineRoot(), join(engines, "old")]);
		if (copied.exitCode !== 0) throw new Error(copied.stderr.toString());
		symlinkSync("new", join(engines, "current"));
		writeFileSync(join(h.workDir, "resume448.txt"), "fixture line\n");
		const [aPort, bPort] = [Number(new URL(h.url).port), freePort()];
		slots(["active", aPort], ["starting", bPort]);
		const old = await h.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort), ZGW_OMO_BIN: join(engines, "old/node_modules/.bin/omo") }, "bridge-old");
		let parent = await open(old.url);
		await control("think/low");
		await parent.turn("RESUME448_SETUP:low", "task_low");
		await control("entered/think-low");
		await state.until("the child's task host", () => state.child("low")?.host_session?.instance_id !== undefined);
		const { instance_id: instance, session_path: transcript } = state.child("low")!.host_session;
		const daemons = join(h.agentDir, "rpc-host-daemon");
		const generation = readdirSync(daemons).map((name) => join(daemons, name, "generations", instance)).find((dir) => existsSync(dir))!;
		// A host removes this folder last, right before it exits.
		const ended = Promise.withResolvers<number>();
		const watcher = watch(dirname(generation), () => { if (!existsSync(generation)) ended.resolve(Date.now()); });
		slots(["active", aPort], ["draining", bPort]);
		parent.omo.stop();
		await drain(old.url);

		const units = JSON.parse(await gc("list", "--json")) as { verdict: string; pids: number[] }[];
		expect(units).toMatchObject([{ version: "old", ppid: 1, clients: [] }]);
		const [{ verdict, pids }] = units as [{ verdict: string; pids: number[] }];
		await gc("stop");
		expect(pids.map(alive)).toEqual(pids.map(() => true));
		// Not merely kept because it gave no answer.
		expect(verdict).toBe("working");

		await control("release/tool-low");
		await control("release/think-low");
		await control("entered/final-low");
		const endedAt = await within(ended.promise, "the end of the quiet host", 30_000).finally(() => watcher.close());
		const messages = readFileSync(transcript, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Json).filter((entry) => entry.type === "message");
		expect(messages.flatMap(({ message }) => message.role === "toolResult" ? [message.toolCallId] : [])).toEqual(["read_1", "read_2", "read_3", "blocked"]);
		expect(messages.at(-1)!.message).toMatchObject({ role: "assistant", stopReason: "stop" });
		console.log(`HANDOFF448 the host lived ${endedAt - Date.parse(messages.at(-1)!.timestamp)} ms after the child's last answer`);

		parent = await open(h.url);
		await state.until("the child's result in the parent", () => readFileSync(join(h.sessionDir, PARENT), "utf8").includes("RESUME448_DONE_low"));
		await state.until("the child's record", () => state.child("low")?.status === "completed");
		const callId = `send_${state.child("low")!.task_id}`;
		await parent.turn(`RESUME448_SEND:${state.child("low")!.task_id}`, callId);
		const { entries } = await parent.omo.command<{ entries: Json[] }>("get_entries", { sessionId: parent.sessionId });
		const sent = entries.findIndex((entry) => entry.message?.toolCallId === callId);
		expect(entries.slice(0, sent).filter((entry) => entry.type === "custom_message" && JSON.stringify(entry).includes("RESUME448_DONE_low"))).toHaveLength(1);
		expect(JSON.stringify(entries[sent]!.message.content)).toContain("Revived");
	} finally {
		state.close();
		for (const client of clients) client.stop();
		await h.stop().catch((error) => console.log(`HANDOFF448 teardown ${error instanceof AggregateError ? error.errors.map(String).join(" | ") : String(error)}`));
	}
}, 300_000);
