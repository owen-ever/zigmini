import { expect, test } from "bun:test";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { startInboxServer } from "../fixtures/inbox-server.ts";
import { hasStartupOnboardingBootstrap } from "../fixtures/onboarding.ts";
import { installedVersions } from "./harness.ts";

type State = {
	model: { provider: string; id: string };
	thinkingLevel: string;
	autoCompactionEnabled: boolean;
};

test("ordinary gateway restart preserves retained work and conversation controls while fresh and explicit choices use defaults", async () => {
	let workId = "";
	const server = await startInboxServer({
		prepare(h, dataDir) {
			const store = new Store(dataDir);
			try {
				store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "fake-2" }));
				store.createConversation("peer", "peer");
				store.setThread("peer", join(h.sessionDir, "peer.jsonl"));
				store.createConversation("fresh", "fresh");
				const started = store.createWork({
					ownerConv: "main", title: "retained controls", goal: "preserve",
					cwd: h.workDir, sessionPath: join(h.sessionDir, "worker.jsonl"),
					requestKey: "session-controls", sourceSessionPath: join(h.sessionDir, "zgw-main.jsonl"),
					payload: { instructions: "never dispatched fixture" },
				});
				workId = started.work.id;
				// Bug 290: a quiet retained work. The command was received and its progress report was published, so no
				// housekeeping reconcile row applies. A rejected command would be an A3 leftover whose confirm alert wakes main.
				store.setWorkCommandDelivery(started.command.id, "accepted");
				const progress = store.recordWorkUpdate(workId, { sourceKey: "fixture-progress", kind: "progress",
					commandSeq: started.command.seq, summary: "fixture progress", details: {} });
				store.publishWorkUpdates("main", [progress.id], "fixture progress");
			} finally { store.close(); }
		},
	});
	const h = server.harness;
	const request = (path: string, init: RequestInit = {}) => fetch(`${server.webUrl}${path}`, {
		...init, signal: AbortSignal.timeout(30_000),
	});
	const state = (sessionId: string) => h.omo.command<State>("get_state", { sessionId });
	const controls = (value: State) => ({
		model: { provider: value.model.provider, id: value.model.id },
		thinkingLevel: value.thinkingLevel,
		autoCompactionEnabled: value.autoCompactionEnabled,
	});
	try {
		const mainSessionId = server.mainSessionId;
		if (mainSessionId === null) throw new TypeError("main session missing");
		const startupBootstrap = hasStartupOnboardingBootstrap(installedVersions().omo);
		const bootstrap = !startupBootstrap ? Promise.resolve(null) : server.waitRpc("native onboarding bootstrap", (event) => {
			if (event.type !== "message_end" || event.sessionId !== mainSessionId) return false;
			const message = event.message as { role?: unknown; customType?: unknown } | undefined;
			return message?.role === "custom" && message.customType === "omo-onboarding:bootstrap";
		}, 0);
		const drainedBootstrap = bootstrap.then(async (event) => {
			if (event === null) return null;
			await server.waitRpc("onboarding turn settles", (next) =>
				next.type === "agent_idle" && next.sessionId === mainSessionId &&
				server.rpcEvents.indexOf(next) > server.rpcEvents.indexOf(event),
			server.rpcEvents.indexOf(event) + 1);
			return event;
		});
		expect((await request("/api/commands?conv=peer")).status).toBe(200);
		const rows = (await h.omo.command<{ sessions: { sessionId: string; sessionPath: string }[] }>(
			"list_sessions", { include_workers: true })).sessions;
		const retained = rows.filter((row) => ["peer.jsonl", "worker.jsonl"].some((name) => row.sessionPath === join(h.sessionDir, name)));
		expect(retained).toHaveLength(2);
		const before = new Map<string, ReturnType<typeof controls>>();
		for (const row of retained) {
			const attached = await h.omo.command<{ sessionId: string; attached?: boolean }>("open_session", {
				sessionPath: row.sessionPath, cwd: h.workDir,
			});
			expect(attached).toMatchObject({ attached: true, sessionId: row.sessionId });
			const initialized = controls(await state(row.sessionId));
			console.log("CONTROLS initial", row.sessionPath, JSON.stringify(initialized));
			expect(initialized).toMatchObject({ model: { id: "fake-2" }, autoCompactionEnabled: true });
			await h.omo.command("set_model", { sessionId: row.sessionId, provider: "fake", modelId: "fake-1" });
			await h.omo.command("set_thinking_level", { sessionId: row.sessionId, level: "high", scope: "turn" });
			await h.omo.command("set_auto_compaction", { sessionId: row.sessionId, enabled: false });
			const observed = controls(await state(row.sessionId));
			expect(observed).toMatchObject({ model: { id: "fake-1" }, thinkingLevel: "high", autoCompactionEnabled: false });
			before.set(row.sessionId, observed);
		}
		console.log("CONTROLS before", JSON.stringify([...before]));

		// agent_idle is not replayed if onboarding finishes while the gateway's
		// RPC connection is down. Settle setup before testing retained controls.
		const onboarding = await drainedBootstrap;
		const mark = server.rpcCommands.length;
		await server.restart();
		expect((await request("/api/commands?conv=peer")).status).toBe(200);
		const accessed = await request("/internal/work", {
			method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "get", sourceSessionPath: server.mainPath,
				requestKey: JSON.stringify([server.mainPath, "controls-after-restart"]), payload: { work_id: workId } }),
		});
		expect(accessed.status).toBe(200);
		expect(await accessed.json()).toMatchObject({ reconciliationError: null });
		const after = [];
		for (const row of retained) after.push([row.sessionId, controls(await state(row.sessionId))]);
		console.log("CONTROLS after", JSON.stringify(after));
		expect(after).toEqual([...before]);
		expect(server.rpcCommands.slice(mark).filter((command) =>
			retained.some((row) => row.sessionId === command.sessionId) &&
			(command.type === "set_auto_compaction" || (command.type === "extension_request" && command.name === "zgw.set_model")),
		)).toEqual([]);

		if (onboarding === null) {
			expect(server.rpcEvents.some((event) => event.type === "message_end" &&
				(event.message as { customType?: unknown } | undefined)?.customType === "omo-onboarding:bootstrap")).toBe(false);
			expect(h.fakeModelRequests()).toHaveLength(0);
		} else {
			expect(onboarding).toMatchObject({
				type: "message_end", sessionId: mainSessionId,
				message: { role: "custom", customType: "omo-onboarding:bootstrap" },
			});
			const message = onboarding.message;
			if (typeof message !== "object" || message === null || !("content" in message) || typeof message.content !== "string") {
				throw new TypeError("onboarding content missing");
			}
			// Compare delivered content, not pinned prompt prose. before_agent_start
			// may add usage hints, but only this known bootstrap turn is allowed.
			expect(h.fakeModelRequests()).toHaveLength(1);
			const bootstrapContent = message.content;
			expect(h.fakeModelRequests()[0]?.userMessages.some((content) => content.includes(bootstrapContent))).toBe(true);
			expect(h.fakeModelRequests()[0]?.workUpdateNotificationIds).toEqual([]);
		}
		const inferenceMark = h.fakeModelRequests().length;

		expect((await request("/api/commands?conv=fresh")).status).toBe(200);
		const fresh = await h.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: join(h.sessionDir, "zgw-fresh.jsonl"), cwd: h.workDir,
		});
		const initialized = controls(await state(fresh.sessionId));
		console.log("CONTROLS fresh", JSON.stringify(initialized));
		expect(initialized).toMatchObject({ model: { id: "fake-2" }, autoCompactionEnabled: true });

		const selected = await request("/api/model", {
			method: "PUT", headers: { "content-type": "application/json" },
			body: JSON.stringify({ provider: "fake", modelId: "fake-1" }),
		});
		expect(selected.status).toBe(200);
		expect(await selected.json()).toMatchObject({ current: { provider: "fake", id: "fake-1" } });
		const explicit = controls(await state(fresh.sessionId));
		console.log("CONTROLS explicit", JSON.stringify(explicit));
		expect(explicit.model).toEqual({ provider: "fake", id: "fake-1" });
		expect(h.fakeModelRequests()).toHaveLength(inferenceMark);
		expect(server.rpcCommands.filter((command) =>
			command.type === "prompt" || (command.type === "send_custom_message" && command.triggerTurn === true),
		)).toEqual([]);
	} finally { await server.stop(); }
}, 180_000);
