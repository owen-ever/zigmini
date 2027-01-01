// Work da756f76: pictures of the ChatGPT sign-in on the merged /setup page and in the settings, for six plans.
// What runs: the real gateway and the real engine through test/contract/chatgpt-sign-in.harness.ts, with the made-up OpenAI of
// test/fixtures/fake-openai-login.ts inside both processes, and a headless Chrome of its own (chrome.ts of work 47ca2c5d: no
// sound, a fresh profile, every host name but this computer's unresolvable). Run it only in a heavy slot:
//   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env --limit 40 -- bun .omo/evidence/integration-da756f76/sign-in-screens.ts [run name, ...]
// The page gets the gateway's own answers. Two are replaced: the language of the page, and, while "starting" is pictured, the
// reading of the sign-in, which repeats the gateway's first view (it lasts less than a second otherwise).
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../..");
const OUT = join(import.meta.dir, "screens");
// Every temporary folder of the harness and of the browser is made below this one.
const TEMP = realpathSync(mkdtempSync("/private/tmp/zda756f76-"));
process.env.TMPDIR = TEMP;
const cache = Bun.spawnSync(["/usr/bin/getconf", "DARWIN_USER_CACHE_DIR"]).stdout.toString().trim();
const ENGINE = join(cache, "zgw-contract-engine/5.1.188-2c85f4fde85bf6d1.gen-IxY2Dd/omo/0.0.7-beta/node_modules/.bin/omo");

const { CHATGPT, newerAccount, newerWay, startChatgptWorld } = await import("../../../test/contract/chatgpt-sign-in.harness.ts");
const { startChrome } = await import("../easy-setup-47ca2c5d/login/chrome.ts");
const { DESKTOP, END, focus, LINK, LOGIN, PHONE, row, shown } = await import("../easy-setup-47ca2c5d/login/cases.ts");
const { tildeHome } = await import("../../../src/security/terms.ts");
process.env.ZGW_OMO_BIN = ENGINE;

type Scheme = "light" | "dark";
interface Run { readonly name: string; readonly plan: string; readonly surface: "setup" | "settings"; readonly width: 1440 | 390; readonly lang: "ko" | "en"; readonly schemes: readonly Scheme[]; readonly probe?: true }
const PLANS = [["free", "free"], ["go", "go"], ["plus", "plus"], ["pro", "pro"], ["unknown", "some_new_plan"], ["none", ""]] as const;
const RUNS: Run[] = PLANS.flatMap(([id, plan]) => ([1440, 390] as const).flatMap((width) => {
	const more = id === "free" || id === "plus";
	const ko: Run = { name: `${id}-setup-${width}-ko`, plan, surface: "setup", width, lang: "ko", schemes: more ? ["light", "dark"] : ["light"] };
	return more ? [ko, { ...ko, name: `${id}-setup-${width}-en`, lang: "en", schemes: ["light"] } satisfies Run] : [ko];
}));
RUNS.push({ name: "free-settings-1440-ko", plan: "free", surface: "settings", width: 1440, lang: "ko", schemes: ["light"] });
// What the two other main buttons do while the account still needs one more sign-in: "Sign in again" after a cancel, and Next.
RUNS.push({ name: "free-probe-1440-ko", plan: "free", surface: "setup", width: 1440, lang: "ko", schemes: ["light"], probe: true });
const asked = process.argv.slice(2);
const wanted = asked.length === 0 ? RUNS : RUNS.filter(({ name }) => asked.includes(name));

const ONE_MORE = '#accounts [data-action="one-more"]';
/** The page has finished its last request: until then every button is off and takes no press. */
const SETTLED = `document.querySelector(${JSON.stringify(`${row(CHATGPT)} [data-action="sign-in"]`)})?.disabled === false`;
const stage = (name: string) => shown(`${LOGIN}[data-stage="${name}"]`);
const ended = (name: string) => shown(`${END}[data-stage="${name}"]`);

