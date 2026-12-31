// Evidence tool of work b0892a50 (bug 966): a real gateway over the real bridge and the pinned engine, with two made-up ChatGPT accounts
// and a made-up provider, in two tabs of Aside. One tab moves an account in the settings; the other shows the subscription usage.
// Run: ZGW_OMO_BIN=<contract engine> bun .omo/evidence/usage-account-order-b0892a50/web-order-check.ts <folder for the pictures> [before]
// It opens and closes its own tabs only, clears what it kept in their storage, and copies nothing.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { freePort, startHarness, waitForLine, within } from "../../../test/contract/harness.ts";
import { startProviderProxy } from "../../../test/fixtures/provider-proxy.ts";

const ROOT = join(import.meta.dir, "../../.."), out = process.argv[2]!;
mkdirSync(out, { recursive: true });
const USED: Readonly<Record<string, number>> = { "account-a": 18, "account-b": 64 };
const token = (name: string) => ["x", Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: name } })).toString("base64url"), "y"].join(".");
const saved = (name: string) => ({ name, source: "login", access: token(name), refresh: `fake-refresh-${name}`, expires: 4_102_444_800_000 });

const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-usage-order-web-")));
const asked: { name: string; by: string; at: number }[] = [];
/** The code before the change: the usage keeps its numbers, and only who asks the provider is of interest. */
const BEFORE = process.argv[3] === "before";
let failed = 0;
const check = (name: string, got: unknown, want: unknown) => {
	const ok = Bun.deepEquals(got, want);
	if (!ok) failed++;
	console.log(`CAPTURE ${ok ? "OK  " : "FAIL"} ${name} ${JSON.stringify(got)}${ok ? "" : ` want ${JSON.stringify(want)}`}`);
};

/** Runs code in Aside; its lines `KEY value` come back by key. */
async function aside(code: string): Promise<Map<string, string>> {
	const proc = Bun.spawn(["aside", "repl", code], { cwd: root, stdout: "pipe", stderr: "pipe" });
	const [text, error] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	await proc.exited;
	const lines = new Map([...text.matchAll(/^([A-Z_]+) (.*)$/gm)].map((match) => [match[1]!, match[2]!] as const));
	if (!lines.has("END")) throw new Error(`aside: ${text.replaceAll(/[A-Za-z0-9+/=]{200,}/g, "<picture>").slice(-1200)} ${error.slice(-400)}`);
	return lines;
}

const proxy = await startProviderProxy(join(root, "proxy"), ["chatgpt.com"], (request) => {
	const name = Object.keys(USED).find((account) => request.headers.get("authorization") === `Bearer ${token(account)}`) ?? "";
	asked.push({ name, by: request.headers.get("user-agent") === "zigmini-gateway" ? "gateway" : "engine", at: Date.now() });
	return Response.json({ rate_limit: { primary_window: { used_percent: USED[name], limit_window_seconds: 604_800, reset_at: Date.now() / 1000 + 300_000 } } });
});
const h = await startHarness({ fakeAuth: true, inheritedEnv: { ...process.env, ...proxy.env }, agentFiles: { "auth.json": JSON.stringify({
	"chatgpt-subscription": { ...saved("account-a"), type: "oauth", accounts: [saved("account-a"), saved("account-b")] },
}) } });
const port = freePort(), base = `http://127.0.0.1:${port}`;
const pictures = new Map<string, Uint8Array>();
const pages = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => {
	const path = new URL(request.url).pathname;
	const picture = pictures.get(path.slice(1));
	return picture ? new Response(picture as BodyInit, { headers: { "content-type": path.endsWith(".html") ? "text/html; charset=utf-8" : "image/png" } }) : new Response(null, { status: 404 });
} });
const gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
	cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
	env: {
		...process.env, ...proxy.env, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), HOME: root,
		ZIGMINI_HOME: h.home, ZGW_HOME: h.home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_OMO_AGENT_DIR: h.agentDir,
		ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
		ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "", ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "",
	},
});

