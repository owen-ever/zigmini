import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectSocket, freePort, startQuestionGateway, stopQuestionGateway, type GatewayProcess } from "./question-notifications.harness.ts";
import { startPersonaRpc } from "./persona-api.harness.ts";

const definition = (name: string, body: string) => `---\nname: ${name}\ndescription: ${name} purpose\n---\n${body}\n`;

test("main's persona list endpoint lists two personas, drops a trashed one and never returns knowledge text", async () => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-persona-list-contract-")));
	const port = freePort(), lan = freePort();
	const base = `http://127.0.0.1:${port}`;
	const rpc = startPersonaRpc();
	let gateway: GatewayProcess | null = null;
	const api = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) => fetch(`${base}${path}`, {
		method, signal: AbortSignal.timeout(5000),
		...(body === undefined ? { headers } : { body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } }),
	});
	const GOOD_AUTH = "Bearer question-contract-token";
	const list = (auth = GOOD_AUTH) => api("/internal/persona-list", "GET", undefined, { authorization: auth });
	try {
		gateway = await startQuestionGateway(home, port, lan, rpc.url);
		const created: { id: string; name: string }[] = [];
		for (const [name, body] of [["Interviewer", "ROLE-BODY-SECRET"], ["Coach", "COACH-BODY-SECRET"]] as const) {
			const response = await api("/api/personas", "POST", { source: definition(name, body) });
			expect(response.status).toBe(201);
			created.push(await response.json());
		}
		for (const persona of created) writeFileSync(join(home, "personas", persona.id, "knowledge", "MEMORY.md"), "KNOWLEDGE-SECRET");
		// Incomplete and malformed folders must not break main's real internal endpoint.
		mkdirSync(join(home, "personas", "abcdef12"));
		mkdirSync(join(home, "personas", "abcdef13"));
		writeFileSync(join(home, "personas", "abcdef13", "persona.md"), "invalid");
		// Happy: both personas are listed with exactly name, description, link.
		const both = await list();
		expect(both.status).toBe(200);
		const rows: Record<string, unknown>[] = await both.json();
		expect(rows.map((row) => row.name).sort()).toEqual(["Coach", "Interviewer"]);
		for (const row of rows) {
			expect(Object.keys(row).sort()).toEqual(["description", "link", "name"]);
			expect(String(row.link)).toMatch(/^\/#conv=/);
		}
		expect(JSON.stringify(rows)).not.toContain("SECRET");
		// Failure: auth is required.
		expect((await list("Bearer wrong")).status).toBe(401);
		expect((await api("/internal/persona-list", "POST", {}, { authorization: GOOD_AUTH })).status).toBe(405);
		// Failure: a trashed persona is absent.
		const interviewer = created[0]!;
		expect((await api(`/api/personas/${interviewer.id}/delete`, "POST", { name: "Interviewer" })).status).toBe(200);
		const after: { name: string }[] = await (await list()).json();
		expect(after.map((row) => row.name)).toEqual(["Coach"]);
		expect(JSON.stringify(after)).not.toContain("SECRET");
	} finally {
		try { await stopQuestionGateway(gateway); } finally { rpc.stop(); rmSync(home, { recursive: true, force: true }); }
	}
}, 30_000);
