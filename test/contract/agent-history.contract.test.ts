import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startSessionRpc } from "../fixtures/agent-session.ts";
import { definition } from "../unit/agent-session.guards.ts";
import { connectSocket, freePort, startQuestionGateway, stopQuestionGateway, type GatewayProcess, type SocketClient } from "./question-notifications.harness.ts";

test("agent history endpoint searches only the asking agent's own conversation", async () => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-history-contract-")));
	const port = freePort(), appPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	const rpc = startSessionRpc();
	let gateway: GatewayProcess | null = null;
	let web: SocketClient | null = null;
	try {
		gateway = await startQuestionGateway(home, port, appPort, rpc.url, { agentsOpen: true });
		web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "test" } }));
		await web.wait("native ready", event =>
			(event.type === "state.snapshot" && typeof event.data === "object" && event.data !== null && "omo" in event.data && event.data.omo === "ready") ||
			(event.type === "omo.status" && typeof event.data === "object" && event.data !== null && "status" in event.data && event.data.status === "ready"));
		const create = async (): Promise<{ id: string; convId: string }> => {
			const response = await fetch(`${base}/api/agents`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ source: definition() }) });
			expect(response.status).toBe(201);
			return response.json();
		};
		// Given: two agents and the main conversation, each holding a distinct message sharing the word "needle", "100%" and "a_b".
		const a = await create(), b = await create();
		let prompts = 0;
		for (const [conv, text] of [[a.convId, "needle ALPHA_ONLY 100% a_b"], [b.convId, "needle BETA_ONLY 1000 axb"], ["main", "needle MAIN_ONLY"]] as const) {
			web.socket.send(JSON.stringify({ type: "input.text", conv, data: { text } }));
			await rpc.wait("prompt", ++prompts);
		}
		const search = async (agent: string, query: string, limit?: number, auth = "Bearer question-contract-token") => {
			const url = new URL(`${base}/internal/agent-history`);
			url.search = new URLSearchParams({ agent, query, ...(limit === undefined ? {} : { limit: String(limit) }) }).toString();
			return fetch(url, { headers: { authorization: auth }, signal: AbortSignal.timeout(5_000) });
		};
		const texts = async (agent: string, query: string, limit?: number): Promise<string[]> =>
			((await (await search(agent, query, limit)).json()) as { hits: { text: string }[] }).hits.map(hit => hit.text);
		// When/Then: A finds only A's text; B only B's; neither sees main.
		expect(await texts(a.id, "needle")).toEqual(["needle ALPHA_ONLY 100% a_b"]);
		expect(await texts(b.id, "needle")).toEqual(["needle BETA_ONLY 1000 axb"]);
		expect(await texts(a.id, "BETA_ONLY")).toEqual([]);
		expect(await texts(a.id, "MAIN_ONLY")).toEqual([]);
		// Wildcards are literal: "%" and "_" match only the agent's real characters.
		expect(await texts(a.id, "100%")).toHaveLength(1);
		expect(await texts(b.id, "100%")).toEqual([]);
		expect(await texts(b.id, "a_b")).toEqual([]);
		expect(await texts(a.id, "%")).toHaveLength(1);
		expect(await texts(a.id, "_")).toHaveLength(1);
		expect(await texts(a.id, "limit-x", 500)).toEqual([]);
		// Boundary: unauthenticated, bad ids, empty query.
		expect((await search(a.id, "needle", undefined, "")).status).toBe(401);
		expect((await search("../x", "needle")).status).toBe(400);
		expect((await search(a.id, "")).status).toBe(400);
		console.log("AGENT_HISTORY_QA happy=own-hit failure=other-agent-and-main-absent wildcards=literal auth=401");
	} finally {
		try { await web?.close(); }
		finally {
			try { await stopQuestionGateway(gateway); }
			finally { rpc.stop(); rmSync(home, { recursive: true, force: true }); }
		}
	}
	expect(existsSync(home)).toBe(false);
	console.log("AGENT_HISTORY_QA cleanup=gateway-exited,rpc-stopped,socket-closed,temp-home-removed");
}, 60_000);
