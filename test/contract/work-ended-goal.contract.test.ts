import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { WorkRouter, type WorkRequest } from "../../src/work.ts";
import { installedVersions, startHarness, type Harness } from "./harness.ts";

// Bug 768 on the real engine: a work with an active goal reports cancelled, failed or completed and ends its turn. After that the engine's
// goal continuation must not run another turn in the work's session. A turn the engine starts before the gateway's hold reaches it may
// begin, but the hold ends it before the model answers; the fixture keeps each such turn at the model to tell the two apart.
/** Nothing announces that a session stays un-held, so this wait has to run out. A hold sent at the end of the turn needs milliseconds. */
const HOLD_LIMIT_MS = 5_000;
const SELF_TURNS = 2;
setDefaultTimeout(120_000);
type ReportKind = "cancelled" | "failed" | "completed";
type Entry = { readonly id: string; readonly type: string; readonly customType?: string };
const kinds: readonly ReportKind[] = ["cancelled", "failed", "completed"];
const reports = new Map<string, { readonly eventCount: number; readonly status: number; readonly entryId: string }>();
const errors: unknown[] = [];
let h: Harness | undefined;
let db: Store | undefined;
let hub: Hub | undefined;
let router: WorkRouter | undefined;
let endpoint: ReturnType<typeof Bun.serve> | undefined;

beforeAll(async () => {
	const versions = installedVersions();
	console.log(`ZGW768_CONTRACT_ENGINE omo=${versions.omo} senpi=${versions.senpi}`);
	endpoint = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch(req) {
			if (!router || !h) return new Response("fixture starting", { status: 503 });
			if (new URL(req.url).pathname === "/api/profile") return Response.json({ agentName: "Fixture" });
			const request = await req.clone().json() as WorkRequest;
			const response = await router.handleHttp(req, true, h.token);
			const { work_id, entry_id } = request.payload;
			if (request.operation === "report" && typeof work_id === "string" && typeof entry_id === "string") {
				reports.set(work_id, { eventCount: h.events.length, status: response.status, entryId: entry_id });
			}
			return response;
		},
	});
	h = await startHarness({
		modelFixture: join(import.meta.dir, "../fixtures/agent-collaboration-gaps-model.ts"),
		workUrl: endpoint.url.origin,
		onEvent(event) {
			if (!router?.onEvent(event)) void hub?.onEvent(event).catch((error) => errors.push(error));
		},
	});
	db = new Store(join(h.home, "bug768-db"));
	hub = new Hub(db, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
		cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "full-access", sttLanguage: "ko",
	}, () => {});
	hub.attachOmo(h.omo);
	db.setThread("main", join(h.sessionDir, "bug768-main.jsonl"));
	router = new WorkRouter(db, h.omo, {
		sessionDir: h.sessionDir, permissionPreset: "full-access",
		onPublished: (event) => hub?.publishStored(event),
		onError: (error) => errors.push(error),
	});
	await router.onStatus("ready");
}, 120_000);

afterAll(async () => {
	router?.stop();
	try {
		await endpoint?.stop(true);
		await h?.stop();
	} finally {
		db?.close();
	}
	console.log("ZGW768_CONTRACT_CLEANUP complete");
}, 120_000);

