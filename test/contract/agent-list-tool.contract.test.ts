import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectSocket, freePort, startQuestionGateway, stopQuestionGateway, type GatewayProcess } from "./question-notifications.harness.ts";
import { startAgentRpc } from "./agent-api.harness.ts";

const definition = (name: string, body: string) => `---\nname: ${name}\ndescription: ${name} purpose\n---\n${body}\n`;

test("main's agent list endpoint lists two agents, drops a trashed one and never returns knowledge text", async () => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-list-contract-")));
	const port = freePort(), lan = freePort();
	const base = `http://127.0.0.1:${port}`;
	const rpc = startAgentRpc();
	let gateway: GatewayProcess | null = null;
	const api = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) => fetch(`${base}${path}`, {
		method, signal: AbortSignal.timeout(5000),
		...(body === undefined ? { headers } : { body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } }),
	});
	const GOOD_AUTH = "Bearer question-contract-token";
	const list = (auth = GOOD_AUTH) => api("/internal/agent-list", "GET", undefined, { authorization: auth });
	try {
		gateway = await startQuestionGateway(home, port, lan, rpc.url, { agentsOpen: true });
		const created: { id: string; name: string; convId: string }[] = [];
		for (const [name, body] of [["Interviewer", "ROLE-BODY-SECRET"], ["Coach", "COACH-BODY-SECRET"]] as const) {
			const response = await api("/api/agents", "POST", { source: definition(name, body) });
			expect(response.status).toBe(201);
			created.push(await response.json());
		}
		for (const agent of created) writeFileSync(join(home, "agents", agent.id, "knowledge", "MEMORY.md"), "KNOWLEDGE-SECRET");
		// Incomplete and malformed folders must not break main's real internal endpoint.
		mkdirSync(join(home, "agents", "abcdef12"));
		mkdirSync(join(home, "agents", "abcdef13"));
		writeFileSync(join(home, "agents", "abcdef13", "agent.md"), "invalid");
		// Happy: returned stable identifiers and links match the created records.
		const both = await list();
		expect(both.status).toBe(200);
		const rows: Record<string, unknown>[] = await both.json();
		expect(rows.map((row) => row.name).sort()).toEqual(["Coach", "Interviewer"]);
		for (const row of rows) {
			expect(Object.keys(row).sort()).toEqual(["convId", "description", "id", "link", "name"]);
			expect(created).toContainEqual(expect.objectContaining({ id: row.id, name: row.name, convId: row.convId }));
			expect(row.link).toBe(`/#conv=${encodeURIComponent(String(row.convId))}`);
		}
		expect(JSON.stringify(rows)).not.toContain("SECRET");
		// Failure: auth is required.
		expect((await list("Bearer wrong")).status).toBe(401);
		expect((await api("/internal/agent-list", "POST", {}, { authorization: GOOD_AUTH })).status).toBe(405);
		// Failure: a trashed agent is absent.
		const interviewer = created[0]!;
		expect((await api(`/api/agents/${interviewer.id}/delete`, "POST", { name: "Interviewer" })).status).toBe(200);
		const after: { id: string; name: string }[] = await (await list()).json();
		expect(after.map((row) => row.name)).toEqual(["Coach"]);
		expect(after.map((row) => row.id)).toEqual([created[1]!.id]);
		expect(JSON.stringify(after)).not.toContain("SECRET");
	} finally {
		try { await stopQuestionGateway(gateway); } finally { rpc.stop(); rmSync(home, { recursive: true, force: true }); }
	}
}, 30_000);
