// Work 47ca2c5d, lane "login": captures of every state of the sign-in panel of the model accounts, in /setup and in Settings,
// at 1440 and 390 wide. The six main states (MAIN) are pictured light and dark, in Korean and in English; every other state of
// the state table once per width, in Korean and light. It runs as the last step of checks.sh, inside that one heavy test slot:
//   bun .omo/evidence/easy-setup-47ca2c5d/login/shots.ts <before|after|both|settings> [frontend skill folder]
// "settings" pictures the states in Settings and goes through the sign-ins of real.ts, without /setup and the checks of probes.ts.
// What runs: the real page on a gateway of this checkout (world.ts), in a Chrome of its own (chrome.ts). "before" serves the web
// folder of the base commit (git archive of HEAD, so it is the page as it was, not a rebuilt one); "after" serves this checkout's.
// The accounts routes answer from a script (stub.ts), so every state can be held. The run after the change then goes through
// the checks of probes.ts and through sign-ins on the gateway's own accounts service with the fake provider (real.ts).
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { CASES, DESKTOP, FACTS, focus, PHONE, type Tools } from "./cases.ts";
import { type Page, startChrome } from "./chrome.ts";
import { scriptedAccounts } from "./stub.ts";
import { startWorld } from "./world.ts";

type Phase = "before" | "after";
const WANTED = process.argv[2];
const SETTINGS_ONLY = WANTED === "settings";
if (WANTED !== "before" && WANTED !== "after" && WANTED !== "both" && !SETTINGS_ONLY) {
	console.error("usage: bun shots.ts <before|after|both|settings> [frontend skill folder]");
	process.exit(2);
}
const ROOT = resolve(import.meta.dir, "../../../..");
const OUT = join(import.meta.dir, "shots");
/** DESIGN.md 4 asks every text at these widths too; they are measured, not pictured. 320 is the reflow width of WCAG 1.4.10. */
const MEASURED = [1024, 720, 641, 320];
/** Method choice, open the page, waiting, a reload while waiting, done and failed: pictured in both languages and both schemes, and before the change too. */
const MAIN = ["choose-claude", "open-claude", "waiting-claude", "waiting-claude-reloaded", "done", "failed-cancelled"];
const BOTH = ["light", "dark"] as const;

const cleanups: (() => Promise<string>)[] = [];
let cleaning: Promise<void> = Promise.resolve();
/** Ends what is registered now; a later call ends what was registered since. */
const cleanup = () => cleaning = cleaning.then(async () => {
	for (const step of cleanups.splice(0).reverse()) console.log(`CAPTURE_CLEANUP ${await step().catch((error: unknown) => `failed: ${String(error).slice(0, 200)}`)}`);
});
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(signal, () => { void cleanup().then(() => process.exit(130)); });

