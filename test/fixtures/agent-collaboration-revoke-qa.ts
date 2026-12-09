import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { seed, type Seed } from "./agent-collaboration-web-seed.ts";
import { startInboxServer } from "./inbox-server.ts";

/**
 * Browser QA of ledger gap T11-A4 (agent-collaboration-292): an open agent editor follows a collaboration target revoked
 * elsewhere (agent.updated). The isolated gateway runs the seeded collaboration (agent-collaboration-web-seed.ts: 요약가 may
 * ask 검토자); one Aside CLI REPL step at 1440x900 dark opens 요약가's editor in its own tab, revokes 검토자 with a same-origin
 * PUT /api/agents/<id> that is not the editor's save (as another tab would), and reads the editor again. It prints
 * `CHECK <json>` and `SHOT <name> <base64 png>` lines and closes its tab. Run it inside the heavy test slot:
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-collaboration-revoke-qa.ts [evidence-dir]
 */
const RUNTIME_SLOT_ENV = ["ZGW_RUNTIME_SLOT", "ZGW_RUNTIME_ENGINE"] as const;
for (const key of RUNTIME_SLOT_ENV) delete process.env[key];

const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/ledger");
mkdirSync(evidenceDir, { recursive: true });
const tilde = (text: string) => process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text;

async function runStep(name: string, code: string) {
	const child = Bun.spawn(["aside", "repl", code], { cwd: evidenceDir, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	const checks: Record<string, unknown>[] = [], shots: string[] = [];
	let error: string | null = exit === 0 ? null : `exit ${exit}: ${tilde(stderr.trim().split("\n").at(-1) ?? "")}`;
	for (const line of stdout.split("\n")) {
		if (line.startsWith("CHECK ")) checks.push(JSON.parse(line.slice(6)));
		else if (line.startsWith("SHOT ")) {
			const [, shot, data] = line.split(" ", 3);
			if (shot && data) { writeFileSync(join(evidenceDir, `${shot}.png`), Buffer.from(data, "base64")); shots.push(`${shot}.png`); }
		} else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11));
	}
	const ok = error === null && checks.length > 0 && checks.every(check => check.pass !== false);
	console.log(`QA_STEP ${name} ok=${ok} shots=${shots.length} checks=${checks.length}${error ? ` error=${error}` : ""}`);
	for (const check of checks) console.log(`QA_CHECK ${name} ${JSON.stringify(check)}`);
	return { name, ok, checks, shots, error };
}

/** The page-side save of another client: 요약가's stored source without 검토자 (and the seeded missing id), as a second tab would PUT it. */
const revokeScript = (seeded: Seed) => `(async () => {
	const path = "/api/agents/" + ${JSON.stringify(seeded.agentA)};
	const detail = await (await fetch(path)).json();
	const drop = new Set(["- " + ${JSON.stringify(seeded.agentB)}, "- deadbeef"]);
	const source = detail.source.split("\\n").filter((line) => !drop.has(line.trim())).join("\\n").replace(/targets:\\n(?![ \\t]*- )/, "targets: []\\n");
	const res = await fetch(path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ source }) });
	return { status: res.status, removed: !source.includes(${JSON.stringify(seeded.agentB)}), error: res.ok ? null : await res.text() };
})()`;

