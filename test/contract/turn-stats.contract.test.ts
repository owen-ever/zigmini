import { expect, test } from "bun:test";
import { cleanupInbox, connectInboxSocket, type InboxSocket, startInboxServer } from "../fixtures/inbox-server.ts";
import type { Envelope, MessageStatsData } from "../../src/protocol.ts";
import { nativeTurnStats } from "../../src/turn-stats.ts";
import { hasStartupOnboardingBootstrap } from "../fixtures/onboarding.ts";
import { installedVersions } from "./harness.ts";

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function messageStats(event: Envelope): MessageStatsData {
	const data = event.data;
	if (event.type !== "message.stats" || !record(data) || typeof data.itemId !== "string" ||
		typeof data.messageSeq !== "number" || typeof data.turnId !== "string") throw new Error("invalid_stats_envelope");
	const parsed = nativeTurnStats({ version: 1, turnId: data.turnId, finalMessageTimestamp: 1, finalMessageIndex: 1, stats: data.stats });
	if (!parsed) throw new Error("invalid_stats_measurement");
	return { itemId: data.itemId, messageSeq: data.messageSeq, turnId: data.turnId, stats: parsed.stats };
}

test("engine statistics cross real RPC and authenticated gateway transport, persist and replay on the exact answer", async () => {
	if (!process.env.ZGW_OMO_BIN) throw new Error("turn-stats contract requires explicit combined candidate ZGW_OMO_BIN");
	const server = await startInboxServer({ modelFixture: new URL("../fixtures/turn-stats-model.ts", import.meta.url).pathname });
	const sockets: InboxSocket[] = [];
	try {
		const web = await connectInboxSocket(`${server.webUrl.replace("http:", "ws:")}/ws`);
		sockets.push(web);
		const device = await server.pair();
		const app = await device.connect();
		sockets.push(app);
		if (hasStartupOnboardingBootstrap(installedVersions().omo)) {
			const bootstrap = await server.waitRpc("stats onboarding", (event) => record(event.message) &&
				event.type === "message_end" && event.message.customType === "omo-onboarding:bootstrap", 0);
			await server.waitRpc("stats onboarding idle", (event) => event.type === "agent_idle" &&
				event.sessionId === server.mainSessionId, server.rpcEvents.indexOf(bootstrap) + 1);
		}
		const before = web.events.length;
		const appBefore = app.events.length;
		const rpcBefore = server.rpcEvents.length;
		const webStats = web.wait((event) => event.type === "message.stats", before);
		const appStats = app.wait((event) => event.type === "message.stats", appBefore);
		const completed = web.wait((event) => event.type === "turn.completed", before);
		const native = server.waitRpc("structured native statistics", (event) =>
			event.type === "extension_event" && event.name === "zgw.turn_stats" && event.sessionId === server.mainSessionId, rpcBefore);
		web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "STATS_NORMAL" } }));
		const [webEvent, appEvent, raw] = await Promise.all([webStats, appStats, native, completed]);
		const data = messageStats(webEvent);
		const nativeData = nativeTurnStats(raw.data);
		if (!nativeData) throw new Error("native_stats_missing");
		expect(data.stats).toEqual(nativeData.stats);
		expect(data.stats.tokensPerSecond).toBeGreaterThan(0);
		expect(data.stats.modelDurationMs).toBeGreaterThanOrEqual(500);
		expect(data.stats.cacheHitPercent).toBe(40);
		expect(appEvent.seq).toBe(webEvent.seq);
		expect(appEvent.data).toEqual(webEvent.data);
		const final = web.events.find((event) => event.seq === data.messageSeq);
		expect(final).toMatchObject({ type: "message.final", data: { itemId: data.itemId, text: "Synthetic measured response." } });
		expect(server.rpcEvents.slice(rpcBefore).some((event) => event.type === "extension_ui_request" &&
			event.method === "notify" && JSON.stringify(event).includes("TPS"))).toBe(false);

		// History uses the existing authenticated WS route, not a new telemetry API.
		expect((await device.request("/api/device/status")).status).toBe(200);
		expect((await fetch(`${server.appUrl}/api/device/status`, { signal: AbortSignal.timeout(10_000) })).status).toBe(401);
		await expect(connectInboxSocket(`${server.appUrl.replace("http:", "ws:")}/ws`)).rejects.toThrow();

		const replay = app.wait((event) => event.type === "history", app.events.length);
		app.socket.send(JSON.stringify({ type: "history.get", conv: "main" }));
		const replayed = (await replay).data;
		expect(replayed).toMatchObject({ events: expect.arrayContaining([expect.objectContaining({ type: "message.stats", seq: webEvent.seq, data: webEvent.data })]) });

		// Close clients before restart. A second native generation is not needed for persistence.
		await Promise.all(sockets.splice(0).map((socket) => socket.close()));
		await server.restart();
		const resumed = await device.connect();
		sockets.push(resumed);
		const resumedHistory = resumed.wait((event) => event.type === "history", resumed.events.length);
		resumed.socket.send(JSON.stringify({ type: "history.get", conv: "main" }));
		const resumedData = (await resumedHistory).data;
		if (!record(resumedData) || !Array.isArray(resumedData.events)) throw new Error("invalid_resumed_history");
		expect(resumedData.events.filter((event: unknown) => record(event) && event.type === "message.stats" &&
			record(event.data) && event.data.turnId === data.turnId)).toHaveLength(1);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 180_000);

