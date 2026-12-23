import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import { Store, type WorkCommand } from "../../src/store.ts";
import { WorkRouter } from "../../src/work.ts";
import { startHarness, within, type Harness } from "./harness.ts";

// Bug 354, end to end on the native engine through the gateway's own work path. A work turn fails on a subscription usage
// limit, so the engine holds the provider for the session. The provider then recovers. The gateway connection never declares
// interactive_user, so every gateway prompt is an automated turn to the engine, and its prompt preflight refused the
// operator's "continue" with the old limit text before any request (agent-session.js prompt preflight): only a person's
// turn rechecks a held account. A delegated original input (a real start or instruct, which the gateway already marks with
// originalInput) now rechecks too; a watcher status request (no originalInput) still keeps the hold.
setDefaultTimeout(120_000);

const MODEL = new URL("../fixtures/account-hold-model.ts", import.meta.url).pathname;

let h: Harness;
let db: Store;
let router: WorkRouter;
const changes = new EventEmitter();
const workEvents: { workId: string; event: OmoEvent }[] = [];
const errors: unknown[] = [];

beforeAll(async () => {
	h = await startHarness({ modelFixture: MODEL, onEvent: (event) => { router?.onEvent(event); } });
	await h.omo.command("set_client_info", { width: 100, capabilities: ["question", "extension_events"] });
	db = new Store(join(h.home, "hold354-db"));
	db.createConversation("main", "main");
	db.setThread("main", join(h.sessionDir, "hold354-main.jsonl"));
	router = new WorkRouter(db, h.omo, {
		sessionDir: h.sessionDir, permissionPreset: "read-only", onPublished() {},
		onUpdate: () => changes.emit("change"),
		onError: (error) => { errors.push(error); changes.emit("change"); },
		onWorkEvent: (workId, event) => { workEvents.push({ workId, event }); changes.emit("change"); },
	});
	await router.onStatus("ready");
}, 180_000);

afterAll(async () => {
	const failures: unknown[] = [];
	try {
		console.log(`HOLD354_TRACE ${JSON.stringify({
			events: workEvents.map(({ event }) => event.type === "message_end" ? `message_end:${String((event.message as { stopReason?: unknown } | undefined)?.stopReason)}` : event.type),
			commands: db["listWorkCommands"](db.listWorks("main").find((work) => work.title === "hold354")?.id ?? "").map((c) => ({ key: c.requestKey, delivery: c.delivery, error: c.error })),
			requests: (await requests()).map((text) => /HOLD354 \w+/.exec(text)?.[0] ?? "other"), errors: errors.map(String),
		})}`);
	} catch (error) { failures.push(error); }
	for (const close of [() => router?.stop(), () => h?.stop(), () => db?.close()]) {
		try { await close(); } catch (error) { failures.push(error); }
	}
	if (failures.length > 0) throw new AggregateError(failures, "account hold fixture teardown failed");
}, 180_000);

function until<T>(label: string, read: () => T | undefined): Promise<T> {
	const now = read();
	if (now !== undefined) return Promise.resolve(now);
	return within(new Promise<T>((resolve) => {
		const listener = () => {
			const value = read();
			if (value === undefined) return;
			changes.off("change", listener);
			resolve(value);
		};
		changes.on("change", listener);
	}), label, 90_000);
}

async function control(path: string): Promise<void> {
	const response = await fetch(`${h.fakeModelUrl}/__control/${path}`, { method: "POST", signal: AbortSignal.timeout(10_000) });
	expect(response.status).toBe(200);
}
async function requests(): Promise<string[]> {
	return (await fetch(`${h.fakeModelUrl}/__control/requests`, { signal: AbortSignal.timeout(10_000) })).json() as Promise<string[]>;
}

function settled(command: WorkCommand): Promise<WorkCommand> {
	return until(`delivery of ${command.requestKey}`, () => {
		const current = db.getWorkCommand(command.id);
		return current && ["accepted", "rejected", "unknown"].includes(current.delivery) ? current : undefined;
	});
}

function turnEnd(workId: string, from: number): Promise<OmoEvent> {
	return until(`turn end of ${workId}`, () => workEvents.slice(from).find((item) => item.workId === workId && item.event.type === "agent_end")?.event);
}

function lastAssistant(event: OmoEvent): { stopReason?: string; errorMessage?: string; text: string } {
	const messages = Array.isArray(event.messages) ? event.messages as { role?: string; stopReason?: string; errorMessage?: string; content?: unknown }[] : [];
	const last = [...messages].reverse().find((message) => message.role === "assistant");
	const text = Array.isArray(last?.content) ? last.content.flatMap((part: { type?: string; text?: string }) => part.type === "text" && part.text ? [part.text] : []).join("") : "";
	return { stopReason: last?.stopReason, errorMessage: last?.errorMessage, text };
}

test("after the provider recovers, the operator's continue to a held work reaches the provider; a status request keeps the hold", async () => {
	// Given: a work whose first turn fails on a usage limit that names no reset (a guessed hold).
	await control("limit/account");
	const { work, command: start } = db.createWork({
		ownerConv: "main", title: "hold354", goal: "verify", cwd: h.workDir,
		sessionPath: join(h.sessionDir, "hold354-work.jsonl"), requestKey: "hold354-start",
		sourceSessionPath: join(h.sessionDir, "hold354-main.jsonl"), payload: { instructions: "HOLD354 start" },
	});
	const firstFrom = workEvents.length;
	await router.dispatch(work.id);
	expect((await settled(start)).delivery).toBe("accepted");
	const failed = lastAssistant(await turnEnd(work.id, firstFrom));
	expect(failed.stopReason).toBe("error");
	expect(failed.errorMessage).toContain("usage limit");

	// When: the provider recovers.
	await control("limit/off");
	const before = (await requests()).length;

	// Then: the watcher's automated status request is still refused locally from the remembered hold (senpi#3131).
	const status = router.requestStatus(work.id, "hold354-status", "HOLD354 status");
	expect(status).not.toBeNull();
	const statusDelivery = await settled(status!);
	expect(statusDelivery.delivery).toBe("rejected");
	expect(statusDelivery.error ?? "").toContain("usage limit");
	expect((await requests()).length).toBe(before);

	// And: the operator's continue (a delegated instruct) reaches the provider and the work answers.
	const resume = db.addWorkCommand(work.id, {
		kind: "instruct", requestKey: "hold354-continue", sourceSessionPath: join(h.sessionDir, "hold354-main.jsonl"),
		payload: { instructions: "HOLD354 continue" },
	});
	const resumeFrom = workEvents.length;
	await router.dispatch(work.id);
	const resumeDelivery = await settled(resume);
	expect({ delivery: resumeDelivery.delivery, error: resumeDelivery.error }).toEqual({ delivery: "accepted", error: null });
	const served = lastAssistant(await turnEnd(work.id, resumeFrom));
	expect(served.stopReason).toBe("stop");
	expect(served.text).toContain("HOLD354_SERVED");
	const after = await requests();
	expect(after.length).toBe(before + 1);
	expect(after.at(-1)).toContain("HOLD354 continue");
	expect(errors).toEqual([]);
});
