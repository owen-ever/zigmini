import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import type { OmoClient } from "../../src/omo/client.ts";
import { Store, type WorkCommand } from "../../src/store.ts";
import { WorkRouter } from "../../src/work.ts";
import { type Entry, seedCompaction } from "../fixtures/compaction-policy.ts";
import { type Harness, startHarness } from "./harness.ts";

// Bug 720 on the pinned engine: it refuses a work's instruction while it summarizes the work's conversation, with the exact text the
// gateway knows and without taking it. The gateway sends it again when the summary is done, before the later instruction, and the
// session holds each of them once.

const REFUSAL = "Cannot submit a prompt while compaction is in progress. Wait for compaction to finish and retry.";
interface Call { readonly type: string; readonly params: Record<string, unknown>; result?: unknown; error?: Error }

test("an instruction refused during a work's compaction reaches the work once, in its place, when the compaction ends", async () => {
	let h: Harness | undefined;
	let store: Store | undefined;
	let router: WorkRouter | undefined;
	const changes = new EventEmitter();
	const calls: Call[] = [];
	const errors: unknown[] = [];
	const until = (label: string, met: () => boolean): Promise<void> => {
		if (met()) return Promise.resolve();
		return new Promise((resolve, reject) => {
			const look = () => {
				if (!met()) return;
				clearTimeout(timer);
				changes.off("change", look);
				resolve();
			};
			const timer = setTimeout(() => {
				changes.off("change", look);
				reject(new Error(`timed out: ${label}; errors ${errors.map(String).join(" | ")}; last commands ${calls.slice(-12).map((call) => `${call.type}:${call.error?.message ?? "ok"}`).join(" ")}`));
			}, 60_000);
			changes.on("change", look);
		});
	};
	// The bridge of the work's session asks the gateway here, never the installed one.
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => router && h && new URL(req.url).pathname === "/internal/work"
		? router.handleHttp(req, true, h.token) : new Response(null, { status: 404 }) });
	try {
		h = await startHarness({
			modelGeometry: { contextWindow: 131_072, maxTokens: 4096 },
			compactionSettings: { speculativeEnabled: false, idleCompactionEnabled: false },
			modelFixture: new URL("../fixtures/compaction-runtime-model.ts", import.meta.url).pathname,
			extensions: [new URL("../fixtures/compaction-runtime-probe.ts", import.meta.url).pathname],
			workUrl: `http://127.0.0.1:${gateway.port}`,
			onEvent(event) {
				router?.onEvent(event);
				changes.emit("change");
			},
		});
		const { omo, fakeModelUrl, events } = h;
		const model = async (path: string) => expect((await fetch(`${fakeModelUrl}${path}`, { method: "POST", signal: AbortSignal.timeout(60_000) })).ok).toBe(true);
		const rpc = {
			get currentStatus() { return omo.currentStatus; },
			send: (frame: Parameters<OmoClient["send"]>[0]) => omo.send(frame),
			async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
				const call: Call = { type, params };
				calls.push(call);
				try {
					const result = await omo.command<T>(type, params);
					call.result = result;
					return result;
				} catch (error) {
					call.error = error as Error;
					throw error;
				} finally {
					changes.emit("change");
				}
			},
		};
		const seeded = await seedCompaction(h, "work-refused-resend.jsonl", 40_000);
		const mainPath = join(h.sessionDir, "work-refused-main.jsonl");
		const db = store = new Store(join(h.home, "work-refused-db"));
		db.createConversation("main", "main");
		db.setThread("main", mainPath);
		const { work, command: start } = db.createWork({ ownerConv: "main", title: "refused", goal: "fixture", cwd: h.workDir, sessionPath: seeded.path,
			requestKey: "start", sourceSessionPath: mainPath, payload: { instructions: "PUBLIC_START" } });
		const routing = router = new WorkRouter(db, rpc, { sessionDir: h.sessionDir, permissionPreset: "read-only", onPublished() {},
			onUpdate: () => changes.emit("change"), onError: (error) => errors.push(error), children: () => 0 });
		const delivery = (command: WorkCommand) => db.getWorkCommand(command.id)?.delivery;
		const prompts = (command: WorkCommand) => calls.filter((call) => call.type === "prompt" && call.params.clientInputId === command.id);
		const instruct = (key: string): WorkCommand => {
			const command = db.addWorkCommand(work.id, { kind: "instruct", requestKey: key, sourceSessionPath: mainPath, payload: { instructions: key } });
			void routing.dispatch(work.id).catch((error) => errors.push(error));
			return command;
		};

		await routing.onStatus("ready");
		await until("the start command was taken", () => delivery(start) === "accepted");
		const sessionId = String(prompts(start)[0]!.params.sessionId);
		await until("the first turn ended", () => events.some((event) => event.type === "agent_settled" && event.sessionId === sessionId));

		await model("/__mode/normal?hold");
		const compacted = omo.command("compact", { sessionId });
		await Promise.race([model("/__entered"), compacted.then(() => { throw new Error("the compaction ended before its summary was asked for"); })]);
		const first = instruct("PUBLIC_FIRST");
		await until("the first instruction was refused", () => db.getWorkCommand(first.id)?.error === REFUSAL);
		const second = instruct("PUBLIC_SECOND");
		const looked = calls.length;
		await until("the engine said that it still compacts", () => calls.slice(looked).some((call) => call.type === "get_state" &&
			(call.result as { isCompacting?: unknown } | undefined)?.isCompacting === true));
		expect([delivery(first), delivery(second), prompts(first).length, prompts(second).length]).toEqual(["pending", "pending", 1, 0]);

		await model("/__release");
		await compacted;
		await until("both instructions were taken", () => delivery(first) === "accepted" && delivery(second) === "accepted");
		const holds = (value: unknown, command: WorkCommand) => JSON.stringify(value).includes(command.id);
		await until("the session read both", () => [first, second].every((command) => events.some((event) => event.type === "message_end" &&
			event.sessionId === sessionId && (event.message as { role?: unknown }).role === "user" && holds(event.message, command))));
		const { entries } = await omo.command<{ entries: readonly Entry[] }>("get_entries", { sessionId });
		const read = entries.filter((entry) => entry.type === "message" && entry.message?.role === "user")
			.flatMap((entry) => [first, second].filter((command) => holds(entry.message, command)).map((command) => command.seq));
		console.log(`WORK_REFUSED_RESEND ${JSON.stringify({ first: prompts(first).map((call) => call.error?.message ?? call.result), second: prompts(second).map((call) => call.error?.message ?? call.result), read })}`);
		expect(read).toEqual([first.seq, second.seq]);
		expect(prompts(first).filter((call) => call.error === undefined)).toHaveLength(1);
		expect(prompts(first).slice(0, -1).map((call) => call.error?.message)).toEqual(prompts(first).slice(1).map(() => `prompt: ${REFUSAL}`));
		expect(prompts(second).filter((call) => call.error === undefined)).toHaveLength(1);
		expect(entries.filter((entry) => entry.type === "compaction")).toHaveLength(1);
		expect(errors).toEqual([]);
	} finally {
		if (h) await fetch(`${h.fakeModelUrl}/__release`, { method: "POST" }).catch(() => {});
		router?.stop();
		await h?.stop();
		store?.close();
		gateway.stop(true);
	}
}, 240_000);