for (const kind of kinds) test(`no self-started goal turn after ${kind} work report and turn end`, async () => {
	if (!h || !db || !router) throw new Error("contract harness not ready");
	const { events, fakeModelUrl, omo, sessionDir, workDir, waitForEvent } = h;
	const control = (path: string, init?: RequestInit) =>
		fetch(`${fakeModelUrl}/${path}`, { ...init, signal: AbortSignal.timeout(30_000) });
	const marker = `BUG768_${kind}`;
	const mainPath = join(sessionDir, "bug768-main.jsonl");
	const { work, command } = db.createWork({
		ownerConv: "main", title: marker, goal: marker, cwd: workDir, requestKey: `${marker}-start`,
		sessionPath: join(sessionDir, `${marker}.jsonl`), sourceSessionPath: mainPath,
		payload: { instructions: marker },
	});
	const reportSeq = command.seq + Number(kind === "cancelled");
	expect((await control("__script", { method: "POST", body: JSON.stringify({ [`*:${marker}`]: [
		{ name: "create_goal", arguments: { objective: "Keep the fixture goal active" } },
		...(kind === "cancelled" ? [{ park: `${marker}-cancel` }] : []),
		// Bug 767: only a completed report with this scope ends the work, and only an ended work is held.
		{ name: "zgw_work_report", arguments: { kind, ...(kind === "completed" ? { scope: "work" } : {}), command_seq: reportSeq, summary: "Fixture terminal report", details: {} } },
		{ text: "Fixture turn ended" },
		...Array.from({ length: SELF_TURNS }, (_, index) => ({ park: `${marker}-automatic-${index}` })),
	] }) })).ok).toBe(true);

	try {
		await router.dispatch(work.id);
		const { sessions } = await omo.command<{ sessions: { sessionId: string; sessionPath: string }[] }>("list_sessions", { include_workers: true });
		const sessionId = sessions.find((s) => s.sessionPath === work.sessionPath)?.sessionId;
		if (!sessionId) throw new Error("work session was not opened");
		if (kind === "cancelled") {
			expect((await control(`__parked/${marker}-cancel`)).ok).toBe(true);
			const cancel = db.addWorkCommand(work.id, {
				kind: "cancel", sourceSessionPath: mainPath, requestKey: `${marker}-cancel`,
				payload: { reason: `${marker} cooperative cancellation`, mode: "cooperative" },
			});
			expect(cancel.seq).toBe(reportSeq);
			await router.dispatch(work.id);
			expect(db.getWorkCommand(cancel.id)?.delivery).toBe("accepted");
			expect((await control(`__unpark/${marker}-cancel`, { method: "POST" })).ok).toBe(true);
		}
		const end = await waitForEvent("turn end after accepted terminal report", (event) => {
			const report = reports.get(work.id);
			return event.sessionId === sessionId && event.type === "agent_end"
				&& report !== undefined && events.indexOf(event) >= report.eventCount;
		}, 30_000);
		const report = reports.get(work.id);
		if (!report) throw new Error("terminal report was not observed");
		expect(report.status).toBe(200);
		expect(db.getWork(work.id)?.status).toBe(kind);
		const after = () => events.slice(events.indexOf(end) + 1).filter((event) => event.sessionId === sessionId);
		const lifecycle = async () => (await omo.command<{ lifecycle?: { state?: string } }>("get_state", { sessionId })).lifecycle?.state;
		await waitForEvent("goal turn or session hold", (event) => event.sessionId === sessionId && events.indexOf(event) > events.indexOf(end)
			&& (event.type === "agent_start" || event.type === "session_paused"), 30_000);
		const ran = () => after().filter((event) => event.type === "agent_end" && event.aborted !== true).length;
		for (let index = 0; index < SELF_TURNS && await lifecycle() !== "paused"; index++) {
			await Promise.race([control(`__parked/${marker}-automatic-${index}`), waitForEvent("session hold", (event) => event.sessionId === sessionId
				&& events.indexOf(event) > events.indexOf(end) && event.type === "session_paused", 30_000).catch(() => undefined)]);
			const held = await waitForEvent("session hold", (event) => event.sessionId === sessionId && events.indexOf(event) > events.indexOf(end)
				&& event.type === "session_paused", HOLD_LIMIT_MS).then(() => true, () => false);
			if (held) break;
			const seen = events.length;
			expect((await control(`__unpark/${marker}-automatic-${index}`, { method: "POST" })).ok).toBe(true);
			await waitForEvent("end of the self-started turn", (event) => event.sessionId === sessionId && event.type === "agent_end" && events.indexOf(event) >= seen, 30_000);
		}
		// The work's line of sending ends with the engine's answer to the hold, which comes once a turn it met has stopped.
		await router.dispatch(work.id);
		const started = after().filter((event) => event.type === "agent_start").length;
		const { entries } = await omo.command<{ entries: Entry[] }>("get_entries", { sessionId, since: report.entryId });
		const goalMessages = entries.filter((entry) => entry.type === "custom_message" && entry.customType === "goal-continuation").length;
		const order = after().map((event) => event.type).filter((type) => ["agent_start", "agent_end", "agent_settled", "agent_idle", "session_paused"].includes(type));
		console.log(`ZGW768 report=${kind} http=${report.status} turn_ended=true self_started_turns=${started} self_turns_run_to_end=${ran()} ` +
			`goal_continuations=${goalMessages} lifecycle=${await lifecycle()} work=${db.getWork(work.id)?.status} order=${order.join(",")}`);
		expect(errors).toEqual([]);
		expect(ran()).toBe(0);
		expect(await lifecycle()).toBe("paused");
	} finally {
		await control(`__unpark/${marker}-cancel`, { method: "POST" });
	}
});

