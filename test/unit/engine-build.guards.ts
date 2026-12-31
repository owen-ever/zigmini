import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import type * as ArtifactModule from "../../src/engine/artifact.ts";
import type * as BuildModule from "../../host/omo-check/source/build.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Guards of the engine build (host/omo-check/source/build.ts) and of the checks of its artifact (src/engine/artifact.ts). They use small
// fake trees and packs; no guard builds or starts an engine, and none needs the network. One runs the real `bun install` on a tiny pack.

export interface Modules {
	readonly artifact: typeof ArtifactModule;
	readonly build: typeof BuildModule;
}
export const load = async (_src: string, root: string): Promise<Modules> => ({
	artifact: await import(join(root, "src/engine/artifact.ts")) as typeof ArtifactModule,
	build: await import(join(root, "host/omo-check/source/build.ts")) as typeof BuildModule,
});

type Files = Record<string, string | Uint8Array>;
const UPSTREAM = { omo: "5.1.188", senpi: "2026.12.23-4" };
const VERSIONS = { omo: "5.1.188-zgw.2", senpi: "2026.12.23-4.zgw.2" };
const MACHINE = { home: "/machine/home", user: "builder" };
const WORKER = 'var W=1;let q=2,Z=[["CREATE TABLE deliveries (a, b)"],["x, [y"],n.map(e=>[e])],j=[1,2,3];'
	+ "function P(e){if(j.length!==Z.length)throw Error(`GATEWAY_READER_FLOORS has ${j.length} entries for ${Z.length} migrations: declare it`)}";
const SOURCE_REF = { url: "https://example.com/source", tag: "v1", commit: "0".repeat(40) };

async function inTemp(run: (folder: string) => void | Promise<void>): Promise<void> {
	const folder = realpathSync(mkdtempSync(join(tmpdir(), "zgw-engine-build-test-")));
	try {
		await run(folder);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

function writeTree(folder: string, files: Files): string {
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(folder, path)), { recursive: true });
		writeFileSync(join(folder, path), content);
	}
	return folder;
}

const bytesOf = (files: Files): Map<string, Uint8Array> =>
	new Map(Object.entries(files).map(([path, content]) => [path, typeof content === "string" ? new TextEncoder().encode(content) : content]));
const json = (value: unknown): string => JSON.stringify(value);

function packContents({ artifact }: Modules): Record<string, Files> {
	const packs: Record<string, Files> = {};
	for (const name of artifact.ENGINE_PACKAGES) {
		const omo = name === "omo-ai";
		packs[name] = {
			...Object.fromEntries([...artifact.packLicenses(name), ...artifact.NATIVE_FILES[name] ?? []].map((path) => [path, "text"])),
			[omo ? "LICENSE.md" : "LICENSE"]: omo ? "Sustainable Use License" : "MIT License",
			"package.json": json({ name, version: omo ? VERSIONS.omo : VERSIONS.senpi, dependencies: { outside: "1.0.0" } }),
		};
	}
	Object.assign(packs["omo-ai"]!, {
		"package.json": json({ name: "omo-ai", version: VERSIONS.omo, dependencies: { "@code-yeongyu/senpi": VERSIONS.senpi, outside: "^1" } }),
		// What the real plugin keeps: the notice names the file, omo.js looks for its folder and only hints at it.
		"plugin/NOTICE": "runtime/bunshin-ts/sdk.js bundles proprietary software",
		"plugin/extensions/omo.js": 'i("OMO_BUNSHIN_TS_SDK_ROOT","bunshin-ts","bunshin-ts");x="omoBuild":1',
		"plugin/extensions/gateway-store-worker.mjs": WORKER,
		"plugin/skills/other/SKILL.md": "a skill",
	});
	// The folder of the build is in senpi's real bundle and is allowed.
	packs["@code-yeongyu/senpi"]!["dist/bundle/chunks/session-worker.js"] = "asset:/private/tmp/zigmini-engine-build/senpi/packages/x";
	return packs;
}

interface Fake {
	/** Changes the packs before they are packed and hashed. */
	readonly packs?: (packs: Record<string, Files>) => void;
	readonly info?: (info: Record<string, unknown>) => void;
	/** Changes the finished folder. */
	readonly folder?: (folder: string) => void;
}

/** An artifact folder that meets every rule, except for what `change` breaks. */
function fakeArtifact(m: Modules, folder: string, change: Fake = {}): string {
	const { artifact, build } = m;
	const contents = packContents(m);
	change.packs?.(contents);
	const files: Files = {};
	const packs = Object.entries(contents).map(([name, content]) => {
		const version = name === "omo-ai" ? VERSIONS.omo : VERSIONS.senpi;
		const bytes = artifact.tarGz(bytesOf(Object.fromEntries(Object.entries(content).map(([path, value]) => [`package/${path}`, value]))));
		const file = artifact.packFile(name, version, bytes);
		files[file] = bytes;
		return { name, version, file, size: bytes.length, sha256: artifact.sha256(bytes) };
	});
	const patches = [{ repo: "senpi" as const, name: "one", text: "a" }, { repo: "omo" as const, name: "two", text: "b" }];
	const list = patches.map((patch) => ({ repo: patch.repo, name: patch.name, sha256: artifact.sha256(patch.text) }));
	const series = { ...UPSTREAM, sources: { senpi: SOURCE_REF, omo: SOURCE_REF }, patches };
	const other: Files = {
		...Object.fromEntries(artifact.ARTIFACT_LICENSES.map((path) => [path, "text"])),
		[artifact.MODIFIED_NOTICE]: build.modifiedNotice(series, VERSIONS, { senpi: ["a.ts"], omo: [] }),
		"package.json": json(artifact.installManifest(packs)),
		"bun.lock": lockText(packs.map((pack) => [pack.name, `${pack.name}@${pack.file}`, integrity(files[pack.file] as Uint8Array)])),
	};
	const info: Record<string, unknown> = {
		format: 1, id: "5.1.188-zgw.2", revision: 2, upstream: UPSTREAM, packages: VERSIONS, sources: series.sources,
		patches: { sha256: artifact.seriesHash(list), list }, threadSchema: 3, packs,
		files: Object.fromEntries(Object.entries(other).map(([path, content]) => [path, artifact.sha256(content)])), leftOut: artifact.LEFT_OUT, builtWith: {},
	};
	change.info?.(info);
	writeTree(folder, { ...files, ...other, "engine.json": json(info) });
	change.folder?.(folder);
	return folder;
}

