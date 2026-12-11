// Work eea553cc (bug 609): the web "Model accounts" settings before and after the fix. An isolated gateway (bun src/main.ts of the
// checkout this file sits in, temp HOME, ZIGMINI_HOME and ZGW_HOME, a free loopback port) over the contract harness engine with two
// Claude CLI slots: one under a timed auth_error block, one serving (the seed of test/contract/accounts-partial-block.contract.test.ts).
// Browser: the Aside CLI REPL, one tab opened here and closed by its recorded id, no emulation. Adapted from work c9818246's web-qa.ts.
// Run from the checkout root in one heavy test slot:
//   bun run heavy test --clean-env -- bun .omo/evidence/bug609-accounts-eea553cc/web-qa.ts <before|after> [output folder]
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { startHarness, waitForLine, within } from "../../../test/contract/harness.ts";

const LABEL = process.argv[2];
if (LABEL !== "before" && LABEL !== "after") throw new Error("usage: web-qa.ts <before|after> [output folder]");
const ROOT = resolve(import.meta.dir, "../../..");
const OUT = process.argv[3] ?? import.meta.dir;
const CLAUDE = "anthropic-subscription";
const BLOCKED_DIR = "0123456789abcdef0123456789abcdef";
const BLOCKED_AT = 4102443900000;
const SEEDED_AUTH = JSON.stringify({
	[CLAUDE]: {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4102444800000,
		accounts: [
			{ name: "blocked", store: "claude-cli", dirId: BLOCKED_DIR, blockReason: "auth_error", blockedAt: BLOCKED_AT, blockedUntil: 4102444800000,
				authVerdict: { dirId: BLOCKED_DIR, at: BLOCKED_AT } },
			{ name: "serving", store: "claude-cli", dirId: "fedcba9876543210fedcba9876543210" },
		],
	},
});
const tilde = (text: string) => (process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text);
const result: Record<string, unknown> = { label: LABEL };

const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-bug609-qa-")));
const h = await startHarness({ fakeAuth: true, agentFiles: { "auth.json": SEEDED_AUTH } });
const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
const webPort = probe.port as number;
probe.stop(true);
const gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
	cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
	env: {
		...process.env, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), HOME: root,
		ZIGMINI_HOME: h.home, ZGW_HOME: h.home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort),
		ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
		ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "",
		ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "", ZGW_NOTION_TOKEN_FILE: join(root, "no-notion-token"), ZGW_SCHEDULE_FILE: join(root, "schedule.json"),
	},
});
const monitor = waitForLine(gateway, /zigmini-gateway listening/, "bug 609 qa gateway", 30_000, () => {});
const WEB = `http://127.0.0.1:${webPort}`;

const PAGE = `
const WEB = ${JSON.stringify(WEB)};
const LABEL = ${JSON.stringify(LABEL)};
const ev = (expr) => page.evaluate(expr);
const until = async (name, expr, timeout = 30000) => { const end = Date.now() + timeout; for (;;) { if (await ev("Boolean(" + expr + ")").catch(() => false)) return; if (Date.now() > end) throw new Error("timeout waiting for " + name); await page.waitForTimeout(250); } };
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
let tab = null;
const mine = [];
try {
	tab = await openTab(WEB + "/");
	mine.push(tab.targetId);
	await until("page", "document.getElementById('toggle-settings')");
	await page.locator('#toggle-settings').click();
	await until("the Claude provider row in settings", "document.querySelector('#accounts [data-state]') && document.querySelector('#accounts [data-account=\\"blocked\\"]')");
	const view = await ev("({ summary: document.querySelector('#accounts [data-part=\\"summary\\"]')?.textContent ?? null, providers: [...document.querySelectorAll('#accounts [data-state]')].map((n) => n.getAttribute('data-state') + ': ' + n.textContent.trim().slice(0, 60)), accounts: [...document.querySelectorAll('#accounts [data-account]')].map((n) => n.getAttribute('data-account') + ': ' + (n.querySelector('.device-sub')?.textContent ?? '')) })");
	console.log("SETTINGS " + JSON.stringify(view));
	await ev("document.querySelector('#accounts [data-part=\\"summary\\"]')?.scrollIntoView({ block: 'start' })");
	await shot(LABEL + "-settings");
	await ev("document.querySelector('#accounts [data-account=\\"blocked\\"]')?.scrollIntoView({ block: 'center' })");
	await shot(LABEL + "-accounts");
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify(String(error?.message ?? error).slice(0, 400)));
} finally {
	if (tab) await closeTab(tab).catch(() => {});
	const left = (await listBrowserTabs()).filter((entry) => mine.includes(entry.targetId)).length;
	console.log("TABS_LEFT " + left);
}
`;

try {
	await monitor.ready;
	let read = await within(fetch(`${WEB}/api/accounts/status`), "accounts status", 60_000);
	for (let tries = 0; read.status === 503 && tries < 120; tries++) {
		await Bun.sleep(500);
		read = await within(fetch(`${WEB}/api/accounts/status`), "accounts status", 60_000);
	}
	const status = await read.json() as { ready?: boolean; providers?: { id: string; state: string }[] };
	result.status = { http: read.status, ready: status.ready, claude: status.providers?.find((p) => p.id === CLAUDE)?.state };
	result.health = ((await (await fetch(`${WEB}/api/health`)).json()) as { accounts?: unknown }).accounts;
	const child = Bun.spawn(["aside", "repl", PAGE], { cwd: tmpdir(), stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const guard = setTimeout(() => child.kill(), 180_000);
	const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	result.replExit = await child.exited;
	clearTimeout(guard);
	for (const line of stdout.split("\n")) {
		if (line.startsWith("SHOT ")) {
			const [, name, data] = line.split(" ");
			writeFileSync(join(OUT, `${name}.png`), Buffer.from(data!, "base64"));
			((result.shots ??= []) as string[]).push(`${name}.png`);
		} else if (/^(SETTINGS|TABS_LEFT|STEP_ERROR) /.test(line)) {
			const at = line.indexOf(" ");
			result[line.slice(0, at).toLowerCase()] = JSON.parse(line.slice(at + 1));
		}
	}
	if (result.settings === undefined) result.replTail = tilde(`${stdout.slice(-800)}\n${stderr.slice(-800)}`);
} finally {
	gateway.kill("SIGTERM");
	await gateway.exited;
	await monitor.drained;
	await h.stop();
	rmSync(root, { recursive: true, force: true });
	result.cleaned = true;
	writeFileSync(join(OUT, `${LABEL}.json`), `${JSON.stringify(result, null, 2)}\n`);
	console.log(tilde(JSON.stringify(result)));
}
