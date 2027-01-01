// Plan web-onboarding-login todo 11: the end-to-end web onboarding in a real browser. `zigmini setup --no-open` of this checkout
// runs in an isolated account (temp HOME and ZIGMINI_HOME, free loopback ports, launchd labels com.zigmini.qa-wol11-<pid>, the
// checkout counted as an npm install so the consent step is shown, the stock engine copied from the contract engine cache and a
// closed registry, so nothing is downloaded; an artifact pin installs the artifact file and takes its outside packages from npm). The browser opens the printed setup page and goes through language, consent,
// license, engine install and start to the gateway's /setup page, signs in to the fake OAuth provider with the pasted code
// (test/fixtures/fake-oauth-provider.ts, loaded by the agent folder's settings.json) and sends a chat turn that the fake model
// answers. Browser: the Aside CLI REPL (first in the browser order); each step opens its own tab and closes it, and sets no
// emulation. The fake code reaches the page only from a local vault server, never a REPL command line or this script's output.
// Not a bun test file (it needs a browser and launchd): run it in one heavy test slot from the checkout:
//   bun run heavy test --clean-env -- bun test/e2e/web-onboarding.ts
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { SETUP_STEPS, setupView } from "../../web/onboarding.js";
import { pageAgentFiles, pageStartUrl } from "../../scripts/fresh-install-check.ts";
import { ARTIFACT_VARIABLE } from "../../src/engine/artifact-install.ts";
import { artifactPin, buildContractEngine, contractEngineDir, contractEngineInputs, keptArtifact } from "../fixtures/contract-engine.ts";
import { FAKE_AUTH_MODEL, FAKE_CODE, FAKE_KEY, FAKE_OAUTH_PROVIDER } from "../fixtures/fake-oauth-provider.ts";

const ROOT = resolve(import.meta.dir, "../..");
const OUT = join(ROOT, ".omo/evidence/web-onboarding-login/task-11-web-onboarding-login");
const PREFIX = `com.zigmini.qa-wol11-${process.pid}`;
const SECRETS = [FAKE_CODE, FAKE_KEY, "zgw-fake-access-", "zgw-fake-refresh-"];
const ANSWER = "the onboarding e2e turn is answered";
// Bug 772: the step count and label of /setup come from the page's own code (its default language, en, the one this test picks),
// so a change of the steps cannot leave a stale number here.
const FIRST_STEP = setupView(0, false).count;
const STEP_LIMIT_MS = 20 * 60_000;
// Bug 772: the real path. launchd reports a job's plist by its real path, so with HOME under the /tmp link `stop --uninstall` took
// its own jobs for another install's, exited 1 and left the engine host running.
const SHORT_TMP = realpathSync("/tmp");
const ENGINE = (JSON.parse(readFileSync(join(ROOT, "src/engine/compat.json"), "utf8")) as { omo: string }).omo;

const tilde = (text: string) => (process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text);
const freePort = (taken: number[]): number => {
	for (;;) {
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
		const port = server.port as number;
		server.stop(true);
		if (!taken.includes(port)) {
			taken.push(port);
			return port;
		}
	}
};
const facts: Record<string, unknown> = {};
const checks: { name: string; pass: boolean; detail?: unknown }[] = [];
const check = (name: string, pass: boolean, detail?: unknown) => {
	checks.push({ name, pass, ...(detail === undefined ? {} : { detail }) });
	console.log(`E2E_CHECK ${tilde(JSON.stringify({ name, pass, detail }))}`);
};

interface StepResult { readonly name: string; readonly ok: boolean; readonly checks: Record<string, unknown>[]; readonly shots: string[]; readonly error: string | null; readonly ms: number }

