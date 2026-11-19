import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { startInboxServer } from "../../../../test/fixtures/inbox-server.ts";

/**
 * Plan row 5 (A integration) real-surface check on the merged tree (feature 6e30fae2 + dev). An isolated gateway with the
 * fake model (startInboxServer: temp home, free ports, never 8700) is driven through the Aside CLI REPL (browser order 1).
 * Each combination (en/ko x 1280/390 x light/dark) is one `aside repl` call that opens its own tab, captures the main
 * header, the designated agent header, the undesignated agent header and the editor model list, and closes the tab.
 * Run inside the heavy test slot:
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun <this file> <evidence-dir>
 */
const evidenceDir = resolve(process.argv[2] ?? "task5-int-ui");
mkdirSync(evidenceDir, { recursive: true });

const tilde = (text: string) => (process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text);

interface StepResult { name: string; ok: boolean; checks: Record<string, unknown>[]; shots: string[]; error: string | null; ms: number }

async function runStep(name: string, code: string): Promise<StepResult> {
	const started = performance.now();
	const child = Bun.spawn(["aside", "repl", code], { cwd: evidenceDir, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	const exit = await child.exited;
	const checks: Record<string, unknown>[] = [];
	const shots: string[] = [];
	let error: string | null = exit === 0 ? null : `exit ${exit}: ${tilde(stderr.trim().split("\n").at(-1) ?? "")}`;
	for (const line of stdout.split("\n")) {
		if (line.startsWith("CHECK ")) {
			try { checks.push(JSON.parse(line.slice(6))); } catch { checks.push({ raw: line.slice(6, 300) }); }
		} else if (line.startsWith("SHOT ")) {
			const [, shot, data] = line.split(" ", 3);
			if (shot && data) {
				writeFileSync(join(evidenceDir, `${shot}.png`), Buffer.from(data, "base64"));
				shots.push(`${shot}.png`);
			}
		} else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11));
	}
	const ok = error === null && checks.length > 0 && checks.every((check) => check.pass !== false);
	console.log(`QA_STEP ${name} ok=${ok} shots=${shots.length} checks=${checks.length}${error ? ` error=${error}` : ""}`);
	for (const check of checks) console.log(`QA_CHECK ${name} ${JSON.stringify(check)}`);
	return { name, ok, checks, shots, error, ms: Math.round(performance.now() - started) };
}

type Combo = { lang: "en" | "ko"; width: number; height: number; scheme: "light" | "dark" };
type Fixture = { designated: { convId: string; agentId: string; name: string; model: { provider: string; id: string; name: string } }; plain: { convId: string; agentId: string; name: string } };

const LABELS = {
	en: { designated: "(designated model)", follow: "Follow global model" },
	ko: { designated: "(지정모델)", follow: "전역 모델 따르기" },
};

