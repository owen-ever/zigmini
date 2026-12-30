// Work 2a31df47, the switches that slide: the isolated gateway of the browser checks and of the films, and the one hand that
// runs every step of them. One heavy command holds the gateway and runs the steps, so a step never waits for a slot of its own:
//   bun run heavy test --limit 150 --clean-env -- bun .omo/evidence/switch-slide-2a31df47/qa-host.ts <control folder>
// It prints QA_READY with the page's address. A step is a file <name>.job.json in the control folder: {"cmd": [...]} runs from
// the worktree with QA_WEB_URL set, its output goes to <name>.out and its exit code to <name>.done. A file named stop, a
// signal or the time limit ends it: the gateway, its engine, the fake model, the proxy and the temporary folder go, and it
// prints QA_CLEANED. The accounts, the works and every other text on the page are invented; the model is the fixture's fake one.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Subprocess } from "bun";
import { startInboxServer } from "../../../test/fixtures/inbox-server.ts";
import { startProviderProxy } from "../../../test/fixtures/provider-proxy.ts";
import { Store } from "../../../src/store.ts";

if (!process.argv[2]) throw new Error("usage: bun qa-host.ts <control folder>");
const control = resolve(process.argv[2]);
mkdirSync(control, { recursive: true });
const ROOT = resolve(import.meta.dir, "../../..");
const LIMIT_MS = 140 * 60_000;
const HOUR = 3_600_000, CHATGPT = "chatgpt-subscription", USED: Record<string, number> = { first: 12, second: 64 };
const access = (account: string) => ["x", Buffer.from(JSON.stringify({ jti: "new", "https://api.openai.com/auth": { chatgpt_account_id: account } })).toString("base64url"), "y"].join(".");
const account = (name: string, hours: number) => ({ name, source: "login", access: access(name), refresh: `fake-refresh-${name}`, expires: Date.now() + hours * HOUR });
const names = [account("first", 9), account("second", 9), account("ended", -48)];

const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-switch-slide-2a31df47-")));
console.log(`QA_ROOT ${root} pid=${process.pid}`);
const proxy = await startProviderProxy(join(root, "proxy"), ["auth.openai.com", "chatgpt.com"], (request, url) => {
	if (url.pathname === "/oauth/token") return Response.json({ error: { code: "refresh_token_reused" } }, { status: 401 });
	const name = names.find((entry) => request.headers.get("authorization") === `Bearer ${entry.access}`)?.name;
	if (name === undefined || USED[name] === undefined) return Response.json({ error: "unknown" }, { status: 401 });
	return Response.json({ plan_type: "plus", rate_limit: { allowed: true, primary_window: { used_percent: USED[name], limit_window_seconds: 604_800, reset_at: Math.round(Date.now() / 1000) + 90 * 3600 } } });
});
// The gateway gets a Bun folder and service names of its own beside the home and the port the fixture gives it; gateway-entry.ts
// prints all of them and refuses the installed gateway's.
const gatewayEnv: Record<string, string> = { ...proxy.env, BUN_INSTALL: join(root, "bun-install"), ZIGMINI_LAUNCHD_PREFIX: "dev.zigmini.switch-slide-2a31df47" };
mkdirSync(gatewayEnv.BUN_INSTALL!, { recursive: true });

