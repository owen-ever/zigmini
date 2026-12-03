import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { freePort, isolatedBridgeEnvironment, startHarness, waitForLine, within } from "./harness.ts";
import { connectSocket, type SocketClient } from "./question-notifications.harness.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

// Improvement 504: the real gateway (src/main.ts), bridge and OMO on the fake model. Main retitles a work whose model
// request is held (the work is running). The work status API and its `work.status` frame show the new title; the work's
// row, commands, reports and native session stay the same, nothing is sent to the work, and the work finishes its original
// command after the gate opens. A work session's own retitle request is refused. Every wait is on a gateway event or a
// process line.

const ROOT = new URL("../..", import.meta.url).pathname;
type Proc = Subprocess<"ignore", "pipe", "pipe">;
type StatusItem = { kind: string; id: string; title: string; state: string };
type WorkView = { work: Record<string, unknown>; commands: unknown[]; updates: { kind: string; commandSeq: number }[] };

function until(web: SocketClient, label: string, predicate: (event: Envelope) => boolean, from = 0, timeoutMs = 120_000): Promise<Envelope> {
	const seen = web.events.slice(from).find(predicate);
	if (seen) return Promise.resolve(seen);
	const hit = Promise.withResolvers<Envelope>();
	const listener = () => {
		const event = web.events.at(-1);
		if (event !== undefined && predicate(event)) hit.resolve(event);
	};
	web.socket.addEventListener("message", listener);
	return within(hit.promise, label, timeoutMs).finally(() => web.socket.removeEventListener("message", listener));
}

const workItems = (data: unknown): StatusItem[] =>
	((data as { items?: StatusItem[] } | null)?.items ?? []).filter((item) => item.kind === "work");

