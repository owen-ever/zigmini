import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as access from "../../src/cli/access.ts";
import * as accessWeb from "../../web/access-firewall.js";
import * as enroll from "../../src/enroll.ts";
import * as firewall from "../../src/cli/windows-firewall.ts";
import * as messages from "../../src/cli/messages.ts";
import * as pair from "../../src/cli/pair.ts";
import * as ports from "../../src/phone-ports.ts";
import * as setup from "../../src/cli/setup.ts";
import * as appDownloadWeb from "../../web/app-download.js";
import * as enrollWeb from "../../web/enroll.js";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import { GUARDS } from "./windows-phone.guards.ts";

i18n.registerStrings(mainStrings);

afterEach(() => {
	i18n.setWindows(false);
	i18n.setLanguage("en", null);
});

for (const guard of GUARDS) test(`windows phone: ${guard.name}`, () => guard.run({ access, accessWeb, app: readFileSync(join(import.meta.dir, "../../web/app.js"), "utf8"), enroll, firewall, messages, pair, ports, setup }));

test("the program that waits for the approval does not work in the home folder, so an uninstall can remove it meanwhile", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-win-phone-root-")));
	const told = Promise.withResolvers<string>();
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async (req) => {
		told.resolve(await req.text());
		return new Response();
	} });
	try {
		const { open } = firewall.systemFirewallDeps(join(root, "run"), process.platform, root);
		// It leaves the folder before it tells: Windows would not remove the folder of a running program here either.
		expect(open([process.execPath, "-e", `const cwd = process.cwd(); process.chdir(${JSON.stringify(tmpdir())}); await fetch("http://127.0.0.1:${server.port}", { method: "POST", body: cwd })`])).toBeNumber();
		expect(await told.promise).toBe(root);
	} finally {
		await server.stop();
		rmSync(root, { recursive: true, force: true });
	}
});

test("the warning about a public network names the switch as the page writes it", () => {
	for (const lang of ["en", "ko"] as const) {
		i18n.setLanguage(lang, null);
		const warning = messages.message(lang, "firewallPublic", { where: messages.message(lang, "publicSwitchInSettings") });
		for (const key of ["settings.access.title", "settings.access.public.title"]) expect(warning).toContain(i18n.t(key));
		for (const text of [messages.message(lang, "publicNeedsHomeWifi"), i18n.t("settings.access.public.leaves")]) expect(text).toContain(i18n.t("settings.access.homeWifi"));
	}
});

test("the notice of an unused port names the button and the section as the page writes them", () => {
	for (const lang of ["en", "ko"] as const) {
		i18n.setLanguage(lang, null);
		const inDoctor = messages.message(lang, "doctorUnusedPortClose");
		for (const text of [inDoctor, messages.message(lang, "firewallUnusedClose")]) expect(text).toContain(i18n.t("settings.access.unused.close"));
		expect(inDoctor).toContain(i18n.t("settings.access.title"));
	}
});

test("the pages name the PC, not the Mac, when a Windows gateway does not know its address", async () => {
	for (const [windows, name] of [[true, /\bPC\b/], [false, /\bMac\b|맥/]] as const) {
		for (const lang of ["en", "ko"] as const) {
			i18n.setWindows(windows);
			i18n.setLanguage(lang, null);
			const seen: string[] = [];
			const deps = {
				fetch: async () => Response.json({ error: "access_url_unknown" }, { status: 503 }),
				now: () => 0, qrcode: undefined, setInterval: () => 0, clearInterval: () => {}, render: (view: { message: string }) => { seen.push(view.message); },
			};
			await enrollWeb.createEnrollment(deps as never).renew();
			await appDownloadWeb.createAppDownload(deps as never).renew();
			expect(seen.filter((text) => name.test(text))).toHaveLength(2);
		}
	}
});