try {
	await waitForLine(gateway, /zigmini-gateway listening/, "gateway", 30_000, () => {}).ready;
	const ready = Promise.withResolvers<void>();
	const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
	socket.onopen = () => socket.send(JSON.stringify({ type: "hello" }));
	socket.onmessage = (message) => {
		const event = JSON.parse(String(message.data)) as { type: string; data?: { omo?: string; status?: string } };
		if ((event.type === "state.snapshot" && event.data?.omo === "ready") || (event.type === "omo.status" && event.data?.status === "ready")) ready.resolve();
	};
	await within(ready.promise, "the engine", 30_000);
	socket.close();
	const language = Bun.spawn(["curl", "-sS", "-X", "PUT", "-H", "content-type: application/json", "--data-binary", '{"language":"ko"}', `${base}/api/settings/language`], { stdout: "pipe" });
	check("the pages are in Korean", JSON.parse(await new Response(language.stdout).text()), { language: "ko" });
	const seen = await aside(`
const settings = await openTab('${base}/');
await settings.evaluate(() => localStorage.setItem('zgw.tour.done', '1'));
await settings.goto('${base}/');
const usage = await openTab('${base}/');
const until = async (page, read, want, what) => {
	const from = Date.now();
	for (;;) {
		const got = JSON.stringify(await page.evaluate(read));
		if (got === JSON.stringify(want)) return Date.now() - from;
		if (Date.now() - from > 15000) throw new Error(what + ': ' + got);
		await sleep(25);
	}
};
const rows = () => [...document.querySelectorAll('[data-provider="chatgpt-subscription"] [data-account]')].map((row) => row.querySelector('.account-number').textContent + ' ' + row.dataset.account);
const shown = () => [...document.querySelectorAll('#usage .usage-detail')].map((row) => [row.querySelector('.usage-number'), row.querySelector('.usage-detail-name'), row.querySelector('.usage-window-value')].map((part) => part.textContent).join(' '));
const box = (selector) => { const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect(); return [x, y, width, height].map(Math.round); };
try {
	await settings.locator('#toggle-settings').click();
	await settings.locator('[data-show-pane="accounts"]').click();
	await until(settings, rows, ['1 account-a', '2 account-b'], 'the settings');
	await until(usage, () => document.querySelectorAll('#usage .usage-limit').length, 1, 'the usage');
	console.log('CELLS ' + JSON.stringify(await usage.evaluate(() => [...document.querySelectorAll('#usage .usage-account-top')].map((cell) => cell.textContent))));
	await usage.locator('[data-focus="details:chatgpt:"]').click();
	await until(usage, shown, ['1 account-a 82% 남음', '2 account-b 36% 남음'], 'the details');
	console.log('SETTINGS_BEFORE ' + (await settings.screenshot()).toString('base64'));
	console.log('USAGE_BEFORE ' + (await usage.screenshot()).toString('base64'));
	console.log('MOVE_AT ' + Date.now());
	await settings.locator('[data-account="account-b"] [data-action="up"]').click();
	if (!${BEFORE}) await until(usage, shown, ['1 account-b 36% 남음', '2 account-a 82% 남음'], 'the usage after the move');
	await until(settings, rows, ['1 account-b', '2 account-a'], 'the settings after the move');
	console.log('SETTINGS_AFTER ' + (await settings.screenshot()).toString('base64'));
	console.log('USAGE_AFTER ' + (await usage.screenshot()).toString('base64'));
	console.log('BOXES ' + JSON.stringify([await settings.evaluate(box, '#accounts [data-provider="chatgpt-subscription"]'), await usage.evaluate(box, '#usage')]));
	await usage.locator('[data-focus="back"]').click();
	console.log('CELLS_AFTER ' + JSON.stringify(await usage.evaluate(() => [...document.querySelectorAll('#usage .usage-account-top')].map((cell) => cell.textContent))));
	await sleep(3000);
	console.log('REPORT_AT ' + Date.now());
	await usage.locator('#input').fill('/usage');
	await usage.locator('#input').press('Enter');
	await sleep(300);
	if (await usage.evaluate(() => document.getElementById('input').value.trim() === '/usage')) await usage.locator('#input').press('Enter');
	const report = () => { const text = document.getElementById('messages').innerText; return [...text.matchAll(/· (account-[ab]) /g)].map((match) => match[1]); };
	await until(usage, report, ${BEFORE ? "['account-a', 'account-b']" : "['account-b', 'account-a']"}, 'the answer to /usage');
	console.log('REPORT ' + JSON.stringify(await usage.evaluate(report)));
	console.log('END 1');
} finally {
	await usage.evaluate(() => localStorage.clear());
	await closeTab(usage);
	await closeTab(settings);
}`);
	check("the usage before the move", JSON.parse(seen.get("CELLS")!), ["182%", "236%"]);
	check("the usage after the move", JSON.parse(seen.get("CELLS_AFTER")!), BEFORE ? ["182%", "236%"] : ["136%", "282%"]);
	check("the answer to /usage", JSON.parse(seen.get("REPORT")!), BEFORE ? ["account-a", "account-b"] : ["account-b", "account-a"]);
	const moveAt = Number(seen.get("MOVE_AT")), reportAt = Number(seen.get("REPORT_AT"));
	const times = (by: string) => [asked.filter((ask) => ask.at < moveAt), asked.filter((ask) => ask.at >= moveAt && ask.at < reportAt), asked.filter((ask) => ask.at >= reportAt)].map((part) => part.filter((ask) => ask.by === by).length);
	console.log(`CAPTURE asks of the provider before the move, for the move, for /usage: gateway ${JSON.stringify(times("gateway"))}, engine ${JSON.stringify(times("engine"))}`);
	console.log(`CAPTURE when: ${asked.map((ask) => `${ask.by} ${ask.name} ${ask.at - moveAt}ms`).join(", ")}`);
	if (!BEFORE) check("the gateway asks nobody for the move", times("gateway")[1], 0);

	for (const name of ["SETTINGS_BEFORE", "USAGE_BEFORE", "SETTINGS_AFTER", "USAGE_AFTER"]) pictures.set(name, Buffer.from(seen.get(name)!, "base64"));
	const boxes = JSON.parse(seen.get("BOXES")!) as [number, number, number, number][];
	const cut = (name: string, [x, y, width, height]: readonly number[]) => `<div style="width:${width}px;height:${Math.min(height!, 330)}px;background:url(/${name}) -${x}px -${y}px no-repeat"></div>`;
	const row = (title: string, state: string) => `<h2>${title}</h2><section><figure><figcaption>설정의 모델 계정</figcaption>${cut(`SETTINGS_${state}`, boxes[0]!)}</figure><figure><figcaption>AI 구독 사용량</figcaption>${cut(`USAGE_${state}`, boxes[1]!)}</figure></section>`;
	pictures.set("sheet.html", new TextEncoder().encode(`<!doctype html><title>zgw b0892a50</title><style>body{margin:0;padding:18px 28px;background:#e2e4e9;font:600 14px "Apple SD Gothic Neo",sans-serif;color:#181a20}h2{margin:6px 0 4px;font-size:19px}section{display:flex;gap:28px;align-items:flex-start}figure{margin:0}figcaption{margin-bottom:6px;color:#4b5060}</style>${row("순서를 옮기기 전", "BEFORE")}${row("account-b를 위로 옮긴 뒤", "AFTER")}`));
	const sheet = await aside(`const sheet = await openTab('http://127.0.0.1:${pages.port}/sheet.html');
try { console.log('SHEET ' + (await sheet.screenshot()).toString('base64')); console.log('END 1'); } finally { await closeTab(sheet); }`);
	writeFileSync(join(out, "usage-order-web.png"), Buffer.from(sheet.get("SHEET")!, "base64"));
	for (const [name, picture] of pictures) if (!name.endsWith(".html")) writeFileSync(join(out, `${name.toLowerCase()}.png`), picture);
} finally {
	gateway.kill("SIGTERM");
	await gateway.exited;
	await h.stop();
	await proxy.close();
	await pages.stop(true);
	rmSync(root, { recursive: true, force: true });
}
console.log(`CAPTURE_DONE failed=${failed}`);
process.exit(failed === 0 ? 0 : 1);