test("main retitles a running work: only the card title changes and the work goes on with its original command", async () => {
	const port = freePort();
	const lanPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	const h = await startHarness({ workUrl: base });
	const root = dirname(h.home);
	const gatewayHome = join(root, "gateway-home");
	for (const dir of ["data", "transcripts", "media"]) mkdirSync(join(gatewayHome, dir), { recursive: true });
	const logs: string[] = [];
	const gate = "retitle504";
	const control = (operation: string, method: string) =>
		fetch(`${h.fakeModelUrl}/__control/${operation}/${gate}`, { method, signal: AbortSignal.timeout(120_000) });
	let gateway: { proc: Proc; drained: Promise<void> } | null = null;
	let web: SocketClient | null = null;
	try {
		const env = {
			...Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key))),
			HOME: join(root, "home"), ZIGMINI_HOME: gatewayHome, ZGW_HOME: gatewayHome,
			ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lanPort),
			ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
			ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_OMO_PERMISSION_PRESET: "full-access",
			ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000",
			ZGW_NOTION_TOKEN_FILE: join(root, "missing-notion-token"), ZGW_SCHEDULE_FILE: join(root, "missing-schedule.json"),
			ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", ...testTrashEnv(join(root, "test-trash")),
		};
		const proc = Bun.spawn(["bun", "src/main.ts"], { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = waitForLine(proc, /zigmini-gateway listening on/, "gateway", 120_000, (text) => { logs.push(`[gateway] ${text}`); });
		gateway = { proc, drained: watched.drained };
		await watched.ready;
		const client = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		web = client;
		client.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
		await until(client, "gateway OMO ready", (event) => (event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready") ||
			(event.type === "omo.status" && (event.data as { status?: string }).status === "ready"));
		const mainTurn = async (text: string): Promise<Envelope[]> => {
			const mark = client.events.length;
			client.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
			await until(client, `main turn: ${text.slice(0, 60)}`, (event) => event.type === "turn.completed" && event.conv === "main", mark);
			return client.events.slice(mark);
		};
		const tool = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
			const events = await mainTurn(`ZGW_TEST_TOOL ${JSON.stringify({ name, args })}`);
			const final = events.find((event) => event.type === "message.final" && event.conv === "main" &&
				String((event.data as { text?: unknown }).text).startsWith("ZGW_TOOL_RESULT "));
			if (!final) throw new Error(`no tool result for ${name}`);
			const text = String((final.data as { text: string }).text).slice("ZGW_TOOL_RESULT ".length);
			try { return JSON.parse(text); } catch { return text; }
		};
		const status = async (): Promise<StatusItem[]> => workItems(await (await fetch(`${base}/api/work-status`, { signal: AbortSignal.timeout(20_000) })).json());
		const sessionIdOf = async (sessionPath: string) => (await h.omo.command<{ sessions: { sessionId: string; sessionPath?: string; status: string }[] }>(
			"list_sessions", { include_workers: true })).sessions.filter((session) => session.sessionPath === sessionPath).map((session) => [session.sessionId, session.status]);
		const requestsOf = (system: string) => h.fakeModelRequests().filter((request) => request.system.includes(system));

		expect((await control("hold", "POST")).ok).toBe(true);
		await mainTurn(`ZGW_TEST_WORK_START ${JSON.stringify({ count: 1, cwd: h.workDir, gate })}`);
		expect((await control("entered", "GET")).ok).toBe(true);
		const [card] = await status();
		if (!card) throw new Error("no work card");
		expect(card).toMatchObject({ title: "fixture-0", state: "running" });
		const workId = card.id;
		// The start command's acceptance moves the work's updatedAt (the card's time); this read sees it accepted first.
		const beforeGet = await tool("zgw_work_get", { work_id: workId }) as WorkView;
		expect(beforeGet.commands).toMatchObject([{ seq: 1, kind: "start", delivery: "accepted" }]);
		const sessionPath = String(beforeGet.work.sessionPath);
		const workRequests = () => requestsOf(`You own gateway work ${workId}.`);
		const beforeCard = (await status()).find((item) => item.id === workId);
		if (!beforeCard) throw new Error("no work card after the read");
		const before = { card: beforeCard, work: beforeGet.work, commands: beforeGet.commands, updates: beforeGet.updates,
			session: await sessionIdOf(sessionPath), workRequests: workRequests().length };

		const mark = client.events.length;
		const retitled = await tool("zgw_work_retitle", { work_id: workId, title: "504 제목 변경 실증" });
		expect(retitled).toEqual({ work_id: workId, title: "504 제목 변경 실증", previous_title: "fixture-0", changed: true });
		const frame = await until(client, "work.status frame with the new title", (event) => event.type === "work.status" &&
			workItems(event.data).some((item) => item.id === workId && item.title === "504 제목 변경 실증"), mark);

		const afterGet = await tool("zgw_work_get", { work_id: workId }) as WorkView;
		const [afterCard] = await status();
		const after = { card: afterCard, work: afterGet.work, commands: afterGet.commands, updates: afterGet.updates,
			session: await sessionIdOf(sessionPath), workRequests: workRequests().length };
		expect(after.card).toEqual({ ...before.card, title: "504 제목 변경 실증" });
		const { title: afterTitle, ...afterRow } = after.work;
		const { title: _beforeTitle, ...beforeRow } = before.work;
		expect([afterTitle, afterRow]).toEqual(["504 제목 변경 실증", beforeRow]);
		expect([after.commands, after.updates, after.session, after.workRequests]).toEqual([before.commands, before.updates, before.session, before.workRequests]);
		expect(before.workRequests).toBe(1);
		const offered = (requests: ReturnType<typeof workRequests>) => new Set(requests.map((request) => request.tools.includes("zgw_work_retitle")));
		expect([offered(requestsOf("You are the gateway main assistant.")), offered(workRequests())]).toEqual([new Set([true]), new Set([false])]);

		const forged = await fetch(`${base}/internal/work`, { method: "POST", signal: AbortSignal.timeout(30_000),
			headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "retitle", requestKey: JSON.stringify([sessionPath, "work-session-retitle"]), sourceSessionPath: sessionPath,
				payload: { work_id: workId, title: "작업 세션의 시도" } }) });
		const refusal = { status: forged.status, body: await forged.json() };
		expect(refusal).toEqual({ status: 403, body: { error: "role_forbidden" } });
		expect((await status()).find((item) => item.id === workId)?.title).toBe("504 제목 변경 실증");

		expect((await control("release", "POST")).ok).toBe(true);
		// The work has one command (start, seq 1), so the report that completes it answers that original command.
		const completed = await until(client, "the work completes its original command", (event) => event.type === "work.status" &&
			workItems(event.data).some((item) => item.id === workId && item.state === "completed"), mark);
		const finished = workItems(completed.data).find((item) => item.id === workId);
		expect(finished?.title).toBe("504 제목 변경 실증");
		console.log(`WORK_RETITLE_EVIDENCE ${JSON.stringify({ before, retitled, frame: { type: frame.type, rev: (frame.data as { rev: number }).rev,
			card: workItems(frame.data).find((item) => item.id === workId) }, after, refusal, finished })}`);
	} catch (error) {
		throw new Error(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n--- logs ---\n${logs.join("").slice(-6000)}\n${h.processLog().slice(-6000)}`);
	} finally {
		await web?.close().catch(() => {});
		if (gateway !== null) {
			if (gateway.proc.exitCode === null) gateway.proc.kill("SIGTERM");
			await within(gateway.proc.exited, "gateway exit", 30_000).catch(() => {});
			await within(gateway.drained, "gateway output drained", 30_000).catch(() => {});
		}
		await control("release", "POST").catch(() => {});
		await h.stop();
	}
}, 300_000);
