/**
 * F3 fix (agent-collaboration-292, gap/f3fix-56c69b17) live-engine browser QA of D1: the real gateway process
 * (test/fixtures/inbox-server.ts), the real bridge and the pinned OMO with the repo's scripted fake provider
 * (test/fixtures/agent-collaboration-gaps-model.ts), driven through the Aside CLI REPL (browser order 1). One step on the
 * desktop size (1440x900, dark): the owner types a start token into main's real composer, the card appears, the page's
 * listing route is then blocked, and the same tab's card must still reach "completed" with the result text - only the live
 * frames can do that. The tab is opened and closed by the step; a fresh tab is measured before and after as the viewport
 * reference. Evidence-only driver: it lives under .omo/evidence and edits no source, test or doc.
 *   env -i HOME=... PATH=... perl -e 'alarm shift; exec @ARGV' 1800 bun run heavy test -- bun <this file> <evidence-dir>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { omoAi } from "../../../../../src/engine/omo-ai.ts";
import { omoUnderTest } from "../../../../../test/contract/harness.ts";
import { startInboxServer } from "../../../../../test/fixtures/inbox-server.ts";

const ROOT = resolve(import.meta.dir, "../../../../..");
for (const key of ["ZGW_RUNTIME_SLOT", "ZGW_RUNTIME_ENGINE"]) delete process.env[key];
const evidenceDir = resolve(process.argv[2] ?? join(import.meta.dir, ".."));
mkdirSync(evidenceDir, { recursive: true });

const tilde = (text: string) => process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text;

interface StepResult { readonly name: string; readonly ok: boolean; readonly checks: Record<string, unknown>[]; readonly shots: string[]; readonly error: string | null; readonly ms: number }

async function runStep(name: string, code: string): Promise<StepResult> {
	const started = performance.now();
	const child = Bun.spawn(["aside", "repl", code], { cwd: evidenceDir, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	const exit = await child.exited;
	const checks: Record<string, unknown>[] = [], shots: string[] = [];
	let error: string | null = exit === 0 ? null : `exit ${exit}: ${tilde(stderr.trim().split("\n").at(-1) ?? "")}`;
	for (const line of stdout.split("\n")) {
		if (line.startsWith("CHECK ")) {
			try { checks.push(JSON.parse(line.slice(6))); } catch { checks.push({ raw: line.slice(6, 300) }); }
		} else if (line.startsWith("SHOT ")) {
			const [, shot, data] = line.split(" ", 3);
			if (shot && data) { writeFileSync(join(evidenceDir, `${shot}.png`), Buffer.from(data, "base64")); shots.push(`${shot}.png`); }
		} else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11));
	}
	if (!error && /\[error/.test(stdout)) error = tilde(stdout.split("\n").filter(line => /error/i.test(line)).join(" | ").slice(0, 500));
	const ok = error === null && checks.length > 0 && checks.every(check => check.pass !== false);
	console.log(`QA_STEP ${name} ok=${ok} shots=${shots.length} checks=${checks.length} ms=${Math.round(performance.now() - started)}${error ? ` error=${error}` : ""}`);
	for (const check of checks) console.log(`QA_CHECK ${name} ${tilde(JSON.stringify(check))}`);
	return { name, ok, checks, shots, error, ms: Math.round(performance.now() - started) };
}

const LISTING = "/api/agent-collaboration/requests";
const helpers = (webUrl: string) => `
const WEB = ${JSON.stringify(webUrl)};
const checks = [];
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; checks.push(row); console.log("CHECK " + JSON.stringify(row)); };
const note = (name, detail) => console.log("CHECK " + JSON.stringify({ name, pass: true, detail }));
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : Buffer.from(buf); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const q = (selector) => JSON.stringify(selector);
const shown = (selector) => "(() => { const el = document.querySelector(" + q(selector) + "); return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const untilOnce = (name, expr, timeout) => page.evaluate("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, {subtree:true, childList:true, attributes:true, characterData:true}); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + JSON.stringify("timeout waiting for " + name) + ")); }, " + timeout + "); })");
const until = async (name, expr, timeout = 20000) => { const deadline = Date.now() + timeout; for (;;) { const slice = Math.min(8000, deadline - Date.now()); if (slice <= 0) throw new Error("timeout waiting for " + name); try { await untilOnce(name, expr, slice); return; } catch (error) { if (!String(error?.message ?? error).includes("timeout waiting for")) throw error; } } };
const visible = (selector, timeout) => until("visible " + selector, shown(selector), timeout);
const sizeOf = () => page.evaluate("({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio, dark: matchMedia('(prefers-color-scheme: dark)').matches, host: location.host })");
const cardOf = (id) => ".collaboration-card[data-request-id=" + JSON.stringify(id) + "]";
const stateOf = (id) => "document.querySelector(" + q(cardOf(id)) + ")?.dataset.state";
const untilState = (id, states, timeout) => until("card " + id.slice(0, 8) + " in " + states.join("|"), JSON.stringify(states) + ".includes(" + stateOf(id) + ")", timeout);
const untilKind = (id) => until("kind of " + id.slice(0, 8), "document.querySelectorAll(" + q(cardOf(id) + " .collab-kind") + ").length === 1", 20000);
const cardFacts = () => page.evaluate(${JSON.stringify(`[...document.querySelectorAll('.collaboration-card')].map((el) => ({ id: el.dataset.requestId, stateKey: el.dataset.state, state: el.querySelector('.collab-state')?.textContent ?? '', kind: el.querySelector('.collab-kind')?.textContent ?? '', title: el.querySelector('.collab-title')?.textContent ?? '', parties: el.querySelector('.collab-parties')?.textContent ?? '', result: el.querySelector('.collab-result .collab-text')?.textContent ?? null, notes: [...el.querySelectorAll('.collab-note')].map((n) => n.textContent), cancel: el.querySelectorAll('[data-action=collaboration-cancel]').length, recheck: el.querySelectorAll('[data-action=collaboration-recheck]').length, files: el.querySelectorAll('[data-artifact-id]').length }))`)});
const instrument = () => page.evaluate("(() => { if (window.__qa) return 'already'; const qa = window.__qa = { marker: 'F3FIX-' + Date.now(), listing: [], blockListing: false, blocked: 0 }; const realFetch = window.fetch.bind(window); window.fetch = async (input, init) => { const url = typeof input === 'string' ? input : (input?.url ?? String(input)); const method = (init?.method ?? 'GET').toUpperCase(); if (method === 'GET' && url.startsWith(" + q(${JSON.stringify(LISTING)}) + ")) { if (qa.blockListing) { qa.blocked += 1; throw new TypeError('QA: listing blocked'); } qa.listing.push({ url, at: Date.now() }); } return realFetch(input, init); }; return 'installed'; })()");
const qaState = () => page.evaluate("({ marker: window.__qa?.marker ?? null, listing: window.__qa?.listing ?? [], blocked: window.__qa?.blocked ?? 0, navigations: performance.getEntriesByType('navigation').map((e) => e.type), online: navigator.onLine })");
const send = async (value) => { await page.locator("#input").fill(value); await page.locator("#send").first().click(); };
const newCard = async (before, timeout) => { await until("a new card", "document.querySelectorAll('.collaboration-card').length >= " + (before.length + 1), timeout); const facts = await cardFacts(); return facts.find((f) => !before.some((b) => b.id === f.id)); };
let tab = null;
`;

const open = (width: number, height: number, colorScheme: "light" | "dark") => `
try {
	tab = await openTab(WEB + "/api/health");
	await page.evaluate("localStorage.setItem('zgw.tour.done', '1')");
	let viewport = "set";
	try { await page.setViewportSize({ width: ${width}, height: ${height} }); } catch (error) { viewport = "unsupported: " + (error?.message ?? error); }
	let scheme = "set";
	try { await page.emulateMedia({ colorScheme: ${JSON.stringify(colorScheme)} }); } catch (error) { scheme = "unsupported: " + (error?.message ?? error); }
	await page.goto(WEB);
	const size = await sizeOf();
	check("viewport ${width}x${height} ${colorScheme}", size.width === ${width} && size.height === ${height} && size.dark === ${colorScheme === "dark"}, { requested: [${width}, ${height}], viewport, scheme, size });
	await visible("#composer");
`;

const finish = `
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\\n").slice(0, 4) }));
} finally {
	if (tab) await closeTab(tab).catch(() => {});
}
console.log("CHECKS " + checks.length);
`;

const reference = (h: string, name: string) => `${h}
try {
	tab = await openTab(WEB + "/api/health");
	const size = await sizeOf();
	check(${JSON.stringify(name)}, size.width > 0 && size.height > 0, size);
${finish}`;

/** The one D1 step: typed start, card appears, listing route blocked, the same tab reaches completed with the result text. */
const liveStep = (h: string, token: string, agentName: string, resultText: string) => `${h}${open(1440, 900, "dark")}
	check("the observation hooks are installed", (await instrument()) === "installed");
	const before = await cardFacts();
	await send(${JSON.stringify(token)});
	const fresh = await newCard(before, 60000);
	const ID = fresh.id;
	note("D1 id", { requestId: ID, firstState: fresh.stateKey, firstStateText: fresh.state, cards: before.length + 1 });
	check("D1 main: the typed start created exactly one new sent card", fresh && fresh.title === "보낸 협업 요청" && (await cardFacts()).filter((f) => f.id === ID).length === 1, { fresh });
	await untilKind(ID);
	await shot("F3fix-D1-desktop-dark-main-live-started");
	const listed = await cardFacts();
	const started = listed.find((f) => f.id === ID);
	await page.evaluate("window.__qa.blockListing = true");
	const stateAtBlock = started?.stateKey ?? null;
	await untilState(ID, ["completed"], 75000);
	const facts = await cardFacts();
	const card = facts.find((f) => f.id === ID);
	const qa = await qaState();
	check("D1 main: the same tab's card went to completed with the result text while the listing route was blocked, so only live frames did it; one card; no navigation since the page loaded", card?.stateKey === "completed" && card?.result === ${JSON.stringify(resultText)} && card?.cancel === 0 && facts.filter((f) => f.id === ID).length === 1 && qa.marker && qa.marker.startsWith("F3FIX-") && qa.navigations.length === 1 && qa.navigations[0] === "navigate", { stateAtBlock, card, qa: { marker: qa.marker, listingCallsBeforeBlock: qa.listing.length, blockedListingCalls: qa.blocked, navigations: qa.navigations } });
	check("D5 main: the sent card names its recipient", Boolean(card?.parties?.includes("받는 쪽 " + ${JSON.stringify(agentName)})), { parties: card?.parties });
	await shot("F3fix-D1-desktop-dark-main-live-completed");
${finish}`;