async function repl(code: string, cwd: string): Promise<{ stdout: string; stderr: string; exit: number }> {
	const child = Bun.spawn(["aside", "repl", code], { cwd, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const guard = setTimeout(() => child.kill(), STEP_LIMIT_MS);
	const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	const exit = await child.exited;
	clearTimeout(guard);
	return { stdout, stderr, exit };
}

// Inside the REPL only the calls todo 7's browser QA relied on: openTab, closeTab, listBrowserTabs, page.goto/evaluate/screenshot,
// locator click/fill, waitForTimeout. Page expressions use single quotes only, so no text here needs a backslash.
// Aside limits (seen in this todo's runs 1-3): one CDP evaluate ends after about 30 s and one REPL call after about 120 s. So every
// wait is a poll of short evaluates, and the engine install, which can take minutes, is waited for by repeated short calls.
const PRELUDE = (start: string, web: string, vault: string) => `
const START = ${JSON.stringify(start)};
const SETUP = new URL(START).origin;
const WEB = ${JSON.stringify(web)};
const VAULT = ${JSON.stringify(vault)};
const ANSWER = ${JSON.stringify(ANSWER)};
const OAUTH = '#accounts [data-provider="${FAKE_OAUTH_PROVIDER}"]';
const LOGIN = '#accounts [data-part="login"]';
const PROMPT = '#accounts [data-part="prompt-form"]';
const TITLE = '#accounts [data-part="prompt-title"]';
const PASTE = "Paste code login (headless)";
const mine = [];
const check = (name, pass, detail) => console.log("CHECK " + JSON.stringify({ name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }));
const q = (value) => JSON.stringify(value);
const ev = (expr) => page.evaluate(expr);
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const one = (selector) => "document.querySelector(" + q(selector) + ")";
const all = (selector) => "[...document.querySelectorAll(" + q(selector) + ")]";
const shown = (selector) => "(() => { const el = " + one(selector) + "; return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const until = async (name, expr, timeout = 20000) => { const end = Date.now() + timeout; for (;;) { if (await ev("Boolean(" + expr + ")").catch(() => false)) return; if (Date.now() > end) throw new Error("timeout waiting for " + name); await page.waitForTimeout(300); } };
const visible = (selector, timeout) => until("visible " + selector, shown(selector), timeout);
const click = (selector) => page.locator(selector).first().click();
const fill = (selector, value) => page.locator(selector).first().fill(value);
const calm = () => ev("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
const into = async (selector) => { await ev("(() => { " + one(selector) + ".scrollIntoView({ block: 'center' }); return true; })()"); await calm(); };
const secret = async (name) => (await fetch(VAULT + "/" + name)).text();
const leaks = async (names) => { const values = []; for (const name of names) values.push(await secret(name)); return ev("(() => { const html = document.documentElement.outerHTML; const store = JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]); const typed = [...document.querySelectorAll('input, textarea')].map((el) => el.value).join(' '); return " + q(values) + ".filter((value) => html.includes(value) || store.includes(value) || typed.includes(value)).length; })()"); };
let tab = null;
try {
`;

const FINISH = `
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: String(error?.message ?? error).slice(0, 400) }));
} finally {
	if (tab) await closeTab(tab).catch(() => {});
	const left = (await listBrowserTabs()).filter((entry) => mine.includes(entry.targetId)).length;
	console.log("CHECK " + JSON.stringify({ name: "every tab this step opened is closed (by its recorded id)", pass: left === 0, detail: { opened: mine.length, left } }));
}
`;

const consentStep = `
	tab = await openTab(START);
	mine.push(tab.targetId);
	await visible("#step-language", 30000);
	const opened = await ev("({ path: location.pathname, steps: [...document.querySelectorAll('#steps li')].map((li) => li.textContent) })");
	check("the printed URL opens the setup page at the language step; the token is gone from the address", opened.path === "/" && !page.url().includes("token="), opened);
	await shot("01-bootstrap-language");
	await click('[data-lang="en"]');
	await visible("#step-consent");
	const consent = await ev("({ steps: [...document.querySelectorAll('#steps li')].map((li) => li.textContent), notice: document.getElementById('notice').textContent.length, agreeOff: document.getElementById('consent-agree').disabled })");
	check("an npm install shows the steps Language, Permission, License, Engine, Start and the permission notice; Agree is off until the word is typed", JSON.stringify(consent.steps) === JSON.stringify(["Language", "Permission", "License", "Engine", "Start"]) && consent.notice > 100 && consent.agreeOff, consent);
	await fill("#consent-answer", "동의");
	await until("Agree on", "!document.getElementById('consent-agree').disabled");
	await shot("02-bootstrap-consent-typed");
	await click("#consent-agree");
	await visible("#step-license", 30000);
	check("after the consent the page asks for the engine license", await ev(shown("#license-summary")));
	await shot("03-bootstrap-license");
`;

const installStep = `
	tab = await openTab(SETUP + "/");
	mine.push(tab.targetId);
	await visible("#step-license", 30000);
	await click("#license-accept");
	await visible("#step-install", 30000);
	await shot("04-bootstrap-install");
	await click("#install-go");
	await until("the install to begin", "document.getElementById('install-go').disabled || " + shown("#step-start"), 30000);
	check("Install starts the engine install (the button is off while it runs)", true);
`;

/** One short look at the page; prints START_READY once the install has ended at the Start step. */
const installWaitStep = `
	tab = await openTab(SETUP + "/");
	mine.push(tab.targetId);
	await visible("main", 30000);
	try { await until("the Start step", shown("#step-start"), 80000); console.log("START_READY"); } catch { check("still installing", !(await ev(shown("#install-error"))), await ev("document.getElementById('install-error').textContent")); }
	check("the setup page answers while the engine installs", true);
`;

const startStep = `
	tab = await openTab(SETUP + "/");
	mine.push(tab.targetId);
	await visible("#step-start", 30000);
	const phases = await ev("[...document.querySelectorAll('#phases li')].map((li) => li.className)");
	check("the engine install ends at Start with every phase done or current", phases.length === 4 && phases.every((name) => name === "done" || name === "current"), phases);
	await shot("05-bootstrap-start");
	await click("#start-go");
	const end = Date.now() + 90000;
	while (!page.url().startsWith(WEB + "/setup")) {
		if (Date.now() > end) throw new Error("the page did not move on to the gateway /setup page");
		await page.waitForTimeout(500);
	}
	await visible("#settings.onboarding", 20000);
	const setup = await ev("({ count: document.getElementById('setup-count').textContent, next: document.getElementById('setup-next').disabled })");
	check("Start moves the page on to the gateway /setup at step 1 of ${SETUP_STEPS.length} with Next off until an account is ready", setup.count === ${JSON.stringify(FIRST_STEP)} && setup.next, setup);
	await shot("06-gateway-setup-step1");
`;

const signInStep = `
	tab = await openTab(WEB + "/setup");
	mine.push(tab.targetId);
	await visible('#accounts [data-part="primary"]', 60000);
	await click("#accounts .accounts-other summary");
	await into(OAUTH);
	await click(OAUTH + ' [data-action="sign-in"]');
	await visible(LOGIN + " [data-option]", 60000);
	const login = await ev("({ href: " + one(LOGIN + ' [data-part="login-link"]') + ".getAttribute('href'), title: " + one(TITLE) + ".textContent })");
	check("the fake OAuth sign-in has its https address and asks the engine's method question", login.href.startsWith("https://example.com/fake-login?state=") && login.title === "Select ZGW fake login method:", login);
	await into(LOGIN);
	await shot("07-setup-oauth-method");
	await click('#accounts [data-option="' + PASTE + '"]');
	await visible(PROMPT + " input", 30000);
	check("the pasted code goes into a password field", (await ev(one(PROMPT + " input") + ".type")) === "password");
	await fill(PROMPT + " input", await secret("code"));
	await click(PROMPT + ' button[type="submit"]');
	await visible(OAUTH + ' [data-account="default"]', 60000);
	const done = await ev("({ note: " + one(OAUTH + ' [data-part="login-end-line"]') + "?.textContent ?? null, next: document.getElementById('setup-next').disabled, summary: " + one('#accounts [data-part="summary"]') + ".textContent })");
	check("after the pasted code the page says Signed in, the account is listed and the setup may go on", done.note === "Signed in" && !done.next && done.summary === "A model account is ready.", done);
	check("the pasted code is nowhere in the page, a field or browser storage", (await leaks(["code"])) === 0);
	await into(OAUTH);
	await shot("08-setup-signed-in");
`;

const chatStep = `
	tab = await openTab(WEB + "/api/health");
	mine.push(tab.targetId);
	await ev("localStorage.setItem('zgw.tour.done', '1')");
	await ev("localStorage.setItem('zgw.clap.enabled', '0')");
	await page.goto(WEB + "/");
	await visible("#composer", 60000);
	await fill("#input", "ZGW_TEST_MAIN_PING " + ANSWER);
	await click("#send");
	await until("the answer", all(".msg-text") + ".some((el) => el.textContent.trim() === " + q(ANSWER) + ")", 90000);
	check("a chat turn is answered by the fake model", true);
	await shot("09-chat-answered");
`;

async function runStep(name: string, start: string, web: string, vault: string, body: string, cwd: string): Promise<StepResult & { readonly stdout: string }> {
	const started = performance.now();
	const { stdout, stderr, exit } = await repl(`${PRELUDE(start, web, vault)}${body}${FINISH}`, cwd);
	const lines: Record<string, unknown>[] = [];
	const shots: string[] = [];
	let error: string | null = exit === 0 ? null : `exit ${exit}: ${tilde(stderr.trim().split("\n").slice(-8).join(" | ")).slice(0, 1200)}`;
	for (const line of stdout.split("\n")) {
		if (line.startsWith("CHECK ")) {
			try { lines.push(JSON.parse(line.slice(6)) as Record<string, unknown>); } catch { lines.push({ name: "unreadable check line", pass: false }); }
		} else if (line.startsWith("SHOT ")) {
			const [, shot, data] = line.split(" ", 3);
			if (shot && data) {
				writeFileSync(join(OUT, `${shot}.png`), Buffer.from(data, "base64"));
				shots.push(`${shot}.png`);
			}
		} else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11)).slice(0, 600);
	}
	const ok = error === null && lines.length > 1 && lines.every((line) => line.pass !== false);
	console.log(`E2E_STEP ${name} ok=${ok} shots=${shots.length} checks=${lines.length}${error ? ` error=${error}` : ""}`);
	for (const line of lines) console.log(`E2E_STEP_CHECK ${name} ${tilde(JSON.stringify(line))}`);
	return { name, ok, checks: lines, shots, error, ms: Math.round(performance.now() - started), stdout };
}

