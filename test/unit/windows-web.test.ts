import { afterEach, expect, test } from "bun:test";
import { unsupportedFeature } from "../../src/runtime/platform.ts";
import * as enroll from "../../web/enroll.js";
import * as i18n from "../../web/i18n.js";
import * as schedules from "../../web/schedules.js";

afterEach(() => i18n.setLanguage("en", null));

// Improvement 700: the gateway answers a code; the page says the same sentence in the page's own language, which may differ from
// the gateway's. Without a text of its own the page showed only the code.
test("the pages say what Windows cannot do yet, in the language of the page", () => {
	for (const lang of ["en", "ko"] as const) {
		i18n.setLanguage(lang, null);
		expect(schedules.errorText(400, { error: "script_unsupported" }, null)).toBe(unsupportedFeature("scheduleScript", "win32")![lang]);
		expect(enroll.errorLine("unsupported_platform")).toBe(unsupportedFeature("phone", "win32")![lang]);
	}
});
