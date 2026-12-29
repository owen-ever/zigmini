import { test } from "bun:test";
import * as i18n from "../../web/i18n.js";
import * as insight from "../../web/insight.js";
import * as usage from "../../web/usage.js";
import { GUARDS } from "./usage-web.guards.ts";

i18n.setLanguage("ko");

for (const guard of GUARDS) test(`usage-web guard: ${guard.name}`, () => guard.run({ usage, insight, i18n }));