const revokeStep = (web: string, seeded: Seed) => `
const WEB = ${JSON.stringify(web)}, A = ${JSON.stringify(seeded.agentA)}, B = ${JSON.stringify(seeded.agentB)};
const check = (name, pass, detail) => console.log("CHECK " + JSON.stringify({ name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }));
const shot = async (name) => { const buf = await page.screenshot(); console.log("SHOT " + name + " " + Buffer.from(buf instanceof Uint8Array ? buf : Buffer.from(buf)).toString("base64")); };
const until = async (label, expr, timeout = 20000) => page.evaluate("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + JSON.stringify("timeout waiting for " + label) + ")); }, " + timeout + "); })");
const targetRows = () => page.evaluate("[...document.querySelectorAll('#pe-field-collaboration-targets .pe-target')].map((el) => ({ id: el.dataset.agentId, checked: el.querySelector('input').checked, missing: el.classList.contains('missing') }))");
const checkedOf = (rows, id) => rows.find((row) => row.id === id)?.checked ?? null;
let tab = null;
try {
	tab = await openTab(WEB + "/api/health");
	await page.evaluate("localStorage.setItem('zgw.tour.done', '1')");
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.emulateMedia({ colorScheme: "dark" });
	await page.goto(WEB);
	const size = await page.evaluate("({ width: innerWidth, height: innerHeight, dark: matchMedia('(prefers-color-scheme: dark)').matches })");
	check("viewport 1440x900 dark", size.width === 1440 && size.height === 900 && size.dark, size);
	await until("agent list", "document.querySelector('#agent-manage')");
	await page.locator("#agent-manage").first().click();
	await until("agent rows", "document.querySelector('#pe-agent-list [data-act=edit]')");
	await page.evaluate("(() => { const li = [...document.querySelectorAll('#pe-agent-list li')].find((row) => row.textContent.includes('요약가')); li.querySelector('[data-act=edit]').click(); return true; })()");
	await until("targets row", "document.querySelector('#pe-field-collaboration-targets .pe-target')");
	const before = await targetRows();
	check("the open editor shows 검토자 as a checked target before the change", checkedOf(before, B) === true, before);
	// Another client (a second tab) saves 요약가 without 검토자; the open editor's own state is never used for this request.
	const revoked = await page.evaluate(${JSON.stringify(revokeScript(seeded))});
	check("the revoke elsewhere was saved by the gateway", revoked.status === 200 && revoked.removed, revoked);
	let followed = true;
	try { await until("editor follows the revoke", "(() => { const row = document.querySelector('#pe-field-collaboration-targets .pe-target[data-agent-id=\\"' + " + JSON.stringify(B) + " + '\\"] input'); return row && !row.checked; })()", 15000); }
	catch { followed = false; }
	const after = await targetRows();
	const status = await page.evaluate("document.querySelector('.agents-status')?.textContent ?? ''");
	await page.evaluate("(() => { document.getElementById('pe-field-collaboration-targets')?.scrollIntoView({ block: 'center' }); return true; })()");
	await shot("desktop-1440-dark-editor-after-revoke");
	check("after agent.updated the open editor no longer shows the revoked 검토자 as a target", followed && checkedOf(after, B) === false, { after, status });
	check("the editor says it reloaded the saved definition", status.includes("다른 곳에서 바뀌어"), status);
	const overflow = await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1 || document.getElementById('pe-form').scrollWidth > document.getElementById('pe-form').clientWidth + 1");
	check("nothing overflows at 1440 after the reload", !overflow);
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ message: error?.message ?? String(error) }));
} finally {
	if (tab) await closeTab(tab).catch(() => {});
}
`;

const seedBox: { value: Seed | null } = { value: null };
const server = await startInboxServer({ agentsOpen: true, prepare: (harness, dataDir) => { seedBox.value = seed(harness.home, dataDir, join(harness.sessionDir, "zgw-main.jsonl"), harness.sessionDir); } });
const results: Awaited<ReturnType<typeof runStep>>[] = [];
let cleanup: Record<string, unknown> = {};
try {
	const seeded = seedBox.value;
	if (!seeded) throw new Error("seed_missing");
	// localhost, not 127.0.0.1: the operator's gateway at 127.0.0.1:8700 shares host-scoped cookies with the same browser.
	const web = server.webUrl.replace("127.0.0.1", "localhost");
	const language = await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", body: JSON.stringify({ language: "ko" }), headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000) });
	console.log(`REVOKE_QA_READY language=${language.status}`);
	results.push(await runStep("desktop-1440-dark-revoke", revokeStep(web, seeded)));
	const pass = results.every(step => step.ok);
	writeFileSync(join(evidenceDir, "checks.json"), `${tilde(JSON.stringify({ gap: "T11-A4", engine: "Aside CLI repl (browser order 1), own tab closed in its step",
		viewport: [1440, 900], colorScheme: "dark", pass, steps: results, at: new Date().toISOString() }, null, 2))}\n`);
	console.log(`REVOKE_QA_RESULT pass=${pass}`);
} finally {
	let stopError: string | null = null;
	try { await server.stop(); } catch (error) { stopError = tilde(error instanceof Error ? error.message : String(error)); }
	cleanup = { gatewayStopped: stopError === null, stopError, tabs: "the step closed its own tab in finally", overrides: "viewport and colour scheme are per tab and ended with it", at: new Date().toISOString() };
	writeFileSync(join(evidenceDir, "cleanup.json"), `${JSON.stringify(cleanup, null, 2)}\n`);
	console.log(`REVOKE_QA_STOPPED ${JSON.stringify(cleanup)}`);
}
process.exit(results.length === 1 && results.every(step => step.ok) ? 0 : 1);
