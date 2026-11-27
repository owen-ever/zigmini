import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { Store, type WorkModelReason } from "../../src/store.ts";
import { WorkRouter, type WorkRouterOptions } from "../../src/work.ts";
import { FAKE_MODEL, FAKE_PROVIDER, SECOND_FAKE_MODEL, type Harness, startHarness } from "./harness.ts";

// Improvement 349 (work 5e0ea718): a work records the model the real engine applied to its session: the start model,
// one row per actual model or thinking change, nothing for a repeat, and the record survives a gateway restart.

type State = { readonly model: { readonly provider: string; readonly id: string }; readonly thinkingLevel: string };
type Row = { provider: string; modelId: string; thinkingLevel: string | null; reason: WorkModelReason | null; at: string };

/** A work's model rows, oldest first, read from the gateway database file. */
function workModels(dbDir: string, workId: string): Row[] {
	const db = new Database(join(dbDir, "gateway.sqlite"), { readonly: true });
	try {
		return db.query<Row, [string]>("SELECT provider, model_id AS modelId, thinking_level AS thinkingLevel, reason, at FROM work_models WHERE work_id = ? ORDER BY seq").all(workId);
	} finally {
		db.close();
	}
}

function signal(emitter: EventEmitter, predicate: () => boolean, label: string): Promise<void> {
	if (predicate()) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const listener = () => {
			if (!predicate()) return;
			clearTimeout(timer);
			emitter.off("change", listener);
			resolve();
		};
		const timer = setTimeout(() => {
			emitter.off("change", listener);
			reject(new Error(`work model signal timed out: ${label}`));
		}, 60_000);
		emitter.on("change", listener);
	});
}

test("a work records its applied start model, each engine change once, and keeps the record across a restart", async () => {
	let h: Harness | undefined;
	let router: WorkRouter | undefined;
	let store: Store | undefined;
	const changes = new EventEmitter();
	const errors: unknown[] = [];
	try {
		h = await startHarness({ onEvent(event) { router?.onEvent(event); changes.emit("change"); } });
		const active = h;
		const dbDir = join(active.home, "work-model-db");
		const open = () => {
			const db = new Store(dbDir);
			const options: WorkRouterOptions = {
				sessionDir: active.sessionDir, permissionPreset: "read-only", onPublished() {},
				onUpdate: () => changes.emit("change"), onModelChanged: () => changes.emit("change"),
				onError: (error) => { errors.push(error); changes.emit("change"); },
			};
			return { db, route: new WorkRouter(db, active.omo, options) };
		};
		({ db: store, route: router } = open());
		const db = store;
		db.createConversation("main", "main");
		const mainPath = join(active.sessionDir, "work-model-main.jsonl");
		db.setThread("main", mainPath);
		db.setSetting("omo.model", JSON.stringify({ provider: FAKE_PROVIDER, modelId: FAKE_MODEL }));
		const { work } = db.createWork({ ownerConv: "main", title: "model record", goal: "record the model", cwd: active.workDir,
			sessionPath: join(active.sessionDir, "work-model-work.jsonl"), thinkingLevel: "high",
			requestKey: "work-model-start", sourceSessionPath: mainPath, payload: { instructions: "Reply with one short line." } });
		await router.onStatus("ready");

		// Given a started work: its first row is the state the engine applied to the opened session.
		await router.dispatch(work.id);
		await signal(changes, () => workModels(dbDir, work.id).length === 1, "start model row");
		const { sessions } = await active.omo.command<{ sessions: { sessionId: string; sessionPath: string; status: string }[] }>("list_sessions", { include_workers: true });
		const sessionId = sessions.find((s) => s.status === "open" && s.sessionPath === work.sessionPath)?.sessionId;
		expect(sessionId).toBeString();
		const engine = await active.omo.command<State>("get_state", { sessionId });
		expect(workModels(dbDir, work.id).map(({ provider, modelId, thinkingLevel, reason }) => ({ provider, modelId, thinkingLevel, reason })))
			.toEqual([{ provider: engine.model.provider, modelId: engine.model.id, thinkingLevel: engine.thinkingLevel, reason: "start" }]);
		expect(engine.model).toMatchObject({ provider: FAKE_PROVIDER, id: FAKE_MODEL });

		// When the work session's model changes in the engine, the engine's change entry records one new row.
		await active.omo.command("extension_request", { sessionId, name: "zgw.set_model", data: { provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL } });
		await signal(changes, () => workModels(dbDir, work.id).length === 2, "model change row");
		expect(db.currentWorkModel(work.id)).toMatchObject({ provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL, reason: "changed" });

		// A thinking-level change is a change too; the next reconcile records it (the engine's thinking event is not used).
		await active.omo.command("set_thinking_level", { sessionId, level: "low", scope: "turn" });
		const lowered = await active.omo.command<State>("get_state", { sessionId });
		expect(lowered.thinkingLevel).not.toBe(engine.thinkingLevel);
		await router.reconcile(work.id);
		expect(workModels(dbDir, work.id)).toHaveLength(3);
		expect(db.currentWorkModel(work.id)).toMatchObject({ modelId: SECOND_FAKE_MODEL, thinkingLevel: lowered.thinkingLevel, reason: "changed" });

		// Then the same state read again (a repeated switch to the same model, reconciles) adds nothing.
		await active.omo.command("extension_request", { sessionId, name: "zgw.set_model", data: { provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL } });
		await router.reconcile(work.id);
		await router.reconcile(work.id);
		expect(workModels(dbDir, work.id)).toHaveLength(3);
		const before = workModels(dbDir, work.id);

		// A gateway restart (new store connection and router on the same database) keeps the record and adds no row.
		router.stop();
		db.close();
		({ db: store, route: router } = open());
		const reopened = store;
		await router.onStatus("ready");
		await router.reconcile(work.id);
		expect(workModels(dbDir, work.id)).toEqual(before);
		expect(reopened.currentWorkModel(work.id)).toEqual(before.at(-1)!);
		expect(before.map((entry) => entry.reason)).toEqual(["start", "changed", "changed"]);
		expect(errors).toEqual([]);
	} finally {
		router?.stop();
		store?.close();
		await h?.stop();
	}
}, 180_000);