test("two active native sessions keep statistics separate and a later no-usage turn inherits none", async () => {
	if (!process.env.ZGW_OMO_BIN) throw new Error("turn-stats contract requires explicit combined candidate ZGW_OMO_BIN");
	const server = await startInboxServer({ modelFixture: new URL("../fixtures/turn-stats-model.ts", import.meta.url).pathname });
	const sockets: InboxSocket[] = [];
	try {
		const web = await connectInboxSocket(`${server.webUrl.replace("http:", "ws:")}/ws`);
		sockets.push(web);
		if (hasStartupOnboardingBootstrap(installedVersions().omo)) {
			const bootstrap = await server.waitRpc("concurrent stats main onboarding", (event) => record(event.message) &&
				event.type === "message_end" && event.message.customType === "omo-onboarding:bootstrap", 0);
			await server.waitRpc("concurrent stats main idle", (event) => event.type === "agent_idle" &&
				event.sessionId === server.mainSessionId, server.rpcEvents.indexOf(bootstrap) + 1);
		}
		const created = web.wait((event) => event.type === "conversation.created", web.events.length);
		web.socket.send(JSON.stringify({ type: "conversation.create", data: { title: "Statistics isolation" } }));
		const conversation = (await created).data;
		if (!record(conversation) || typeof conversation.id !== "string") throw new Error("other_conversation_missing");
		const other = conversation.id;
		const openingMark = server.rpcEvents.length;
		const opened = await fetch(`${server.webUrl}/api/commands?conv=${encodeURIComponent(other)}`, { signal: AbortSignal.timeout(60_000) });
		expect(opened.status).toBe(200);
		if (hasStartupOnboardingBootstrap(installedVersions().omo)) {
			const bootstrap = await server.waitRpc("concurrent stats second onboarding", (event) => record(event.message) &&
				event.type === "message_end" && event.message.customType === "omo-onboarding:bootstrap" &&
				event.sessionId !== server.mainSessionId, openingMark);
			await server.waitRpc("concurrent stats second idle", (event) => event.type === "agent_idle" &&
				event.sessionId === bootstrap.sessionId, server.rpcEvents.indexOf(bootstrap) + 1);
		}
		const mark = web.events.length;
		const rpcMark = server.rpcEvents.length;
		const results = ["main", other].map((conv) => ({
			conv,
			stats: web.wait((event) => event.type === "message.stats" && event.conv === conv, mark),
			completed: web.wait((event) => event.type === "turn.completed" && event.conv === conv, mark),
		}));
		for (const { conv } of results) web.socket.send(JSON.stringify({ type: "input.text", conv, data: { text: `STATS_NORMAL_${conv}` } }));
		const events = await Promise.all(results.map(async (result) => {
			const [event] = await Promise.all([result.stats, result.completed]);
			return event;
		}));
		const turns = new Set<string>();
		for (const event of events) {
			const stats = messageStats(event);
			turns.add(stats.turnId);
			expect(web.events.find((answer) => answer.seq === stats.messageSeq)).toMatchObject({
				conv: event.conv, type: "message.final", data: { itemId: stats.itemId },
			});
		}
		expect(turns.size).toBe(2);
		const nativeSessions = new Set(server.rpcEvents.slice(rpcMark)
			.filter((event) => event.type === "extension_event" && event.name === "zgw.turn_stats")
			.map((event) => event.sessionId));
		expect(nativeSessions.size).toBe(2);

		const noUsageMark = web.events.length;
		const noUsageComplete = web.wait((event) => event.type === "turn.completed" && event.conv === "main", noUsageMark);
		web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "STATS_NO_USAGE" } }));
		await noUsageComplete;
		expect(web.events.slice(noUsageMark).some((event) => event.type === "message.final" && event.conv === "main")).toBe(true);
		expect(web.events.slice(noUsageMark).filter((event) => event.type === "message.stats" && event.conv === "main")).toHaveLength(0);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 180_000);