function step(webUrl: string, fx: Fixture, c: Combo, mainBaseline: string): string {
	const tag = `${c.lang}-${c.width}-${c.scheme}`;
	const L = LABELS[c.lang];
	const mobile = c.width < 600;
	return `
const WEB = ${JSON.stringify(webUrl)};
const FX = ${JSON.stringify(fx)};
const checks = [];
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; checks.push(row); console.log("CHECK " + JSON.stringify(row)); };
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const q = (s) => JSON.stringify(s);
const shown = (s) => "(() => { const el = document.querySelector(" + q(s) + "); return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const until = async (name, expr, timeout = 20000) => { await page.evaluate("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, {subtree:true, childList:true, attributes:true, characterData:true}); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + JSON.stringify("timeout waiting for " + name) + ")); }, " + timeout + "); })") };
const visible = (s, t) => until("visible " + s, shown(s), t);
const click = async (s) => page.locator(s).first().click();
const header = () => page.evaluate("(() => { const sel = document.getElementById('model-select'); const des = document.getElementById('model-designated'); const pen = document.getElementById('model-pending'); return { options: [...sel.options].map((o) => ({ text: o.textContent, value: o.value, disabled: o.disabled, group: o.parentElement?.tagName === 'OPTGROUP' ? o.parentElement.label : null })), value: sel.value, disabled: sel.disabled, designatedShown: !des.hidden && des.getClientRects().length > 0, designatedText: des.textContent, pendingShown: !pen.hidden, pendingText: pen.textContent, selectVisible: sel.getClientRects().length > 0, overflow: document.documentElement.scrollWidth > innerWidth + 1 }; })()");
const ready = (expected) => "(() => { const sel = document.getElementById('model-select'); return sel && sel.options.length > 0 && ![...sel.options].some((o) => /Loading models|모델 불러오는 중/.test(o.textContent)) && " + expected + "; })()";
const openConv = async (conv, agent) => {
	if (${mobile}) {
		await click("#toggle-agents");
		await visible("#pe-agent-list li[data-agent=" + q(agent) + "] [data-act=open]");
		await click("#pe-agent-list li[data-agent=" + q(agent) + "] [data-act=open]");
	} else {
		await visible("#agent-list li[data-conv=" + q(conv) + "]");
		await click("#agent-list li[data-conv=" + q(conv) + "]");
	}
	await visible("#agent-head");
};
let tab = null;
try {
	tab = await openTab(WEB + "/api/health");
	await page.evaluate("localStorage.setItem('zgw.tour.done', '1')");
	let scheme = "unsupported";
	try { await page.emulateMedia({ colorScheme: ${JSON.stringify(c.scheme)} }); scheme = "set"; } catch (error) { scheme = "unsupported: " + (error?.message ?? error); }
	await page.goto(WEB);
	let viewport = "unsupported";
	try { await page.setViewportSize({ width: ${c.width}, height: ${c.height} }); viewport = "set"; } catch (error) { viewport = "unsupported: " + (error?.message ?? error); }
	const size = await page.evaluate("[innerWidth, innerHeight, matchMedia('(prefers-color-scheme: dark)').matches, document.documentElement.lang]").catch(() => null);
	check("viewport, scheme and language", size && Math.abs(size[0] - ${c.width}) <= 20 && size[2] === ${c.scheme === "dark"} && String(size[3]).startsWith(${JSON.stringify(c.lang)}), { requested: [${c.width}, ${c.height}, ${JSON.stringify(c.scheme)}, ${JSON.stringify(c.lang)}], viewport, scheme, size });
	await visible("#composer");

	// 1. main header: unchanged global picker, no designated label, no follow-global entry.
	await until("main models", ready("!document.getElementById('model-select').disabled"), 30000);
	const main = await header();
	check("main header: enabled global picker, no designated label, no follow-global entry, same options as baseline", !main.disabled && !main.designatedShown && !main.options.some((o) => o.value === "follow-global") && JSON.stringify(main.options.map((o) => o.value)) === ${JSON.stringify(mainBaseline)}, main);
	await shot("task5-int-main-header-${tag}");

	// 2. designated agent: locked picker with its model and the designated label.
	await openConv(FX.designated.convId, FX.designated.agentId);
	await until("designated header", ready("document.getElementById('model-designated').hidden === false"), 30000);
	const des = await header();
	check("designated agent header: locked, shows its model and " + ${JSON.stringify(L.designated)}, des.disabled && des.designatedShown && des.designatedText === ${JSON.stringify(L.designated)} && des.options.length === 1 && des.value === FX.designated.model.provider + "/" + FX.designated.model.id && des.options[0].text === FX.designated.model.name && !des.overflow, des);
	await shot("task5-int-designated-header-${tag}");

	// 3. undesignated agent: changeable picker that offers the follow-global entry and selects it.
	await openConv(FX.plain.convId, FX.plain.agentId);
	await until("undesignated header", ready("[...document.getElementById('model-select').options].some((o) => o.value === 'follow-global')"), 30000);
	const plain = await header();
	const follow = plain.options.find((o) => o.value === "follow-global");
	check("undesignated agent header: no designated label, " + ${JSON.stringify(L.follow)} + " offered and selected", !plain.designatedShown && follow && follow.text === ${JSON.stringify(L.follow)} && plain.value === "follow-global" && plain.options.filter((o) => o.group).length > 0 && !plain.overflow, plain);
	await shot("task5-int-undesignated-header-${tag}");

	// 4. editor of the undesignated agent: one provider-grouped model list; choosing a model sets the provider by itself.
	if (${mobile}) { await click("#toggle-agents"); } else { await click("#agent-manage"); }
	await visible("#pe-agent-list li[data-agent=" + q(FX.plain.agentId) + "] [data-act=edit]");
	await click("#pe-agent-list li[data-agent=" + q(FX.plain.agentId) + "] [data-act=edit]");
	await visible("#pe-field-model");
	await until("editor model list", "document.querySelectorAll('#pe-field-model optgroup option').length > 0", 30000);
	const editor = await page.evaluate("(() => { const sel = document.getElementById('pe-field-model'); return { tag: sel.tagName, groups: [...sel.querySelectorAll('optgroup')].map((g) => ({ label: g.label, options: [...g.querySelectorAll('option')].map((o) => o.value) })), providerInputs: document.querySelectorAll('#pe-field-model-provider, #pe-field-model-modelId').length, value: sel.value, overflow: document.documentElement.scrollWidth > innerWidth + 1 }; })()");
	const pick = FX.designated.model.provider + "/" + FX.designated.model.id;
	await page.locator("#pe-field-model").first().selectOption(pick);
	const preview = await page.evaluate("(() => { const src = document.getElementById('pe-body')?.value ?? ''; return { value: document.getElementById('pe-field-model').value }; })()");
	check("editor model list: one select grouped by provider, no typed provider/model inputs, a choice keeps the provider/id pair", editor.tag === "SELECT" && editor.groups.length > 0 && editor.groups.every((g) => g.options.every((v) => v.includes("/"))) && editor.providerInputs === 0 && preview.value === pick && !editor.overflow, { editor, after: preview });
	await shot("task5-int-editor-model-list-${tag}");
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\\n").slice(0, 4) }));
} finally {
	if (tab) await closeTab(tab).catch(() => {});
}
console.log("CHECKS " + checks.length);
`;
}

