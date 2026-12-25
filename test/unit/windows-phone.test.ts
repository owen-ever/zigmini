import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as access from "../../src/cli/access.ts";
import * as accessWeb from "../../web/access-firewall.js";
import * as enroll from "../../src/enroll.ts";
import * as firewall from "../../src/cli/firewall.ts";
import * as messages from "../../src/cli/messages.ts";
import * as pair from "../../src/cli/pair.ts";
import * as setup from "../../src/cli/setup.ts";
import * as appDownloadWeb from "../../web/app-download.js";
import * as enrollWeb from "../../web/enroll.js";
import * as i18n from "../../web/i18n.js";
import { GUARDS } from "./windows-phone.guards.ts";

afterEach(() => {
	i18n.setWindows(false);
	i18n.setLanguage("en", null);
});

for (const guard of GUARDS) test(`windows phone: ${guard.name}`, () => guard.run({ access, accessWeb, app: readFileSync(join(import.meta.dir, "../../web/app.js"), "utf8"), enroll, firewall, messages, pair, setup }));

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
