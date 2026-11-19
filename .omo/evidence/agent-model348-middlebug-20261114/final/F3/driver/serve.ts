import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * F3 manual QA: keeps one isolated gateway (startInboxServer of the tree in cwd: temp home, free ports, fake model, never 8700)
 * alive while the verifier drives the web UI through `aside repl`. Writes <out>/ready.json, stops when <out>/stop appears.
 * Run inside one heavy test slot from the tree root:
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun <this file> <out-dir> <a|b>
 */
const out = resolve(process.argv[2] ?? "f3-run");
const kind = process.argv[3] ?? "a";
mkdirSync(out, { recursive: true });
const tilde = (text: string) => (process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text);
const { startInboxServer } = await import(join(process.cwd(), "test/fixtures/inbox-server.ts"));
const server = await startInboxServer({});
let code = 0;
try {
	const api = async (path: string, init: RequestInit = {}) => {
		const res = await fetch(`${server.webUrl}${path}`, { ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(15_000) });
		return { status: res.status, body: (await res.json().catch(() => null)) as any };
	};
	const model = await api("/api/model");
	const fixtures: Record<string, unknown> = {};
	if (kind === "a") {
		const agents = [
			["F3 Designated", "model: { provider: fake, modelId: fake-1 }\n"],
			["F3 Plain", ""],
			["F3 Plain Two", ""],
			["F3 Outside", "model: { provider: ghost, modelId: ghost-9 }\n"],
		] as const;
		const created = [];
		for (const [name, extra] of agents) {
			created.push((await api("/api/agents", { method: "POST", body: JSON.stringify({ source: `---\nname: ${name}\ndescription: F3 manual QA fixture\n${extra}---\nF3 fixture.\n` }) })).status);
		}
		const list = await api("/api/agents");
		for (const [name] of agents) {
			const row = (list.body as any[]).find((r) => r.name === name);
			fixtures[name] = { convId: row?.convId, agentId: row?.agentId ?? row?.id };
		}
		fixtures.created = created;
	}
	writeFileSync(join(out, "ready.json"), `${tilde(JSON.stringify({ webUrl: server.webUrl, mainModel: model.body, fixtures, pid: process.pid }, null, 2))}\n`);
	console.log(`F3_READY ${server.webUrl}`);
	await new Promise<void>((done) => {
		const timer = setInterval(() => { if (existsSync(join(out, "stop"))) { clearInterval(timer); done(); } }, 500);
	});
} catch (error) {
	code = 1;
	console.log(`F3_ERROR ${tilde(String((error as Error)?.stack ?? error))}`);
} finally {
	await server.stop();
	console.log("F3_STOPPED");
}
process.exit(code);