const integrity = (bytes: Uint8Array): string => `sha512-${new Bun.CryptoHasher("sha512").update(bytes).digest("base64")}`;
/** bun.lock is JSON with trailing commas. */
function lockText(entries: readonly (readonly [key: string, id: string, integrity: string])[]): string {
	const rows = [...entries, ["outside", "outside@1.0.0", "sha512-outside"] as const];
	return `{\n"lockfileVersion": 2,\n"packages": {\n${rows.map(([key, id, hash]) => `${json(key)}: [${json(id)}, {}, ${json(hash)}],\n`).join("")}},\n}\n`;
}

/** Each case breaks one rule; the problems must name it. */
async function expectProblems(m: Modules, cases: readonly (readonly [expected: string, change: Fake])[]): Promise<void> {
	for (const [expected, change] of cases) {
		await inTemp(async (folder) => {
			const problems = await m.artifact.artifactProblems(fakeArtifact(m, join(folder, "engine"), change), MACHINE);
			ok(problems.some((problem) => problem.includes(expected)), `${expected} not in ${json(problems)}`);
		});
	}
}

const patchOf = (path: string, from: string, to: string): string => `--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-${from}\n+${to}\n`;

async function withSteps(m: Modules, run: (steps: BuildModule.Steps, folder: string, stop: AbortController) => Promise<void>): Promise<void> {
	await inTemp(async (folder) => {
		mkdirSync(join(folder, "logs"));
		const stop = new AbortController();
		await run(new m.build.Steps({ PATH: "/usr/bin:/bin", HOME: folder, GIT_CONFIG_GLOBAL: "/dev/null" }, join(folder, "logs"), stop.signal), folder, stop);
	});
}

