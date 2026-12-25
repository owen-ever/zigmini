import { afterEach, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as accounts from "../../web/accounts.js";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import { GUARDS } from "./accounts-sign-in-language.guards.ts";

// Bug 769: a language change during a model account sign-in (accounts-sign-in-language.guards.ts).

// web/app.js redraws its language select from the page's main dictionary.
i18n.registerStrings(mainStrings);
const modules = { accounts, i18n, app: readFileSync(join(import.meta.dir, "../../web/app.js"), "utf8") };

afterEach(() => i18n.setLanguage("en", null));

for (const guard of GUARDS) test(`accounts sign-in language: ${guard.name}`, async () => { await guard.run(modules); });
