import { test } from "bun:test";
import * as i18n from "../../web/i18n.js";
import * as insight from "../../web/insight.js";
import * as workpage from "../../web/workpage.js";
import { GUARDS } from "./workpage-pane-web.guards.ts";

i18n.setLanguage("ko");

for (const guard of GUARDS) test(`workpage-pane-web guard: ${guard.name}`, () => guard.run({ workpage, insight, i18n }));
