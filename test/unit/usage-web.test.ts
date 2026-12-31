import { test } from "bun:test";
import { readFileSync } from "node:fs";
import * as i18n from "../../web/i18n.js";
import * as insight from "../../web/insight.js";
import * as usage from "../../web/usage.js";
import { GUARDS } from "./usage-web.guards.ts";

i18n.setLanguage("ko");
const app = readFileSync(new URL("../../web/app.js", import.meta.url), "utf8");

for (const guard of GUARDS) test(`usage-web guard: ${guard.name}`, () => guard.run({ usage, insight, i18n, app }));
