import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// F3 tree A: bun qa-a.ts <ready.json> <out-dir>; drives the running isolated gateway through `aside repl`, one tab per combo.
const ready = JSON.parse(readFileSync(resolve(process.argv[2]!), "utf8"));
const out = resolve(process.argv[3] ?? "F3");
mkdirSync(out, { recursive: true });
const WEB: string = ready.webUrl;
const fx = ready.fixtures;
const FX = {
	D: { conv: fx["F3 Designated"].convId, agent: fx["F3 Designated"].agentId },
	P: { conv: fx["F3 Plain"].convId, agent: fx["F3 Plain"].agentId },
	P2: { conv: fx["F3 Plain Two"].convId, agent: fx["F3 Plain Two"].agentId },
	O: { conv: fx["F3 Outside"].convId, agent: fx["F3 Outside"].agentId },
};
const tilde = (text: string) => (process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text);
const LABELS = { en: { designated: "(designated model)", follow: "Follow global model" }, ko: { designated: "(지정모델)", follow: "전역 모델 따르기" } };

const HOOK = `(() => { if (window.__f3) return; const orig = window.fetch.bind(window); window.__f3 = { log: [], rules: [], holds: {} };
window.fetch = async (input, init = {}) => { const url = typeof input === 'string' ? input : input.url; const method = String(init.method || 'GET').toUpperCase();
 const e = { t: Math.round(performance.now()), method, url, body: typeof init.body === 'string' ? init.body.slice(0, 3000) : null, status: null, injected: null }; window.__f3.log.push(e);
 const rule = window.__f3.rules.find((r) => r.method === method && new RegExp(r.url).test(url));
 if (rule && rule.action === 'status503') { e.status = 503; e.injected = '503'; return new Response(JSON.stringify({ error: 'f3_injected_unavailable' }), { status: 503, headers: { 'content-type': 'application/json' } }); }
 const res = await orig(input, init); e.status = res.status;
 if (rule && rule.action === 'empty') { const b = await res.clone().json(); b.options = []; e.injected = 'empty'; return new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } }); }
 if (rule && rule.action === 'alt') { const b = await res.clone().json(); b.options = [...b.options, { provider: 'alt', id: 'fake-1', name: 'fake-1' }]; e.injected = 'alt'; return new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } }); }
 if (rule && rule.action === 'hold') { e.injected = 'hold:' + rule.key; window.__f3.rules = window.__f3.rules.filter((x) => x !== rule); const h = window.__f3.holds[rule.key] = { released: false }; await new Promise((r) => { h.release = r; }); h.released = true; e.releasedAt = Math.round(performance.now()); }
 return res; }; })()`;

