import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { manifestOf, verifyHashes } from "../../src/engine/install.ts";
import { PROVIDER_RETRY_RPC } from "../../src/engine/provider-retry.ts";
import { Hub } from "../../src/hub.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { WorkRouter } from "../../src/work.ts";
import { WorkStatusFeed } from "../../src/work-status.ts";
import { DEFAULT_WATCH, WorkWatcher } from "../../src/work-watch.ts";
import { bounded, object } from "../fixtures/agent-tool-engine.ts";
import { contractEngineInputs, contractEngineRoot } from "../fixtures/contract-engine.ts";
import { A, nativeRpc, provider } from "../fixtures/empty-session-native.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

for (const scope of ["work", "main"] as const) {
	test(`bug 421: ${scope} retries once after the reset without replaying a user input`, async () => {
		const repo = join(import.meta.dir, "../..");
		const engine = contractEngineRoot();
		const manifest = manifestOf(contractEngineInputs(repo).version, join(repo, "host/omo-check/patches"));
		if (!manifest) throw new Error("fixture_pinned_engine_manifest_required");
		verifyHashes(engine, manifest, "patchedSha256");
		const temp = realpathSync(mkdtempSync(join(tmpdir(), "retry421-")));
		const userText = `RETRY421_${scope.toUpperCase()}`;
		const posts: { at: number; markerCount: number; status: number }[] = [];
		const secondRequest = Promise.withResolvers<void>();
		const retryReadHeld = Promise.withResolvers<void>();
		const releaseRetryRead = Promise.withResolvers<void>();
		let holdNextDueMainRead = false;
		let retryCalls = 0;
		let reset = 0;
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
			if (request.method !== "POST" || new URL(request.url).pathname !== "/v1/chat/completions") {
				return new Response(null, { status: 404 });
			}
			const { model, messages } = object(await request.json());
			if (model !== A || !Array.isArray(messages)) return new Response(null, { status: 400 });
			const users = messages.map(object).filter(entry => entry.role === "user").map(entry => entry.content);
			const markerCount = JSON.stringify(users).split(userText).length - 1;
			const at = Date.now();
			if (at < reset) {
				posts.push({ at, markerCount, status: 429 });
				return Response.json({ error: {
					message: `You have hit your usage limit. Resets at ${new Date(reset).toISOString()}.`,
					type: "usage_limit_reached",
				} }, { status: 429 });
			}
			posts.push({ at, markerCount, status: 200 });
			secondRequest.resolve();
			const sse = (delta: object, finish_reason: string | null) => `data: ${JSON.stringify({
				id: "retry421", object: "chat.completion.chunk", created: 1, model,
				choices: [{ index: 0, delta, finish_reason }],
			})}\n\n`;
			return new Response(sse({ role: "assistant", content: "RETRY421_SERVED" }, null)
				+ sse({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
		} });
		let store: Store | undefined;
		let native: Awaited<ReturnType<typeof nativeRpc>> | undefined;
		let router: WorkRouter | undefined;
		let watch: WorkWatcher | undefined;
		let hub: Hub | undefined;
		const originalWorkUrl = process.env.ZGW_WORK_URL;
		try {
			const gateway = join(temp, "gateway");
			const cwd = join(temp, "work");
			const sessionDir = join(temp, "sessions");
			mkdirSync(gateway);
			const db = store = new Store(gateway);
			db.setSetting("omo.model", JSON.stringify({ provider, modelId: A }));
			const port = server.port;
			if (port === undefined) throw new Error("fixture_model_port_required");
			process.env.ZGW_WORK_URL = `http://127.0.0.1:${port}`; // task-control's profile read is also local.
			const failed = Promise.withResolvers<OmoEvent>();
			const finished = Promise.withResolvers<void>();
			const workWaiting = Promise.withResolvers<void>();
			const retryReplies: unknown[] = [];
			const retryNotices: number[] = [];
			const timeline: string[] = [];
			let brokenAlerts = 0;
			const gatewayHub = hub = new Hub(db, new DialogGate(10_000), { name: "synthetic", transcribe: async () => "" },
				{ cwd, sessionDir, permissionPreset: "read-only", sttLanguage: "en" }, event => {
					if (event.type === "notice" && object(event.data).kind === "provider-retry") retryNotices.push(Date.now());
				});
			const observe = async (event: OmoEvent) => {
				if (event.type === "session_lifecycle") {
					const lifecycle = object(event.lifecycle);
					const failure = lifecycle.failure;
					const resetMatches = !!failure && object(failure).retryAtMs === reset;
					if (scope === "work") timeline.push(`lifecycle:${String(lifecycle.state)}:${resetMatches}`);
					if (resetMatches) failed.resolve(event);
				} else if (scope === "work" && ["agent_start", "agent_settled", "agent_idle", "auto_retry_end"].includes(event.type)) {
					timeline.push(event.type);
				}
				if (!router?.onEvent(event)) await gatewayHub.onEvent(event);
				if (event.type === "message_end" && object(event.message).role === "assistant" &&
					JSON.stringify(event.message).includes("RETRY421_SERVED")) finished.resolve();
			};
			const transport = native = await nativeRpc({ temp, engine,
				extensions: ["provider-retry", "task-control"] }, port, observe);
			const rpc = { ...transport.rpc, async command<T>(type: string, params: Record<string, unknown> = {}) {
				if (type === "extension_request" && params.name === PROVIDER_RETRY_RPC) retryCalls++;
				const value = await transport.rpc.command<T>(type, params);
				if (type === "extension_request" && params.name === PROVIDER_RETRY_RPC) retryReplies.push(value);
				if (scope === "work" && type === "get_state") {
					const state = object(value);
					const life = state.lifecycle == null ? {} : object(state.lifecycle);
					timeline.push(`state:${String(state.isStreaming)}:${String(life.state)}`);
				}
				if (type === "get_state" && holdNextDueMainRead && Date.now() >= reset) {
					holdNextDueMainRead = false;
					retryReadHeld.resolve();
					await releaseRetryRead.promise;
				}
				return value;
			} };
			const watcher = watch = new WorkWatcher(db, {
				requestStatus: (...args) => router?.requestStatus(...args),
				alerted(work) {
					brokenAlerts++;
					console.log("RETRY421_ALERT", JSON.stringify({ reason: watch?.verdict(work).reason, timeline: timeline.slice(-24) }));
				},
				changed() {
					const work = db.listWorks("main")[0];
					if (work && watch?.verdict(work).reason === "provider_retry_scheduled") workWaiting.resolve();
				},
			}, DEFAULT_WATCH);
			const work = router = new WorkRouter(db, rpc, {
				sessionDir, permissionPreset: "read-only", onPublished: event => gatewayHub.publishStored(event),
				onUpdate: () => watcher.schedule(), onWorkEvent: (id, event) => watcher.observe(id, event),
				onRuntime: (id, running) => watcher.runtime(id, running),
				onProviderRetry: (id, at) => watcher.providerRetry(id, at),
				children: id => watcher.children(id), onChildTasks: (id, tasks) => watcher.childTasks(id, tasks),
			});
			const feed = new WorkStatusFeed(db, gatewayHub, watcher, () => {});
			gatewayHub.attachOmo(rpc);
			const recovery = await gatewayHub.onOmoStatus("ready");
			await work.onStatus("ready");
			watcher.resume();
			gatewayHub.finishActivityRecovery(recovery);
			await gatewayHub.models("main");
			const sourceSessionPath = db.getConversation("main")?.threadId;
			if (!sourceSessionPath) throw new Error("fixture_main_session_required");
			reset = Date.now() + 6_000;
			if (scope === "work") {
				await work.request({ operation: "start", sourceSessionPath, requestKey: JSON.stringify([sourceSessionPath, "retry421"]),
					payload: { cwd, title: "Synthetic retry", goal: "Synthetic retry", instructions: userText } });
			} else {
				await gatewayHub.sendText("main", userText, { channel: "web", adapter: "retry421" }, "owner");
			}
			const failureEvent = await bounded(failed.promise, "native provider emitted the exact reset", 5_000);
			if (!failureEvent.sessionId) throw new Error("fixture_failed_session_required");
			const sessionId = failureEvent.sessionId;
			const usersInLedger = async () => {
				const { entries } = await rpc.command<{ entries: readonly unknown[] }>("get_entries", { sessionId });
				return entries.map(object).filter(entry => entry.type === "message" && object(entry.message).role === "user").length;
			};
			const firstCount = await usersInLedger();
			expect(firstCount).toBe(1);
			expect(posts.map(post => post.status)).toEqual([429]);
			let waiting: string | undefined;
			if (scope === "work") {
				// No fixture-driven reconciliation: the bound work must observe the native failure and settle on its own.
				const workId = db.listWorks("main")[0]?.id;
				if (!workId) throw new Error("fixture_work_required");
				await bounded(workWaiting.promise, "work passively showed the provider retry deadline", 3_000);
				waiting = feed.refresh().items.find(item => item.id === workId)?.state;
			} else {
				await gatewayHub.onEvent(failureEvent); // Same native frame twice, then reattach before the deadline.
				await gatewayHub.onOmoStatus("disconnected");
				gatewayHub.finishActivityRecovery(await gatewayHub.onOmoStatus("ready"));
			}
			console.log("RETRY421_AFTER_WAIT", JSON.stringify({ scope, waiting, mainNotices: retryNotices.length,
				originalPosts: posts.length, limitStillClosed: Date.now() < reset, brokenAlerts }));
			if (scope === "work") expect(waiting).toBe("waiting");
			else expect(retryNotices.length).toBeGreaterThan(0);
			expect(brokenAlerts).toBe(0);
			if (scope === "main") {
				holdNextDueMainRead = true;
				await bounded(retryReadHeld.promise, "due main retry state read", Math.max(1, reset + 2_000 - Date.now()));
				expect(retryCalls).toBe(0);
				await gatewayHub.onOmoStatus("disconnected");
				gatewayHub.finishActivityRecovery(await gatewayHub.onOmoStatus("ready"));
				releaseRetryRead.resolve();
				console.log("RETRY421_DUE_REATTACHED", JSON.stringify({ scope, posts: posts.map(post => post.status), retryCalls }));
			}
			await bounded(secondRequest.promise, "one provider request after reset", Math.max(1, reset + 5_000 - Date.now()));
			await bounded(finished.promise, "native assistant completed retry");
			const finalCount = await usersInLedger();
			console.log("RETRY421_AFTER_RESUMED", JSON.stringify({ scope, statuses: posts.map(post => post.status),
				delayMs: posts.slice(1).map(post => post.at - reset), markers: posts.map(post => post.markerCount),
				ledgerUsers: [firstCount, finalCount], retryResults: retryReplies.map(reply => object(reply).kind) }));
			expect(posts.map(post => post.status)).toEqual([429, 200]);
			expect(posts.map(post => post.markerCount)).toEqual([1, 1]);
			expect(finalCount).toBe(firstCount);
			expect(retryCalls).toBe(1);
			expect(retryReplies.map(reply => object(reply).kind)).toEqual(["started"]);
			expect(brokenAlerts).toBe(0);
		} finally {
			releaseRetryRead.resolve();
			hub?.stopProviderRetries();
			router?.stop();
			watch?.stop();
			try { if (native) await bounded(native.dispose(), "native registry disposal", 5000); }
			finally {
				if (originalWorkUrl === undefined) delete process.env.ZGW_WORK_URL;
				else process.env.ZGW_WORK_URL = originalWorkUrl;
				store?.close();
				await server.stop(true);
				removeOwnedTemp(temp);
			}
			console.log("RETRY421_AFTER_TEARDOWN registryDisposed=true watcherStopped=true storeClosed=true listenerStopped=true fixtureRootRemoved=true");
		}
	}, 25_000);
}
