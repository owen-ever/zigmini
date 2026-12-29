import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { agentLabel, agentSpec, plistPath, plistXml, systemContext } from "../../src/cli/launchd.ts";
import mainStrings from "../../web/i18n/main.js";
import { freePort } from "../contract/harness.ts";
import { startInboxServer } from "./inbox-server.ts";

/**
 * Browser QA of the setup page and the two phone QR codes (bugs 758 to 761 and the Create button) on an isolated gateway in the
 * state of a new installation: no access.json and the app port off. Driven through the Aside CLI REPL (first in the browser
 * order); each step opens its own tab and closes it. Run it inside the heavy test slot:
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/setup-qr-web-qa.ts <evidence-dir> [repro]
 * `repro` runs only the walk through the setup page, which works on a tree from before the fixes too (there its checks fail).
 *
 * - Choosing how the phone connects restarts the gateway through launchctl. Here a stand-in launchctl comes first on PATH and only
 *   leaves a mark; this script then restarts its own gateway. The launchd prefix is the QA's own, so nothing can meet real jobs.
 * - The page runs from a copy of web/ with a small script before boot.js: a clock the steps move (nobody waits ten minutes), a
 *   record of the token requests without the tokens, and a stand-in clipboard, so the user's clipboard stays as it is.
 * - No token and no QR code leaves the page: captures cover the drawing, and the checks carry addresses of example.com or "lan" only.
 */
const ROOT = resolve(import.meta.dir, "../..");
const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/setup-qr-3d3513c2");
const reproOnly = process.argv[3] === "repro";
const FIRST = "https://phone-a.example.com";
type Lang = "en" | "ko";
type Check = { readonly name: string; readonly pass: boolean; readonly detail?: unknown };
interface StepResult { readonly name: string; readonly ok: boolean; readonly checks: Check[]; readonly shots: string[]; readonly error: string | null; readonly ms: number }

const HOOK = `(() => {
	const real = Date.now.bind(Date);
	const qa = window.__qa = { skew: 0, posts: [], copied: null };
	let last = null;
	Date.now = () => real() + qa.skew;
	const plain = window.fetch.bind(window);
	const kind = (address) => address === null ? null : new URL(address).hostname.endsWith(".example.com") ? new URL(address).origin : "lan";
	window.fetch = async (input, init) => {
		const res = await plain(input, init);
		const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
		if (init?.method === "POST" && (path === "/api/enroll/tokens" || path === "/api/app/download-link")) {
			const body = await res.clone().json().catch(() => null);
			last = body?.payload ?? last;
			const address = body?.payload ? new URLSearchParams(body.payload.split("?")[1]).get("u") : body?.url ? new URL(body.url).origin : null;
			qa.posts.push({ area: path === "/api/enroll/tokens" ? "enroll" : "apk", status: res.status, error: body?.error ?? null, address: kind(address), seconds: body?.expiresAt ? Math.round((Date.parse(body.expiresAt) - real()) / 1000) : null });
		}
		return res;
	};
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { qa.copied = text === last ? "the enrollment text of the shown QR" : text.startsWith("env ") ? "the terminal command" : "something else"; } } });
})();
`;
const MASK = `.qa-mask .enroll-qr svg { opacity: 0; } .qa-mask .enroll-qr { background: repeating-linear-gradient(45deg, #bbb 0 12px, #fff 12px 24px); } .qa-mask #access-current { filter: blur(6px); }`;

const tilde = (text: string) => (process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text);