/** What the page shows now: the guide and what its bubble lies on, the one-more block, the end, every main button, and what does not fit. */
const FACTS = `(() => {
	const visible = (el) => el !== null && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
	const box = (el) => { if (!visible(el)) return null; const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
	const text = (el) => visible(el) ? el.innerText.replace(/\\s+/g, " ").trim() : null;
	const one = (selector) => document.querySelector(selector);
	const meets = (a, b) => a !== null && b !== null && a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1;
	const guide = one("#zgw-guide");
	const bubble = guide && !guide.hidden ? box(guide.querySelector(".guide-bubble")) : null;
	const settings = one("#settings");
	const words = [];
	const walk = document.createTreeWalker(settings, NodeFilter.SHOW_TEXT);
	while (walk.nextNode()) {
		const node = walk.currentNode;
		if (node.data.trim() === "" || !visible(node.parentElement) || node.parentElement.closest("#zgw-guide")) continue;
		const range = document.createRange();
		range.selectNodeContents(node);
		for (const r of range.getClientRects()) words.push([node.data.trim().slice(0, 60), [r.left, r.top, r.right, r.bottom].map(Math.round)]);
	}
	const inside = [...one("#accounts-body").querySelectorAll("*")].filter(visible);
	const name = (el) => el.getAttribute("data-part") ?? el.getAttribute("data-action") ?? el.className;
	const more = one(${JSON.stringify(ONE_MORE)});
	const note = one('#accounts [data-part="one-more"] p');
	const all = settings.innerText;
	return {
		lang: document.documentElement.lang, state: document.documentElement.getAttribute("data-guide"),
		guide: bubble === null ? null : [".guide-label", ".guide-text", ".guide-hint"].map((part) => text(guide.querySelector(part))),
		bubble, ring: bubble === null ? null : box(guide.querySelector(".guide-ring")),
		bubbleOutside: bubble !== null && (bubble[0] < 0 || bubble[1] < 0 || bubble[2] > innerWidth || bubble[3] > innerHeight),
		bubbleCovers: [...new Set(words.filter(([, r]) => meets(bubble, r)).map(([word]) => word))],
		oneMore: box(more), note: box(note), noteText: text(note), bubbleOnNote: meets(bubble, box(note)), bubbleOnButton: meets(bubble, box(more)),
		stage: one(${JSON.stringify(LOGIN)})?.getAttribute("data-stage") ?? null, panel: text(one(${JSON.stringify(LOGIN)})), end: text(one(${JSON.stringify(END)})), endBox: box(one(${JSON.stringify(END)})),
		summary: text(one('#accounts [data-part="summary"]')), provider: text(one(${JSON.stringify(`${row(CHATGPT)} .account-head`)})), accounts: [...document.querySelectorAll(${JSON.stringify(`${row(CHATGPT)} [data-account]`)})].map(text),
		mains: [...settings.querySelectorAll(".update-run, .text-btn.primary")].filter((el) => visible(el) && !el.disabled).map((el) => [text(el), box(el)]),
		oldWords: ["Continue with ChatGPT", "Device code", "Choose how to sign in", "로그인 방법을 고르세요", "로그인할 방법을 고르세요", "로그인 과정에서 묻습니다"].filter((word) => all.includes(word)),
		pageOverflow: document.documentElement.scrollWidth > innerWidth + 1,
		cut: inside.filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible").map(name),
		beyond: inside.filter((el) => { const r = el.getBoundingClientRect(); return r.right > innerWidth + 0.5 || r.left < -0.5; }).map(name),
	};
})()`;

/** Connections of this script's processes that go to another computer. Only the addresses are kept. */
function outside(): string[] {
	const table = Bun.spawnSync(["/bin/ps", "-axo", "pid=,ppid="]).stdout.toString().trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
	const mine = new Set([process.pid]);
	for (let grew = true; grew;) {
		grew = false;
		for (const [pid, parent] of table) if (mine.has(parent!) && !mine.has(pid!)) { mine.add(pid!); grew = true; }
	}
	const open = Bun.spawnSync(["/usr/sbin/lsof", "-nP", "-a", "-i", "-p", [...mine].join(",")]).stdout.toString();
	samples.push(mine.size);
	return open.split("\n").filter((line) => line.includes("->") && !/->(127\.0\.0\.1|\[::1\]):/.test(line)).map((line) => line.split(/\s+/).slice(0, 1).concat(line.split("->")[1]!).join(" "));
}
const samples: number[] = [];
const leaks: string[] = [];