function step(c: { lang: "en" | "ko"; width: number; height: number; scheme: "light" | "dark" }): string {
	const tag = `${c.lang}-${c.width}-${c.scheme}`;
	const L = LABELS[c.lang];
	const mobile = c.width < 600;
	return `
const WEB = ${JSON.stringify(WEB)}; const FX = ${JSON.stringify(FX)}; const L = ${JSON.stringify(L)}; const MOBILE = ${mobile};
const checks = [];
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; checks.push(row); console.log("CHECK " + JSON.stringify(row)); };
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const q = (s) => JSON.stringify(s);
const ev = async (expr) => JSON.parse(await page.evaluate("JSON.stringify(" + expr + ")"));
const until = async (name, expr, timeout = 15000) => { await page.evaluate("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, {subtree:true, childList:true, attributes:true, characterData:true}); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + JSON.stringify("timeout waiting for " + name) + ")); }, " + timeout + "); })") };
const shownE = (s) => "(() => { const el = document.querySelector(" + q(s) + "); return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const visible = (s, t) => until("visible " + s, shownE(s), t);
const click = async (s) => page.locator(s).first().click();
const frames = () => page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))))");
const header = () => ev("(() => { const sel = document.getElementById('model-select'); const des = document.getElementById('model-designated'); const pen = document.getElementById('model-pending'); return { conv: (document.getElementById('agent-head') && !document.getElementById('agent-head').hidden) ? document.getElementById('agent-head').textContent.replace(/\\\\s+/g, ' ').trim().slice(0, 80) : 'main', options: [...sel.options].map((o) => ({ text: o.textContent, value: o.value, disabled: o.disabled, group: o.parentElement?.tagName === 'OPTGROUP' ? o.parentElement.label : null })), value: sel.value, disabled: sel.disabled, designatedShown: !des.hidden && des.getClientRects().length > 0, designatedText: des.textContent, pendingShown: !pen.hidden, pendingText: pen.textContent, overflow: document.documentElement.scrollWidth > innerWidth + 1 }; })()");
const loaded = (expected) => "(() => { const sel = document.getElementById('model-select'); return sel && sel.options.length > 0 && ![...sel.options].some((o) => /Loading models|모델 불러오는 중/.test(o.textContent)) && " + expected + "; })()";
const writes = () => ev("window.__f3.log.filter((e) => e.method !== 'GET' && /^\\\\/api\\\\/model/.test(e.url)).map((e) => ({ method: e.method, url: e.url, body: e.body, status: e.status }))");
const agentHead = (name) => "(() => { const h = document.getElementById('agent-head'); return h && !h.hidden && h.textContent.includes(" + q(name) + "); })()";
const openConv = async (conv, agent) => {
	if (MOBILE) {
		await click("#toggle-agents");
		await visible("#pe-agent-list li[data-agent=" + q(agent) + "] [data-act=open]");
		await click("#pe-agent-list li[data-agent=" + q(agent) + "] [data-act=open]");
	} else {
		await visible("#agent-list li[data-conv=" + q(conv) + "]");
		await click("#agent-list li[data-conv=" + q(conv) + "]");
	}
};
const openMain = async () => {
	if (await page.evaluate(${JSON.stringify(`(() => { const li = document.querySelector('#conv-list li'); return Boolean(li) && li.getClientRects().length > 0; })()`)})) await click("#conv-list li");
	else { await page.goto(WEB); await visible("#composer"); await page.evaluate(${JSON.stringify(HOOK)}); }
	await until("main header", "(() => { const h = document.getElementById('agent-head'); return !h || h.hidden; })()");
};
const api = async (path) => JSON.parse(await page.evaluate("fetch(" + q(path) + ").then((r) => r.text())"));
let tab = null;
try {
	tab = await openTab(WEB + "/api/health");
	await page.evaluate("localStorage.setItem('zgw.tour.done', '1')");
	await page.emulateMedia({ colorScheme: ${JSON.stringify(c.scheme)} });
	await page.goto(WEB);
	await page.setViewportSize({ width: ${c.width}, height: ${c.height} });
	await visible("#composer");
	await page.evaluate(${JSON.stringify(HOOK)});
	const size = await ev("[innerWidth, innerHeight, matchMedia('(prefers-color-scheme: dark)').matches, document.documentElement.lang]");
	check("viewport, scheme, language", Math.abs(size[0] - ${c.width}) <= 20 && size[2] === ${c.scheme === "dark"} && String(size[3]).startsWith(${JSON.stringify(c.lang)}), size);

	// 1 main header baseline
	await until("main models", loaded("!document.getElementById('model-select').disabled"), 15000);
	const main0 = await header();
	check("main header: enabled global picker, fake-1 current, no designated label, no follow-global", !main0.disabled && !main0.designatedShown && main0.value === "fake/fake-1" && !main0.options.some((o) => o.value === "follow-global") && JSON.stringify(main0.options.map((o) => o.value)) === JSON.stringify(["fake/fake-1", "fake/fake-2"]), main0);
	await shot("A-main-header-${tag}");

	// 2 designated header: label + lock; a programmatic change sends nothing
	await openConv(FX.D.conv, FX.D.agent);
	await until("designated header", loaded("document.getElementById('model-designated').hidden === false") + " && " + agentHead("F3 Designated"), 15000);
	const des = await header();
	check("designated agent: locked, one option fake-1, label " + L.designated, des.disabled && des.designatedShown && des.designatedText === L.designated && des.options.length === 1 && des.value === "fake/fake-1" && !des.overflow, des);
	await shot("A-designated-header-${tag}");
	await page.evaluate("(() => { const sel = document.getElementById('model-select'); const o = new Option('x', 'fake/fake-2'); sel.append(o); sel.value = 'fake/fake-2'; sel.dispatchEvent(new Event('change')); })()");
	await frames();
	const desAfter = await header();
	check("designated agent: programmatic change sends 0 model writes and redraws the lock", (await writes()).length === 0 && desAfter.disabled && desAfter.value === "fake/fake-1" && desAfter.options.length === 1, { writes: await writes(), desAfter });

	// 3 designated model outside the list (ghost/ghost-9)
	await openConv(FX.O.conv, FX.O.agent);
	await until("outside header", loaded("document.getElementById('model-designated').hidden === false") + " && " + agentHead("F3 Outside"), 15000);
	const outside = await header();
	check("designated outside the list: locked, keeps ghost/ghost-9 with the label, no substitution", outside.disabled && outside.designatedShown && outside.value === "ghost/ghost-9" && outside.options.length === 1, outside);
	await shot("A-outside-header-${tag}");

	// 4 undesignated: follow-global, a change scoped to this conversation only, then follow-global again
	await openConv(FX.P.conv, FX.P.agent);
	await until("plain header", loaded("[...document.getElementById('model-select').options].some((o) => o.value === 'follow-global') && !document.getElementById('model-select').disabled") + " && " + agentHead("F3 Plain"), 15000);
	const plain = await header();
	check("undesignated agent: no label, " + L.follow + " offered and selected", !plain.designatedShown && plain.value === "follow-global" && plain.options.find((o) => o.value === "follow-global")?.text === L.follow && !plain.overflow, plain);
	await shot("A-plain-header-${tag}");
	const w0 = (await writes()).length;
	await page.locator("#model-select").selectOption("fake/fake-2");
	await until("scoped put", "window.__f3.log.some((e) => e.method === 'PUT' && e.url.includes('conv=" + FX.P.conv + "') && e.status !== null)");
	await until("plain redraw", loaded("document.getElementById('model-select').value === 'fake/fake-2' && !document.getElementById('model-select').disabled"));
	const put = (await writes()).slice(w0);
	const mainApi = await api("/api/model");
	const p2Api = await api("/api/model?conv=" + FX.P2.conv);
	const pApi = await api("/api/model?conv=" + FX.P.conv);
	check("undesignated change: exactly one PUT /api/model?conv=<P> with the fake/fake-2 pair; main stays fake-1; other agent stays global", put.length === 1 && put[0].method === "PUT" && put[0].status === 200 && JSON.parse(put[0].body).provider === "fake" && JSON.parse(put[0].body).modelId === "fake-2" && mainApi.current?.id === "fake-1" && p2Api.source === "global" && pApi.source === "conversation", { put, main: { current: mainApi.current }, p2: { source: p2Api.source, choice: p2Api.choice }, p: { source: pApi.source, choice: pApi.choice, current: pApi.current } });
	await shot("A-plain-scoped-change-${tag}");
	await page.locator("#model-select").selectOption("follow-global");
	await until("follow delete", "window.__f3.log.some((e) => e.method === 'DELETE' && e.url.includes('conv=" + FX.P.conv + "') && e.status !== null)");
	await until("follow redraw", loaded("document.getElementById('model-select').value === 'follow-global'"));
	const del = (await writes()).slice(w0 + 1);
	const pApi2 = await api("/api/model?conv=" + FX.P.conv);
	check("follow-global again: one DELETE /api/model?conv=<P>, source back to global", del.length === 1 && del[0].method === "DELETE" && del[0].status === 200 && pApi2.source === "global", { del, source: pApi2.source });

	// 5 fast switching with a held GET: no cross-talk either way
	const w1 = (await writes()).length;
	await page.evaluate("window.__f3.rules.push({ method: 'GET', url: '^/api/model\\\\\\\\?conv=" + FX.D.conv + "$', action: 'hold', key: 'd' })");
	await openConv(FX.D.conv, FX.D.agent);
	await until("D GET held", "window.__f3.holds.d");
	await openConv(FX.P2.conv, FX.P2.agent);
	await until("P2 header", loaded("document.getElementById('model-select').value === 'follow-global'") + " && " + agentHead("F3 Plain Two"), 15000);
	await page.evaluate("window.__f3.holds.d.release()");
	await until("D released", "window.__f3.holds.d.released");
	await frames(); await frames();
	const race1 = await header();
	check("held designated GET released after moving to another agent: header keeps the other agent (unlocked, follow-global, no label)", !race1.disabled && !race1.designatedShown && race1.value === "follow-global" && race1.conv.includes("F3 Plain Two"), race1);
	await shot("A-race-held-designated-${tag}");
	await page.evaluate("window.__f3.rules.push({ method: 'GET', url: '^/api/model\\\\\\\\?conv=" + FX.P.conv + "$', action: 'hold', key: 'p' })");
	await openConv(FX.P.conv, FX.P.agent);
	await until("P GET held", "window.__f3.holds.p");
	await openConv(FX.D.conv, FX.D.agent);
	await until("D header", loaded("document.getElementById('model-designated').hidden === false") + " && " + agentHead("F3 Designated"), 15000);
	await page.evaluate("window.__f3.holds.p.release()");
	await until("P released", "window.__f3.holds.p.released");
	await frames(); await frames();
	const race2 = await header();
	check("held undesignated GET released after moving to the designated agent: header keeps the lock and label", race2.disabled && race2.designatedShown && race2.value === "fake/fake-1" && race2.options.length === 1 && race2.conv.includes("F3 Designated"), race2);
	check("fast switching sent 0 model writes", (await writes()).length === w1, await writes());
	await shot("A-race-held-plain-${tag}");

	// 6 main header unchanged
	await openMain();
	await until("main again", loaded("!document.getElementById('model-select').disabled"), 15000);
	const main1 = await header();
	check("main header after the agent changes: same options, value and state as the baseline", JSON.stringify({ o: main1.options, v: main1.value, d: main1.disabled, l: main1.designatedShown }) === JSON.stringify({ o: main0.options, v: main0.value, d: main0.disabled, l: main0.designatedShown }), main1);
	await shot("A-main-after-${tag}");

	// 7 editor failure: list 503, then empty, then ready; the outside value stays
	const openEditor = async (agent) => {
		if (!(await page.evaluate(${JSON.stringify(`(() => { const d = document.querySelector('#pe-agent-list'); return Boolean(d) && d.getClientRects().length > 0; })()`)}))) { if (MOBILE) await click("#toggle-agents"); else await click("#agent-manage"); }
		await visible("#pe-agent-list li[data-agent=" + q(agent) + "] [data-act=edit]");
		await click("#pe-agent-list li[data-agent=" + q(agent) + "] [data-act=edit]");
		await visible("#pe-field-model");
	};
	const toList = async () => { await page.locator("[data-view=list], #pe-view-list").first().click().catch(async () => { await page.getByRole("button", { name: ${JSON.stringify(c.lang === "en" ? "List" : "목록")}, exact: true }).click(); }); };
	const row = () => ev("(() => { const sel = document.getElementById('pe-field-model'); const sopt = sel.options[sel.selectedIndex]; const st = document.getElementById('pe-field-model-status'); return { tag: sel.tagName, disabled: sel.disabled, value: sel.value, selectedText: sopt ? sopt.textContent : null, selectedDisabled: sopt ? sopt.disabled : null, options: [...sel.options].map((o) => ({ text: o.textContent, value: o.value, disabled: o.disabled, group: o.parentElement?.tagName === 'OPTGROUP' ? o.parentElement.label : null })), status: st ? st.textContent : null, retry: Boolean(document.getElementById('pe-field-model-retry')), typed: document.querySelectorAll('#pe-field-model-provider, #pe-field-model-modelId, input[id*=provider]').length, nameEnabled: !document.getElementById('pe-field-name')?.disabled, overflow: document.documentElement.scrollWidth > innerWidth + 1 }; })()");
	const agentWrites = (agent) => ev("window.__f3.log.filter((e) => e.method !== 'GET' && e.url.startsWith('/api/agents/" + "' + " + q(agent) + ") && !e.url.includes('preview')).length");
	await page.evaluate("window.__f3.rules.push({ method: 'GET', url: '^/api/model$', action: 'status503' })");
	await openEditor(FX.O.agent);
	await until("503 status", "document.getElementById('pe-field-model-status')");
	const r503 = await row();
	check("editor list 503: model row alone disabled, saved ghost/ghost-9 kept, status + retry, no typed provider input, other fields editable", r503.disabled && r503.selectedText?.startsWith("ghost/ghost-9") && r503.status && r503.retry && r503.typed === 0 && r503.nameEnabled, r503);
	await shot("A-editor-list-503-${tag}");
	await page.evaluate("window.__f3.rules = window.__f3.rules.filter((r) => r.url !== '^/api/model$'); window.__f3.rules.push({ method: 'GET', url: '^/api/model$', action: 'empty' })");
	await click("#pe-field-model-retry");
	await until("empty status", "window.__f3.log.some((e) => e.injected === 'empty' && e.status !== null) && document.getElementById('pe-field-model-status') && !/" + "Loading|불러오는" + "/.test(document.getElementById('pe-field-model-status').textContent)");
	const rEmpty = await row();
	check("editor empty list: row disabled, value ghost/ghost-9 kept, no auto first choice", rEmpty.disabled && rEmpty.selectedText?.startsWith("ghost/ghost-9") && rEmpty.status && rEmpty.status !== r503.status, rEmpty);
	await shot("A-editor-list-empty-${tag}");
	await page.evaluate("window.__f3.rules = window.__f3.rules.filter((r) => r.url !== '^/api/model$')");
	await click("#pe-field-model-retry");
	await until("ready list", "document.querySelectorAll('#pe-field-model optgroup option').length > 0 && !document.getElementById('pe-field-model').disabled");
	const rOut = await row();
	const savedOut = rOut.options.find((o) => o.text.startsWith("ghost/ghost-9"));
	check("editor out-of-list value: list ready, ghost/ghost-9 kept as a disabled saved entry, grouped fake list offered", !rOut.disabled && rOut.selectedText === savedOut?.text && savedOut?.disabled === true && rOut.options.some((o) => o.group && o.value === "fake/fake-2"), rOut);
	check("editor failure flow sent 0 agent saves for the outside agent", (await agentWrites(FX.O.agent)) === 0, await agentWrites(FX.O.agent));
	await shot("A-editor-outside-${tag}");

	// 8 editor happy: pick a model -> provider set by itself, pair in one preview, saved as a pair; clear -> removed
	await toList();
	await openEditor(FX.P.agent);
	await until("plain list", "document.querySelectorAll('#pe-field-model optgroup option').length > 0 && !document.getElementById('pe-field-model').disabled");
	const rP = await row();
	check("editor model row: one select grouped by provider, inherit entry first, no typed provider/model input", rP.tag === "SELECT" && rP.typed === 0 && rP.options[0].value === "" && rP.options.filter((o) => o.group).length >= 2 && !rP.overflow, rP);
	const before = await ev("window.__f3.log.length");
	await page.locator("#pe-field-model").selectOption("fake/fake-2");
	await until("preview pair", "window.__f3.log.slice(" + before + ").some((e) => e.url === '/api/agents/preview' && /modelId: fake-2/.test(e.body || ''))");
	const previews = await ev("window.__f3.log.slice(" + before + ").filter((e) => e.url === '/api/agents/preview').map((e) => e.body)");
	check("editor pick fake-2: every preview carries provider and modelId together (no half pair)", previews.length > 0 && previews.every((b) => /model:\\n  provider: fake\\n  modelId: fake-2/.test(JSON.parse(b).source)), previews);
	await shot("A-editor-pick-${tag}");
	const b2 = await ev("window.__f3.log.length");
	await click("#pe-save");
	await until("save", "window.__f3.log.slice(" + b2 + ").some((e) => e.method === 'PUT' && e.url === '/api/agents/" + FX.P.agent + "' && e.status !== null)");
	const saved = await ev("window.__f3.log.slice(" + b2 + ").filter((e) => e.method === 'PUT').map((e) => ({ status: e.status, source: JSON.parse(e.body).source }))");
	const p3 = await api("/api/model?conv=" + FX.P.conv);
	check("editor save: one PUT with the provider/modelId pair; the conversation now reads dedicated fake-2", saved.length === 1 && saved[0].status === 200 && /model:\\n  provider: fake\\n  modelId: fake-2/.test(saved[0].source) && p3.source === "dedicated" && p3.dedicated?.id === "fake-2", { saved, scoped: { source: p3.source, dedicated: p3.dedicated } });
	await until("editor redraw", "document.getElementById('pe-field-model') && document.getElementById('pe-field-model').value === 'fake/fake-2'");
	const b3 = await ev("window.__f3.log.length");
	await page.locator("#pe-field-model").selectOption("");
	await until("clear preview", "window.__f3.log.slice(" + b3 + ").some((e) => e.url === '/api/agents/preview')");
	await click("#pe-save");
	await until("clear save", "window.__f3.log.slice(" + b3 + ").some((e) => e.method === 'PUT' && e.status !== null)");
	const cleared = await ev("window.__f3.log.slice(" + b3 + ").filter((e) => e.method === 'PUT').map((e) => ({ status: e.status, source: JSON.parse(e.body).source }))");
	const p4 = await api("/api/model?conv=" + FX.P.conv);
	check("editor clear: one PUT without any model line; the conversation follows global again", cleared.length === 1 && cleared[0].status === 200 && !/model:|modelId|provider/.test(cleared[0].source) && p4.source === "global", { cleared, source: p4.source });

	// 9 same id under two providers (injected alt/fake-1 in the editor list): the chosen provider goes with the id
	await page.evaluate("window.__f3.rules.push({ method: 'GET', url: '^/api/model$', action: 'alt' })");
	await toList();
	await openEditor(FX.P2.agent);
	await until("alt list", "[...document.querySelectorAll('#pe-field-model option')].some((o) => o.value === 'alt/fake-1') && !document.getElementById('pe-field-model').disabled");
	const b4 = await ev("window.__f3.log.length");
	await page.locator("#pe-field-model").selectOption("alt/fake-1");
	await until("alt preview", "window.__f3.log.slice(" + b4 + ").some((e) => e.url === '/api/agents/preview' && /provider: alt/.test(e.body || ''))");
	await page.locator("#pe-field-model").selectOption("fake/fake-1");
	await until("fake preview", "window.__f3.log.slice(" + b4 + ").some((e) => e.url === '/api/agents/preview' && /provider: fake\\\\\\\\n  modelId: fake-1/.test(e.body || ''))");
	const dup = await ev("window.__f3.log.slice(" + b4 + ").filter((e) => e.url === '/api/agents/preview').map((e) => JSON.parse(e.body).source.match(/model:\\\\n  provider: (\\\\S+)\\\\n  modelId: (\\\\S+)/)?.slice(1) ?? null)");
	check("same id under two providers: alt/fake-1 then fake/fake-1 produce exactly those pairs, never mixed", dup.length >= 2 && dup.every((p) => p && ((p[0] === "alt" && p[1] === "fake-1") || (p[0] === "fake" && p[1] === "fake-1"))) && dup.some((p) => p?.[0] === "alt") && dup.some((p) => p?.[0] === "fake"), dup);
	await shot("A-editor-same-id-${tag}");
	check("no agent save for P2 during the same-id check", (await agentWrites(FX.P2.agent)) === 0, await agentWrites(FX.P2.agent));
	console.log("REQLOG " + JSON.stringify(await ev("window.__f3.log.filter((e) => /^\\\\/api\\\\/(model|agents\\\\/preview|agents\\\\/[a-z0-9]+$)/.test(e.url)).map((e) => ({ t: e.t, method: e.method, url: e.url, status: e.status, injected: e.injected, releasedAt: e.releasedAt }))")));
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\\n").slice(0, 3) }));
} finally {
	if (tab) await closeTab(tab).catch(() => {});
}
console.log("CHECKS " + checks.length);
`;
}

