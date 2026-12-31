import { deepStrictEqual, ok } from "node:assert/strict";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { patchedSource, patchFile, SERIES, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 968: the updated-with-zigmini patch. Upstream's launcher tells the engine to look for a newer omo-ai on npm, offers it in a box, and
// installs it with `omo update` and the SDK's install.update. For the engine zigmini builds that is the original OMO, which leaves our
// engine as it is. The guards start the real launcher from an installation made in a temporary folder, as a process of its own, with a
// home of its own. A preload answers every request with an npm that has 5.1.190, newer than our 5.1.188, and writes the address down;
// the package managers on PATH only write down how they were called. Nothing here reaches npm, the internet or this user's folders.
const NAME = "updated-with-zigmini";
const PATCH = patchFile("omo", NAME);
const LIB = "packages/omo-native/bin/lib";
const NEWER = "5.1.190";
const SENPI_SRC = "packages/coding-agent/src";
/** What would install or name the original OMO. */
const ORIGINAL = /\b(?:npm|npx|bun|bunx|pnpm|yarn)\b|omo-ai|oh-my-open|omo\.dev/;

export interface Modules {
	/** The checkouts of the two repositories: omo with the patches, senpi as upstream has it (no patch of ours changes what is used here). */
	readonly omo: string;
	readonly senpi: string;
	/** The version names our engine has. */
	readonly versions: { readonly omo: string; readonly senpi: string };
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const { engineVersions } = await import(join(src, "engine/build-id.ts")) as typeof import("../../src/engine/build-id.ts");
	const release = JSON.parse(readFileSync(join(root, SERIES), "utf8")) as { readonly omo: string; readonly senpi: string };
	return { omo: source.tree, senpi: upstreamSource("senpi").tree, versions: engineVersions(release, { version: "0.0.6-beta", revision: 1 }), targets: source.targets };
}

interface Ran { readonly code: number; readonly text: string; readonly asked: readonly string[]; readonly started: readonly string[] }
/** `versioned`: <omo>/<version> behind a `current` link, as on a Mac. `plain`: no such link, which upstream also takes every Windows installation for. */
type Layout = "versioned" | "plain";
interface Install {
	readonly home: string;
	readonly pack: string;
	readonly senpi: string;
	/** Runs `bun <args>` in the temporary home, with the fake npm and the fake package managers. */
	readonly run: (args: readonly string[], env?: Readonly<Record<string, string>>) => Ran;
	/** Every file and link below the folder of the engines, with its content. */
	readonly files: () => Readonly<Record<string, string>>;
}

const write = (file: string, text: string, mode = 0o644) => {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, text, { mode });
};
const lines = (file: string) => existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];