function baseWeb(): { dir: string; commit: string; remove: () => Promise<string> } {
	const dir = mkdtempSync(join(tmpdir(), "zgw-login47-base-"));
	const commit = Bun.spawnSync(["git", "-C", ROOT, "rev-parse", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
	const packed = Bun.spawnSync(["git", "-C", ROOT, "archive", "HEAD", "web"], { stdout: "pipe" });
	const unpacked = Bun.spawnSync(["tar", "-x", "-C", dir], { stdin: packed.stdout });
	if (packed.exitCode !== 0 || unpacked.exitCode !== 0 || !existsSync(join(dir, "web", "accounts.js"))) throw new Error("the web folder of the base commit could not be taken out of git");
	return { dir: join(dir, "web"), commit, remove: async () => { rmSync(dir, { recursive: true, force: true }); return `base web folder removed=${!existsSync(dir)}`; } };
}

async function capture(phase: Phase, page: Page, browser: string, skill: string | null): Promise<number> {
	const after = phase === "after";
	const base = after ? null : baseWeb();
	if (base !== null) cleanups.push(base.remove);
	const world = await startWorld(base?.dir ?? null);
	cleanups.push(world.stop);
	const { state: script, answer } = scriptedAccounts();
	await page.view(DESKTOP);
	await page.goto(`${world.web}/api/health`);
	await page.js("localStorage.setItem('zgw.tour.done', '1'); localStorage.setItem('zgw.clap.enabled', '0'); true");
	await page.hold(["/api/accounts", "/api/settings/language"], answer);
	const captures: Record<string, unknown>[] = [];
	const measures: Record<string, unknown>[] = [];
	const failures: string[] = [];
	for (const surface of ["setup", "settings"] as const) for (const c of CASES) {
		const main = MAIN.includes(c.id);
		if (SETTINGS_ONLY && surface !== "settings") continue;
		if (surface === "settings" ? !after || c.settings !== true : !after && !main) continue;
		const measured = after && surface === "setup";
		for (const lang of measured ? ["ko", "en"] as const : ["ko"] as const) {
			const schemes: readonly ("light" | "dark")[] = lang === "en" ? (main ? BOTH : []) : main || surface === "settings" ? BOTH : ["light"];
			// The page is loaded at the width it is pictured at, as a phone or a desktop browser loads it. A state that is only measured is loaded once.
			for (const view of schemes.length > 0 ? [DESKTOP, PHONE] : [DESKTOP]) {
				Object.assign(script, { language: lang, login: null, next: null, signedIn: [], sent: [] });
				const t: Tools = { page, script, web: world.web, surface, after, tabs: [] };
				try {
					await page.view(view);
					await page.scheme("light");
					await c.reach(t);
					for (const scheme of schemes) {
						await page.scheme(scheme);
						await page.js(focus(c.provider));
						const name = `${surface}-${c.id}-${view.width}-${scheme}-${lang}-${phase}`;
						await page.shot(join(OUT, `${name}.png`));
						captures.push({ name, ...(await page.js<Record<string, unknown>>(FACTS)), sent: [...script.sent], tabs: [...t.tabs] });
					}
					if (!measured || view !== DESKTOP) continue;
					for (const width of MEASURED) {
						await page.view({ width, height: 800, dpr: 1, mobile: width < 700 });
						await page.js(focus(c.provider));
						const { pageOverflow, cut, beyond } = await page.js<Record<string, unknown>>(FACTS);
						measures.push({ case: c.id, lang, width, pageOverflow, cut, beyond });
					}
				} catch (error) {
					failures.push(`${surface}/${c.id}/${lang}/${view.width}: ${String(error).slice(0, 300)}`);
				}
			}
		}
		console.log(`CAPTURE_CASE ${phase} ${surface}/${c.id} captures=${captures.length} failures=${failures.length}`);
	}
	const more: Record<string, unknown> = {};
	if (after) {
		Object.assign(script, { language: "ko", login: null, next: null, signedIn: [], sent: [] });
		const t: Tools = { page, script, web: world.web, surface: "setup", after: true, tabs: [] };
		if (!SETTINGS_ONLY) more.probes = await (await import("./probes.ts")).probes(t, OUT, skill).catch((error: unknown) => { failures.push(`probes: ${String(error).slice(0, 300)}`); return null; });
		more.real = await (await import("./real.ts")).realSignIn(t, world, OUT).catch((error: unknown) => { failures.push(`real sign-in: ${String(error).slice(0, 300)}`); return null; });
		for (const part of (more.probes as { failed?: readonly string[] } | null)?.failed ?? []) failures.push(`probes: ${part}`);
		const real = more.real as { pass?: boolean } | null;
		if (real !== null && real.pass !== true) failures.push("real sign-in: a check did not hold (see facts-after.json, real.checks)");
	}
	await page.release().catch(() => {});
	await page.leave().catch(() => {});
	await cleanup();
	writeFileSync(join(import.meta.dir, `facts-${SETTINGS_ONLY ? "settings" : phase}.json`), `${JSON.stringify({ phase, page: base === null ? "this checkout" : `base commit ${base.commit}`, browser, at: new Date().toISOString(), failures, captures, measures, ...more }, null, "\t")}\n`);
	console.log(`CAPTURE_RESULT phase=${phase} captures=${captures.length} measures=${measures.length} failures=${failures.length}`);
	for (const failure of failures) console.log(`CAPTURE_FAILURE ${phase} ${failure}`);
	return failures.length;
}

async function main(): Promise<number> {
	mkdirSync(OUT, { recursive: true });
	const chrome = await startChrome();
	let failed = 0;
	try {
		const page = await chrome.open();
		// The build after the change first: it is the one the report rests on. A phase that cannot start does not take the other with it.
		for (const phase of WANTED === "both" ? ["after", "before"] as const : [SETTINGS_ONLY ? "after" : WANTED as Phase]) {
			failed += await capture(phase, page, chrome.version, process.argv[3] ?? null).catch(async (error: unknown) => {
				console.log(`CAPTURE_ERROR ${phase} ${String(error instanceof Error ? error.stack ?? error.message : error).replaceAll(process.env.HOME ?? "\0", "~").slice(0, 1500)}`);
				await cleanup();
				return 1;
			});
		}
	} finally {
		await cleanup();
		console.log(`CAPTURE_CLEANUP ${await chrome.close()}`);
	}
	return failed === 0 ? 0 : 1;
}

if (import.meta.main) process.exit(await main().catch((error: unknown) => {
	console.log(`CAPTURE_ERROR ${String(error instanceof Error ? error.stack ?? error.message : error).replaceAll(process.env.HOME ?? "\0", "~").slice(0, 1500)}`);
	return 1;
}));