/** main writes to an ended work right after the gateway held it. The hold may still be stopping a turn the goal started, so the engine queues the text. */
for (const kind of ["cancel", "instruct"] as const) test(`${kind === "cancel" ? "a cancel" : "an instruction"} sent to an ended work right after its hold is read${kind === "cancel" ? ", and the session is held again after that turn" : ""}`, async () => {
	if (!h || !db || !router) throw new Error("contract harness not ready");
	const { events, fakeModelUrl, omo, sessionDir, workDir, waitForEvent } = h;
	const marker = `BUG768_late_${kind}`;
	const mainPath = join(sessionDir, "bug768-main.jsonl");
	const { work, command } = db.createWork({
		ownerConv: "main", title: marker, goal: marker, cwd: workDir, requestKey: `${marker}-start`,
		sessionPath: join(sessionDir, `${marker}.jsonl`), sourceSessionPath: mainPath,
		payload: { instructions: marker },
	});
	expect((await fetch(`${fakeModelUrl}/__script`, { method: "POST", signal: AbortSignal.timeout(30_000), body: JSON.stringify({ [`*:${marker}`]: [
		{ name: "create_goal", arguments: { objective: "Keep the fixture goal active" } },
		{ name: "zgw_work_report", arguments: { kind: "failed", command_seq: command.seq, summary: "Fixture terminal report", details: {} } },
		// The end of the reporting turn, the turn of the new command, and what the goal may start before a hold arrives.
		...Array.from({ length: 6 }, () => ({ text: "Fixture turn ended" })),
	] }) })).ok).toBe(true);
	await router.dispatch(work.id);
	const { sessions } = await omo.command<{ sessions: { sessionId: string; sessionPath: string }[] }>("list_sessions", { include_workers: true });
	const sessionId = sessions.find((s) => s.sessionPath === work.sessionPath)?.sessionId;
	if (!sessionId) throw new Error("work session was not opened");
	const next = (label: string, from: number, pred: (event: OmoEvent) => boolean) =>
		waitForEvent(label, (event) => event.sessionId === sessionId && events.indexOf(event) >= from && pred(event), 30_000);
	await next("hold after the end report", 0, (event) => event.type === "session_paused");
	const late = db.addWorkCommand(work.id, {
		kind, sourceSessionPath: mainPath, requestKey: `${marker}-late`,
		payload: kind === "cancel" ? { reason: `${marker} clean up`, mode: "cooperative" } : { instructions: `${marker} next step` },
	});
	await router.dispatch(work.id);
	const read = await next(`the engine reads the ${kind}`, 0, (event) => event.type === "message_end" && (event.message as { clientInputId?: string } | undefined)?.clientInputId === late.id);
	if (kind === "cancel") {
		const end = await next("end of the turn of the cancel", events.indexOf(read), (event) => event.type === "agent_end");
		await next("hold after the turn of the cancel", events.indexOf(end), (event) => event.type === "session_paused");
		await router.dispatch(work.id);
	}
	const { lifecycle } = await omo.command<{ lifecycle?: { state?: string } }>("get_state", { sessionId });
	console.log(`ZGW768 late_${kind} delivery=${db.getWorkCommand(late.id)?.delivery} receipt=${db.getWorkCommand(late.id)?.disposition} lifecycle=${lifecycle?.state} work=${db.getWork(work.id)?.status}`);
	if (kind === "cancel") expect([lifecycle?.state, db.getWork(work.id)?.status]).toEqual(["paused", "failed"]);
	else {
		expect(db.getWork(work.id)?.status).not.toBe("failed");
		// The work is open again and its goal goes on; main's Stop ends that for this test.
		db.addWorkCommand(work.id, { kind: "cancel", sourceSessionPath: mainPath, requestKey: `${marker}-stop`, payload: { reason: "end of the test", mode: "interrupt" } });
		await router.dispatch(work.id);
	}
	expect(errors).toEqual([]);
});