let running: Subprocess | null = null;
let ended: Promise<void> | null = null;
const server = await startInboxServer({
	gatewayEntry: () => join(import.meta.dir, "gateway-entry.ts"),
	inheritedEnv: { ...process.env, ...proxy.env }, env: gatewayEnv,
	agentFiles: { "auth.json": JSON.stringify({ fake: { type: "api_key", key: "canonical-key" }, [CHATGPT]: { type: "oauth", access: names[0]!.access, refresh: names[0]!.refresh, expires: names[0]!.expires, accounts: names } }) },
	gatewayLog: { write: (text) => { for (const line of text.split("\n")) if (line.startsWith("QA_ISOLATION")) console.log(line); }, end() {} },
	prepare: (harness, dataDir) => {
		gatewayEnv.ZGW_OMO_AGENT_DIR = harness.agentDir;
		const store = new Store(dataDir);
		const placed: string[] = [];
		try {
			for (const [key, title, kind] of [["done", "Sort the holiday photos", "completed"], ["failed", "Translate the user guide", "failed"]] as const) {
				const { work, command } = store.createWork({ ownerConv: "main", title, goal: "check of the switches", cwd: harness.workDir, sessionPath: join(harness.sessionDir, `slide-${key}.jsonl`),
					requestKey: `slide-${key}`, sourceSessionPath: join(dataDir, "seed-main.jsonl"), thinkingLevel: "high", payload: { instructions: "invented" } });
				store.setWorkCommandDelivery(command.id, "accepted");
				store.recordWorkUpdate(work.id, { sourceKey: `slide-${key}-end`, kind, commandSeq: command.seq, summary: `The invented summary of the ${key} work.`, details: {} });
				placed.push(work.id);
			}
			// A work that ended before the gateway saw it never gets a slot (src/work-status.ts assignSlots), so the slots are written as a gateway leaves them.
			store.setSetting("workStatus.slots", JSON.stringify({ slots: placed, queue: [] }));
		} finally { store.close(); }
	},
}).catch(async (error: unknown) => {
	// A gateway that did not start leaves nothing of this run behind.
	await proxy.close();
	rmSync(root, { recursive: true, force: true });
	console.log(`QA_CLEANED root_left=${existsSync(root)} after a failed start`);
	throw error;
});

function end(why: string): Promise<void> {
	ended ??= (async () => {
		console.log(`QA_ENDING ${why}`);
		clearInterval(watch);
		clearTimeout(deadline);
		running?.kill("SIGTERM");
		await running?.exited;
		const errors: unknown[] = [];
		for (const close of [() => server.stop(), () => proxy.close()]) await close().catch((error: unknown) => { errors.push(error); });
		rmSync(root, { recursive: true, force: true });
		console.log(`QA_CLEANED root_left=${existsSync(root)} errors=${errors.length}${errors.length ? ` ${String(errors[0])}` : ""}`);
		process.exit(errors.length === 0 ? 0 : 1);
	})();
	return ended;
}

/** The steps that wait, oldest name first; one runs at a time. */
async function step(): Promise<void> {
	if (running !== null || ended !== null) return;
	if (existsSync(join(control, "stop"))) return void end("stop file");
	const name = readdirSync(control).filter((file) => file.endsWith(".job.json")).map((file) => file.slice(0, -".job.json".length)).sort().find((job) => !existsSync(join(control, `${job}.done`)));
	if (name === undefined) return;
	const { cmd } = JSON.parse(readFileSync(join(control, `${name}.job.json`), "utf8")) as { cmd: string[] };
	const started = Date.now();
	running = Bun.spawn(["sh", "-c", 'exec "$@" > "$QA_OUT" 2>&1', "sh", ...cmd], { cwd: ROOT, stdin: "ignore", stdout: "ignore", stderr: "ignore",
		env: { ...process.env, QA_WEB_URL: server.webUrl, QA_CONTROL: control, QA_OUT: join(control, `${name}.out`) } });
	const code = await running.exited;
	running = null;
	writeFileSync(join(control, `${name}.done`), `${code}\n`);
	console.log(`QA_STEP ${name} exit=${code} ms=${Date.now() - started}`);
}

const watch = setInterval(() => void step(), 250);
const deadline = setTimeout(() => void end("time limit"), LIMIT_MS);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => void end(signal));
writeFileSync(join(control, "ready.json"), `${JSON.stringify({ webUrl: server.webUrl, gatewayPid: server.gatewayPid, hostPid: process.pid, root })}\n`);
console.log(`QA_READY ${JSON.stringify({ webUrl: server.webUrl, gatewayPid: server.gatewayPid })}`);
