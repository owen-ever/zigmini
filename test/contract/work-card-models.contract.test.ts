import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import type { ConversationActivity } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { WorkRouter } from "../../src/work.ts";
import { type WorkStatusItem, WorkStatusFeed } from "../../src/work-status.ts";
import { WorkWatcher } from "../../src/work-watch.ts";
import { FAKE_MODEL, FAKE_PROVIDER, SECOND_FAKE_MODEL, type Harness, startHarness } from "./harness.ts";

// Work 3b1ff69b: a work card shows the model the work was assigned with, the model its session runs on now when that
// changed, and the models of its running sub-tasks, all from what the real engine applied. The work's first turn starts
// one background category child routed to the second fake model; the child holds until the test releases it.
const MODEL = new URL("../fixtures/work-child-model.ts", import.meta.url).pathname;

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
			reject(new Error(`work card model signal timed out: ${label}`));
		}, 90_000);
		emitter.on("change", listener);
	});
}

test("a work card keeps its assigned model, adds the running sub-task's model, drops it when the sub-task ends, and adds the session's changed model", async () => {
	let h: Harness | undefined;
	let router: WorkRouter | undefined;
	let watcher: WorkWatcher | undefined;
	let store: Store | undefined;
	const changes = new EventEmitter();
	const errors: unknown[] = [];
	const taskEvents: unknown[] = [];
	try {
		h = await startHarness({ modelFixture: MODEL, omoConfig: { categories: { quick: { model: `${FAKE_PROVIDER}/${SECOND_FAKE_MODEL}` } } },
			onEvent(event) {
				if (event.type === "extension_event" && event.name === "omo.task.updated") taskEvents.push(event.data);
				// The read-only preset asks before the work's task call; this test allows it, as the operator would.
				if (event.type === "extension_ui_request" && event.method === "select" && Array.isArray(event.options) && event.options.includes("Allow once")) {
					h?.omo.send({ type: "extension_ui_response", sessionId: event.sessionId, id: event.id, value: "Allow once" });
				}
				router?.onEvent(event);
				changes.emit("change");
			} });
		const active = h;
		const db = new Store(join(active.home, "work-card-models-db"));
		store = db;
		const judge = new WorkWatcher(db, { requestStatus() {}, alerted() {}, changed: () => feed.schedule() });
		watcher = judge;
		const idle = (): ConversationActivity => ({ main: false, works: 0, state: "idle", rev: 1 });
		const feed = new WorkStatusFeed(db, { activity: idle }, judge, () => changes.emit("change"));
		router = new WorkRouter(db, active.omo, {
			sessionDir: active.sessionDir, permissionPreset: "read-only", onPublished() {},
			onUpdate: () => feed.schedule(), onModelChanged: () => feed.schedule(),
			onError: (error) => { errors.push(error); changes.emit("change"); },
			onWorkEvent: (workId, event) => judge.observe(workId, event),
			onRuntime: (workId, streaming) => judge.runtime(workId, streaming),
			children: (workId) => judge.children(workId),
			onChildTasks: (workId, tasks) => judge.childTasks(workId, tasks),
		});
		db.createConversation("main", "main");
		const mainPath = join(active.sessionDir, "work-card-models-main.jsonl");
		db.setThread("main", mainPath);
		db.setSetting("omo.model", JSON.stringify({ provider: FAKE_PROVIDER, modelId: FAKE_MODEL }));
		const { work } = db.createWork({ ownerConv: "main", title: "card models", goal: "show the card models", cwd: active.workDir,
			sessionPath: join(active.sessionDir, "work-card-models-work.jsonl"), thinkingLevel: "high",
			requestKey: "work-card-models-start", sourceSessionPath: mainPath, payload: { instructions: "WCM_SETUP start the child task." } });
		judge.beginObserving();
		await router.onStatus("ready");
		judge.resume();
		const card = (): WorkStatusItem | undefined => feed.refresh().slots.find((slot) => slot?.id === work.id) ?? undefined;
		const assigned = { provider: FAKE_PROVIDER, id: FAKE_MODEL, thinkingLevel: "high" };

		// Given a started work whose first turn starts a background child on the category model.
		await router.dispatch(work.id);
		await signal(changes, () => card()?.model?.id === FAKE_MODEL, "assigned model on the card");
		await fetch(`${active.fakeModelUrl}/__control/entered/child`, { signal: AbortSignal.timeout(90_000) });

		// Then the card shows the assigned model and, while the child runs, the child's engine-applied model.
		await signal(changes, () => (card()?.childModels?.length ?? 0) > 0, "running child model on the card");
		expect(card()?.model).toMatchObject(assigned);
		expect(card()?.childModels).toEqual([{ provider: FAKE_PROVIDER, id: SECOND_FAKE_MODEL, count: 1 }]);
		expect(card()?.currentModel).toBeUndefined();
		const served = (await (await fetch(`${active.fakeModelUrl}/__control/requests`)).json()) as { kind: string; model: string }[];
		expect(served.filter((entry) => entry.kind === "child").map((entry) => entry.model)).toEqual([SECOND_FAKE_MODEL]);

		// A later change of main's model setting does not touch the work's assigned model.
		db.setSetting("omo.model", JSON.stringify({ provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL }));
		await router.reconcile(work.id);
		expect(card()?.model).toMatchObject(assigned);

		// When the child finishes, its model leaves the card.
		await fetch(`${active.fakeModelUrl}/__control/release/child`);
		await signal(changes, () => card() !== undefined && card()?.childModels === undefined, "child model gone after the child finished");
		expect(card()?.model).toMatchObject(assigned);

		// When the work session's own model changes in the engine, the card keeps the assigned model and adds the current one.
		const { sessions } = await active.omo.command<{ sessions: { sessionId: string; sessionPath: string; status: string }[] }>("list_sessions", { include_workers: true });
		const sessionId = sessions.find((s) => s.status === "open" && s.sessionPath === work.sessionPath)?.sessionId;
		expect(sessionId).toBeString();
		await active.omo.command("extension_request", { sessionId, name: "zgw.set_model", data: { provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL } });
		await signal(changes, () => card()?.currentModel?.id === SECOND_FAKE_MODEL, "current model on the card");
		expect(card()?.model).toMatchObject(assigned);
		expect(errors).toEqual([]);
	} catch (error) {
		const requests = h ? await fetch(`${h.fakeModelUrl}/__control/requests`).then((response) => response.json()).catch(() => []) : [];
		console.log(`WORK_CARD_MODELS_FAILURE ${JSON.stringify({ taskEvents: taskEvents.slice(-6), requests, errors: errors.map(String) })}`);
		throw error;
	} finally {
		watcher?.stop();
		router?.stop();
		store?.close();
		await h?.stop();
	}
}, 240_000);
