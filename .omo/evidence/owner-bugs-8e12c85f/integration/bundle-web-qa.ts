// Screens of the bundle on a real isolated gateway, bridge and engine (work 8e12c85f), in the Aside browser. Not part of the product.
// - bug 767: a work whose last report finished only its instruction. The report is seeded in the store as the router stores it; the state,
//   the reason and the line of the card come from the gateway's own feed.
// - bug 763: the answer to /usage for an account signed in with "Continue with ChatGPT". The account is made up; nothing is asked of a server.
// - bug 720: the line of a work whose instruction waits for the end of a summary, drawn by the page's own web/workstatus.js from the
//   gateway's text (a real engine summarizes too shortly to take a picture).
// Each scene opens one own tab with a same-origin frame of the wanted size, so no viewport is changed, and closes the tab.
//   bun <this file> <folder for the pictures>
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../../../src/store.ts";
import type { WorkStatusData } from "../../../../src/work-status.ts";
import { connectInboxSocket, startInboxServer } from "../../../../test/fixtures/inbox-server.ts";

const ROOT = join(import.meta.dir, "../../../.."), OUT = process.argv[2]!, HOME = process.env.HOME ?? "";
const ASIDE = join(HOME, ".local/bin/aside"), TOKEN = `qa8e12${Math.random().toString(36).slice(2, 9)}`;
const tilde = (text: string) => HOME ? text.replaceAll(HOME, "~") : text;
type Lang = "ko" | "en";
const SCENES = (["ko", "en"] as const).flatMap((lang) => [{ lang, name: `${lang}-desktop`, w: 1280, h: 860, phone: false }, { lang, name: `${lang}-phone`, w: 390, h: 844, phone: true }]);
const dictionary = (file: string, start: string): Record<Lang, string> => {
	const text = readFileSync(join(ROOT, file), "utf8"), at = text.indexOf(start);
	const of = (lang: Lang) => JSON.parse(new RegExp(`${lang}: ("(?:[^"\\\\]|\\\\.)*")`).exec(text.slice(at))![1]!) as string;
	if (at < 0) throw new Error(`text_missing:${start}`);
	return { ko: of("ko"), en: of("en") };
};
const SUMMARY_WAIT = dictionary("src/work-watch.ts", "const NOTE_AFTER_COMPACTION"), NOT_SHARED = dictionary("src/usage.ts", "notShared: {");
const failures: string[] = [];
const check = (ok: boolean, text: string) => { if (!ok) failures.push(text); };

// Runs in the tab.
async function inTab(arg: { w: number; h: number; phone: boolean; src: string; note: string; line: string }) {
	localStorage.setItem("zgw.tour.done", "1");
	const frame = document.createElement("iframe");
	frame.id = "qa-frame";
	frame.setAttribute("style", `position:fixed;left:0;top:0;width:${arg.w}px;height:${arg.h}px;border:0;z-index:2147483647;background:#000`);
	const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
	frame.src = arg.src;
	document.body.append(frame);
	await loaded;
	const win = frame.contentWindow as any, doc = frame.contentDocument!;
	const appears = (what: string, found: () => unknown) => new Promise((resolve, reject) => {
		if (found()) return resolve(null);
		const limit = win.setTimeout(() => { observer.disconnect(); reject(new Error(`not on the page after 20 s: ${what}`)); }, 20_000);
		const observer = new win.MutationObserver(() => { if (found()) { observer.disconnect(); win.clearTimeout(limit); resolve(null); } });
		observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true });
	});
	const lines = () => [...doc.querySelectorAll("#messages .system")].filter((el) => el.textContent!.includes(arg.line));
	await appears("the usage line", () => lines().length > 0);
	await appears("the work card", () => doc.querySelector('g.ws-node[data-slot="0"]'));
	const rect = (el: Element) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
	const inside = (a: any, b: any) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5;
	const view = { left: 0, top: 0, right: arg.w, bottom: arg.h }, app = doc.querySelector(".app")!, tip = doc.getElementById("work-status-tip")!;
	const detail = (slot: number) => {
		const node = doc.querySelector(`g.ws-node[data-slot="${slot}"]`)!;
		node.dispatchEvent(new win.PointerEvent("pointerenter"));
		return { label: node.querySelector(".ws-node-state")!.textContent, spoken: node.getAttribute("aria-label"), lines: [...tip.children].map((el) => el.textContent),
			shown: !tip.hidden, whole: inside(rect(tip), view) && tip.scrollWidth <= tip.clientWidth && tip.scrollHeight <= tip.clientHeight };
	};
	(window as any).__qa = {
		chat() { app.classList.remove("status-open"); const line = lines().at(-1)!; line.scrollIntoView({ block: "center" }); return { text: line.textContent, whole: inside(rect(line), view) && line.scrollWidth <= line.clientWidth }; },
		card() { if (arg.phone) app.classList.add("status-open"); return detail(0); },
		async summary() {
			const load = (path: string) => win.eval("tropmi".split("").reverse().join("") + "(" + JSON.stringify(path) + ")");
			const ws = await load("/workstatus.js"), byId = (id: string) => doc.getElementById(id);
			const at = new Date(Date.now() - 120_000).toISOString();
			const slot = { kind: "work", id: "w-summary", conv: "main", title: "QA", state: "waiting", updatedAt: at, reported: 0, note: arg.note };
			const status = ws.createWorkStatus();
			ws.applyWorkStatusSnapshot(status, ws.beginGeneration(status), { workStatus: { rev: 1, items: [{ kind: "session", id: "main", conv: "main", title: "main", state: "idle", updatedAt: at }, slot], slots: [slot], queued: 0 } });
			ws.renderWorkStatus({ graph: byId("work-status-graph"), caption: byId("work-status-caption"), more: byId("work-status-more"), list: byId("work-status-list"), tip, region: byId("work-status") },
				ws.workStatusView(status, new Map([["main", "main"]]), Date.now()), new Map(), false);
			return detail(0);
		},
	};
	return { size: [win.innerWidth, win.innerHeight], lang: doc.documentElement.lang };
}

