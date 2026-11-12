import { test } from "bun:test";
import { setLanguage } from "../../web/i18n.js";
import { GUARDS, type Modules } from "./agent-collaboration-gaps-race.guards.ts";

setLanguage("en");
const src = process.env.GAPS_RACE_MUTATION_SOURCE ?? new URL("../../src", import.meta.url).pathname;
const web = process.env.GAPS_RACE_MUTATION_WEB ?? new URL("../../web", import.meta.url).pathname;
const modules: Modules = {
	storage: await import(`${src}/store.ts`), hub: await import(`${src}/hub.ts`), approvals: await import(`${src}/approvals.ts`),
	files: await import(`${src}/agent/files.ts`), collaboration: await import(`${src}/agent/collaboration.ts`), web: await import(`${web}/collaboration.js`),
};
for (const guard of GUARDS) test(guard.name, () => guard.run(modules), 30000);
