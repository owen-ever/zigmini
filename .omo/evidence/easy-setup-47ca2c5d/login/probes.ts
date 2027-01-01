// Work 47ca2c5d, lane "login": what the report's WCAG table and behaviour claims rest on, read from the build after the change
// in /setup with the scripted accounts routes: the keyboard way to the main button and its focus ring, that opening the page
// again sends nothing, that the turning mark stands still with reduced motion and in the low-spec look, the size of every
// target, the text-spacing and scroll-owner reads, and the frontend skill's page lint where its folder is given.
// Each part stands alone: one that fails is named in `failed` and the others still run.
import { join } from "node:path";
import { CASES, DESKTOP, FACTS, focus, LINK, LOGIN, one, PHONE, type Tools } from "./cases.ts";
import type { View } from "./chrome.ts";

const TARGETS = `(() => [...document.getElementById("accounts-body").querySelectorAll("a[href], button, input, summary")]
	.filter((el) => !el.hidden && !el.disabled && el.getClientRects().length > 0)
	.map((el) => { const r = el.getBoundingClientRect(); return { what: el.getAttribute("data-part") ?? el.getAttribute("data-action") ?? el.tagName.toLowerCase(), text: el.textContent.trim().slice(0, 30), width: Math.round(r.width), height: Math.round(r.height) }; }))()`;
const SCROLLERS = `(() => [...document.querySelectorAll("*")].filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight)
	.map((el) => el.id ? "#" + el.id : el.tagName.toLowerCase() + (el.getAttribute("class") ? "." + el.getAttribute("class").trim().split(/\\s+/).join(".") : ""))
	.concat(document.scrollingElement.scrollHeight > innerHeight ? ["document"] : []))()`;
/** WCAG 1.4.12: the spacing a user may set, forced on every element of the page. */
const SPACED = "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }";
const MARK = `getComputedStyle(${one(`${LOGIN} [data-part="login-line"]`)}, "::before").animationName`;
const STAGE = `${one(LOGIN)}.getAttribute("data-stage")`;