async function runStep(name: string, code: string): Promise<StepResult> {
	const started = performance.now();
	const child = Bun.spawn(["aside", "repl", code], { cwd: evidenceDir, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	const exit = await child.exited;
	const checks: Check[] = [];
	const shots: string[] = [];
	let error: string | null = exit === 0 ? null : tilde(`exit ${exit}: ${stderr.trim().split("\n").at(-1) ?? ""}`);
	for (const line of stdout.split("\n")) {
		if (line.startsWith("CHECK ")) checks.push(JSON.parse(tilde(line.slice(6))) as Check);
		else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11));
		else if (line.startsWith("SHOT ")) {
			const [, shot, data] = line.split(" ", 3);
			if (!shot || !data) continue;
			writeFileSync(join(evidenceDir, `${shot}.png`), Buffer.from(data, "base64"));
			shots.push(`${shot}.png`);
		}
	}
	const ok = error === null && checks.length > 0 && checks.every((check) => check.pass);
	console.log(`QR_QA_STEP ${name} ok=${ok} shots=${shots.length} checks=${checks.length}${error ? ` error=${error}` : ""}`);
	for (const check of checks) console.log(`QR_QA_CHECK ${check.pass ? "pass" : "FAIL"} ${JSON.stringify(check)}`);
	return { name, ok, checks, shots, error, ms: Math.round(performance.now() - started) };
}

/** Page expressions are polled in short evaluates: one Aside evaluate ends after about 30 s, one REPL call after about 120 s. */
const page = (web: string, control: string, lang: Lang, size: readonly [number, number], path: string, body: string) => `
const WEB = ${JSON.stringify(web)};
const CONTROL = ${JSON.stringify(control)};
const CHANGED = ${JSON.stringify(mainStrings[lang]["settings.access.changed"])};
const check = (name, pass, detail) => console.log("CHECK " + JSON.stringify({ name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }));
const q = (value) => JSON.stringify(value);
const ev = (expr) => page.evaluate(expr);
const shown = (selector) => "(() => { const el = document.querySelector(" + q(selector) + "); return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const until = async (name, expr, timeout = 20000) => { const end = Date.now() + timeout; for (;;) { if (await ev("Boolean(" + expr + ")").catch(() => false)) return; if (Date.now() > end) throw new Error("timeout waiting for " + name); await page.waitForTimeout(200); } };
const visible = (selector, timeout) => until("visible " + selector, shown(selector), timeout);
/** Aside clicks at a point of the screen: the control is brought to the middle first, where neither the head nor the foot of the dialog covers it. */
const click = async (selector) => { await ev("(() => { document.querySelector(" + q(selector) + ").scrollIntoView({ block: 'center' }); return true; })()"); await page.waitForTimeout(150); await page.locator(selector).first().click(); };
const shot = async (name) => { await ev("document.documentElement.classList.add('qa-mask')"); const buf = await page.screenshot(); await ev("document.documentElement.classList.remove('qa-mask')"); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const into = (id) => ev("(() => { document.getElementById(" + q(id) + ").scrollIntoView({ block: 'start' }); return true; })()");
const area = (id) => ev("(() => { const el = (part) => document.getElementById(" + q(id) + " + '-' + part); const on = (node) => Boolean(node) && !node.hidden && node.getClientRects().length > 0; return { qr: on(el('qr')) && el('qr').querySelector('svg') !== null, button: on(el('renew')) ? el('renew').textContent : null, copy: on(el('copy')) ? el('copy').textContent : null, left: el('left').textContent, message: el('message').textContent, error: el('message').classList.contains('error') }; })()");
const QR = (id) => "document.querySelector('#" + id + "-qr:not([hidden]) svg')";
const posts = () => ev("window.__qa.posts");
const lastAddress = async (id) => (await posts()).filter((post) => post.area === id && post.status === 200).at(-1)?.address ?? null;
const skew = (ms) => ev("(() => { window.__qa.skew = " + ms + "; return true; })()");
const secondsLeft = async (id) => { const [minutes, seconds] = (await ev("document.getElementById('" + id + "-left').textContent")).match(/(\\d+):(\\d\\d)/).slice(1).map(Number); return minutes * 60 + seconds; };
const create = async (id) => { if (await ev(QR(id) + " === null") && await ev(shown("#" + id + "-renew"))) await click("#" + id + "-renew"); await until("the QR of " + id, QR(id), 10000).catch(() => {}); };
const choose = async (choice, domain) => {
	await ev("(() => { const el = document.getElementById('access-choice'); el.value = " + q(choice) + "; el.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('access-message').textContent = ''; return true; })()");
	if (domain) await page.locator("#access-domain").first().fill(domain);
	await click("#access-save");
	await until("the access change", "document.getElementById('access-message').textContent === " + q(CHANGED), 90000);
	await until("the requests after the change", "!['enroll-message', 'apk-message'].some((id) => document.getElementById(id).textContent.endsWith('\\u2026'))");
};
let tab = null;
try {
	tab = await openTab(WEB + "/api/health");
	await ev("localStorage.setItem('zgw.tour.done', '1')");
	await ev("localStorage.setItem('zgw.clap.enabled', '0')");
	await page.setViewportSize({ width: ${size[0]}, height: ${size[1]} });
	await page.goto(WEB + ${JSON.stringify(path)});
	check("the page has the width of the step", Math.abs((await ev("innerWidth")) - ${size[0]}) <= 20, await ev("[innerWidth, innerHeight]"));
${body}
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: String(error?.message ?? error).slice(0, 400) }));
	if (tab) await shot("stopped-${lang}-${size[0]}").catch(() => {});
} finally {
	if (tab) await closeTab(tab).catch(() => {});
}
`;

