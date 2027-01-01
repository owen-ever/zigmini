// Work 47ca2c5d, lane "login": the guards this work added or changed, run once against the code before the change and once
// against this checkout. "Before" is the src and web folders of the base commit as git holds them, with the files they reach,
// in a temporary folder; the guards themselves are this checkout's. A guard that fails before and passes now is one the change
// needs. Both runs use the same loader and the same process, so a failure before is not a fault of this way of running them.
// It runs as a step of checks.sh and writes red-before.json beside itself.
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { tildeHome } from "../../../../src/security/terms.ts";
import { importClosure } from "../../../../test/fixtures/mutation.ts";

const ROOT = resolve(import.meta.dir, "../../../..");
const UNIT = join(ROOT, "test/unit");

interface Guard { readonly name: string; readonly run: (modules: never) => unknown }
interface Suite { readonly file: string; readonly guards: readonly Guard[]; readonly modules: (tree: string) => Promise<Record<string, unknown>> }

const web = await import(join(UNIT, "accounts-web.guards.ts"));
const setup = await import(join(UNIT, "onboarding-web.guards.ts"));
const service = await import(join(UNIT, "accounts-service.guards.ts"));
const api = await import(join(UNIT, "accounts-api.guards.ts"));
const language = await import(join(UNIT, "accounts-sign-in-language.guards.ts"));
const SUITES: readonly Suite[] = [
	{ file: "test/unit/accounts-web.guards.ts", guards: web.GUARDS, modules: (tree) => web.load(join(tree, "src"), join(tree, "web")) },
	{ file: "test/unit/onboarding-web.guards.ts", guards: setup.GUARDS, modules: (tree) => setup.load(join(tree, "src"), join(tree, "web")) },
	{ file: "test/unit/accounts-service.guards.ts", guards: service.GUARDS, modules: (tree) => service.load(join(tree, "src")) },
	{ file: "test/unit/accounts-api.guards.ts", guards: api.GUARDS, modules: (tree) => api.load(join(tree, "src")) },
	// As test/unit/accounts-sign-in-language.test.ts hands them over: the page's modules with its main dictionary, and the text of app.js.
	{ file: "test/unit/accounts-sign-in-language.guards.ts", guards: language.GUARDS, modules: async (tree) => {
		const i18n = await import(join(tree, "web/i18n.js"));
		i18n.registerStrings((await import(join(tree, "web/i18n/main.js"))).default);
		return { accounts: await import(join(tree, "web/accounts.js")), i18n, app: readFileSync(join(tree, "web/app.js"), "utf8") };
	} },
];

/** What a guard ended with: null, or its failure. One that waits on something the older code never does ends as a failure after 20 s. */
async function outcome(run: () => unknown): Promise<unknown> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<Error>((done) => { timer = setTimeout(() => done(new Error("the guard did not end in 20 s")), 20_000); });
	try {
		return await Promise.race([Promise.resolve().then(run).then(() => null, (error: unknown) => error ?? new Error("failed without a reason")), late]);
	} finally {
		clearTimeout(timer);
	}
}

/** The names of the guards that fail on `tree`, each with the first line of its failure. */
async function failing(suite: Suite, tree: string): Promise<{ guard: string; failure: string }[]> {
	const modules = await suite.modules(tree);
	const english = () => (modules.i18n as { setLanguage?: (language: string, stored: null) => void } | undefined)?.setLanguage?.("en", null);
	const failed: { guard: string; failure: string }[] = [];
	// A guard that fails may print the whole page it compared; the record keeps the first line of its failure instead.
	const print = console.log;
	console.log = () => {};
	try {
		for (const guard of suite.guards) {
			english();
			const error = await outcome(() => guard.run(modules as never));
			if (error !== null) failed.push({ guard: guard.name, failure: tildeHome(String(error instanceof Error ? error.message : error).split("\n")[0]!).slice(0, 220) });
		}
	} finally {
		console.log = print;
		english();
	}
	return failed;
}

const base = mkdtempSync(join(tmpdir(), "zgw-login47-red-"));
let code = 1;
try {
	const commit = Bun.spawnSync(["git", "-C", ROOT, "rev-parse", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
	const paths = ["src", "web", ...importClosure(ROOT, ["src", "web"])];
	const packed = Bun.spawnSync(["git", "-C", ROOT, "archive", "HEAD", "--", ...paths], { stdout: "pipe", stderr: "pipe" });
	const unpacked = Bun.spawnSync(["tar", "-x", "-C", base], { stdin: packed.stdout });
	if (packed.exitCode !== 0 || unpacked.exitCode !== 0 || !existsSync(join(base, "web/accounts.js"))) throw new Error(`the base commit's folders could not be taken out of git: ${packed.stderr.toString().slice(0, 300)}`);
	symlinkSync(join(ROOT, "node_modules"), join(base, "node_modules"));
	const suites: Record<string, unknown>[] = [];
	for (const suite of SUITES) {
		const before = await failing(suite, base);
		const now = await failing(suite, ROOT);
		suites.push({ suite: suite.file, guards: suite.guards.length, failBefore: before, failNow: now });
		console.log(`RED_BEFORE ${suite.file} guards=${suite.guards.length} fail_before=${before.length} fail_now=${now.length}`);
		for (const { guard } of before) console.log(`RED_BEFORE   fails before: ${guard}`);
		for (const { guard, failure } of now) console.log(`RED_BEFORE   FAILS NOW: ${guard}: ${failure}`);
	}
	const count = (key: "failBefore" | "failNow") => suites.reduce((sum, suite) => sum + (suite[key] as unknown[]).length, 0);
	writeFileSync(join(import.meta.dir, "red-before.json"), `${JSON.stringify({ base: commit, at: new Date().toISOString(), failBefore: count("failBefore"), failNow: count("failNow"), suites }, null, "\t")}\n`);
	console.log(`RED_BEFORE_RESULT base=${commit} fail_before=${count("failBefore")} fail_now=${count("failNow")}`);
	code = count("failNow") === 0 && count("failBefore") > 0 ? 0 : 1;
} finally {
	rmSync(base, { recursive: true, force: true });
	console.log(`RED_BEFORE_CLEANUP temporary folder removed=${!existsSync(base)}`);
}
process.exit(code);
