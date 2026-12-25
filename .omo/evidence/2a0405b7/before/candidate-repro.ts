// Two small reproductions on the unchanged code: run from a checkout with "bun <this file>".
import { join } from "node:path";
const root = process.cwd();
const { setLanguage } = await import(join(root, "web/i18n.js"));
const { SETUP_STEPS, setupView } = await import(join(root, "web/onboarding.js"));
setLanguage("en", { documentElement: {}, querySelectorAll: () => [] });
const expected = /setup\.count === "([^"]+)"/.exec(await Bun.file(join(root, "test/e2e/web-onboarding.ts")).text())?.[1];
const shown = setupView(0, false).count;
console.log("WEB_ONBOARDING " + JSON.stringify({ steps: SETUP_STEPS.map((s) => s.id), testExpects: expected, pageShows: shown, check: shown === expected }));

const { enumerateMutants } = await import(join(root, "test/fixtures/mutation.ts"));
const guards = await import(join(root, "test/engine-source/agent-isolation-t03.guards.ts"));
const mutants = enumerateMutants(guards.MUTATION_REGIONS, guards.MUTATION_OPERATORS);
const typed = mutants.find((m) => m.before.includes("readonly recovered?: true },"));
const code = (line) => new Bun.Transpiler({ loader: "ts" }).transformSync("export function f(\n" + line.slice(1) + "\n): object { return accepted; }");
console.log("TYPE_ONLY_MUTANT " + JSON.stringify({ candidates: mutants.length, operator: typed?.operator, line: typed?.line, before: typed?.before.trim(), after: typed?.after.trim(),
	sameJavaScript: typed !== undefined && code(typed.before) === code(typed.after) }));
process.exit(0);