const setupWalk = (tag: string) => `
	await visible('#accounts [data-part="primary"]', 60000);
	check("opening the setup page asks for no token", (await posts()).length === 0, await posts());
	await click("#accounts .accounts-other summary");
	const helps = [];
	for (const id of ["github-copilot", "kimi-coding", "meta", "xai"]) {
		const row = '#accounts [data-provider="' + id + '"]';
		if (await ev("document.querySelector(" + q(row + ' [data-action="terminal-only"]') + ")?.disabled === false")) {
			await click(row + ' [data-action="terminal-only"]');
			await until("the terminal command of " + id, "/^env /.test(document.querySelector(" + q(row + ' [data-part="terminal-command"]') + ")?.textContent)");
		}
		helps.push(await ev("(() => { const row = document.querySelector(" + q(row) + "); const text = (part) => row.querySelector('[data-part=' + part + ']')?.textContent ?? null; return { id: " + q(id) + ", tip: row.querySelector('.info-tip')?.getAttribute('data-tip') ?? null, command: text('terminal-command'), key: text('terminal-key'), copy: row.querySelector('[data-action=copy-command]') !== null, takesKey: row.querySelector('[data-action=key]') !== null }; })()"));
	}
	check("bug 758: a terminal-only provider shows the full command of the installed engine and a copy button", helps.every((help) => /^env [A-Z_]+=.* \\S+$/.test(help.command ?? "") && help.copy), helps);
	check("bug 758: a provider that takes an API key says so, and only such a provider", helps.some((help) => help.takesKey) && helps.every((help) => help.takesKey === (help.key !== null)));
	if (helps[0].copy) {
		await click('#accounts [data-provider="github-copilot"] [data-action="copy-command"]');
		await until("the copy", "window.__qa.copied !== null");
		check("the copy button copies that command", (await ev("window.__qa.copied")) === "the terminal command");
	}
	await ev("(() => { document.querySelector('#accounts [data-provider=\\"kimi-coding\\"]').scrollIntoView({ block: 'center' }); return true; })()");
	await shot("${tag}-1-terminal-help");
	await click(await ev(shown("#setup-skip")) ? "#setup-skip" : "#setup-next");
	await visible("#access-form");
	const tops = await ev("['access-title', 'apk-title', 'enroll-title'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top))");
	check("bug 759: the phone step reads external access, app download, device enrollment from top to bottom", tops[0] < tops[1] && tops[1] < tops[2], tops);
	const before = { enroll: await area("enroll"), apk: await area("apk") };
	check("bug 761: before a choice both areas say the same, that the connection comes first, with no error, no Wi-Fi and no button", before.enroll.message === before.apk.message && !before.enroll.error && !before.apk.error && !/Wi-Fi/.test(before.enroll.message + before.apk.message) && before.enroll.button === null && before.apk.button === null, before);
	await shot("${tag}-2-before-choice");
	await choose("domain", ${JSON.stringify(FIRST)});
	const chosen = { enroll: await area("enroll"), apk: await area("apk"), posts: await posts() };
	check("bug 761: after the choice neither area keeps an error and both offer their QR code", [chosen.enroll, chosen.apk].every((row) => !row.error && (row.qr || row.button !== null)), chosen);
	check("the choice alone asks for no token", chosen.posts.length === 0, chosen.posts);
	await shot("${tag}-3-after-choice");
	await create("apk");
	await create("enroll");
	const made = { enroll: await area("enroll"), apk: await area("apk"), addresses: [await lastAddress("enroll"), await lastAddress("apk")] };
	check("both QR codes carry the chosen address", made.enroll.qr && made.apk.qr && made.addresses.every((address) => address === ${JSON.stringify(FIRST)}), made);
	check("bug 760: beside the enrollment QR code there is a button that copies the enrollment text", made.enroll.copy !== null, made.enroll);
	await into("apk-title");
	await shot("${tag}-4-qr-shown");
	await choose("lan");
	const moved = { enroll: await area("enroll"), apk: await area("apk"), addresses: { enroll: await lastAddress("enroll"), apk: await lastAddress("apk") } };
	check("bug 761: after another choice no shown QR code carries the old address", ["enroll", "apk"].every((id) => !moved[id].qr || moved.addresses[id] === "lan"), moved);
`;

