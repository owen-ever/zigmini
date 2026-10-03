// QA driver for work 2853c13d (from work 0679f605's driver): a real isolated gateway (this worktree's src + web) with an isolated native OMO,
// held delegated works driven running -> completed, and a small control API for the browser QA steps.
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DecisionInfo, Envelope } from "../../../src/protocol.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxSocket } from "../../../test/fixtures/inbox-server.ts";

const EV = new URL(".", import.meta.url).pathname;
const W = new URL("../../..", import.meta.url).pathname;
const frames = join(EV, "frames.jsonl");
writeFileSync(frames, "");

const server = await startInboxServer({ extensions: [join(W, "test/fixtures/rpc-probe.ts")] });
const sockets: InboxSocket[] = [];
const gates = new Set<string>();
const approved = new Set<string>();
const control = async (operation: string, gate: string) => {
	const response = await fetch(`${server.harness.fakeModelUrl}/__control/${operation}/${gate}`, {
		method: operation === "entered" ? "GET" : "POST", signal: AbortSignal.timeout(120_000),
	});
	if (!response.ok) throw new Error(`model_gate_${operation}:${response.status}`);
	return response.json();
};
const releaseAll = async () => { for (const gate of gates) await control("release", gate).catch(() => undefined); };

let stopping = false;
const stop = async (code: number) => {
	if (stopping) return;
	stopping = true;
	try {
		await cleanupInbox(server, sockets, releaseAll);
		console.log("CLEANED {\"ok\":true}");
	} catch (error) {
		console.log(`CLEANED ${JSON.stringify({ ok: false, error: String(error) })}`);
		code = 1;
	}
	process.exit(code);
};
process.once("SIGINT", () => void stop(130));
process.once("SIGTERM", () => void stop(143));

try {
	const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	sockets.push(socket);
	socket.socket.addEventListener("message", (message) => {
		const event = JSON.parse(String(message.data)) as Envelope;
		if (event.type === "work.status" || event.type === "state.snapshot" || event.type === "activity.updated") {
			const data = event.type === "state.snapshot"
				? { workStatus: (event.data as { workStatus?: unknown }).workStatus, activity: (event.data as { activity?: unknown }).activity }
				: event.data;
			appendFileSync(frames, `${JSON.stringify({ at: new Date().toISOString(), type: event.type, conv: event.conv, data })}\n`);
		}
		const decision = event.type === "decision.updated" ? (event.data as { decision: DecisionInfo }).decision : undefined;
		// Explicit fixture-owned "Allow once" for a held worker's live permission request (the work-inbox e2e method).
		if (!decision?.permission || decision.status !== "pending" || decision.bindingState !== "live" || decision.workId === null ||
			approved.has(decision.id)) return;
		approved.add(decision.id);
		void fetch(`${server.webUrl}/api/decisions/${decision.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }),
		}).then((response) => appendFileSync(frames, `${JSON.stringify({ at: new Date().toISOString(), type: "qa.allow-once", decision: decision.id, status: response.status })}\n`));
	});
	socket.socket.send(JSON.stringify({ type: "hello", data: { client: "work-status-qa", version: "1" } }));

	
	const start = async (title: string) => {
		const gate = `qa_${crypto.randomUUID()}`;
		await control("hold", gate);
		gates.add(gate);
		const response = await fetch(`${server.webUrl}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
			body: JSON.stringify({
				operation: "start", sourceSessionPath: server.mainPath, requestKey: JSON.stringify([server.mainPath, gate]),
				payload: { title, goal: "work slots QA", cwd: server.harness.workDir, instructions: `fixture:hold:${gate}` },
			}),
			signal: AbortSignal.timeout(60_000),
		});
		if (response.status !== 200) throw new Error(`work_start:${response.status}:${await response.text()}`);
		const body = await response.json() as { work: { id: string } };
		return { id: body.work.id, gate };
	};

	const api = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch(req) {
			const url = new URL(req.url);
			try {
				if (url.pathname === "/start") {
					const titles = url.searchParams.getAll("title");
					const works = [];
					for (const title of titles) works.push(await start(title));
					return Response.json({ works });
				}
				if (url.pathname === "/publish") {
					// Main passing a work's reports on to the user, as its publish operation does.
					const workId = url.searchParams.get("work") ?? "";
					const call = async (operation: string, payload: Record<string, unknown>) => {
						const response = await fetch(`${server.webUrl}/internal/work`, {
							method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
							body: JSON.stringify({ operation, sourceSessionPath: server.mainPath, requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]), payload }),
							signal: AbortSignal.timeout(60_000),
						});
						return { status: response.status, body: await response.json() as Record<string, unknown> };
					};
					const list = await call("list", { filter: "all" });
					const unreported = (list.body.unreported ?? []) as { id: string; workId: string; kind: string }[];
					const ids = unreported.filter((update) => update.workId === workId && update.kind !== "observation").map((update) => update.id);
					if (ids.length === 0) return Response.json({ error: "no_unreported", listStatus: list.status, unreported }, { status: 409 });
					const published = await call("publish", { update_ids: ids, text: "QA: 작업 보고 전달" });
					appendFileSync(frames, `${JSON.stringify({ at: new Date().toISOString(), type: "qa.publish", workId, ids, status: published.status })}\n`);
					return Response.json({ ids, status: published.status, body: published.body });
				}
				if (url.pathname === "/entered") return Response.json(await control("entered", url.searchParams.get("gate") ?? ""));
				if (url.pathname === "/release") return Response.json(await control("release", url.searchParams.get("gate") ?? ""));
				if (url.pathname === "/stop") {
					setTimeout(() => void stop(0), 10);
					return Response.json({ stopping: true });
				}
				return new Response("not found", { status: 404 });
			} catch (error) {
				return Response.json({ error: String(error) }, { status: 500 });
			}
		},
	});
	console.log(`READY ${JSON.stringify({ webUrl: server.webUrl, appUrl: server.appUrl, control: `http://127.0.0.1:${api.port}` })}`);
} catch (error) {
	console.error(error);
	await stop(1);
}