mkdirSync(OUT, { recursive: true });
let world: Awaited<ReturnType<typeof startChatgptWorld>> | undefined;
let chrome: Awaited<ReturnType<typeof startChrome>> | undefined;
let cleaned: Promise<void> | undefined;
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? files(join(dir, entry.name)) : entry.isFile() ? [join(dir, entry.name)] : []);
const cleanup = () => cleaned ??= (async () => {
	if (chrome) console.log(`SCREENS_CLEANUP ${await chrome.close()}`);
	// Conversation and token usage records stay, should a run ever make one: no turn runs here.
	for (const file of files(TEMP).filter((path) => /\.jsonl$|usage/i.test(path.slice(TEMP.length)) && !path.includes("node_modules"))) {
		const size = statSync(file).size;
		const talk = size > 0 && /"type":"message"|"input_tokens"|"totalTokens"/.test(readFileSync(file, "utf8"));
		console.log(`SCREENS_RECORD ${relative(TEMP, file)} bytes=${size} conversation=${talk}`);
		if (talk) cpSync(file, join(import.meta.dir, "records", relative(TEMP, file)));
	}
	await world?.stop().catch((error: unknown) => console.log(`SCREENS_CLEANUP failed: ${tildeHome(String(error))}`));
	rmSync(TEMP, { recursive: true, force: true });
	console.log(`SCREENS_CLEANUP temp folder removed=${!existsSync(TEMP)}`);
})();
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(signal, () => { void cleanup().then(() => process.exit(130)); });