/** Reads a named pipe that the processes under test hold open: `ready` is their first message, `ended` is true once all of them are gone. */
function watchHolders(folder: string): { readonly pipe: string; readonly ready: Promise<string>; readonly ended: Promise<boolean> } {
	const pipe = join(folder, "alive");
	strictEqual(Bun.spawnSync(["/usr/bin/mkfifo", pipe]).exitCode, 0);
	const reader = Bun.spawn(["/bin/cat", pipe], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	const stream = reader.stdout.getReader();
	const ready = stream.read().then(({ value }) => new TextDecoder().decode(value));
	const ended = ready.then(async () => {
		const timer = setTimeout(() => reader.kill("SIGKILL"), 10_000);
		const code = await reader.exited;
		clearTimeout(timer);
		return code === 0;
	});
	return { pipe, ready, ended };
}

function gitRepository(folder: string): { readonly git: (...args: string[]) => string; readonly commit: string } {
	mkdirSync(folder);
	const git = (...args: string[]): string => {
		const out = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
			{ cwd: folder, env: { PATH: "/usr/bin:/bin", HOME: folder, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
		strictEqual(out.exitCode, 0, out.stderr.toString());
		return out.stdout.toString().trim();
	};
	git("init", "--quiet");
	writeFileSync(join(folder, "a.txt"), "tagged\n");
	git("add", "a.txt");
	git("commit", "--quiet", "-m", "one");
	git("tag", "v1");
	return { git, commit: git("rev-parse", "HEAD") };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a listed patch without a file stops the build", run: ({ build }) => inTemp((folder) => {
		const series = { ...UPSTREAM, sources: {}, patches: [{ repo: "senpi", name: "one" }, { repo: "omo", name: "two" }] };
		writeTree(folder, { "series.json": json(series), "senpi/one.patch": "text" });
		throws(() => build.readSeries(folder), /engine_patch_missing:omo\/two$/);
		writeTree(folder, { "omo/two.patch": "more" });
		deepStrictEqual(build.readSeries(folder).patches.map((patch) => patch.text), ["text", "more"]);
	}) },
	{ name: "a version name the task tool cannot read stops the build", run: ({ build }) => inTemp(async (folder) => {
		const tree = (name: string, ancestry: boolean, refusal: boolean) => writeTree(join(folder, name), { "packages/senpi-task/src/runners/engine-spawned-by.ts":
			`export const engineAcceptsSpawnedBy = (name: string) => name === "ours" && ${ancestry};\nexport const engineRefusesProviderRequestsAt = (name: string) => name === "ours" && ${refusal};\n` });
		await build.assertNameRead(tree("both", true, true), "ours");
		await rejects(build.assertNameRead(tree("no-ancestry", false, true), "ours"), /engine_build_name_unread:ours$/);
		await rejects(build.assertNameRead(tree("no-refusal", true, false), "ours"), /engine_build_name_unread:ours$/);
	}) },
	{ name: "the patches of one repository are applied in series order", run: ({ build }) => inTemp((folder) => {
		writeTree(folder, { "src/a.ts": "one\n", "src/b.ts": "keep\n" });
		const patches = [{ repo: "senpi" as const, name: "x", text: patchOf("src/a.ts", "one", "two") }, { repo: "omo" as const, name: "y", text: patchOf("src/b.ts", "keep", "lost") },
			{ repo: "senpi" as const, name: "z", text: patchOf("src/a.ts", "two", "three") }];
		deepStrictEqual(build.applySeries("senpi", folder, patches), ["src/a.ts"]);
		deepStrictEqual([readFileSync(join(folder, "src/a.ts"), "utf8"), readFileSync(join(folder, "src/b.ts"), "utf8")], ["three\n", "keep\n"]);
	}) },
	{ name: "a patch that cannot reach the artifact or follows a link is refused", run: ({ build }) => inTemp((folder) => {
		writeTree(folder, { "packages/chord/a.ts": "one\n", "packages/omo-senpi/vendor/bunshin-ts/index.js": "one\n", "real.ts": "one\n" });
		symlinkSync("real.ts", join(folder, "link.ts"));
		const patch = (repo: "senpi" | "omo", path: string) => () => build.applySeries(repo, folder, [{ repo, name: "x", text: patchOf(path, "one", "two") }]);
		throws(patch("senpi", "packages/chord/a.ts"), /engine_patch_without_effect:senpi\/x/);
		throws(patch("omo", "packages/omo-senpi/vendor/bunshin-ts/index.js"), /engine_patch_without_effect:omo\/x/);
		throws(patch("senpi", "link.ts"), /engine_patch_target_invalid:senpi\/x/);
		strictEqual(readFileSync(join(folder, "real.ts"), "utf8"), "one\n");
	}) },
	{ name: "the store schema is counted in the source and in the minified worker", run: ({ artifact }) => {
		const source = `// a list, [ of "things\nexport const GATEWAY_MIGRATIONS: readonly (readonly string[])[] = [
			[\`CREATE TABLE deliveries (a TEXT, b TEXT)\`, "x, ["], // one, two
			/* [ */ KEY_FORMAT,
			COLUMNS.map(([table, column]) => \`ALTER \${table}, \${column}\`),
		]
		const GATEWAY_READER_FLOORS: readonly number[] = [
			1, 2, 2,
		]
		export const same = () => GATEWAY_READER_FLOORS.length === GATEWAY_MIGRATIONS.length`;
		strictEqual(artifact.sourceSchema(source), 3);
		strictEqual(artifact.workerSchema(WORKER), 3);
		strictEqual(artifact.workerSchema(WORKER.replaceAll("Z", "$z")), 3);
	} },
	{ name: "a store schema that cannot be read for certain is an error", run: ({ artifact }) => {
		throws(() => artifact.workerSchema(""), /engine_schema_check_not_found/);
		throws(() => artifact.workerSchema(WORKER.replace("j=[1,2,3]", "j=[1,2,3,4]")), /engine_schema_floors_differ:3:4/);
		throws(() => artifact.workerSchema(WORKER.replace("CREATE TABLE deliveries", "CREATE TABLE others")), /engine_schema_list_not_found:Z:0/);
		throws(() => artifact.workerSchema(`${WORKER};{let Z=[["CREATE TABLE deliveries"]]}`), /engine_schema_list_not_found:Z:2/);
		const [lists, check] = [WORKER.slice(0, WORKER.indexOf("function P")), WORKER.slice(WORKER.indexOf("function P"))];
		throws(() => artifact.workerSchema(`${check}var j=[1,2,3];${lists.slice(0, lists.indexOf('["x'))}`), /engine_schema_list_unclosed:Z/);
	} },
	{ name: "the archive depends only on names and contents and unpacks to the same files", run: ({ artifact }) => inTemp(async (folder) => {
		const long = "x".repeat(700);
		const packed = artifact.tarGz(bytesOf({ "b/c.txt": long, "a.txt": "one", empty: "" }));
		deepStrictEqual(packed, artifact.tarGz(bytesOf({ empty: "", "a.txt": "one", "b/c.txt": long })));
		const file = join(folder, "x.tar.gz");
		writeFileSync(file, packed);
		const listed = Bun.spawnSync(["/usr/bin/tar", "-tzf", file]);
		deepStrictEqual([listed.exitCode, listed.stdout.toString()], [0, "a.txt\nb/c.txt\nempty\n"]);
		await rejects(artifact.unpackArtifact(file, "0".repeat(64), join(folder, "no")), /engine_artifact_hash_mismatch/);
		strictEqual(existsSync(join(folder, "no")), false);
		const out = join(folder, "out");
		await artifact.unpackArtifact(file, artifact.sha256(packed), out);
		deepStrictEqual(["a.txt", "b/c.txt", "empty"].map((name) => readFileSync(join(out, name), "utf8")), ["one", long, ""]);
		await rejects(artifact.unpackArtifact(file, artifact.sha256(packed), out), /EEXIST/);
		throws(() => artifact.tarGz(bytesOf({ ["n".repeat(101)]: "" })), /engine_archive_name_too_long/);
	}) },
	{ name: "a pack that was built again under the same version is installed, not the earlier one that Bun has cached", run: ({ artifact }) => inTemp(async (root) => {
		const installed: string[] = [];
		for (const content of ["first", "second"]) {
			const pack = artifact.tarGz(bytesOf({ "package/package.json": json({ name: "omo-ai", version: "1.0.0" }), "package/index.js": content }));
			const file = artifact.packFile("omo-ai", "1.0.0", pack), folder = join(root, content);
			writeTree(folder, { [file]: pack, "package.json": json({ private: true, dependencies: { "omo-ai": `file:${file}` } }) });
			const install = Bun.spawn([process.execPath, "install", "--ignore-scripts"],
				{ cwd: folder, env: { ...process.env, BUN_INSTALL_CACHE_DIR: join(root, "cache") }, stdin: "ignore", stdout: "ignore", stderr: "pipe" });
			const [code, said] = await Promise.all([install.exited, new Response(install.stderr).text()]);
			strictEqual(code, 0, said);
			installed.push(readFileSync(join(folder, "node_modules/omo-ai/index.js"), "utf8"));
		}
		deepStrictEqual(installed, ["first", "second"]);
	}) },
	{ name: "the install manifest takes omo-ai as dependency and every senpi package as override", run: ({ artifact }) => {
		const packs = artifact.ENGINE_PACKAGES.map((name) => ({ name, file: artifact.packFile(name, "1", new Uint8Array()) }));
		const manifest = artifact.installManifest(packs) as { dependencies: Record<string, string>; overrides: Record<string, string> };
		deepStrictEqual(manifest.dependencies, { "omo-ai": "file:packs/omo-ai-1-e3b0c44298fc.tgz" });
		deepStrictEqual(Object.keys(manifest.overrides).sort(), ["@code-yeongyu/senpi", "@code-yeongyu/senpi-codemode", "@earendil-works/pi-agent-core", "@earendil-works/pi-ai",
			"@earendil-works/pi-pty", "@earendil-works/pi-realm-registry", "@earendil-works/pi-telemetry", "@earendil-works/pi-tui"]);
		strictEqual(manifest.overrides["@earendil-works/pi-ai"], "file:packs/earendil-works-pi-ai-1-e3b0c44298fc.tgz");
	} },
	{ name: "a right artifact has no problem, also next to its own install", run: (m) => inTemp(async (folder) => {
		const engine = fakeArtifact(m, join(folder, "engine"));
		deepStrictEqual(await m.artifact.artifactProblems(engine, MACHINE), []);
		writeTree(engine, { "node_modules/x/index.js": "installed" });
		strictEqual((await m.artifact.checkArtifact(engine)).threadSchema, 3);
	}) },
	{ name: "the proprietary client and what needs it are refused", run: (m) => expectProblems(m, [
		["left_out_file:plugin/runtime/bunshin-ts/sdk.js", { packs: (p) => { p["omo-ai"]!["plugin/runtime/bunshin-ts/sdk.js"] = "x"; } }],
		["left_out_file:plugin/skills/omo-relay/SKILL.md", { packs: (p) => { p["omo-ai"]!["plugin/skills/omo-relay/SKILL.md"] = "x"; } }],
		["left_out_file:plugin/scripts/install.mjs", { packs: (p) => { p["omo-ai"]!["plugin/scripts/install.mjs"] = "x"; } }],
		["proprietary_code:plugin/extensions/x.js", { packs: (p) => { p["omo-ai"]!["plugin/extensions/x.js"] = "/* LicenseRef-OmO-Device-Service-EULA */"; } }],
		["needs_left_out_file:plugin/package.json", { packs: (p) => { p["omo-ai"]!["plugin/package.json"] = json({ imports: { "#bunshin-ts": "./x.js" } }); } }],
		["needs_left_out_file:plugin/extensions/x.js", { packs: (p) => { p["omo-ai"]!["plugin/extensions/x.js"] = 'join("runtime", "bunshin-ts", "sdk.js")'; } }],
		["needs_left_out_file:plugin/skills/other/SKILL.md", { packs: (p) => { p["omo-ai"]!["plugin/skills/other/SKILL.md"] = "env OMO_BUNSHIN_TS_SDK_ROOT"; } }],
	]) },
	{ name: "a source build mark in any package.json is refused", run: (m) => expectProblems(m, [
		["source_build_mark:package.json", { packs: (p) => { p["omo-ai"]!["package.json"] = json({ name: "omo-ai", version: VERSIONS.omo, omoBuild: { command: "omob" } }); } }],
		["source_build_mark:plugin/package.json", { packs: (p) => { p["omo-ai"]!["plugin/package.json"] = '{ "omoBuild" : {} }'; } }],
	]) },
	{ name: "names of the build machine are found in every file, binary ones included", run: async (m) => {
		await expectProblems(m, [
			["home_folder:dist/a.js", { packs: (p) => { p["@code-yeongyu/senpi"]!["dist/a.js"] = 'x="/machine/home/src"'; } }],
			["home_folder:a.node", { packs: (p) => { p["@earendil-works/pi-pty"]!["a.node"] = new Uint8Array([0, 255, ...Buffer.from("/machine/home/x"), 0]); } }],
			["user_name:b.node", { packs: (p) => { p["@earendil-works/pi-pty"]!["b.node"] = new Uint8Array([0, 200, ...Buffer.from("builder"), 0]); } }],
			["home_folder:code.br", { packs: (p) => { p["@code-yeongyu/senpi"]!["code.br"] = brotliCompressSync("/machine/home/src"); } }],
			["user_name:dist/a.js", { packs: (p) => { p["@code-yeongyu/senpi"]!["dist/a.js"] = "by builder."; } }],
			["user_name:licenses/omo-plugin-NOTICE", { folder: (f) => writeFileSync(join(f, "licenses/omo-plugin-NOTICE"), "builder") }],
		]);
		deepStrictEqual(m.artifact.machineProblems(bytesOf({ "a.js": "rebuilder builders", "builder/x": "" }), MACHINE), ["user_name:builder/x"]);
		deepStrictEqual(m.artifact.machineProblems(bytesOf({ "a.js": "by h\u00e9l\u00e8ne" }), { home: "/machine/other", user: "h\u00e9l\u00e8ne" }), ["user_name:a.js"]);
	} },
	{ name: "every licence file and the note about the changes are required", run: async (m) => {
		await expectProblems(m, m.artifact.ENGINE_PACKAGES.flatMap((name) => m.artifact.packLicenses(name)
			.map((path) => [`licence_missing:${name}/${path}`, { packs: (p: Record<string, Files>) => { delete p[name]![path]; } }] as const)));
		await expectProblems(m, [
			...m.artifact.ARTIFACT_LICENSES.map((path) => [`licence_missing:${path}`, { folder: (f: string) => writeFileSync(join(f, path), " \n") }] as const),
			["licence_text:omo-ai/LICENSE.md", { packs: (p) => { p["omo-ai"]!["LICENSE.md"] = "MIT License"; } }],
			["licence_text:@earendil-works/pi-ai/LICENSE", { packs: (p) => { p["@earendil-works/pi-ai"]!.LICENSE = "Sustainable Use License"; } }],
			["notice_patch:omo/two", { folder: (f) => writeFileSync(join(f, m.artifact.MODIFIED_NOTICE), "- senpi/one\n- omo/two-more\n") }],
		]);
	} },
	{ name: "a native file that a build from source lacks may not be missing or empty", run: async (m) => {
		strictEqual(Object.values(m.artifact.NATIVE_FILES).flat().length, 15);
		await expectProblems(m, [
			...Object.entries(m.artifact.NATIVE_FILES).flatMap(([name, files]) => files
				.map((path) => [`native_file_missing:${name}/${path}`, { packs: (p: Record<string, Files>) => { delete p[name]![path]; } }] as const)),
			["native_file_missing:omo-ai/bin/darwin/omo-keychain", { packs: (p) => { p["omo-ai"]!["bin/darwin/omo-keychain"] = ""; } }],
		]);
	} },
	{ name: "a pack needs our name, our version and our siblings", run: (m) => {
		const senpi = (manifest: object): Fake => ({ packs: (p) => { p["@code-yeongyu/senpi"]!["package.json"] = json({ name: "@code-yeongyu/senpi", version: VERSIONS.senpi, ...manifest }); } });
		return expectProblems(m, [
			["pack_version:@code-yeongyu/senpi", senpi({ name: "other" })],
			["pack_version:@code-yeongyu/senpi", senpi({ version: UPSTREAM.senpi })],
			["pack_dependency:@code-yeongyu/senpi:@earendil-works/pi-ai", senpi({ dependencies: { "@earendil-works/pi-ai": `npm:@code-yeongyu/senpi-ai@${VERSIONS.senpi}` } })],
			["pack_dependency:@code-yeongyu/senpi:other", senpi({ optionalDependencies: { other: `npm:@code-yeongyu/senpi-ai@${VERSIONS.senpi}` } })],
			["pack_dependency:@code-yeongyu/senpi:@earendil-works/pi-ai", senpi({ peerDependencies: { "@earendil-works/pi-ai": UPSTREAM.senpi } })],
		]);
	} },
	{ name: "engine.json has to agree with the files", run: async (m) => {
		await expectProblems(m, [
			["file_unlisted:packs/extra.tgz", { folder: (f) => writeFileSync(join(f, "packs/extra.tgz"), "x") }],
			["file_hash:package.json", { folder: (f) => writeFileSync(join(f, "package.json"), "{}") }],
			["install_manifest", { folder: (f) => writeFileSync(join(f, "package.json"), "{}") }],
			["file_missing:packs/omo-ai-5.1.188-zgw.2-", { folder: (f) => rmSync(join(f, "packs", readdirSync(join(f, "packs")).find((name) => name.startsWith("omo-ai-5.1.188-zgw.2-"))!)) }],
			["file_missing:bun.lock", { folder: (f) => rmSync(join(f, "bun.lock")) }],
			["engine_id", { info: (i) => { i.id = "5.1.188-zgw"; } }],
			["engine_id", { info: (i) => { i.version = "0.0.1-beta"; } }],
			["engine_versions", { info: (i) => { i.version = i.id = "0.0.1-beta"; } }],
			["engine_versions", { info: (i) => { i.packages = { ...VERSIONS, senpi: UPSTREAM.senpi }; } }],
			["patch_series_hash", { info: (i) => { i.patches = { ...i.patches as object, sha256: "0" }; } }],
			["left_out_list", { info: (i) => { i.leftOut = []; } }],
			["pack_list", { info: (i) => { i.packs = (i.packs as unknown[]).slice(1); } }],
			["pack_size:", { info: (i) => { i.packs = (i.packs as object[]).map((pack) => ({ ...pack, size: 1 })); } }],
			["thread_schema", { info: (i) => { i.threadSchema = 4; } }],
		]);
		await inTemp(async (folder) => {
			deepStrictEqual(await m.artifact.artifactProblems(folder), ["file_missing:engine.json"]);
			const engine = fakeArtifact(m, join(folder, "engine"), { info: (i) => { i.format = 2; } });
			await rejects(m.artifact.checkArtifact(engine), /engine_artifact_invalid:\nformat:2$/);
		});
	} },
	{ name: "the order of the patches is a part of the series hash", run: ({ artifact }) => {
		const [a, b] = [{ repo: "senpi", name: "a", sha256: "1" }, { repo: "senpi", name: "b", sha256: "2" }];
		ok(artifact.seriesHash([a, b]) !== artifact.seriesHash([b, a]));
	} },
	{ name: "the lock file takes every engine package once and from its pack", run: ({ artifact }) => {
		const packs = [{ name: "omo-ai", file: "packs/omo.tgz" }, { name: "@earendil-works/pi-ai", file: "packs/ai.tgz" }];
		const hashes = { "packs/omo.tgz": "sha512-o", "packs/ai.tgz": "sha512-a" };
		const omo = ["omo-ai", "omo-ai@packs/omo.tgz", "sha512-o"] as const;
		const ai = ["@earendil-works/pi-ai", "@earendil-works/pi-ai@packs/ai.tgz", "sha512-a"] as const;
		const problems = (...rows: (readonly [string, string, string])[]) => artifact.lockProblems(lockText(rows), packs, hashes);
		deepStrictEqual(problems(omo, ai), []);
		deepStrictEqual(problems(omo, [ai[0], "@earendil-works/pi-ai@file:./packs/ai.tgz", ai[2]]), []);
		// What Bun wrote for upstream's npm: aliases in the trial install: the override was not used.
		const registry = "@code-yeongyu/senpi-ai@2026.12.23-4";
		deepStrictEqual(problems(omo, [ai[0], registry, "sha512-r"]), [`lock_not_from_pack:${registry}`, "lock_copies:@earendil-works/pi-ai:0"]);
		deepStrictEqual(problems(omo, ai, ["x/pi-ai", "@earendil-works/pi-ai@0.99.1", "sha512-r"]), ["lock_not_from_pack:@earendil-works/pi-ai@0.99.1"]);
		deepStrictEqual(problems(omo, ai, ["x/pi-ai", ai[1], ai[2]]), ["lock_copies:@earendil-works/pi-ai:2"]);
		deepStrictEqual(problems(omo, [ai[0], ai[1], "sha512-other"]), ["lock_integrity:@earendil-works/pi-ai"]);
	} },
	{ name: "a senpi package gets its source name, our version and the licences", run: ({ artifact, build }) => inTemp((folder) => {
		const licences = { LICENSE: "MIT License", "NOTICE.md": "notice" };
		writeTree(folder, { LICENSE: "its own", "package.json": json({ name: "@code-yeongyu/senpi-ai", version: UPSTREAM.senpi, files: ["dist", "LICENSE"],
			dependencies: { "@earendil-works/pi-telemetry": "npm:@code-yeongyu/senpi-telemetry@2026.12.23-4", "@earendil-works/chord": "0.99.1" },
			peerDependencies: { "@code-yeongyu/senpi": UPSTREAM.senpi } }) });
		strictEqual(build.finishSenpiPackage(folder, VERSIONS, licences), "@earendil-works/pi-ai");
		deepStrictEqual(JSON.parse(readFileSync(join(folder, "package.json"), "utf8")), { name: "@earendil-works/pi-ai", version: VERSIONS.senpi, files: ["dist", "LICENSE", "NOTICE.md"],
			dependencies: { "@earendil-works/pi-telemetry": VERSIONS.senpi, "@earendil-works/chord": "0.99.1" }, peerDependencies: { "@code-yeongyu/senpi": VERSIONS.senpi } });
		deepStrictEqual([readFileSync(join(folder, "LICENSE"), "utf8"), readFileSync(join(folder, "NOTICE.md"), "utf8")], ["its own", "notice"]);
		writeTree(folder, { "package.json": json({ name: "@code-yeongyu/senpi-server" }) });
		throws(() => build.finishSenpiPackage(folder, VERSIONS, licences), /engine_pack_unknown:@code-yeongyu\/senpi-server/);
		ok(Object.keys(artifact.SENPI_PACKS).length === 8);
	}) },
	{ name: "omo-ai loses the client and what needs it before it is packed, then pins our senpi", run: ({ artifact, build }) => inTemp((folder) => {
		const tree = (name: string): Files => ({
			"package.json": json({ name, version: UPSTREAM.omo, files: ["bin", "plugin"], dependencies: { "@code-yeongyu/senpi": UPSTREAM.senpi } }),
			"plugin/package.json": json({ version: UPSTREAM.omo, imports: { "#bunshin-ts": "./runtime/bunshin-ts/sdk.js", "#omo-sdk": "./runtime/omo-sdk/sdk.js" } }),
			"plugin/runtime/bunshin-ts/sdk.js": "x", "plugin/runtime/omo-sdk/sdk.js": "x", "plugin/skills/omo-relay/SKILL.md": "x", "plugin/scripts/install.mjs": "x",
			"plugin/runtime/ast-grep-mcp/manifest.json": json({ sha256: "0", stagedAtUtc: new Date().toISOString() }),
		});
		const [one, two] = [writeTree(join(folder, "one"), tree("omo-ai")), writeTree(join(folder, "two"), tree("other"))];
		build.removeLeftOut(one);
		strictEqual(build.finishOmoPackage(one, VERSIONS, { "LICENSE.md": "text" }), "omo-ai");
		deepStrictEqual(JSON.parse(readFileSync(join(one, "plugin/runtime/ast-grep-mcp/manifest.json"), "utf8")), { sha256: "0", stagedAtUtc: "2000-01-01T00:00:00.000Z" });
		deepStrictEqual(artifact.LEFT_OUT.filter((path) => existsSync(join(one, path))), []);
		ok(existsSync(join(one, "plugin/runtime/omo-sdk/sdk.js")));
		deepStrictEqual(JSON.parse(readFileSync(join(one, "plugin/package.json"), "utf8")), { version: UPSTREAM.omo, imports: { "#omo-sdk": "./runtime/omo-sdk/sdk.js" } });
		deepStrictEqual(JSON.parse(readFileSync(join(one, "package.json"), "utf8")),
			{ name: "omo-ai", version: VERSIONS.omo, files: ["bin", "plugin", "LICENSE.md"], dependencies: { "@code-yeongyu/senpi": VERSIONS.senpi } });
		throws(() => build.removeLeftOut(one), /engine_left_out_missing:plugin\/runtime\/bunshin-ts/);
		throws(() => build.finishOmoPackage(two, VERSIONS, {}), /engine_pack_unknown:other/);
	}) },
	{ name: "the notices name every installed package the bundles can reach", run: ({ build }) => inTemp((folder) => {
		const packageJson = (name: string, more: object = {}) => json({ name, version: "1.0.0", license: "MIT", ...more });
		writeTree(folder, {
			"packages/app/package.json": packageJson("app", { dependencies: { lib: "1", absent: "1" }, devDependencies: { inlined: "1" } }),
			"packages/lib/package.json": packageJson("lib", { dependencies: { deep: "1" } }),
			"node_modules/inlined/package.json": packageJson("inlined", { devDependencies: { tool: "1" } }), "node_modules/inlined/LICENSE": "inlined licence",
			"node_modules/tool/package.json": packageJson("tool"),
			"packages/lib/node_modules/deep/package.json": packageJson("deep", { optionalDependencies: { inlined: "1" } }), "packages/lib/node_modules/deep/NOTICE.txt": "deep notice",
			"node_modules/unrelated/package.json": packageJson("unrelated"),
		});
		symlinkSync("../packages/lib", join(folder, "node_modules/lib"));
		const text = build.bundledNotices(folder, ["packages/app"]);
		deepStrictEqual(text.match(/^## .*$/gm), ["## deep@1.0.0", "## inlined@1.0.0"]);
		ok(text.includes("inlined licence") && text.includes("deep notice"));
	}) },
	{ name: "an install holds one copy of every engine package", run: ({ artifact }) => inTemp((folder) => {
		const install = Object.fromEntries(artifact.ENGINE_PACKAGES.map((name) => [`node_modules/${name}/package.json`, json({ version: name === "omo-ai" ? VERSIONS.omo : VERSIONS.senpi })]));
		writeTree(folder, install);
		deepStrictEqual(artifact.installedProblems(folder, VERSIONS), []);
		writeTree(folder, { "node_modules/.store/x/node_modules/@earendil-works/pi-ai/package.json": json({ version: "0.99.1" }), "node_modules/@code-yeongyu/senpi-tui/package.json": json({ version: "1" }) });
		const problems = artifact.installedProblems(folder, VERSIONS);
		deepStrictEqual(problems.map((problem) => problem.split(":")[1]).sort(), ["@code-yeongyu/senpi-tui", "@earendil-works/pi-ai"]);
	}) },
	{ name: "a step returns its output, keeps its log and fails with the error text", run: (m) => withSteps(m, async (steps, folder) => {
		strictEqual(await steps.run("good", ["/bin/sh", "-c", "echo out; echo err >&2"], folder, 10_000), "out\n");
		await rejects(steps.run("bad", ["/bin/sh", "-c", "echo reason >&2; exit 3"], folder, 10_000), /engine_build_step_failed:bad:3\nreason/);
		deepStrictEqual(readdirSync(join(folder, "logs")).sort(), ["01-good.err", "01-good.out", "02-bad.err", "02-bad.out"]);
		await rejects(steps.run("slow", ["/bin/sleep", "60"], folder, 50), /engine_build_step_limit_50_ms:slow/);
	}) },
	{ name: "a step leaves no process behind when it ends", run: (m) => withSteps(m, async (steps, folder) => {
		const { pipe, ready, ended } = watchHolders(folder);
		await steps.run("leaves-a-child", ["/bin/sh", "-c", 'exec 3>"$0"; echo ready >&3; /bin/sleep 60 & exit 0', pipe], folder, 10_000);
		strictEqual(await ready, "ready\n");
		strictEqual(await ended, true);
	}) },
	{ name: "a stopped build ends its whole process tree, also a child with a session of its own", run: (m) => withSteps(m, async (steps, folder, stop) => {
		const { pipe, ready, ended } = watchHolders(folder);
		const script = "exec 3>\"$0\"; /usr/bin/perl -MPOSIX -e 'POSIX::setsid(); open(my $f, \">&=\", 3); syswrite($f, \"ready\\n\"); sleep 60' & wait";
		const running = steps.run("stopped", ["/bin/sh", "-c", script, pipe], folder, 30_000).then(() => "ended", (error: Error) => error.message);
		strictEqual(await ready, "ready\n");
		stop.abort(new Error("engine_build_stopped:SIGTERM"));
		strictEqual(await running, "engine_build_step_stopped:stopped");
		strictEqual(await ended, true);
		await rejects(steps.run("next", ["/usr/bin/true"], folder, 1_000), /engine_build_stopped:SIGTERM/);
	}) },
	{ name: "the source is the tagged commit of a clean checkout, which stays as it is", run: (m) => withSteps(m, async (steps, folder) => {
		const checkout = join(folder, "checkout");
		const { git, commit } = gitRepository(checkout);
		const source = { url: checkout, tag: "v1", commit };
		await m.build.fetchSource(steps, "senpi", source, join(folder, "good"), checkout);
		deepStrictEqual(readdirSync(join(folder, "good")).sort(), [".git", "a.txt"]);
		await m.build.fetchSource(steps, "senpi", source, join(folder, "by-address"));
		strictEqual(git("status", "--porcelain"), "");
		await rejects(m.build.fetchSource(steps, "senpi", { ...source, commit: "0".repeat(40) }, join(folder, "moved-tag")), new RegExp(`engine_source_commit:senpi:${commit}`));
		writeFileSync(join(checkout, "new.txt"), "x");
		await rejects(m.build.fetchSource(steps, "senpi", source, join(folder, "dirty"), checkout), /engine_source_dirty:senpi/);
		git("add", "new.txt");
		git("commit", "--quiet", "-m", "two");
		await rejects(m.build.fetchSource(steps, "senpi", source, join(folder, "later"), checkout), /engine_source_commit:senpi/);
	}) },
	{ name: "a download is taken by its sha256, from the folder first", run: ({ artifact, build }) => inTemp(async (folder) => {
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => new URL(request.url).pathname === "/file" ? new Response("served") : new Response("", { status: 404 }) });
		try {
			writeTree(folder, { "given/any-name": "local", "given/other": "x" });
			const { signal } = new AbortController();
			const get = (path: string, content: string, target: string) =>
				build.getDownload({ url: `http://127.0.0.1:${server.port}${path}`, sha256: artifact.sha256(content) }, join(folder, target), signal, join(folder, "given"));
			await get("/none", "local", "one");
			await get("/file", "served", "two");
			deepStrictEqual([readFileSync(join(folder, "one"), "utf8"), readFileSync(join(folder, "two"), "utf8")], ["local", "served"]);
			await rejects(get("/file", "something else", "three"), /engine_download_hash_mismatch/);
			await rejects(get("/none", "something else", "three"), /engine_download_failed:404/);
			strictEqual(existsSync(join(folder, "three")), false);
		} finally {
			await server.stop(true);
		}
	}) },
	{ name: "the native files of every platform are taken over, and a missing one stops the build", run: ({ build }) => inTemp((folder) => {
		const targets = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "win32-arm64", "win32-x64"];
		writeTree(folder, Object.fromEntries([
			...targets.flatMap((target) => [[`senpi/native/prebuilds/${target}/senpi_grep.${target}.node`, "grep"], [`pty/native/prebuilds/${target}/senpi_pty.${target}.node`, "pty"]]),
			...targets.slice(4).map((target) => [`senpi/native/socket-secret/prebuilds/${target}/senpi_socket_secret.${target}.node`, "secret"]),
			["tree/packages/pty/native/prebuilds/darwin-arm64/senpi_pty.darwin-arm64.node", "from the tag"],
		]) as Files);
		const copy = () => build.copyNatives(join(folder, "senpi"), join(folder, "pty"), join(folder, "tree"));
		copy();
		strictEqual([...new Bun.Glob("**/*.node").scanSync({ cwd: join(folder, "tree") })].length, 14);
		strictEqual(readFileSync(join(folder, "tree/packages/pty/native/prebuilds/darwin-arm64/senpi_pty.darwin-arm64.node"), "utf8"), "pty");
		rmSync(join(folder, "senpi/native/prebuilds/linux-x64"), { recursive: true });
		throws(copy, /ENOENT/);
	}) },
	{ name: "the build folder is fixed, neutral, used by one build at a time and always removed", run: ({ build }) => inTemp(async (temp) => {
		strictEqual(build.BUILD_FOLDER, "/private/tmp/zigmini-engine-build");
		const folder = join(temp, "build");
		const use = (run: (path: string) => Promise<unknown>, home = "/machine/home", path = folder) => build.withBuildFolder(run, path, home);
		strictEqual(await use(async (path) => {
			strictEqual(path, folder);
			writeTree(path, { "deep/file": "x" });
			await rejects(use(async () => "second"), new RegExp(`engine_build_running:${process.pid}$`));
			return existsSync(join(path, "deep/file"));
		}), true);
		strictEqual(existsSync(folder), false);
		await rejects(use(async () => { throw new Error("engine_build_stopped:SIGINT"); }), /engine_build_stopped:SIGINT/);
		strictEqual(existsSync(folder), false);
		await rejects(use(async () => "at home", temp), /engine_build_folder_not_neutral/);
		mkdirSync(join(temp, "real"));
		symlinkSync("real", join(temp, "link"));
		await rejects(use(async () => "through a link", "/machine/home", join(temp, "link/build")), /engine_build_folder_not_neutral/);
		chmodSync(join(temp, "real"), 0o500);
		await rejects(use(async () => "not writable", "/machine/home", join(temp, "real/build")), /EACCES/);
	}) },
	{ name: "the folder of a killed build is an error and stays as it is", run: ({ build }) => inTemp(async (temp) => {
		const folder = join(temp, "build");
		const use = () => build.withBuildFolder(async () => "built", folder, "/machine/home");
		writeTree(folder, { "some-file": "x" });
		await rejects(use(), /engine_build_leftover:/);
		writeTree(folder, { "owner.pid": String(Bun.spawnSync(["/usr/bin/true"]).pid) });
		await rejects(use(), /engine_build_leftover:/);
		// Process 1 belongs to root: it is running although it may not be signalled.
		writeTree(folder, { "owner.pid": "1" });
		await rejects(use(), /engine_build_running:1$/);
		deepStrictEqual(readdirSync(folder).sort(), ["owner.pid", "some-file"]);
	}) },
	{ name: "the build takes the given tools only, with upstream's Bun", run: ({ build }) => inTemp(async (folder) => {
		const tools = { bun: "1.5.0", node: "v24.1.0", "npm-cli.js": "11.0.0", "npm-wrapper": "11.0.0" };
		for (const [name, version] of Object.entries(tools)) {
			writeTree(folder, { [`tools/${name}`]: `#!/bin/sh\necho ${version}\n` });
			chmodSync(join(folder, "tools", name), 0o755);
		}
		const path = (name: string) => join(folder, "tools", name);
		throws(() => build.linkTools(join(folder, "wrong"), { node: path("node"), npm: path("npm-wrapper"), bun: path("bun") }), /engine_build_npm_is_not_npm_cli_js/);
		build.linkTools(join(folder, "bin"), { node: path("node"), npm: path("npm-cli.js"), bun: path("bun") });
		mkdirSync(join(folder, "logs"));
		const steps = new build.Steps(build.stepEnv(folder), join(folder, "logs"), new AbortController().signal);
		deepStrictEqual(await build.toolVersions(steps, folder, { bun: "1.5.0", nodeMajor: 24 }), { bun: "1.5.0", node: "v24.1.0", npm: "11.0.0" });
		await rejects(build.toolVersions(steps, folder, { bun: "1.4.4", nodeMajor: 24 }), /engine_build_bun_version:1\.5\.0/);
		await rejects(build.toolVersions(steps, folder, { bun: "1.5.0", nodeMajor: 25 }), /engine_build_node_version:v24\.1\.0/);
	}) },
	{ name: "the lock takes no package newer than the date of inputs.json, whenever the build runs", run: ({ build }) => {
		const until = "2026-12-26T10:00:00Z", ageAt = (now: string) => build.lockCommand(until, Date.parse(now)).slice(1);
		const command = (age: number) => ["install", "--lockfile-only", "--ignore-scripts", `--minimum-release-age=${age}`];
		deepStrictEqual(ageAt("2026-12-27T10:00:00Z"), command(86_400));
		// A part of a second counts as a whole one: rounded down it would let in a package published after the date.
		deepStrictEqual(ageAt("2026-12-26T10:00:01.001Z"), command(2));
	} },
	{ name: "bug 906: a package from npm keeps its version when npm tags a newer one as latest", run: ({ build }) => inTemp(async (folder) => {
		const until = "2026-12-26T10:00:00Z", time = { "1.3.0": "2025-02-22T00:00:00.000Z", "1.3.1": "2025-09-29T00:00:00.000Z", "1.3.2": "2026-12-28T00:00:00.000Z" };
		let latest = "1.3.0";
		const npm = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (request) => {
			const { origin, pathname } = new URL(request.url), name = pathname.slice(1);
			return Response.json({
				name, "dist-tags": { latest }, time,
				versions: Object.fromEntries(Object.keys(time).map((version) => [version, { name, version, dist: { tarball: `${origin}/${name}-${version}.tgz`, integrity: `sha512-${Buffer.alloc(64, version).toString("base64")}` } }])),
			});
		} });
		/** A new folder with caches of its own, as each build has. */
		const engine = (name: string, dependencies: Record<string, string>) => {
			const artifact = writeTree(join(folder, name), { "package.json": json({ dependencies }), ".npmrc": `registry=${npm.url}\n` });
			mkdirSync(join(artifact, "logs"));
			return { artifact, lock: join(artifact, "bun.lock"), steps: new build.Steps(build.stepEnv(artifact), join(artifact, "logs"), new AbortController().signal) };
		};
		try {
			const before = engine("before", { outside: "^1.3.0" }), next = engine("next", { outside: "^1.3.0", added: "^1.3.0" });
			await before.steps.run("lock", build.lockCommand(until), before.artifact, 30_000);
			ok(readFileSync(before.lock, "utf8").includes("outside@1.3.0"));
			latest = "1.3.2";
			await build.lockPackages(next.steps, next.artifact, until, before.lock);
			// A package the engine before didn't have is locked by the date.
			deepStrictEqual(readFileSync(next.lock, "utf8").match(/(?:added|outside)@[\d.]+/g)?.sort(), ["added@1.3.1", "outside@1.3.0"]);
		} finally { await npm.stop(true); }
	}) },
	{ name: "the steps see no variable of the caller", run: ({ build }) => {
		const env = build.stepEnv("/w");
		deepStrictEqual([env.HOME, env.TMPDIR, env.PATH], ["/w/home", "/w/tmp", "/w/bin:/usr/bin:/bin:/usr/sbin:/sbin"]);
		deepStrictEqual(Object.keys(env).filter((name) => /^(?:ZGW|ZIGMINI|OMO|SENPI|PI)_/.test(name)), []);
	} },
];

