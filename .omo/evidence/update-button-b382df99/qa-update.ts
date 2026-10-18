// End-to-end QA for the 설정 update button (work b382df99): an isolated npm install of this branch's HEAD (N), a fake
// registry with N+1, headless Chrome on the real web UI: 지금 확인 (failing, then ok) → restart notice → 업데이트 →
// gateway and bridge restart → the page reconnects and shows N+1. Isolation and cleanup come from
// scripts/fresh-install-check.ts (temp HOME/ZIGMINI_HOME/BUN_INSTALL under /tmp/zigmini-qa-32-<id>, ports 18640-18646,
// launchd labels com.zigmini.qa-32.<id>.*). Run from the worktree root with the gateway variables unset.
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeConfigEnv } from "../../../src/cli/setup.ts";
import { cleanupRun, fakeAgentFiles, LABEL_ROOT, layout, makeRunId, PORT_BASE, qaVersions, shellEnv, SYSTEM_PATH } from "../../../scripts/fresh-install-check.ts";

const REPO = join(import.meta.dir, "../../..");
const OUT = join(import.meta.dir, "shots");
mkdirSync(OUT, { recursive: true });
const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const MINUTE = 60_000;
const id = makeRunId(new Date());
const l = layout(id);
const versions = qaVersions(id);
const registryPort = PORT_BASE + 6;
const log = (line: string) => console.log(`[qa ${new Date().toISOString().slice(11, 19)}] ${line}`);
const result: Record<string, unknown> = { id, versions: { base: versions.base, next: versions.next } };

const env: Record<string, string> = { ...shellEnv(l, process.env), BUN_INSTALL: l.bunInstall, PATH: `${join(l.bunInstall, "bin")}:${SYSTEM_PATH}` };
for (const key of Object.keys(env)) if (key.startsWith("ZGW_") && !["ZGW_PORT", "ZGW_LAN_PORT", "ZGW_OMO_PORT", "ZGW_STT_PORT", "ZGW_TTS_PORT"].includes(key)) throw new Error(`leaked ${key}`);
if (!env.HOME.startsWith(l.root) || !env.ZIGMINI_HOME.startsWith(l.root) || !env.ZIGMINI_LAUNCHD_PREFIX.startsWith(`${LABEL_ROOT}.`)) throw new Error("not isolated");

async function run(cmd: string[], options: { stdin?: string; timeoutMs: number; cwd?: string; env?: Record<string, string> }) {
	const proc = Bun.spawn(cmd, { cwd: options.cwd ?? (existsSync(l.home) ? l.home : REPO), env: options.env ?? env, stdin: options.stdin === undefined ? "ignore" : new TextEncoder().encode(options.stdin), stdout: "pipe", stderr: "pipe" });
	const timer = setTimeout(() => proc.kill("SIGKILL"), options.timeoutMs);
	const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	clearTimeout(timer);
	if (code !== 0) throw new Error(`${cmd.join(" ")} exited ${code}\n${(stdout + stderr).slice(-3000)}`);
	return stdout;
}

async function pack(stage: string, version: string): Promise<string> {
	const pkgFile = join(stage, "package.json");
	const pkg = JSON.parse(readFileSync(pkgFile, "utf8")) as Record<string, unknown>;
	pkg.version = version;
	writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
	const file = join(l.work, "pkgs", `zigmini-${version}.tgz`);
	mkdirSync(join(l.work, "pkgs"), { recursive: true });
	await run([process.execPath, "pm", "pack", "--filename", file, "--ignore-scripts", "--quiet"], { cwd: stage, env: process.env as Record<string, string>, timeoutMs: 5 * MINUTE });
	return file;
}

const web = (path: string) => `http://127.0.0.1:${l.ports.web}${path}`;
async function json(path: string): Promise<any> {
	return (await fetch(web(path), { signal: AbortSignal.timeout(30_000) })).json();
}