async function installed(m: Modules, layout: Layout, use: (install: Install) => void | Promise<void>): Promise<void> {
	const base = realpathSync(mkdtempSync(join(tmpdir(), "zgw-968-")));
	try {
		const home = join(base, "home"), bin = join(base, "bin"), engines = join(home, ".zigmini/omo"), folder = join(engines, "0.0.6-beta");
		const pack = join(folder, "node_modules/omo-ai"), senpi = join(folder, "node_modules/@code-yeongyu/senpi");
		cpSync(join(m.omo, "packages/omo-native/bin"), join(pack, "bin"), { recursive: true });
		const manifest = JSON.parse(readFileSync(join(m.omo, "packages/omo-native/package.json"), "utf8")) as object;
		write(join(pack, "package.json"), JSON.stringify({ ...manifest, version: m.versions.omo }));
		write(join(folder, "package.json"), JSON.stringify({ dependencies: { "omo-ai": "file:./packs/omo-ai.tgz" } }));
		write(join(senpi, "package.json"), JSON.stringify({ name: "@code-yeongyu/senpi", version: m.versions.senpi, type: "module", exports: { "./runtime-manifest.json": "./dist/bundle/runtime-manifest.json" } }));
		write(join(senpi, "dist/bundle/runtime-manifest.json"), "{}");
		write(join(senpi, "dist/bundle/cli.js"), "");
		if (layout === "versioned") symlinkSync("0.0.6-beta", join(engines, "current"));
		const asked = join(base, "asked"), started = join(base, "started"), preload = join(base, "npm.ts");
		write(preload, `import { appendFileSync } from "node:fs";
globalThis.fetch = (async (address) => {
	appendFileSync(${JSON.stringify(asked)}, String(address) + "\\n");
	return Response.json({ beta: ${JSON.stringify(NEWER)}, latest: ${JSON.stringify(NEWER)}, version: ${JSON.stringify(NEWER)} });
}) as never;\n`);
		// `bun pm bin -g` only asks where bun keeps global programs; everything else a package manager is asked for would change something.
		for (const name of ["npm", "npx", "bun", "bunx", "pnpm", "yarn"]) {
			write(join(bin, name), `#!/bin/sh\nif [ "$1 $2" = "pm bin" ]; then echo "$HOME/.bun/bin"; exit 0; fi\necho "${name} $*" >> "${started}"\n`);
			chmodSync(join(bin, name), 0o755);
		}
		const run: Install["run"] = (args, env = {}) => {
			for (const file of [asked, started]) rmSync(file, { force: true });
			const out = Bun.spawnSync([process.execPath, ...args], { cwd: base, stdout: "pipe", stderr: "pipe", timeout: 20_000,
				env: { HOME: home, TMPDIR: base, PATH: `${bin}:/usr/bin:/bin`, LANG: "en_US.UTF-8", BUN_OPTIONS: `--preload=${preload}`, ...env } });
			return { code: out.exitCode, text: `${out.stdout.toString()}${out.stderr.toString()}`, asked: lines(asked), started: lines(started) };
		};
		const files = () => Object.fromEntries((readdirSync(engines, { recursive: true }) as string[]).sort().map((path) => {
			const file = join(engines, path), stat = lstatSync(file);
			return [path, stat.isSymbolicLink() ? `-> ${readlinkSync(file)}` : stat.isDirectory() ? "folder" : readFileSync(file, "utf8")];
		}));
		// The first start changes the first line of omo.js on a Mac (bug 850), and it proves that the installation runs.
		const first = run([join(pack, "bin/omo.js"), "--version"]);
		deepStrictEqual([first.code, first.text.trim()], [0, `omo ${m.versions.omo} (engine: senpi ${m.versions.senpi})`]);
		await use({ home, pack, senpi, run, files });
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
}

/** The answer names zigmini's update in English and Korean, and no way to the original OMO. */
function saysZigmini(text: string): void {
	deepStrictEqual([text.split("zigmini update").length - 1, /[가-힣]/.test(text), /[A-Za-z]{4,} [a-z]+ /.test(text), ORIGINAL.test(text)], [2, true, true, false], text);
}

async function updateChangesNothing(m: Modules, layout: Layout): Promise<void> {
	await installed(m, layout, ({ pack, run, files }) => {
		const before = files();
		for (const args of [["update"], ["update", "omo"], ["update", "--self"], ["update", "--dry-run"], ["update", "--help"]]) {
			const ran = run([join(pack, "bin/omo.js"), ...args]);
			deepStrictEqual([args, ran.code, ran.asked, ran.started], [args, 1, [], []], ran.text);
			saysZigmini(ran.text);
		}
		deepStrictEqual(files(), before);
	});
}

/** Runs a module text in the temporary home and returns the JSON it prints last. */
function ask(run: Install["run"], text: string, env?: Readonly<Record<string, string>>): { readonly value: unknown; readonly ran: Ran } {
	const ran = run(["-e", text], env);
	const last = ran.text.trim().split("\n").at(-1) ?? "";
	return { value: ran.code === 0 ? JSON.parse(last) : ran.text, ran };
}

/** The environment the launcher gives the engine. */
function environment(install: Install): Readonly<Record<"SENPI_BRAND" | "OMO_REINSTALL_COMMAND", string>> {
	const text = `const { senpiEnvironment } = await import(${JSON.stringify(join(install.pack, "bin/lib/engine-environment.js"))});
const { SENPI_BRAND, OMO_REINSTALL_COMMAND } = senpiEnvironment(${JSON.stringify(install.senpi)});
console.log(JSON.stringify({ SENPI_BRAND, OMO_REINSTALL_COMMAND }));`;
	return ask(install.run, text).value as ReturnType<typeof environment>;
}

/** What the engine does with the product profile the launcher gives it. */
function engineSays(m: Modules, install: Install, brand: string): { readonly value: unknown; readonly ran: Ran } {
	const file = (name: string) => JSON.stringify(join(m.senpi, SENPI_SRC, name));
	return ask(install.run, `const { checkForNewPiVersion } = await import(${file("utils/version-check.ts")});
const { brandProfile } = await import(${file("core/brand.ts")});
const { reinstallTarget } = await import(${file("modes/interactive/runtime-notice.ts")});
const profile = brandProfile();
console.log(JSON.stringify({ name: profile.name, newer: (await checkForNewPiVersion(profile.displayVersion))?.version ?? null, reinstall: reinstallTarget(profile, "senpi")?.installSpec ?? null }));`,
	{ SENPI_BRAND: brand });
}

/** install.update through the entry a script uses (\`omo-ai/sdk\`). */
function sdkUpdate(m: Modules, install: Install, input: object, env: Readonly<Record<string, string>> = {}): { readonly value: unknown; readonly ran: Ran } {
	return ask(install.run, `const { createOmoSdk } = await import(${JSON.stringify(join(m.omo, "packages/omo-native/sdk.ts"))});
console.log(JSON.stringify(await createOmoSdk().install.update(${JSON.stringify(input)})));`, env);
}
interface Refusal { readonly kind: string; readonly error: { readonly code: string; readonly message: string; readonly next_action: string; readonly details: unknown } }

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the engine doesn't ask npm for a newer version and has none to offer", run: (m) => installed(m, "versioned", (install) => {
		const { value, ran } = engineSays(m, install, environment(install).SENPI_BRAND);
		deepStrictEqual([value, ran.asked], [{ name: "OmO", newer: null, reinstall: null }, []]);
	}) },
	{ name: "omo update on a Mac says how zigmini is updated and changes nothing", run: (m) => updateChangesNothing(m, "versioned") },
	{ name: "omo update on Windows says how zigmini is updated and changes nothing", run: (m) => updateChangesNothing(m, "plain") },
	{ name: "a script that calls install.update gets the same answer and nothing is started", run: (m) => installed(m, "versioned", (install) => {
		const before = install.files();
		for (const input of [{}, { dry_run: true }]) {
			const { value, ran } = sdkUpdate(m, install, input);
			const { kind, error } = value as Refusal;
			deepStrictEqual([kind, error?.code, error?.details, ran.asked, ran.started], ["error", "unsupported", { reason: "part_of_zigmini", command: "zigmini update" }, [], []], ran.text);
			saysZigmini(error.message);
			ok(error.next_action.includes("zigmini update") && !ORIGINAL.test(error.next_action), error.next_action);
		}
		deepStrictEqual(install.files(), before);
	}) },
	{ name: "a damaged installation is told to come back through zigmini", run: (m) => installed(m, "versioned", (install) => {
		const steps = ["zigmini stop", "~/.zigmini/omo", "zigmini setup"];
		const inOrder = (text: string) => steps.map((step) => text.indexOf(step)).every((at, i, all) => at >= 0 && (i === 0 || at > all[i - 1]!));
		const { OMO_REINSTALL_COMMAND: hint } = environment(install);
		ok(inOrder(hint) && !ORIGINAL.test(hint), hint);
		rmSync(join(install.senpi, "dist/bundle/cli.js"));
		const ran = install.run([join(install.pack, "bin/omo.js"), "--print", "hello"]);
		ok(ran.code === 1 && inOrder(ran.text), ran.text);
		deepStrictEqual([ran.asked, ran.started, /reinstall with: (?:npm|bun)/.test(ran.text)], [[], [], false]);
	}) },
	{ name: "omo doctor names zigmini's update and doesn't look on npm", run: (m) => installed(m, "versioned", (install) => {
		const old = join(install.home, "npm/lib/node_modules/oh-my-openagent/package.json");
		write(old, JSON.stringify({ name: "oh-my-openagent", version: "4.0.0" }));
		write(join(install.home, ".npmrc"), `prefix=${join(install.home, "npm")}\n`);
		const { text, asked, started } = install.run([join(install.pack, "bin/omo.js"), "doctor"]);
		const line = (start: string) => text.split("\n").filter((entry) => entry.startsWith(start));
		deepStrictEqual([asked, started, line("INFO omo "), line("INFO Update:"), line("WARN legacy package")], [[], [],
			[`INFO omo · Edition: Native · Installed: ${m.versions.omo} (engine: senpi ${m.versions.senpi})`], ["INFO Update: zigmini update"],
			[`WARN legacy package oh-my-openagent@4.0.0 is still installed globally (npm: ${dirname(old)}). Remove: npm uninstall -g oh-my-openagent`]], text);
	}) },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the engine still shows itself as OmO with its own version", run: (m) => installed(m, "versioned", (install) => {
		const { logo, extensions, update: _update, ...profile } = JSON.parse(environment(install).SENPI_BRAND) as Record<string, unknown>;
		deepStrictEqual([typeof logo, extensions, profile], ["string", [join(install.pack, "plugin")],
			{ name: "OmO", command: "omo", displayVersion: m.versions.omo, configDir: ".omo", flatLayout: false, envPrefix: "OMO", userAgent: "omo", originator: "omo" }]);
	}) },
	{ name: "an OMO whose launcher names an update still offers it", run: (m) => installed(m, "versioned", (install) => {
		const brand = JSON.stringify({ name: "OmO", displayVersion: "5.1.188", update: { packageName: "omo-ai", distTag: "latest", command: "npm i -g omo-ai" } });
		const { value, ran } = engineSays(m, install, brand);
		deepStrictEqual([value, ran.asked], [{ name: "OmO", newer: NEWER, reinstall: "omo-ai" }, ["https://registry.npmjs.org/-/package/omo-ai/dist-tags"]]);
	}) },
	{ name: "an agent's session is refused install.update before it runs", run: (m) => installed(m, "versioned", (install) => {
		const { value, ran } = sdkUpdate(m, install, {}, { AI_AGENT: "1" });
		const { kind, error } = value as Refusal;
		deepStrictEqual([kind, error?.code, ran.asked, ran.started], ["error", "sender_not_allowed", [], []], ran.text);
	}) },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the launcher's own files", run: ({ targets }) => deepStrictEqual([...targets].sort(),
		["diagnostics-install-checks.js", "diagnostics-run.js", "engine-environment.js", "install-calls.js", "launcher.js", "package-paths.js"].map((file) => `${LIB}/${file}`)) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export const ZIGMINI_UPDATE_COMMAND = ", lines: 17 },
	{ file: PATCH, anchor: "+    // zigmini: no `update`.", lines: 1 },
	{ file: PATCH, anchor: "+    ...migrationReport(", lines: 1 },
	{ file: PATCH, anchor: "+export async function update(", lines: 4 },
	{ file: PATCH, anchor: "+  return { command: ZIGMINI_REINSTALL_STEPS }", lines: 1 },
	{ file: PATCH, anchor: "+    process.stderr.write(", lines: 2 },
	{ file: PATCH, anchor: "+  const update = ZIGMINI_UPDATE_COMMAND", lines: 1 },
	{ file: PATCH, anchor: "+      `omo ", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "update-in-the-profile", pattern: /\/\/ zigmini: no `update`\..*/g, replace: () => 'update: { packageName: "omo-ai", distTag: "beta", command: "npm i -g omo-ai@beta" },' },
	{ name: "doctor-installs-original", pattern: /migrationReport\(ports, null\)/g, replace: () => 'migrationReport(ports, "npm i -g omo-ai@beta")' },
	{ name: "original-update", pattern: /"zigmini update"/g, replace: () => '"npm i -g omo-ai@beta"' },
	{ name: "reinstall-without-stop", pattern: /zigmini stop, then /g, replace: () => "" },
	{ name: "reinstall-without-removal", pattern: /delete the folder ~\/\.zigmini\/omo, then /g, replace: () => "" },
	{ name: "reinstall-original", pattern: /command: ZIGMINI_REINSTALL_STEPS/g, replace: () => 'command: "bun add -g --trust omo-ai@beta"' },
	{ name: "how-left-out", pattern: /\$\{ZIGMINI_UPDATE_COMMAND\}/g, replace: () => "" },
	{ name: "command-left-out", pattern: /, command: ZIGMINI_UPDATE_COMMAND/g, replace: () => "" },
	{ name: "answered-as-done", pattern: /return failure\("unsupported", /g, replace: () => 'return (() => ({ kind: "ok", value: {}, error: { message: UPDATED_WITH_ZIGMINI } }))("", ' },
	{ name: "answer-of-another-code", pattern: /"unsupported"/g, replace: () => '"install_failed"' },
	{ name: "exit-as-updated", pattern: /process\.exitCode = 1/g, replace: () => "process.exitCode = 0" },
	{ name: "silent-update", pattern: /process\.stderr\.write\(/g, replace: () => "String(" },
	{ name: "doctor-without-version", pattern: /\$\{installed\}/g, replace: () => "" },
	{ name: "doctor-original-update", pattern: /const update = ZIGMINI_UPDATE_COMMAND/g, replace: () => 'const update = "npm i -g omo-ai@beta"' },
];