const engine = (bin: string): Record<string, unknown> => {
	const pin = omoAi.pinnedVersion();
	const out = Bun.spawnSync([bin, "--version"]).stdout.toString();
	const m = /omo\s+(\S+)\s+\(engine:\s*senpi\s+([^)\s]+)\)/.exec(out);
	return { bin: tilde(bin), omo: m?.[1] ?? null, senpi: m?.[2] ?? null, pin, pinned: m?.[1] === pin || (m?.[1] ?? "").startsWith(`${pin}-`) };
};

const RESULT_TEXT = "요약: 세 문장 요약을 마쳤습니다.";
const omoBin = omoUnderTest();
const server = await startInboxServer({ modelFixture: join(ROOT, "test/fixtures/agent-collaboration-gaps-model.ts"), omoBin, env: { ZGW_OMO_PERMISSION_PRESET: "full-access" } });
const browserUrl = server.webUrl.replace("127.0.0.1", "localhost");
const api = async (path: string, method = "GET", body?: unknown) => fetch(`${server.webUrl}${path}`, { method, signal: AbortSignal.timeout(15_000),
	...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
const results: StepResult[] = [];
let cleanup: Record<string, unknown> = {};
try {
	await api("/api/settings/language", "PUT", { language: "ko" });
	const created = await api("/api/agents", "POST", { source: "---\nname: 요약가\ndescription: 올린 문서를 요약합니다\nrules: {gateway: false, install: false}\n---\nACTOR_MARK=D\nF3 fix live fixture agent.\n" });
	const agent = await created.json() as { id?: string; convId?: string };
	if (created.status !== 201 || typeof agent.id !== "string") throw new Error(`agent_create_${created.status}`);
	const script = {
		"main:Q1F3LIVE": [{ name: "zgw_agent_request", arguments: { agentId: agent.id, kind: "task", text: "올린 브리핑을 세 문장으로 요약해 주세요." } }],
		"D:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: RESULT_TEXT } }],
		"main:reply": [{ text: "회신을 확인했습니다." }],
	};
	const scripted = await fetch(`${server.harness.fakeModelUrl}/__script`, { method: "POST", body: JSON.stringify(script), signal: AbortSignal.timeout(10_000) });
	if (!scripted.ok) throw new Error(`script_${scripted.status}`);
	const h = helpers(browserUrl);
	results.push(await runStep("reference-before", reference(h, "reference tab before")));
	results.push(await runStep("D1-live", liveStep(h, "Q1F3LIVE", "요약가", RESULT_TEXT)));
	results.push(await runStep("reference-after", reference(h, "reference tab after")));
	const before = results[0]?.checks[0]?.detail as { width: number; height: number } | undefined;
	const after = results.at(-1)?.checks[0]?.detail as { width: number; height: number } | undefined;
	const reset = Boolean(before && after && before.width === after.width && before.height === after.height);
	console.log(`QA_VIEWPORT_RESET pass=${reset} ${JSON.stringify({ before, after })}`);
	const observations = await fetch(`${server.harness.fakeModelUrl}/__observations`, { signal: AbortSignal.timeout(10_000) }).then(res => res.json()).catch(error => ({ error: tilde(String(error)) }));
	const listing = await api("/api/agent-collaboration/requests?conv=main").then(res => res.json()).catch(error => ({ error: tilde(String(error)) }));
	const pass = results.every(step => step.ok) && reset;
	const report = {
		task: "agent-collaboration-292 F3 fix (gap/f3fix-56c69b17) D1 live-engine browser QA: real gateway + real bridge + OMO + scripted fake provider; owner-typed start token in the real composer",
		engine: "Aside CLI repl (browser order 1); own tabs only, each closed in its step; aside guide repl read first",
		browser: { url: browserUrl, host: "localhost", why: "the agent-tool client cookie is host-scoped; 127.0.0.1 would share it with the operator's gateway in the same browser" },
		widths: { desktop: [1440, 900] }, colorSchemes: ["dark"], omo: engine(omoBin), model: "test/fixtures/agent-collaboration-gaps-model.ts (scripted; only inference is scripted)",
		agent: { id: agent.id, convId: agent.convId }, script, pass, viewportReset: { pass: reset, before, after }, steps: results, model_observations: observations, listing, at: new Date().toISOString(),
	};
	writeFileSync(join(evidenceDir, "checks.json"), `${tilde(JSON.stringify(report, null, 2))}\n`);
	console.log(`F3FIX_LIVE_RESULT pass=${pass} steps=${results.map(step => `${step.name}:${step.ok}`).join(",")}`);
} finally {
	const pid = server.gatewayPid;
	let stopError: string | null = null;
	try { await server.stop(); } catch (error) { stopError = tilde(error instanceof Error ? error.message : String(error)); }
	cleanup = { gatewayPid: pid, gatewayStopped: stopError === null, stopError, tabs: "each step closed its own tab in finally",
		overrides: "viewport and colour scheme are per tab and end with it; a fresh tab was measured before and after", tempRoot: "the inbox server removed its own temp root on stop (existing helper)", at: new Date().toISOString() };
	writeFileSync(join(evidenceDir, "cleanup.json"), `${JSON.stringify(cleanup, null, 2)}\n`);
	console.log(`F3FIX_LIVE_STOPPED ${JSON.stringify(cleanup)}`);
}
process.exit(results.length > 0 && results.every(step => step.ok) ? 0 : 1);