const facts: Record<string, unknown>[] = [];
const failures: string[] = [];
try {
	if (!existsSync(ENGINE)) throw new Error("the 0.0.7-beta engine is not there");
	console.log(`SCREENS_ENGINE ${JSON.parse(readFileSync(join(ENGINE, "../../omo-ai/package.json"), "utf8")).version}`);
	const live = world = await startChatgptWorld(newerAccount("mina"));
	chrome = await startChrome();
	const page = await chrome.open();
	let language: "ko" | "en" = "ko";
	let freeze = false;
	await page.hold(["/api/settings/language", "/api/accounts/login"], ({ method, path }) => {
		if (method !== "GET") return "pass";
		if (path.startsWith("/api/settings/language")) return { status: 200, body: { language } };
		return freeze && path === "/api/accounts/login" ? { status: 200, body: { login: { provider: CHATGPT, phase: "starting" } } } : "pass";
	});
	await page.goto(`${live.web}/api/health`);
	await page.js("localStorage.setItem('zgw.tour.done', '1'); localStorage.setItem('zgw.clap.enabled', '0'); true");

	for (const run of wanted) {
		const began = Date.now();
		const pressed: Record<string, unknown>[] = [];
		const ways: string[] = [];
		/** A person's press: the page scrolls no further than it has to, and what lies on top of the button is written down. */
		const press = async (selector: string) => {
			pressed.push(await page.js(`(() => {
				const el = document.querySelector(${JSON.stringify(selector)});
				if (el === null) return { selector: ${JSON.stringify(selector)}, missing: true };
				el.scrollIntoView = () => Element.prototype.scrollIntoView.call(el, { block: "nearest" });
				const before = el.getBoundingClientRect(); el.scrollIntoView(); const r = el.getClientRects()[0];
				const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
				return { selector: ${JSON.stringify(selector)}, scrolled: Math.round(before.top - r.top), free: el.contains(top), top: el.contains(top) ? null : top?.className ?? null };
			})()`));
			await page.press(selector);
		};
		const picture = async (moment: string, state: string | null, done: string) => {
			let reached = true;
			const expected = run.surface === "setup" && state !== null ? `${done} && document.documentElement.getAttribute("data-guide") === ${JSON.stringify(state)} && document.querySelector("#zgw-guide").hidden === false` : done;
			await page.until(`${moment} of ${run.name}`, expected, 20_000).catch((error: unknown) => { reached = false; failures.push(`${run.name} ${moment}: ${String(error).slice(0, 200)}`); });
			if (run.surface === "settings") await page.js(focus(CHATGPT));
			for (const scheme of run.schemes) {
				await page.scheme(scheme);
				const name = `${run.name}-${scheme}-${moment}.png`;
				await page.shot(join(OUT, name));
				facts.push({ name, run: run.name, moment, scheme, reached, expected: state, ...(await page.js<Record<string, unknown>>(FACTS)) });
			}
			await page.scheme("light");
		};
		/** The address page: its picture, the press that opens it in a tab which cannot load here, and waiting. */
		const open = async (prefix: string, pictured: boolean) => {
			if (pictured) await picture(`${prefix}open`, "accounts.open", stage("open"));
			else await page.until("the sign-in address", stage("open"), 20_000);
			const view = await live.mac.until("the sign-in address", ({ url, prompt }) => url !== undefined && prompt?.method === "input");
			ways.push(newerWay(view) ? "newer" : "older");
			await press(LINK);
			ways.push(...(await page.opened()).map((url) => url.startsWith("http") ? new URL(url).host : url.split("/")[0]!));
			if (pictured) await picture(`${prefix}waiting`, "accounts.waiting", stage("waiting"));
			leaks.push(...outside());
			return view;
		};
		const approve = async (view: Parameters<typeof live.approved>[0]) => {
			const back = await fetch(live.approved(view, "sora", run.plan).replace("localhost", "127.0.0.1"));
			if (back.status !== 200) throw new Error(`the way back to the engine answered ${back.status}`);
		};
		try {
			for (const { name } of await live.mac.accounts()) {
				const gone = await live.mac.call("POST", "/remove", { provider: CHATGPT, name });
				if (gone.status !== 200) throw new Error(`an account could not be removed: ${gone.status}`);
			}
			language = run.lang;
			await page.scheme("light");
			await page.view(run.width === 1440 ? DESKTOP : PHONE);
			if (run.surface === "setup") await page.goto(`${live.web}/setup`);
			else {
				await page.goto(`${live.web}/`);
				await page.until("the settings button", `document.querySelector("#toggle-settings")?.onclick != null`, 30_000);
				await page.js(`document.querySelector("#toggle-settings").click(); true`);
				await page.until("the open settings", `document.querySelector("#settings")?.hidden === false`, 30_000);
				await page.js(`document.querySelector('#settings-nav [data-show-pane="accounts"]').click(); true`);
			}
			const needs = run.plan === "free" || run.plan === "go";
			await picture("1-start", "accounts.provider", shown(`${row(CHATGPT)} [data-action="sign-in"]`));
			freeze = true;
			await press(`${row(CHATGPT)} [data-action="sign-in"]`);
			await picture("2-starting", "accounts.starting", stage("starting"));
			freeze = false;
			await approve(await open("3-", true));
			if (!needs) await picture("4-end", "accounts.ready", `${ended("done")} && ${SETTLED}`);
			else {
				await picture("4-end", "accounts.oneMore", `${shown(ONE_MORE)} && ${SETTLED}`);
				await press(ONE_MORE);
				await open("5-again-", true);
				await press(`${LOGIN} [data-action="cancel-login"]`);
				await picture("6-cancelled", "accounts.oneMore", `${ended("failed")} && ${shown(ONE_MORE)} && ${SETTLED}`);
				if (run.probe) {
					await press(`${END} [data-action="sign-in-again"]`);
					await approve(await open("", false));
					await picture("8-failed-button-end", "accounts.oneMore", `${ended("done")} && ${shown(ONE_MORE)} && ${SETTLED}`);
					await press("#setup-next");
					await page.until("the phone step", `document.querySelector("#settings").getAttribute("data-step") === "phone"`, 10_000);
					await press("#setup-next");
					await picture("9-last-step", "done.ready", `document.querySelector("#settings").getAttribute("data-step") === "done"`);
				} else {
					await press(ONE_MORE);
					await approve(await open("", false));
					await picture("7-again-end", "accounts.ready", `${ended("done")} && !${shown(ONE_MORE)} && ${SETTLED}`);
				}
			}
		} catch (error) {
			failures.push(`${run.name}: ${tildeHome(String(error)).slice(0, 300)}`);
			freeze = false;
			await page.shot(join(OUT, `${run.name}-stopped.png`)).catch(() => {});
			await live.mac.call("POST", "/login/cancel").catch(() => {});
		}
		facts.push({ run: run.name, ways, pressed });
		console.log(`SCREENS_RUN ${run.name} ${Math.round((Date.now() - began) / 1000)}s pictures=${facts.filter(({ name }) => name !== undefined).length} failures=${failures.length} ways=${ways.join(",")}`);
	}
	await page.release();
	await page.leave();
} catch (error) {
	failures.push(tildeHome(String(error instanceof Error ? error.stack ?? error.message : error)).slice(0, 1_200));
} finally {
	await cleanup();
}
writeFileSync(join(import.meta.dir, asked.length === 0 ? "sign-in-screens.json" : "sign-in-screens-some.json"), `${JSON.stringify({ browser: chrome?.version ?? null, failures, outside: leaks, processSamples: samples, facts }, null, "\t")}\n`);
console.log(`SCREENS_RESULT pictures=${facts.filter(({ name }) => name !== undefined).length} failures=${failures.length} outside=${leaks.length} samples=${samples.length}`);
for (const failure of failures) console.log(`SCREENS_FAILURE ${failure}`);
process.exit(failures.length === 0 ? 0 : 1);