const repl = async (code: string) => {
	const proc = Bun.spawn([ASIDE, "repl", code], { cwd: OUT, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 170_000 });
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	return `${out}${err}`;
};
const sceneCode = (scene: (typeof SCENES)[number], web: string, id: string) => `
const tab_${id} = await openTab(${JSON.stringify(`${web}/api/health?qa=${TOKEN}`)});
const res_${id} = { shots: {} };
try {
	res_${id}.page = await tab_${id}.evaluate(${inTab.toString()}, ${JSON.stringify({ w: scene.w, h: scene.h, phone: scene.phone, src: `/?qa=${TOKEN}-frame`, note: SUMMARY_WAIT[scene.lang], line: NOT_SHARED[scene.lang] })});
	for (const step of ["chat", "card", "summary"]) {
		res_${id}[step] = await tab_${id}.evaluate((name) => window.__qa[name](), step);
		const png = await tab_${id}.locator("#qa-frame").screenshot({ type: "png" });
		console.log("PNG " + step + " " + png.toString("base64"));
		res_${id}.shots[step] = png.length;
	}
} catch (error) { res_${id}.error = String((error && error.message) || "") + " " + String((error && error.stack) || error); }
finally { await closeTab(tab_${id}); res_${id}.closed = true; }
console.log("RESULT " + JSON.stringify(res_${id}));
`;