export async function probes(t: Tools, out: string, skill: string | null): Promise<Record<string, unknown>> {
	const { page, script } = t;
	/** The case, on a page loaded at `view`. */
	const reach = async (id: string, view: View = DESKTOP) => {
		Object.assign(script, { language: "ko", login: null, next: null, signedIn: [], sent: [] });
		t.tabs.length = 0;
		await page.view(view);
		await page.scheme("light");
		const found = CASES.find((c) => c.id === id);
		if (found === undefined) throw new Error(`no case ${id}`);
		await found.reach(t);
		await page.js(focus(found.provider));
	};
	const result: Record<string, unknown> = {};
	const failed: string[] = [];
	const part = async (name: string, read: () => Promise<unknown>) => {
		result[name] = await read().catch((error: unknown) => {
			failed.push(`${name}: ${String(error).slice(0, 300)}`);
			return null;
		});
		console.log(`CAPTURE_PROBE ${name} ${result[name] === null ? "FAILED" : "read"}`);
	};

	await part("keyboard", async () => {
		await reach("open-claude");
		await page.js("document.activeElement?.blur(); true");
		let presses = 0;
		while (presses < 150 && !(await page.js<boolean>(`document.activeElement === ${one(LINK)}`))) {
			await page.key("Tab");
			presses += 1;
		}
		const ring = await page.js<Record<string, unknown>>(`(() => { const el = document.activeElement; const s = getComputedStyle(el); return { onMainButton: el === ${one(LINK)}, focusVisible: el.matches(":focus-visible"), outline: s.outlineStyle + " " + s.outlineWidth + " " + s.outlineColor, offset: s.outlineOffset, shadow: s.boxShadow.slice(0, 120) }; })()`);
		await page.shot(join(out, "probe-focus-main-button-1440-light-ko-after.png"));
		if (ring.onMainButton !== true) throw new Error(`the main button was not reached by ${presses} presses of Tab`);
		await page.key("Enter");
		const opened = await page.opened();
		await page.until("the waiting state after Enter", `${STAGE} === "waiting"`);
		return { tabPresses: presses, ring, enterOpened: opened, sent: [...script.sent] };
	});

	await part("openAgain", async () => {
		await reach("waiting-claude");
		const before = script.sent.length;
		await page.press(LINK);
		const opened = await page.opened();
		return { opened, newRequests: script.sent.slice(before), stage: await page.js(STAGE), label: await page.js(`${one(LINK)}.textContent`) };
	});

	await part("motion", async () => {
		await reach("waiting-claude");
		const turning = await page.js<string>(MARK);
		await page.reducedMotion(true);
		const reducedMotion = await page.js<string>(MARK);
		await page.shot(join(out, "probe-waiting-reduced-motion-1440-light-ko-after.png"));
		await page.reducedMotion(false);
		await page.js("document.documentElement.setAttribute('data-lite', ''); true");
		const lowSpec = await page.js<string>(MARK);
		await page.shot(join(out, "probe-waiting-low-spec-1440-light-ko-after.png"));
		await page.js("document.documentElement.removeAttribute('data-lite'); true");
		return { turning, reducedMotion, lowSpec };
	});
	await page.reducedMotion(false).catch(() => {});

	await part("targets", async () => {
		const targets: Record<string, unknown> = {};
		for (const id of ["choose-claude", "open-claude", "waiting-claude", "ask-code", "failed-cancelled", "done"]) for (const [view, least] of [[DESKTOP, 24], [PHONE, 44]] as const) {
			await reach(id, view);
			const all = await page.js<{ what: string; text: string; width: number; height: number }[]>(TARGETS);
			targets[`${id}-${view.width}`] = { least, count: all.length, under: all.filter((target) => target.width < least || target.height < least) };
		}
		return targets;
	});

	await part("textSpacing", async () => {
		const spaced: Record<string, unknown> = {};
		for (const id of ["open-claude", "waiting-claude", "failed-cancelled"]) for (const view of [DESKTOP, PHONE]) {
			await reach(id, view);
			await page.js(`(() => { const style = document.createElement("style"); style.id = "probe-spacing"; style.textContent = ${JSON.stringify(SPACED)}; document.head.append(style); return true; })()`);
			await page.js(focus(CASES.find((c) => c.id === id)!.provider));
			const { pageOverflow, cut, beyond } = await page.js<Record<string, unknown>>(FACTS);
			spaced[`${id}-${view.width}`] = { pageOverflow, cut, beyond };
			if (id === "open-claude") await page.shot(join(out, `probe-text-spacing-open-claude-${view.width}-light-ko-after.png`));
		}
		return spaced;
	});

	await part("scrollOwners", async () => {
		const scrollers: Record<string, unknown> = {};
		for (const view of [DESKTOP, PHONE]) {
			await reach("open-claude", view);
			scrollers[`setup-${view.width}`] = await page.js(SCROLLERS);
		}
		return scrollers;
	});

	await part("setupNext", async () => {
		await reach("done");
		return await page.js(`(() => { const next = document.getElementById("setup-next"); return { action: next.getAttribute("data-action"), disabled: next.disabled, main: next.classList.contains("update-run"), text: next.textContent }; })()`);
	});

	if (skill === null) result.lint = "not run: no frontend skill folder was given";
	else await part("lint", () => lintPages(t, reach, skill));
	await page.scheme("light").catch(() => {});
	return { ...result, failed };
}

/** The frontend skill's lint of the rendered page, on the page this run already drives; what lies in the accounts section is kept, and what is said of the page as a whole. */
async function lintPages(t: Tools, reach: (id: string, view: View) => Promise<void>, skill: string): Promise<Record<string, unknown>> {
	const { page } = t;
	const detect = await import(join(skill, "scripts/detect/index.ts"));
	const lint: Record<string, unknown> = {};
	for (const id of ["choose-claude", "open-claude", "waiting-claude", "done", "failed-cancelled"]) for (const view of [DESKTOP, PHONE]) {
		await reach(id, view);
		for (const scheme of ["light", "dark"] as const) {
			await page.scheme(scheme);
			const snapshot = await page.js<Record<string, unknown>>(`(${detect.collectPageSnapshot.toString()})(${JSON.stringify(detect.STYLE_PROPS)}, 20000)`);
			const box = await page.js<{ x: number; y: number; width: number; height: number }>(`(() => { const r = document.getElementById("accounts-body").getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
			const findings = detect.lintSnapshot(snapshot, {}) as { ruleId: string; severity: string; message: string; location: { kind: string; selector?: string; rect?: { x: number; y: number; width: number; height: number } } }[];
			const told = ({ ruleId, severity, message, location }: (typeof findings)[number]) => ({ ruleId, severity, message: message.slice(0, 200), selector: location.selector });
			const inside = findings.filter(({ location: { rect } }) => rect !== undefined && rect.x < box.x + box.width && rect.x + rect.width > box.x && rect.y < box.y + box.height && rect.y + rect.height > box.y);
			lint[`${id}-${view.width}-${scheme}`] = { all: findings.length, insideAccounts: inside.map(told), wholePage: findings.filter(({ location }) => location.kind === "page").map(told) };
		}
	}
	return lint;
}