const settingsWalk = (tag: string, create: string) => `
	await visible("#composer", 60000);
	await click("#toggle-settings");
	await visible("#enroll-renew");
	await visible("#apk-renew");
	const opened = { enroll: await area("enroll"), apk: await area("apk"), posts: await posts() };
	check("opening the settings asks for no token and shows only the two Create buttons", opened.posts.length === 0 && [opened.enroll, opened.apk].every((row) => !row.qr && row.button === ${JSON.stringify(create)} && row.left === "" && !row.error) && opened.enroll.copy === null, opened);
	await into("enroll-title");
	await shot("${tag}-1-create-buttons");
	await click("#enroll-renew");
	await until("the enrollment QR", QR("enroll"));
	await click("#apk-renew");
	await until("the download QR", QR("apk"));
	const made = { enroll: await area("enroll"), apk: await area("apk"), posts: await posts() };
	check("each press makes one token that the gateway takes for 600 seconds, and the area shows the QR code with the time left and no Create button", made.posts.length === 2 && made.posts.every((post) => post.status === 200 && Math.abs(post.seconds - 600) <= 2) && [made.enroll, made.apk].every((row) => row.qr && row.button === null && /(10:00|9:5\\d)/.test(row.left)), made);
	await into("enroll-title");
	await shot("${tag}-2-qr-shown");
	await click("#enroll-copy");
	await until("the copy", "window.__qa.copied !== null");
	const copied = await area("enroll");
	check("the copy button copies the text of the shown QR code, and the page shows no part of it", (await ev("window.__qa.copied")) === "the enrollment text of the shown QR" && !(await ev("document.documentElement.outerHTML.includes('zigmini://')")), copied);
	await shot("${tag}-3-copied");
	await click("#conv-list button");
	await click("#toggle-settings");
	const again = { enroll: await area("enroll"), apk: await area("apk"), posts: (await posts()).length };
	check("closing and opening the settings keeps the same QR codes and their time, with no new token", again.posts === 2 && again.enroll.qr && again.apk.qr, again);
	await skew(((await secondsLeft("enroll")) - 8) * 1000);
	await until("the last seconds", "/0:0\\\\d/.test(document.getElementById('enroll-left').textContent)");
	const late = { enroll: await area("enroll"), apk: await area("apk") };
	check("just before the ten minutes end both QR codes are still there", late.enroll.qr && late.apk.qr, late);
	await skew(620000);
	await visible("#enroll-renew");
	await visible("#apk-renew");
	const over = { enroll: await area("enroll"), apk: await area("apk"), posts: (await posts()).length, drawings: await ev("document.querySelectorAll('.enroll-qr svg').length") };
	check("after ten minutes both QR codes and the copy button are gone and the Create buttons are back, with no new token", over.posts === 2 && over.drawings === 0 && over.enroll.copy === null && [over.enroll, over.apk].every((row) => !row.qr && row.button === ${JSON.stringify(create)} && row.left === "" && !row.error), over);
	await into("enroll-title");
	await shot("${tag}-4-expired");
	check("nothing in the settings is wider than the page", !(await ev("document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll('#enroll *, #app-download *')].some((el) => el.getBoundingClientRect().right > innerWidth + 1)")));
	await skew(0);
	await click("#enroll-renew");
	await until("a new enrollment QR", QR("enroll"));
	await click("#apk-renew");
	await until("a new download QR", QR("apk"));
	const enrolled = await (await fetch(CONTROL + "/enroll")).text();
	await visible("#enroll-renew");
	const used = { enrolled, enroll: await area("enroll"), apk: await area("apk"), devices: await ev("document.querySelectorAll('#device-list .device-row').length") };
	check("when a phone has enrolled, its QR code goes, the device is listed, and the download QR code stays", used.enrolled === "ok" && !used.enroll.qr && used.enroll.button !== null && !used.enroll.error && used.devices > 0 && used.apk.qr, used);
	await shot("${tag}-5-enrolled");
	await page.goto(WEB + "/");
	await visible("#composer", 60000);
	await click("#toggle-settings");
	await visible("#enroll-renew");
	check("a reloaded page starts with the Create buttons and asks for no token", (await posts()).length === 0 && !(await area("enroll")).qr && !(await area("apk")).qr);
`;