async function runStep(name: string, code: string) {
	const started = performance.now();
	const child = Bun.spawn(["aside", "repl", code], { cwd: out, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	const exit = await child.exited;
	const checks: any[] = [];
	const shots: string[] = [];
	let reqlog: unknown = null;
	let error: string | null = exit === 0 ? null : `exit ${exit}: ${tilde(stderr.trim().split("\n").at(-1) ?? "")}`;
	for (const line of stdout.split("\n")) {
		if (line.startsWith("CHECK ")) checks.push(JSON.parse(line.slice(6)));
		else if (line.startsWith("SHOT ")) {
			const [, shot, data] = line.split(" ", 3);
			if (shot && data) { writeFileSync(join(out, `${shot}.png`), Buffer.from(data, "base64")); shots.push(`${shot}.png`); }
		} else if (line.startsWith("REQLOG ")) reqlog = JSON.parse(line.slice(7));
		else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11));
		else if (/SyntaxError|Error:/.test(line) && !error) error = tilde(line.slice(0, 300));
	}
	const ok = error === null && checks.length >= 20 && checks.every((c) => c.pass);
	console.log(`QA_STEP ${name} ok=${ok} checks=${checks.length} failed=${checks.filter((c) => !c.pass).map((c) => c.name).join(" | ")} shots=${shots.length}${error ? ` error=${error}` : ""}`);
	return { name, ok, checks, shots, reqlog, error, ms: Math.round(performance.now() - started) };
}

const only = process.argv[4];
const results = [];
for (const lang of ["en", "ko"] as const) {
	const res = await fetch(`${WEB}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: lang }) });
	if (res.status !== 200) throw new Error(`language_${lang}_${res.status}`);
	for (const [width, height] of [[1280, 900], [390, 844]] as const) {
		for (const scheme of ["light", "dark"] as const) {
			const name = `${lang}-${width}-${scheme}`;
			if (only && only !== name) continue;
			results.push(await runStep(name, step({ lang, width, height, scheme })));
		}
	}
}
const pass = results.length === (only ? 1 : 8) && results.every((r) => r.ok);
writeFileSync(join(out, only ? `A-report-${only}.json` : "A-report.json"), `${tilde(JSON.stringify({ tree: "A", engine: "Aside CLI repl (browser order 1)", gateway: "startInboxServer isolated temp home, free port, fake model, never 8700", fixtures: FX, pass, steps: results, at: new Date().toISOString() }, null, 2))}\n`);
console.log(`QA_A_RESULT pass=${pass}`);