const ARTIFACT = "src/engine/artifact.ts";
const BUILD = "host/omo-check/source/build.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: ARTIFACT, anchor: "export function packFile(" },
	{ file: ARTIFACT, anchor: "function schemaOf(" },
	{ file: ARTIFACT, anchor: "export function workerSchema(" },
	{ file: ARTIFACT, anchor: "export async function unpackArtifact(", lines: 4 },
	{ file: ARTIFACT, anchor: "export function clientProblems(" },
	{ file: ARTIFACT, anchor: "export function buildMarkProblems(" },
	{ file: ARTIFACT, anchor: "export function machineProblems(" },
	{ file: ARTIFACT, anchor: "export function lockProblems(" },
	{ file: ARTIFACT, anchor: "export function packProblems(" },
	{ file: ARTIFACT, anchor: "export function infoProblems(" },
	{ file: ARTIFACT, anchor: "export async function artifactProblems(" },
	{ file: ARTIFACT, anchor: "export async function checkArtifact(" },
	{ file: ARTIFACT, anchor: "export function installedProblems(" },
	{ file: BUILD, anchor: "export function readSeries(" },
	{ file: BUILD, anchor: "export function applySeries(" },
	{ file: BUILD, anchor: "export async function assertNameRead(" },
	{ file: BUILD, anchor: "if (ended !== null) throw", lines: 2 },
	{ file: BUILD, anchor: "function isRunning(" },
	{ file: BUILD, anchor: "export async function withBuildFolder<" },
	{ file: BUILD, anchor: "export async function toolVersions(" },
	{ file: BUILD, anchor: "export function lockCommand(" },
	{ file: BUILD, anchor: "export async function lockPackages(" },
	{ file: BUILD, anchor: "export function removeLeftOut(" },
	{ file: BUILD, anchor: "export async function fetchSource(" },
	{ file: BUILD, anchor: "export function finishSenpiPackage(" },
	{ file: BUILD, anchor: "export function finishOmoPackage(" },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "pack-name-without-content", pattern: /-\$\{sha256\(content\)\.slice\(0, 12\)\}/g, replace: () => "" },
	{ name: "user-name-inside-words", pattern: /\(\?<!\[A-Za-z0-9\]\)|\(\?!\[A-Za-z0-9\]\)/g, replace: () => "" },
	{ name: "binary-files-skipped", pattern: /^\t\tconst content = `\$\{raw\(path\)\}.*$/g, replace: (line) => `\t\tif (bytes.includes(0)) continue;${line}` },
	{ name: "client-map-entry-allowed", pattern: /#bunshin-ts\\b\|/g, replace: () => "" },
	{ name: "licence-mark-lost", pattern: /"LicenseRef-OmO-Device-Service-EULA"/g, replace: () => '"LicenseRef-Other"' },
	{ name: "client-map-entry-kept", pattern: /delete pluginManifest\.imports\?\.\["#bunshin-ts"\];/g, replace: () => "" },
	{ name: "packages-of-today", pattern: /, `--minimum-release-age=\$\{age\}`/g, replace: () => "" },
	{ name: "age-rounded-down", pattern: /Math\.ceil/g, replace: () => "Math.floor" },
	{ name: "lock-from-nothing", pattern: /^\tcpSync\(before, join\(artifact, "bun\.lock"\)\);$/g, replace: () => "" },
	{ name: "lock-not-renewed", pattern: /^\tawait steps\.run\("lock", lockCommand\(until\), artifact, 10 \* MINUTE\);$/g, replace: () => "" },
	{ name: "siblings-not-pinned", pattern: /^\townDependencies\(manifest, versions\.senpi\);$/g, replace: () => "" },
];