mkdirSync(evidenceDir, { recursive: true });
const own = realpathSync(mkdtempSync(join(tmpdir(), "zgw-setup-qr-qa-")));
const bin = join(own, "bin");
const web = join(own, "web");
const mark = join(own, "restart-asked");
mkdirSync(bin);
writeFileSync(join(bin, "launchctl"), `#!/bin/sh\ncase "$1" in\nprint) exit 113;;\nbootstrap) : > '${mark}'; exit 0;;\n*) exit 0;;\nesac\n`);
chmodSync(join(bin, "launchctl"), 0o755);
cpSync(join(ROOT, "web"), web, { recursive: true });
writeFileSync(join(web, "qa-hook.js"), HOOK);
const html = readFileSync(join(web, "index.html"), "utf8");
const boot = '<script src="/boot.js" type="module"></script>';
if (!html.includes(boot)) throw new Error("index.html has no boot.js tag");
writeFileSync(join(web, "index.html"), html.replace(boot, `<style>${MASK}</style><script src="/qa-hook.js"></script>${boot}`));

// The gateway serves the APK of its own checkout; a checkout has none, so a stand-in is there while the QA runs.
const apkDir = join(ROOT, "assets/android");
const ownApk = !existsSync(join(apkDir, "zigmini.apk"));
if (ownApk) {
	const bytes = "not an app, only a file for the QA of the download QR";
	mkdirSync(apkDir, { recursive: true });
	writeFileSync(join(apkDir, "zigmini.apk"), bytes);
	writeFileSync(join(apkDir, "zigmini.apk.json"), JSON.stringify({ versionCode: 1, versionName: "0.0.0-qa", sha256: createHash("sha256").update(bytes).digest("hex") }));
}