mkdirSync(OUT, { recursive: true });
const server = await startInboxServer({ prepare: (harness, dataDir) => {
	// The agent folder of the gateway process, whose home is the folder above its data. The engine has another one and never sees this account.
	const agent = join(dataDir, "../.omo/agent"), made = ["made", "up"].join("-");
	mkdirSync(agent, { recursive: true });
	writeFileSync(join(agent, "auth.json"), JSON.stringify({ "chatgpt-subscription": { type: "oauth", access: made, refresh: made, expires: Date.now() + 86_400_000, route: "siwc", clientId: made, subject: made } }), { mode: 0o600 });
	const store = new Store(dataDir);
	try {
		const { work, command } = store.createWork({ ownerConv: "main", title: "결제 화면 고치기", goal: "bundle QA", cwd: harness.workDir, sessionPath: join(harness.sessionDir, "bundle-qa.jsonl"),
			requestKey: "bundle-qa", sourceSessionPath: join(dataDir, "seed-main.jsonl"), payload: { instructions: "QA fixture" } });
		store.setWorkCommandDelivery(command.id, "accepted");
		store.recordWorkUpdate(work.id, { sourceKey: "bundle-qa-step", kind: "waiting", commandSeq: command.seq, summary: "Step 1 is done", details: { instruction_done: true } });
		store.setSetting("workStatus.slots", JSON.stringify({ slots: [work.id, null, null, null, null, null], queue: [] }));
	} finally { store.close(); }
} });
let web: Awaited<ReturnType<typeof connectInboxSocket>> | undefined;
try {
	web = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	const feed = async () => (await fetch(`${server.webUrl}/api/work-status`).then((res) => res.json()) as WorkStatusData).slots[0] as unknown as Record<string, unknown>;
	// The watcher adds the line of the report to the card a moment after the start.
	if ((await feed()).note === undefined) await web.wait((event) => event.type === "work.status" && JSON.stringify(event.data).includes("Step 1 is done"), 0, 60_000);
	for (const scene of SCENES) {
		if (!scene.phone) {
			const put = await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: scene.lang }) });
			check(put.ok, `${scene.name}: the language was not saved (${put.status})`);
			const from = web.events.length;
			web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "/usage" } }));
			const notice = await web.wait((event) => event.type === "notice" && (event.data as { kind?: string }).kind === "usage", from, 60_000);
			const message = (notice.data as { message: string }).message;
			check(message.includes(NOT_SHARED[scene.lang]), `${scene.name}: /usage does not say where to look`);
			console.log(`USAGE ${scene.lang} ${JSON.stringify(message)}`);
		}
		const slot = await feed();
		console.log(`FEED ${scene.name} ${JSON.stringify({ state: slot.state, waitingFor: slot.waitingFor, note: slot.note })}`);
		check(slot.state === "waiting" && slot.waitingFor === "instruction", `${scene.name}: the gateway's feed says ${slot.state}/${slot.waitingFor}`);
		const raw = await repl(sceneCode(scene, server.webUrl, `${TOKEN}${SCENES.indexOf(scene)}`));
		const line = raw.split("\n").find((text) => text.startsWith("RESULT "));
		if (!line) { check(false, `${scene.name}: no answer of the browser: ${tilde(raw).slice(0, 900)}`); continue; }
		const seen = JSON.parse(line.slice(7));
		// The browser tool writes only into its own folder, so a picture comes as text and is saved here.
		for (const sent of raw.split("\n").filter((text) => text.startsWith("PNG "))) {
			const [, step, data] = sent.split(" ");
			writeFileSync(join(OUT, `${scene.name}-${step}.png`), Buffer.from(data!, "base64"));
		}
		console.log(`SCENE ${scene.name} ${tilde(JSON.stringify(seen))}`);
		if (seen.error) { check(false, `${scene.name}: ${tilde(seen.error).slice(0, 400)}`); continue; }
		check(seen.closed === true, `${scene.name}: the tab stayed open`);
		check(seen.page.size.join() === [scene.w, scene.h].join(), `${scene.name}: the frame is ${seen.page.size}`);
		check(seen.chat.whole, `${scene.name}: the usage line is cut off`);
		const waiting = { ko: "대기 중", en: "Waiting" }[scene.lang], next = { ko: "다음 지시를 기다립니다", en: "Waiting for the next instruction" }[scene.lang];
		check(seen.card.label === waiting && seen.card.whole && seen.card.lines.some((text: string) => text.startsWith(next)), `${scene.name}: the card of 767 reads ${JSON.stringify(seen.card)}`);
		check(seen.card.lines.filter((text: string) => text.includes(next)).length === 1 && seen.card.lines.join(" ").split(next).length === 2, `${scene.name}: the wait for the next instruction is said twice`);
		check(seen.summary.whole && seen.summary.lines.includes(SUMMARY_WAIT[scene.lang]), `${scene.name}: the line of 720 reads ${JSON.stringify(seen.summary)}`);
		for (const step of ["chat", "card", "summary"]) { const file = join(OUT, `${scene.name}-${step}.png`); check(existsSync(file) && statSync(file).size === seen.shots[step], `${scene.name}: the picture ${step} is missing`); }
	}
	const left = await repl(`
const open_${TOKEN} = (await listBrowserTabs()).filter((tab) => String(tab.url).includes(${JSON.stringify(TOKEN)})).map((tab) => tab.targetId);
for (const id of open_${TOKEN}) { await attachBrowserTab(id); await closeTab(page); }
console.log("TABS left open " + open_${TOKEN}.length);`);
	check(left.includes("TABS left open 0"), `own tabs were left: ${tilde(left).slice(0, 300)}`);
} catch (error) { check(false, tilde(String((error as Error)?.stack ?? error)).slice(0, 900)); }
finally {
	await web?.close().catch(() => {});
	await server.stop();
	console.log("BUNDLE_QA gateway, bridge and engine stopped");
}
for (const failure of failures) console.log(`BUNDLE_QA FAIL ${failure}`);
console.log(`BUNDLE_QA ${failures.length === 0 ? "PASS" : "FAILED"} pictures=${SCENES.length * 3}`);
process.exitCode = failures.length === 0 ? 0 : 1;