const server = await startInboxServer({});
const results: StepResult[] = [];
let report: Record<string, unknown> = {};
try {
	const api = async (path: string, init: RequestInit = {}) => {
		const res = await fetch(`${server.webUrl}${path}`, { ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(15_000) });
		return { status: res.status, body: await res.json().catch(() => null) as any };
	};
	const model = await api("/api/model");
	const options = model.body?.options ?? [];
	if (options.length === 0) throw new Error(`no_model_options:${JSON.stringify(model)}`);
	const chosen = options[0];
	const created1 = await api("/api/agents", { method: "POST", body: JSON.stringify({ source: `---\nname: Designated QA\ndescription: Plan row 5 integration fixture with a designated model\nmodel: { provider: ${chosen.provider}, modelId: ${chosen.id} }\n---\nIntegration fixture.\n` }) });
	const created2 = await api("/api/agents", { method: "POST", body: JSON.stringify({ source: "---\nname: Global QA\ndescription: Plan row 5 integration fixture without a model\n---\nIntegration fixture.\n" }) });
	const list = await api("/api/agents");
	const row = (name: string) => (list.body as any[]).find((r) => r.name === name);
	const d = row("Designated QA"), p = row("Global QA");
	const fx: Fixture = {
		designated: { convId: d.convId, agentId: d.agentId ?? d.id, name: d.name, model: { provider: chosen.provider, id: chosen.id, name: chosen.name } },
		plain: { convId: p.convId, agentId: p.agentId ?? p.id, name: p.name },
	};
	const scopedD = await api(`/api/model?conv=${encodeURIComponent(fx.designated.convId)}`);
	const scopedP = await api(`/api/model?conv=${encodeURIComponent(fx.plain.convId)}`);
	const mainBaseline = JSON.stringify(options.map((o: any) => `${o.provider}/${o.id}`));
	console.log(`UI_QA_READY ${JSON.stringify({ webUrl: server.webUrl, created: [created1.status, created2.status], fx, scoped: [scopedD.body?.source, scopedP.body?.source] })}`);
	for (const lang of ["en", "ko"] as const) {
		const set = await api("/api/settings/language", { method: "PUT", body: JSON.stringify({ language: lang }) });
		if (set.status !== 200) throw new Error(`language_${lang}_${set.status}`);
		for (const [width, height] of [[1280, 900], [390, 844]] as const) {
			for (const scheme of ["light", "dark"] as const) {
				const combo = { lang, width, height, scheme };
				results.push(await runStep(`${lang}-${width}-${scheme}`, step(server.webUrl, fx, combo, mainBaseline)));
			}
		}
	}
	const mainAfter = await api("/api/model");
	const pass = results.length === 8 && results.every((r) => r.ok);
	report = {
		task: "plan row 5 A integration real-surface check", engine: "Aside CLI repl (browser order 1)", gateway: "startInboxServer isolated home, free ports (never 8700), fake model",
		pass, fixture: fx, scoped: { designated: scopedD.body, plain: scopedP.body }, mainBefore: model.body, mainAfter: mainAfter.body, steps: results, at: new Date().toISOString(),
	};
	writeFileSync(join(evidenceDir, "report.json"), `${tilde(JSON.stringify(report, null, 2))}\n`);
	console.log(`UI_QA_RESULT pass=${pass} steps=${results.map((r) => `${r.name}:${r.ok}`).join(",")}`);
} finally {
	await server.stop();
	console.log("UI_QA_STOPPED");
}
process.exit(results.length === 8 && results.every((r) => r.ok) ? 0 : 1);