let fakeModel: ReturnType<typeof Bun.spawn> | null = null;
let registry: ReturnType<typeof Bun.serve> | null = null;
let chrome: ReturnType<typeof Bun.spawn> | null = null;
let profile: string | null = null;
let cdp: WebSocket | null = null;
let failing = true;
let ok = false;
try {
	log(`run ${id}, root ${l.root}`);
	if (existsSync(l.root)) throw new Error("run folder exists");
	mkdirSync(l.work, { recursive: true });
	const stage = join(l.work, "stage");
	mkdirSync(stage, { recursive: true });
	await run(["bash", "-c", `set -o pipefail; git -C '${REPO}' archive --format=tar HEAD | tar -x -C '${stage}'`], { env: process.env as Record<string, string>, timeoutMs: 5 * MINUTE });
	result.head = (await run(["git", "-C", REPO, "rev-parse", "HEAD"], { env: process.env as Record<string, string>, timeoutMs: MINUTE })).trim();
	const base = await pack(stage, versions.base);
	const next = await pack(stage, versions.next);
	rmSync(stage, { recursive: true, force: true });
	const nextBytes = readFileSync(next);
	log(`packed ${base} and ${next}`);

	for (const dir of [l.home, l.agentDir, l.zigminiHome, join(l.bunInstall, "bin")]) mkdirSync(dir, { recursive: true });
	copyFileSync(process.execPath, join(l.bunInstall, "bin", "bun"));
	chmodSync(join(l.bunInstall, "bin", "bun"), 0o755);
	chmodSync(l.agentDir, 0o700);
	for (const [name, text] of Object.entries(fakeAgentFiles(l.ports.model))) writeFileSync(join(l.agentDir, name), text, { mode: 0o600 });
	writeFileSync(join(l.zigminiHome, "config.env"), `HOME=${l.home}\n`, { mode: 0o600 });
	const fakeScript = join(l.work, "fake-model.ts");
	copyFileSync(join(REPO, "test/fixtures/fake-model.ts"), fakeScript);
	fakeModel = Bun.spawn([process.execPath, fakeScript], { cwd: l.work, env: { PATH: SYSTEM_PATH, HOME: l.home, FAKE_MODEL_PORT: String(l.ports.model) }, stdin: "ignore", stdout: "ignore", stderr: "ignore" });

	registry = Bun.serve({
		hostname: "127.0.0.1", port: registryPort,
		fetch(req) {
			const path = new URL(req.url).pathname;
			if (path === "/zigmini") {
				if (failing) return new Response("down", { status: 503 });
				return Response.json({ name: "zigmini", "dist-tags": { latest: versions.next }, versions: { [versions.next]: { dist: {
					tarball: `http://127.0.0.1:${registryPort}/zigmini-${versions.next}.tgz`, integrity: `sha512-${createHash("sha512").update(nextBytes).digest("base64")}` } } } });
			}
			if (path === `/zigmini-${versions.next}.tgz`) return new Response(nextBytes);
			return new Response("not found", { status: 404 });
		},
	});

	await run(["bun", "add", "-g", base], { timeoutMs: 10 * MINUTE });
	log("installed N; setup");
	await run(["zigmini", "setup", "--non-interactive", "--accept-license", "--access", "lan"], { stdin: "동의\n", timeoutMs: 25 * MINUTE });
	const configFile = join(l.zigminiHome, "config.env");
	writeFileSync(configFile, mergeConfigEnv(readFileSync(configFile, "utf8"), { ZIGMINI_REGISTRY_URL: `http://127.0.0.1:${registryPort}`, ZIGMINI_UPDATE_SOURCE: next }), { mode: 0o600 });
	await run(["zigmini", "start"], { timeoutMs: 15 * MINUTE });
	result.healthBefore = await json("/api/health");
	result.statusBefore = await json("/api/update/status");
	log(`N up: ${JSON.stringify(result.statusBefore)}`);

	profile = mkdtempSync(join(tmpdir(), "zgw-b382-chrome-"));
	chrome = Bun.spawn([CHROME, "--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check",
		"--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--window-size=1280,900", "about:blank"], { stdout: "ignore", stderr: "ignore" });
	const portFile = join(profile, "DevToolsActivePort");
	for (let i = 0; i < 100 && !existsSync(portFile); i++) await Bun.sleep(100);
	const dport = readFileSync(portFile, "utf8").split("\n")[0];
	const targets = await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
	cdp = new WebSocket(targets.find((t) => t.type === "page")!.webSocketDebuggerUrl);
	await new Promise((res) => cdp!.addEventListener("open", res, { once: true }));
	let seq = 0;
	const pending = new Map<number, (v: any) => void>();
	cdp.addEventListener("message", (m) => {
		const msg = JSON.parse(String(m.data));
		if (msg.id && pending.has(msg.id)) { pending.get(msg.id)!(msg); pending.delete(msg.id); }
	});
	const send = (method: string, params: object = {}) => new Promise<any>((resolve, reject) => {
		const n = ++seq;
		pending.set(n, (msg) => msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result));
		cdp!.send(JSON.stringify({ id: n, method, params }));
	});
	const evaluate = async (expression: string) => {
		const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
		if (res.exceptionDetails) throw new Error(`page: ${res.exceptionDetails.exception?.description ?? res.exceptionDetails.text}`);
		return res.result.value;
	};
	// Page-side condition loop with a bounded count; it watches DOM state the page itself changes.
	const until = async (cond: string, label: string, seconds = 30) => {
		const hit = await evaluate(`(async () => { for (let i = 0; i < ${seconds * 20}; i++) { try { if (${cond}) return true; } catch {} await new Promise(r => setTimeout(r, 50)); } return false; })()`);
		if (hit !== true) throw new Error(`timeout: ${label}: ${JSON.stringify(await area())}`);
	};
	const area = () => evaluate(`(() => { const t = (id) => { const e = document.getElementById(id); return e ? { text: e.textContent, hidden: e.hidden, disabled: e.disabled } : null; };
		return { conn: document.getElementById('conn')?.textContent ?? document.querySelector('.conn')?.textContent, current: t('update-current'), latest: t('update-latest'), error: t('update-error'), note: t('update-note'),
			warning: t('update-warning'), check: t('update-check'), run: t('update-run'), progress: t('update-progress'), ask: t('update-ask'), notice: t('update-notice') }; })()`);
	const shot = async (name: string) => {
		await evaluate(`document.getElementById('update').scrollIntoView({ block: 'center' })`);
		await Bun.write(join(OUT, name), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
	};
	const both = async (name: string) => {
		await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
		await shot(`${name}-desktop-1280.png`);
		await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
		await shot(`${name}-mobile-390.png`);
		await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
	};
	await send("Page.enable");
	await send("Runtime.enable");
	await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
	await send("Page.navigate", { url: web("/") });
	await until(`document.getElementById('update-current').textContent.includes(${JSON.stringify(versions.base)})`, "N version shown");
	await evaluate(`document.getElementById('toggle-settings').click()`);
	await until(`!document.getElementById('settings').hidden`, "settings open");

	await evaluate(`document.getElementById('update-check').click()`);
	await until(`document.getElementById('update-latest').textContent.includes('확인하지 못했습니다') || !document.getElementById('update-error').hidden`, "check failure shown");
	result.failed = await area();
	await both("1-check-failed");

	failing = false;
	await evaluate(`document.getElementById('update-check').click()`);
	await until(`!document.getElementById('update-run').hidden && !document.getElementById('update-warning').hidden`, "update button and restart notice");
	result.available = await area();
	await both("2-update-available");

	await evaluate(`window.__samePage = true; document.getElementById('update-run').click()`);
	await until(`!document.getElementById('update-progress').hidden && document.getElementById('update-progress').textContent.includes('업데이트')`, "update started");
	result.started = await area();
	await both("3-updating");

	await until(`document.getElementById('update-current').textContent.includes(${JSON.stringify(versions.next)}) && document.getElementById('update-progress').textContent.includes('업데이트를 마쳤습니다')`, "N+1 shown after reconnect", 20 * 60);
	result.finished = { ...(await area()), samePage: await evaluate(`window.__samePage === true`) };
	await both("4-updated");

	result.installed = (await run(["zigmini", "--version"], { timeoutMs: MINUTE })).trim();
	result.statusAfter = await json("/api/update/status");
	result.healthAfter = await json("/api/health");
	result.state = await json("/api/update/state");
	const backup = String((JSON.parse(readFileSync(join(l.zigminiHome, "update", "request.json"), "utf8")) as { backup?: unknown }).backup);
	result.backups = existsSync(backup) ? [backup] : [];
	const s = result.statusAfter as { current?: string }, h = result.healthAfter as { omo?: string }, st = result.state as { result?: { ok?: boolean; rolledBack?: boolean } };
	ok = String(result.installed).includes(versions.next) && s.current === versions.next && h.omo === "ready" && st.result?.ok === true && st.result.rolledBack === false
		&& (result.backups as string[]).length === 1 && (result.finished as { samePage: boolean }).samePage;
} catch (error) {
	result.error = error instanceof Error ? error.stack ?? error.message : String(error);
} finally {
	cdp?.close();
	if (chrome !== null) { chrome.kill(); await chrome.exited; }
	if (profile !== null) rmSync(profile, { recursive: true, force: true });
	registry?.stop(true);
	if (fakeModel !== null) { fakeModel.kill("SIGTERM"); await fakeModel.exited; }
	const cleanup = await cleanupRun(l, (line) => log(`cleanup: ${line}`));
	result.cleanup = { ok: cleanup.ok, problems: cleanup.problems, chromeProfileRemoved: profile === null || !existsSync(profile), rootRemoved: !existsSync(l.root) };
	result.ok = ok;
	writeFileSync(join(import.meta.dir, `qa-result-${id}.json`), `${JSON.stringify(result, null, 2)}\n`);
	console.log(JSON.stringify(result, null, 2));
	console.log(ok && cleanup.ok ? "QA_PASS" : "QA_FAIL");
	process.exitCode = ok && cleanup.ok ? 0 : 1;
}