const appPort = freePort();
// Read again at every gateway start: after the choice the restarted gateway gets the app port, as config.env gives it to launchd's.
const env: Record<string, string> = {
	PATH: `${bin}:${process.env.PATH ?? ""}`, ZGW_LAN_PORT: "0", ZGW_WEB_DIR: web, ZIGMINI_LAUNCHD_PREFIX: `com.zigmini.qa-setup-qr-${process.pid}`, ZGW_HEAVY_SLOTS: "off",
};
const results: StepResult[] = [];
let server: Awaited<ReturnType<typeof startInboxServer>> | undefined;
let control: ReturnType<typeof Bun.serve> | undefined;
let watch: ReturnType<typeof setInterval> | undefined;
let restarts = 0;
let restarting: Promise<void> = Promise.resolve();
try {
	server = await startInboxServer({
		env,
		prepare: (harness, dataDir) => {
			writeFileSync(join(harness.home, "config.env"), `ZGW_LAN_PORT=${appPort}\n`, { mode: 0o600 });
			const ctx = systemContext({ ...env, HOME: dirname(dataDir), ZIGMINI_HOME: harness.home });
			const plist = plistPath(ctx.userHome, agentLabel(ctx.paths.launchdPrefix, "gateway"));
			mkdirSync(dirname(plist), { recursive: true });
			writeFileSync(plist, plistXml({ ...agentSpec(ctx, "gateway", {}), env: {} }));
		},
	});
	const live = server;
	watch = setInterval(() => {
		if (!existsSync(mark)) return;
		rmSync(mark);
		restarts += 1;
		env.ZGW_LAN_PORT = String(appPort);
		// The answer 202 leaves the old gateway before it stops.
		restarting = Bun.sleep(500).then(() => live.restart());
		restarting.catch((error) => console.error(`QR_QA_RESTART_FAILED ${tilde(String(error))}`));
	}, 100);
	control = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch(req) {
			if (new URL(req.url).pathname !== "/enroll") return new Response("unknown", { status: 404 });
			const { token } = await (await fetch(`${live.webUrl}/api/enroll/tokens`, { method: "POST" })).json() as { token: string };
			const exchanged = await fetch(`http://127.0.0.1:${appPort}/api/enroll/exchange`, {
				method: "POST", headers: { "user-agent": "zigmini-android/qa", "content-type": "application/json" }, body: JSON.stringify({ token, deviceName: "QA phone", model: "QA" }),
			});
			return new Response(exchanged.ok ? "ok" : `http_${exchanged.status}`);
		},
	});
	const controlUrl = `http://127.0.0.1:${control.port}`;
	const language = async (lang: Lang) => {
		const res = await fetch(`${live.webUrl}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: lang }), signal: AbortSignal.timeout(10_000) });
		if (!res.ok) throw new Error(`language_put_failed:${res.status}`);
	};
	const step = async (name: string, lang: Lang, size: readonly [number, number], path: string, body: string) => {
		await language(lang);
		results.push(await runStep(name, page(live.webUrl, controlUrl, lang, size, path, body)));
	};
	console.log(`QR_QA_READY ${JSON.stringify({ webUrl: live.webUrl, repro: reproOnly })}`);
	await step("setup-ko-desktop", "ko", [1440, 900], "/setup", setupWalk("setup-ko-desktop"));
	await restarting;
	// The settings steps need the way to connect that the setup step chose.
	if (!reproOnly && results[0]!.ok) {
		for (const [lang, name, size] of [["ko", "desktop", [1440, 900]], ["en", "desktop", [1440, 900]], ["ko", "phone", [390, 844]], ["en", "phone", [390, 844]]] as const) {
			await step(`settings-${lang}-${name}`, lang, size, "/", settingsWalk(`settings-${lang}-${name}`, mainStrings[lang]["settings.enroll.renew"]!));
		}
	}
} finally {
	clearInterval(watch);
	control?.stop(true);
	await restarting.catch(() => {});
	await server?.stop();
	if (ownApk) for (const name of ["zigmini.apk", "zigmini.apk.json"]) rmSync(join(apkDir, name), { force: true });
	rmSync(own, { recursive: true, force: true });
	console.log("QR_QA_CLEANED");
}
const pass = results.length === (reproOnly ? 1 : 5) && results.every((result) => result.ok);
writeFileSync(join(evidenceDir, reproOnly ? "qa-repro.json" : "qa.json"), `${JSON.stringify({ engine: "Aside CLI repl (browser order 1)", pass, restarts, steps: results, at: new Date().toISOString() }, null, 2)}\n`);
console.log(`QR_QA_RESULT pass=${pass} steps=${results.map((result) => `${result.name}:${result.ok}`).join(",")}`);
process.exit(pass ? 0 : 1);
