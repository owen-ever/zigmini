import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { importPlaced, patchedSource, patchFile, SERIES } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 1002: the desktop-engine-source patch. The engine downloads the program for computer use at its first use and made the address from
// its own version name, which no upstream release has: HTTP 404 on every platform. The guards run the engine's own download, status line
// and doctor with the name src/engine/build-id.ts gives. The internet is a function that has only the addresses scripts/mirror-release.ts
// fills (host/omo-check/source/mirrors.ts), so an address nobody fills comes back with 404, as it did for the users.
const NAME = "desktop-engine-source";
const PATCH = patchFile("omo", NAME);
const OURS = "host/omo-check/source/mirrors.ts";
const FILES = {
	acquire: "packages/senpi-desktop-engine/src/acquire.ts",
	status: "packages/omo-senpi/src/components/computer-use/engine-source.ts",
	doctor: "packages/omo-native/computer-use-doctor-runtime.ts",
	findings: "packages/omo-native/bin/lib/computer-use-doctor.js",
} as const;

type Fn = (...args: unknown[]) => unknown;
export interface Modules {
	readonly at: (file: keyof typeof FILES, name: string) => Fn;
	/** Our repository for the program, and the address there of a file of an OMO release. */
	readonly repository: string;
	readonly address: (omo: string, file: string) => string;
	readonly targets: readonly string[];
	readonly tree: string;
	/** The OMO release our engine is built from, and the version name an engine of ours gets on a release. */
	readonly omo: string;
	readonly named: (own: string, omo?: string) => string;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const modules = await importPlaced(source, Object.values(FILES));
	const { engineVersions } = await import(join(src, "engine/build-id.ts")) as typeof import("../../src/engine/build-id.ts");
	const { MIRRORS, ourAddress } = await import(join(root, OURS)) as typeof import("../../host/omo-check/source/mirrors.ts");
	const release = JSON.parse(readFileSync(join(root, SERIES), "utf8")) as { readonly omo: string; readonly senpi: string };
	return {
		repository: MIRRORS.desktop.ours,
		address: (omo, file) => ourAddress("desktop", `https://github.com/code-yeongyu/oh-my-openagent/releases/download/v${omo}/${file}`),
		targets: source.targets,
		tree: source.tree,
		omo: release.omo,
		named: (own, omo = release.omo) => engineVersions({ ...release, omo }, { version: own, revision: 1 }).omo,
		at(file, name) {
			const value = modules[FILES[file]]?.[name];
			if (typeof value !== "function") throw new Error(`engine_source_export_missing:${name}`);
			return value as Fn;
		},
	};
}

const HOSTS = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "win32-arm64", "win32-x64"] as const;
const hash = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
const program = (host: string) => `the program for ${host}`;
const CHECKSUMS = "senpi-desktop-engine-checksums.txt";
const fileOf = (host: string) => `senpi-desktop-engine-${host}${host.startsWith("win32-") ? ".exe" : ""}`;

/** The internet: our release of `omo` and nothing else. `asked` has every address in the order of the alphabet. */
function internet({ address }: Modules, omo: string) {
	const files = new Map(HOSTS.map((host) => [fileOf(host), program(host)]));
	files.set(CHECKSUMS, [...files].map(([file, text]) => `${hash(text)}  ${file}\n`).join(""));
	const there = new Map([...files].map(([file, text]) => [address(omo, file), text]));
	const asked: string[] = [];
	return {
		asked: () => asked.splice(0).sort(),
		fetch: async (url: string) => {
			asked.push(url);
			const text = there.get(url);
			return text === undefined ? new Response("Not Found", { status: 404 }) : new Response(text);
		},
	};
}