function everyFile(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? everyFile(join(dir, entry.name)) : [join(dir, entry.name)]);
}

async function waitFor<T>(what: string, ms: number, probe: () => Promise<T | null>): Promise<T> {
	const end = Date.now() + ms;
	for (;;) {
		const value = await probe().catch(() => null);
		if (value !== null) return value;
		if (Date.now() > end) throw new Error(`timeout waiting for ${what}`);
		await Bun.sleep(500);
	}
}

function launchdLabels(): string[] {
	const out = Bun.spawnSync(["launchctl", "list"], { stdout: "pipe" }).stdout.toString();
	return out.split("\n").map((line) => line.split("\t").at(-1)?.trim() ?? "").filter((label) => label.startsWith(`${PREFIX}.`));
}

function listening(port: number): boolean {
	return Bun.spawnSync(["lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { stdout: "pipe" }).stdout.toString().trim() !== "";
}

async function main(): Promise<number> {
	mkdirSync(OUT, { recursive: true });
	// A short root: the engine refuses a unix socket path over 103 bytes (senpi dist/modes/rpc/host-lifecycle-proxy.js:196), and the
	// install's smoke socket <home>/omo/.smoke-<6>/rpc.sock under the OS temp folder is longer than that.
	const root = mkdtempSync(join(SHORT_TMP, "zgw-wol11-"));
	const user = join(root, "user");
	const home = join(user, ".zigmini");
	const agent = join(user, ".omo", "agent");
	const tmp = join(root, "tmp");
	for (const dir of [agent, tmp]) mkdirSync(dir, { recursive: true });
	const ports: number[] = [];
	const [web, bridge, stt, tts, model, gate] = [freePort(ports), freePort(ports), freePort(ports), freePort(ports), freePort(ports), freePort(ports)];
	const env: Record<string, string> = {
		HOME: user, USER: process.env.USER ?? "", LOGNAME: process.env.LOGNAME ?? process.env.USER ?? "", SHELL: "/bin/zsh", LANG: "en_US.UTF-8",
		PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`, TMPDIR: `${tmp}/`,
		ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: PREFIX, ZGW_PORT: String(web), ZGW_OMO_PORT: String(bridge), ZGW_STT_PORT: String(stt), ZGW_TTS_PORT: String(tts),
		BUN_INSTALL_GLOBAL_DIR: ROOT, ZGW_HEAVY_SLOTS: "off",
	};
	const artifact = artifactPin();
	if (artifact === null) env.ZIGMINI_REGISTRY_URL = "http://127.0.0.1:9";
	else env[ARTIFACT_VARIABLE] = process.env[ARTIFACT_VARIABLE] || (existsSync(keptArtifact(artifact)) ? keptArtifact(artifact) : "");
	const WEB = `http://127.0.0.1:${web}`;
	const children: ReturnType<typeof Bun.spawn>[] = [];
	const vault = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => new URL(req.url).pathname === "/code" ? new Response(FAKE_CODE) : new Response("unknown", { status: 404 }) });
	const VAULT = `http://127.0.0.1:${vault.port}`;
	const results: (StepResult & { readonly stdout: string })[] = [];
	const frames: string[] = [];
	let setupOut = "";
	let setupErr = "";
	let pass = false;
	let setupOrigin: string | null = null;
	try {
		await buildContractEngine(process.env);
		const stock = join(contractEngineDir(process.env, contractEngineInputs(ROOT)), "omo", ENGINE);
		if (artifact === null && !existsSync(join(stock, "node_modules"))) throw new Error(`stock engine missing in the contract engine cache: ${tilde(stock)}`);
		children.push(Bun.spawn([process.execPath, join(ROOT, "test/fixtures/fake-model.ts")], {
			env: { PATH: env.PATH!, HOME: user, FAKE_MODEL_PORT: String(model), FAKE_MODEL_LOG: join(root, "fake-model.jsonl") }, stdin: "ignore", stdout: "ignore", stderr: "ignore",
		}));
		const gateLog = join(root, "fake-auth.jsonl");
		children.push(Bun.spawn([process.execPath, join(ROOT, "test/fixtures/fake-oauth-provider.ts")], {
			env: { PATH: env.PATH!, HOME: user, FAKE_AUTH_PORT: String(gate), FAKE_AUTH_UPSTREAM: `http://127.0.0.1:${model}`, FAKE_AUTH_LOG: gateLog }, stdin: "ignore", stdout: "ignore", stderr: "ignore",
		}));
		await waitFor("the fake model and the auth gate", 15_000, async () => listening(model) && listening(gate) ? true : null);
		for (const [name, text] of Object.entries(pageAgentFiles(join(ROOT, "test/fixtures/fake-oauth-provider.ts"), FAKE_OAUTH_PROVIDER, FAKE_AUTH_MODEL))) writeFileSync(join(agent, name), text, { mode: 0o600 });
		mkdirSync(home, { recursive: true, mode: 0o700 });
		// The services get these lines (setup merges config.env into every launchd job). BUN_INSTALL_GLOBAL_DIR makes them count this
		// checkout as an npm install like the CLI does; otherwise the bridge starts the engine through its `env node` launcher
		// (src/engine/omo-ai.ts launchCommand) and there is no node on the service PATH.
		writeFileSync(join(home, "config.env"), `HOME=${user}\nBUN_INSTALL_GLOBAL_DIR=${ROOT}\nZGW_FAKE_AUTH_URL=http://127.0.0.1:${gate}\nZGW_FAKE_AUTH_STATE=${join(root, "fake-auth-state.json")}\n`, { mode: 0o600 });

		const setup = Bun.spawn([process.execPath, join(ROOT, "src/cli/main.ts"), "setup", "--no-open"], { cwd: user, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		children.push(setup);
		const errDone = new Response(setup.stderr).text().then((text) => { setupErr = text; });
		const printed = Promise.withResolvers<string | null>();
		const outDone = (async () => {
			const decoder = new TextDecoder();
			for await (const chunk of setup.stdout) {
				setupOut += decoder.decode(chunk, { stream: true });
				const url = pageStartUrl(setupOut);
				if (url !== null) printed.resolve(url);
			}
			printed.resolve(null);
		})();
		const start = await printed.promise;
		check("zigmini setup --no-open prints the one-time setup page URL", start !== null);
		if (start === null) throw new Error("no setup page URL");
		setupOrigin = new URL(start).origin;

		results.push(await runStep("bootstrap-consent", start, WEB, VAULT, consentStep, root));
		check("Agree on the page writes the consent record", existsSync(join(home, "consent.json")));
		// verbatimSymlinks: without it cpSync turns node_modules/.bin links into absolute links back into the cache, which the install
		// refuses (engine_candidate_executable_escape, src/engine/install.ts candidateExecutable).
		if (artifact === null) cpSync(stock, join(home, "omo", ENGINE), { recursive: true, verbatimSymlinks: true });
		results.push(await runStep("bootstrap-install", start, WEB, VAULT, installStep, root));
		let waits = 0;
		for (let ready = false; !ready; waits++) {
			if (waits === 12) throw new Error("the engine install did not reach the Start step in 12 looks");
			const look = await runStep("bootstrap-install-wait", start, WEB, VAULT, installWaitStep, root);
			if (!look.ok) {
				results.push(look);
				throw new Error("the setup page failed while the engine installed");
			}
			ready = look.stdout.includes("START_READY");
		}
		facts.installLooks = waits;
		results.push(await runStep("bootstrap-start", start, WEB, VAULT, startStep, root));
		const code = await Promise.race([setup.exited, Bun.sleep(120_000).then(() => "running")]);
		if (code !== "running") await Promise.all([outDone, errDone]);
		check("zigmini setup exits 0 after Start", code === 0, { code });
		const labels = launchdLabels();
		check("setup registered the isolated gateway and bridge with launchd", labels.includes(`${PREFIX}.gateway`) && labels.includes(`${PREFIX}.bridge`), labels);
		const before = await waitFor("health with accounts", 180_000, async () => {
			const body = await (await fetch(`${WEB}/api/health`)).json() as { omo?: string; accounts?: { ready?: boolean } };
			return body.omo === "ready" && body.accounts !== undefined ? body : null;
		});
		check("before the sign-in the gateway reports omo ready and accounts.ready false", before.accounts?.ready === false, before);

		const ws = new WebSocket(`ws://127.0.0.1:${web}/ws`);
		ws.onmessage = (event) => frames.push(String(event.data));
		await new Promise<void>((resolve, reject) => {
			ws.onopen = () => resolve();
			ws.onerror = () => reject(new Error("event socket failed"));
		});
		ws.send(JSON.stringify({ type: "hello", data: { client: "qa-wol11", version: "0" } }));
		results.push(await runStep("setup-oauth-sign-in", start, WEB, VAULT, signInStep, root));
		const after = await waitFor("accounts.ready", 60_000, async () => {
			const body = await (await fetch(`${WEB}/api/health`)).json() as { accounts?: { ready?: boolean } };
			return body.accounts?.ready === true ? body : null;
		});
		check("after the fake OAuth sign-in /api/health accounts.ready is true", after.accounts?.ready === true, after.accounts);
		results.push(await runStep("chat", start, WEB, VAULT, chatStep, root));
		ws.close();

		const gateRequests = readFileSync(gateLog, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { path: string; credential: string });
		const chatCredentials = [...new Set(gateRequests.filter((entry) => entry.path.endsWith("/chat/completions")).map((entry) => entry.credential))];
		check("the chat turn reached the fake model with the token the pasted-code login issued", chatCredentials.length > 0 && chatCredentials.every((label) => label.startsWith("access-")), chatCredentials);
		const sinks: [string, string][] = [["setup stdout", setupOut], ["setup stderr", setupErr], ["published events", frames.join("\n")]];
		for (const file of [...everyFile(join(home, "logs")), ...everyFile(join(home, "data"))]) sinks.push([file.slice(home.length + 1), readFileSync(file).toString("latin1")]);
		for (const path of ["/api/accounts", "/api/accounts/status", "/api/accounts/login", "/api/health"]) sinks.push([`GET ${path}`, await (await fetch(`${WEB}${path}`)).text()]);
		const found = sinks.filter(([, text]) => SECRETS.some((value) => text.includes(value))).map(([name]) => name);
		check("the pasted code, the fake key and issued tokens are in no log, event, data file, API answer or setup output", found.length === 0, { sinks: sinks.length, found });
		facts.events = frames.length;
		facts.gateRequests = gateRequests.length;
		pass = results.length === 5 && results.every((step) => step.ok) && checks.every((entry) => entry.pass);
	} catch (error) {
		console.log(`E2E_ERROR ${tilde(String(error instanceof Error ? error.stack ?? error.message : error)).slice(0, 1500)}`);
		for (const file of everyFile(join(home, "logs"))) {
			const tail = readFileSync(file, "utf8").split("\n").filter((line) => !SECRETS.some((value) => line.includes(value))).slice(-25);
			console.log(`E2E_LOG ${basename(file)}\n${tilde(tail.join("\n"))}`);
		}
		console.log(`E2E_SETUP_OUTPUT\n${tilde(`${setupOut}\n${setupErr}`.split("\n").slice(-25).join("\n"))}`);
	} finally {
		const stop = Bun.spawnSync([process.execPath, join(ROOT, "src/cli/main.ts"), "stop", "--uninstall"], { cwd: user, env, stdout: "pipe", stderr: "pipe" });
		facts.stopUninstall = stop.exitCode;
		for (const label of launchdLabels()) Bun.spawnSync(["launchctl", "bootout", `gui/${process.getuid?.() ?? 501}/${label}`]);
		for (const child of children) {
			child.kill("SIGTERM");
			await child.exited;
		}
		vault.stop(true);
		const leftProcesses = Bun.spawnSync(["pgrep", "-fl", root], { stdout: "pipe" }).stdout.toString().trim();
		const origins = JSON.stringify([WEB, ...(setupOrigin === null ? [] : [setupOrigin])]);
		const tabs = await repl(`console.log("LEFT " + (await listBrowserTabs()).filter((entry) => ${origins}.some((origin) => String(entry.url).startsWith(origin))).length);`, tmpdir());
		const cleanup = {
			labels: launchdLabels(), ports: ports.filter(listening), processes: leftProcesses === "" ? [] : leftProcesses.split("\n").map(tilde),
			tabsLeft: /^LEFT (\d+)$/m.exec(tabs.stdout)?.[1] ?? `unreadable (exit ${tabs.exit})`,
		};
		const removable = dirname(root) === SHORT_TMP && basename(root).startsWith("zgw-wol11-");
		if (removable) rmSync(root, { recursive: true, force: true });
		facts.cleanup = { ...cleanup, rootRemoved: removable && !existsSync(root) };
		const cleanOk = cleanup.labels.length === 0 && cleanup.ports.length === 0 && cleanup.processes.length === 0 && cleanup.tabsLeft === "0" && removable && !existsSync(root);
		console.log(`E2E_CLEANUP ${tilde(JSON.stringify(facts.cleanup))}`);
		pass = pass && cleanOk;
		const report = {
			task: "web-onboarding-login todo 11 end-to-end web onboarding", engine: "Aside CLI repl (browser order 1; own tabs closed by each step; no emulation set)",
			pass, steps: results.map(({ stdout: _, ...step }) => step), checks, facts, screenshots: results.flatMap((step) => step.shots), at: new Date().toISOString(),
		};
		writeFileSync(join(OUT, "e2e-report.json"), `${tilde(JSON.stringify(report, null, 2))}\n`);
		console.log(`E2E_RESULT pass=${pass} steps=${results.map((step) => `${step.name}:${step.ok}`).join(",")}`);
	}
	return pass ? 0 : 1;
}

if (import.meta.main) process.exit(await main());
