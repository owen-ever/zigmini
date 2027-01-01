import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as MessagesModule from "../../src/cli/messages.ts";
import type * as ServerModule from "../../src/cli/onboarding-server.ts";
import type * as SetupModule from "../../src/cli/setup.ts";
import type * as ShortcutModule from "../../src/cli/desktop-shortcut.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { context } from "./cli-launchd.guards.ts";
import { BASE, withSandbox } from "./cli-setup.guards.ts";
import { completePage, withPage } from "./onboarding-server.guards.ts";

// Improvement 1029: the web page on the desktop (src/cli/desktop-shortcut.ts), made once by the setup page and removed by the uninstall. The
// guards take the modules as parameters so test/mutation/desktop-shortcut.test.ts runs them against mutated copies of src/.

export interface Modules {
	readonly shortcut: typeof ShortcutModule;
	readonly setup: typeof SetupModule;
	readonly server: typeof ServerModule;
	readonly messages: typeof MessagesModule;
}

const URL = "http://127.0.0.1:18200/";
const PAGE = { ...BASE, nonInteractive: false, acceptLicense: false, noOpen: true } as const;

async function withDesktop(body: (place: { readonly home: string; readonly desktop: string }) => void | Promise<void>): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), "zgw-desktop-"));
	const place = { home: join(root, "home"), desktop: join(root, "Desktop") };
	mkdirSync(place.desktop);
	mkdirSync(place.home);
	try {
		await body(place);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the shortcut opens the web page with the system's own kind of file, and the uninstall takes it away", run: (m) => withDesktop(async ({ home, desktop }) => {
		const file = join(desktop, "Zigmini.webloc");
		strictEqual(await m.shortcut.addShortcut(home, URL, async () => desktop, "darwin"), file);
		deepStrictEqual(readdirSync(desktop), ["Zigmini.webloc"]);
		if (process.platform === "darwin") strictEqual(Bun.spawnSync(["/usr/bin/plutil", "-extract", "URL", "raw", file]).stdout.toString().trim(), URL);
		deepStrictEqual(m.shortcut.shortcutFile(URL, "win32"), { name: "Zigmini.url", text: `[InternetShortcut]\r\nURL=${URL}\r\n` });
		strictEqual(m.shortcut.removeShortcut(home), true);
		deepStrictEqual([readdirSync(desktop), readdirSync(home)], [[], []]);
		strictEqual(m.shortcut.removeShortcut(home), false);
	}) },
	{ name: "one that the person has deleted does not come back, and a file of the same name stays as it is", run: (m) => withDesktop(async ({ home, desktop }) => {
		const file = join(desktop, "Zigmini.webloc");
		writeFileSync(file, "mine");
		strictEqual(await m.shortcut.addShortcut(home, URL, async () => desktop, "darwin"), null);
		deepStrictEqual([readFileSync(file, "utf8"), m.shortcut.removeShortcut(home), existsSync(file)], ["mine", false, true]);
		rmSync(file);
		ok(await m.shortcut.addShortcut(home, URL, async () => desktop, "darwin"));
		rmSync(file);
		strictEqual(await m.shortcut.addShortcut(home, URL, () => { throw new Error("must_not_look"); }, "darwin"), null);
		strictEqual(existsSync(file), false);
		strictEqual(m.shortcut.removeShortcut(home), true);
		for (const folder of ["", join(desktop, "gone")]) {
			strictEqual(await m.shortcut.addShortcut(home, URL, async () => folder, "darwin"), null);
			deepStrictEqual(readdirSync(home), []);
		}
	}) },
	{ name: "the desktop folder: a test install names its own, a Mac has it in the home folder, and Windows is asked", run: async (m) => {
		const never = () => { throw new Error("must_not_ask"); };
		strictEqual(await m.shortcut.desktopFolder({ [m.shortcut.DESKTOP_VARIABLE]: "/test" }, "/u", never, "win32"), "/test");
		strictEqual(await m.shortcut.desktopFolder({ [m.shortcut.DESKTOP_VARIABLE]: "/test" }, "/u", never, "darwin"), "/test");
		strictEqual(await m.shortcut.desktopFolder({}, "/u", never, "darwin"), "/u/Desktop");
		const korean = "C:\\Users\\u\\OneDrive\\바탕 화면";
		strictEqual(await m.shortcut.desktopFolder({}, "C:\\Users\\u", async () => ({ stdout: `${Buffer.from(korean, "utf8").toString("base64")}\r\n` }), "win32"), korean);
		strictEqual(await m.shortcut.desktopFolder({}, "C:\\Users\\u", async () => ({ stdout: "" }), "win32"), "");
	} },
	{ name: "only a finished setup page makes the shortcut: not a later setup, not one without the page, not a failed start", run: async (m) => {
		await withSandbox({}, async (box) => {
			let made = 0;
			const deps = { ...box.deps, addShortcut: async () => `desktop ${++made}` };
			strictEqual(await withPage(m.server, deps, (inner) => m.setup.runSetup(PAGE, inner), async (run) => { await completePage(run, "en"); }), 0);
			strictEqual(made, 1);
			ok(box.out.includes(m.messages.message("en", "shortcutMade")));
			strictEqual(await m.setup.runSetup(PAGE, { ...deps, onboarding: () => { throw new Error("page_must_not_start"); } }), 0);
			strictEqual(await m.setup.runSetup(BASE, deps), 0);
			strictEqual(await m.setup.runSetup({ ...BASE, engineOnly: true }, deps), 0);
			strictEqual(made, 1);
		});
		await withSandbox({ startCode: 1 }, async (box) => {
			const deps = { ...box.deps, addShortcut: async () => { throw new Error("must_not_make"); } };
			await withPage(m.server, deps, (inner) => m.setup.runSetup(PAGE, inner), async (run) => {
				strictEqual((await completePage(run, "en")).ok, false);
				await run.page.stop();
			});
			ok(!box.err.join("").includes("must_not_make"), box.err.join(""));
		});
		for (const [addShortcut, line] of [[async () => null, null], [async () => { throw new Error("denied"); }, "denied"]] as const) {
			await withSandbox({}, async (box) => {
				strictEqual(await withPage(m.server, { ...box.deps, addShortcut }, (inner) => m.setup.runSetup(PAGE, inner), async (run) => { await completePage(run, "en"); }), 0);
				strictEqual(box.out.includes(m.messages.message("en", "shortcutMade")), false);
				deepStrictEqual(box.err, line === null ? [] : [m.messages.message("en", "shortcutFailed", { error: line })]);
			});
		}
	} },
	{ name: "the uninstall says that the shortcut is gone, says nothing without one, and goes on when it cannot remove it", run: (m) => {
		const ctx = context({ HOME: "/u", ZIGMINI_HOME: "/z" });
		const away = (record: string | null, remove: (path: string) => void) => {
			const out: string[] = [], err: string[] = [];
			m.shortcut.shortcutAway({ readText: (path) => path === "/z/desktop-shortcut" ? record : null, remove, out: (text) => { out.push(text); }, err: (text) => { err.push(text); } }, ctx);
			return { out, err };
		};
		const removed: string[] = [];
		deepStrictEqual(away("/u/Desktop/Zigmini.webloc\n", (path) => { removed.push(path); }), { out: [m.messages.message("en", "shortcutRemoved")], err: [] });
		deepStrictEqual(removed, ["/u/Desktop/Zigmini.webloc", "/z/desktop-shortcut"]);
		deepStrictEqual(away(null, () => { throw new Error("must_not_remove"); }), { out: [], err: [] });
		deepStrictEqual(away("/u/Desktop/Zigmini.webloc\n", () => { throw new Error("EPERM"); }), { out: [], err: ["EPERM\n"] });
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/desktop-shortcut.ts", anchor: "export function shortcutFile(" },
	{ file: "src/cli/desktop-shortcut.ts", anchor: "export async function desktopFolder(" },
	{ file: "src/cli/desktop-shortcut.ts", anchor: "export async function addShortcut(" },
	{ file: "src/cli/desktop-shortcut.ts", anchor: "export function removeShortcut(" },
	{ file: "src/cli/setup.ts", anchor: "async function shortcutStep(" },
	{ file: "src/cli/desktop-shortcut.ts", anchor: "export function shortcutAway(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string): Promise<Modules> => ({
	shortcut: await import(join(src, "cli/desktop-shortcut.ts")),
	setup: await import(join(src, "cli/setup.ts")),
	server: await import(join(src, "cli/onboarding-server.ts")),
	messages: await import(join(src, "cli/messages.ts")),
});