/** A computer that never used computer use. No program lies in any of the places the engine looks in. */
async function computer(use: (home: string, nowhere: object) => void | Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-1002-")));
	try {
		await use(home, { runtimeDir: "", execDir: join(home, "exec"), packageDir: join(home, "package/engine"), repoRoot: join(home, "repo") });
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

type Got = { readonly path: string | null; readonly sha256?: string; readonly diagnostic?: { readonly cause: string } };
const cacheOf = (home: string) => join(home, ".omo/cache/senpi-desktop-engine");
const get = (m: Modules, home: string, options: object) => m.at("acquire", "acquireDesktopEngine")({ cacheDir: cacheOf(home), ...options }) as Promise<Got>;

/** An installed omo-ai with this version, as the engine finds itself: OMO_BIN is its launcher. */
function installed(home: string, version: string): Record<string, string> {
	const bin = join(home, "omo-ai/bin/omo.js");
	mkdirSync(dirname(bin), { recursive: true });
	writeFileSync(join(home, "omo-ai/package.json"), JSON.stringify({ name: "omo-ai", version }));
	return { HOME: home, OMO_BIN: bin };
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a new computer gets the program of every platform from our release of the OMO release below", async run(m) {
		for (const omo of [m.omo, "5.2.0-beta.1"]) for (const host of HOSTS) {
			await computer(async (home, locatorOptions) => {
				const net = internet(m, omo);
				const got = await get(m, home, { version: m.named("0.0.7-beta", omo), host, locatorOptions, fetch: net.fetch });
				deepStrictEqual([got.diagnostic?.cause, got.sha256], [undefined, hash(program(host))]);
				strictEqual(readFileSync(got.path!, "utf8"), program(host));
				deepStrictEqual(net.asked(), [fileOf(host), CHECKSUMS].map((file) => m.address(omo, file)).sort());
			});
		}
	} },
	{ name: "the next engine on the same OMO release takes the program that is already there, and one on another release does not", async run(m) {
		await computer(async (home, locatorOptions) => {
			const net = internet(m, m.omo), host = "win32-x64";
			const first = await get(m, home, { version: m.named("0.0.7-beta"), host, locatorOptions, fetch: net.fetch });
			ok(first.path?.startsWith(join(cacheOf(home), m.omo, host)), String(first.path ?? first.diagnostic?.cause));
			net.asked();
			for (const version of [m.named("0.0.8-beta"), m.omo]) {
				strictEqual((await get(m, home, { version, host, locatorOptions, fetch: net.fetch })).path, first.path);
				strictEqual((m.at("acquire", "findCachedDesktopEngine")({ version, host, cacheDir: cacheOf(home) }) as Got).path, first.path);
			}
			strictEqual((await get(m, home, { version: m.named("0.0.8-beta", "5.1.189"), host, locatorOptions, allowDownload: false })).path, null);
			deepStrictEqual(net.asked(), []);
		});
	} },
	{ name: "the status line says where the program comes from, and later which OMO release it is of", async run(m) {
		await computer(async (home, nowhere) => {
			const env = installed(home, m.named("0.0.7-beta")), at = { ...nowhere, platform: "win32", arch: "x64" };
			const status = () => m.at("status", "describeEngineSource")(undefined, env, at) as string;
			ok(status().includes(`${fileOf("win32-x64")} from ${m.repository} v${m.omo} `), status());
			const got = await get(m, home, { version: m.named("0.0.7-beta"), host: "win32-x64", locatorOptions: nowhere, fetch: internet(m, m.omo).fetch });
			ok(got.path !== null && status().includes(got.path) && status().endsWith(`(cache, omo v${m.omo})`), status());
		});
	} },
	{ name: "omo doctor says where the program will come from", async run(m) {
		await computer(async (home) => {
			const report = await m.at("doctor", "computerUseDoctorReport")({ cwd: home, env: { HOME: home }, version: m.named("0.0.7-beta"), packageRoot: join(home, "package/omo-ai"), platform: "win32", arch: "x64" });
			const place = `${m.repository} v${m.omo}`;
			const found = (m.at("findings", "computerUseFindings")(report) as { readonly message: string; readonly details?: Record<string, unknown> }[]).filter(({ message }) => message.includes(place));
			strictEqual((report as { readonly kind: string }).kind, "not-installed");
			deepStrictEqual(found.map(({ details }) => details), [{ state: "not_installed", download: place }]);
		});
	} },
	{ name: "on a Mac the place the program is started from says which OMO release it is of", async run(m) {
		await computer(async (home, locatorOptions) => {
			const host = "darwin-arm64", installDir = join(home, ".omo/engines/senpi-desktop-engine");
			const started = await m.at("acquire", "launchDesktopEngine")({ version: m.named("0.0.7-beta"), host, cacheDir: cacheOf(home), installDir, locatorOptions, isReleaseEngine: () => true, fetch: internet(m, m.omo).fetch },
				(path: string) => readFileSync(path, "utf8")) as { readonly path: string | null; readonly value?: string };
			deepStrictEqual([started.path, started.value], [join(installDir, host, "senpi-desktop-engine"), program(host)]);
			deepStrictEqual(JSON.parse(readFileSync(join(installDir, host, "release.json"), "utf8")), { version: m.omo, sha256: hash(program(host)) });
		});
	} },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a file that is not the one of the checksums is refused, and nothing of it stays", async run(m) {
		await computer(async (home, locatorOptions) => {
			const host = "win32-x64", file = fileOf(host);
			const fetch = async (address: string) => new Response(address.endsWith(".txt") ? `${hash("another file")}  ${file}\n` : program(host));
			const got = await get(m, home, { version: m.named("0.0.7-beta"), host, locatorOptions, fetch });
			strictEqual(got.path, null);
			match(got.diagnostic!.cause, /SHA-256/);
			ok(!existsSync(cacheOf(home)) || !(readdirSync(cacheOf(home), { recursive: true }) as string[]).some((path) => path.endsWith(file)));
		});
	} },
	{ name: "a release that lacks the file is told with the answer of the server", async run(m) {
		await computer(async (home, locatorOptions) => {
			const fetch = async () => new Response("", { status: 404 });
			const got = await get(m, home, { version: m.named("0.0.7-beta"), host: "linux-x64", locatorOptions, fetch });
			deepStrictEqual([got.path, got.diagnostic!.cause], [null, `${fileOf("linux-x64")}: HTTP 404`]);
		});
	} },
	{ name: "upstream's own version names stay as they are, and a name that is no release asks for nothing", async run(m) {
		for (const [version, tags] of [["5.1.188", ["v5.1.188"]], ["5.2.0-beta.1", ["v5.2.0-beta.1"]], ["dev-build", []], ["zigmini.0.0.7-beta", []]] as const) {
			await computer(async (home, locatorOptions) => {
				const asked = new Set<string>();
				await get(m, home, { version, host: "linux-x64", locatorOptions, fetch: async (address: string) => { asked.add(address.split("/").at(-2)!); return new Response("", { status: 404 }); } });
				deepStrictEqual([...asked], [...tags]);
			});
		}
	} },
	{ name: "a program that lies beside the engine is used without a download and named without a release", async run(m) {
		await computer(async (home, nowhere) => {
			const file = join(home, "exec/native/prebuilds/win32-x64/senpi-desktop-engine.exe"), env = installed(home, m.named("0.0.7-beta"));
			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(file, program("win32-x64"), { mode: 0o755 });
			strictEqual((await get(m, home, { version: m.named("0.0.7-beta"), host: "win32-x64", locatorOptions: nowhere, fetch: async () => { throw new Error("asked"); } })).path, file);
			ok((m.at("status", "describeEngineSource")(undefined, env, { ...nowhere, platform: "win32", arch: "x64" }) as string).endsWith(`${file} (sidecar)`));
		});
	} },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the download, its status line and the doctor", run: ({ targets }) => deepStrictEqual([...targets].sort(),
		[...Object.values(FILES), "packages/senpi-desktop-engine/src/index.ts", "packages/senpi-desktop-engine/src/release-assets.ts"].sort()) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["+          `computer use engine: not installed yet", "+          { state: \"not_installed\"", "+      download: `", "+    const release = resolved.source", "+    ? `would download", "+const RELEASE_BASE",
		"+  const hostDir = join(cacheRoot, desktopEngineRelease", "+    const release = desktopEngineRelease(version)", "+    const hostDir = join(cacheRoot, release", "+    const base = ",
		"+      version: desktopEngineRelease(options.version)", "+export const DESKTOP_ENGINE_REPOSITORY", "+  return version.replace("].map((anchor) => ({ file: PATCH, anchor, lines: 1 })),
	{ file: OURS, anchor: "desktop: { upstream:", lines: 1 },
	{ file: OURS, anchor: "return url.replace(upstream, ours)", lines: 1 },
	{ file: "src/engine/build-id.ts", anchor: "omo: upstream.omo.includes(", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "name-of-the-engine-for-the-release", pattern: /desktopEngineRelease\(((?:options\.|input\.)?version)\)/g, replace: (found) => found.slice("desktopEngineRelease(".length, -1) },
	{ name: "name-of-the-engine-in-the-address", pattern: /(?<=v\$\{)release(?=\})|(?<=cacheRoot, )release/g, replace: () => "version" },
	{ name: "own-name-stays", pattern: /\.replace\(\/.*\/, ""\)/g, replace: () => "" },
	{ name: "own-name-behind-a-dash-only", pattern: /\[-\.\]/g, replace: () => "-" },
	{ name: "own-name-behind-a-dot-only", pattern: /\[-\.\]/g, replace: () => "\\." },
	{ name: "upstream's-repository", pattern: /owen-ever\/zigmini-desktop-engine/g, replace: () => "code-yeongyu/oh-my-openagent" },
	{ name: "place-lost", pattern: /\$\{(?:report\.download|DESKTOP_ENGINE_REPOSITORY)\}/g, replace: () => "" },
	{ name: "place-lost-in-the-details", pattern: /, download: report\.download/g, replace: () => "" },
	{ name: "release-of-every-place", pattern: /resolved\.source === "cache"/g, replace: () => "true" },
	{ name: "upstream's-address-stays", pattern: /url\.replace\(upstream, ours\)/g, replace: () => "url" },
	{ name: "own-name-behind-a-plus", pattern: /-\$\{own\}/g, replace: () => "+${own}" },
];
