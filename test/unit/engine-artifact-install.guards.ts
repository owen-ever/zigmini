import { deepStrictEqual, match, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { message } from "../../src/cli/messages.ts";
import type * as ArtifactInstall from "../../src/engine/artifact-install.ts";
import { tarGz } from "../../src/engine/artifact.ts";
import type * as Installer from "../../src/engine/install.ts";
import { tildeHome } from "../../src/security/terms.ts";
import { type EngineArtifact, engineArtifact, fakeRun, started, versionLine } from "../fixtures/engine-artifact-install.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the installer of the engine zigmini builds itself (src/engine/artifact-install.ts). A tiny artifact
// comes from a local server; `bun install` and `omo --version` are a runner of the test, so nothing leaves this computer.

export type Modules = typeof ArtifactInstall & typeof Installer;
type Request = ArtifactInstall.ArtifactRequest;
type Tools = ArtifactInstall.ArtifactTools;

interface World {
	readonly home: string;
	readonly omo: string;
	readonly target: string;
	readonly host: string;
	/** The paths the server was asked for. */
	readonly hits: readonly string[];
	/** Installs from the given paths of the server. */
	readonly install: (paths: readonly string[], request?: Partial<Request>, tools?: Partial<Tools>) => ReturnType<Modules["installArtifact"]>;
	/** The same for an install that must fail: its error message. */
	readonly refusal: (paths: readonly string[], request?: Partial<Request>, tools?: Partial<Tools>) => Promise<string>;
}

async function world(m: Modules, artifact: EngineArtifact, answer: (path: string) => Response | Promise<Response>, body: (w: World) => Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-engine-artifact-"));
	const omo = join(home, "omo");
	mkdirSync(omo);
	const hits: string[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => {
		const { pathname } = new URL(req.url);
		hits.push(pathname);
		return answer(pathname);
	} });
	const host = `127.0.0.1:${server.port}`;
	const install: World["install"] = (paths, request = {}, tools = {}) => m.installArtifact(
		{ version: "1.0.0", source: artifact.source(...paths.map((path) => `http://${host}${path}`)), omoDir: omo, override: "", ...request },
		{ run: fakeRun, relocate: m.relocateSymlinks, executable: m.candidateExecutable, ...tools });
	try {
		await body({ home, omo, target: join(omo, "1.0.0-zgw"), host, hits, install,
			refusal: (...args) => install(...args).then(() => "no error", (error: Error) => error.message) });
	} finally {
		await server.stop(true);
		rmSync(home, { recursive: true, force: true });
	}
}

/** The bytes of the artifact at /ok, and one kind of wrong answer at every other path. */
const answers = (artifact: EngineArtifact) => (path: string): Response => {
	const { bytes } = artifact;
	if (path === "/ok") return new Response(bytes);
	if (path === "/short") return new Response(bytes.subarray(0, 10));
	if (path === "/long") return new Response(Buffer.concat([bytes, Buffer.from("x")]));
	if (path === "/changed") return new Response(Buffer.concat([bytes.subarray(0, -1), Buffer.from([bytes.at(-1)! ^ 1])]));
	return new Response("gone", { status: 404 });
};

const ENTRY = "node_modules/omo-ai/bin/omo.js";

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-artifact-becomes-one-finished-folder-with-a-receipt-and-relative-links", run: async (m) => {
		const artifact = engineArtifact();
		await world(m, artifact, answers(artifact), async (w) => {
			const calls: { args: string[]; folder: string }[] = [];
			const info = await w.install(["/ok"], { registry: "http://registry.invalid/" }, { run: (args, folder) => {
				calls.push({ args, folder });
				return fakeRun(args, folder);
			} });
			deepStrictEqual(info, artifact.info);
			deepStrictEqual(readdirSync(w.omo), ["1.0.0-zgw"]);
			const folder = calls[0]!.folder;
			strictEqual(dirname(dirname(folder)), w.omo);
			deepStrictEqual(calls.map(({ args }) => args.slice(1)), [
				["install", "--cwd", folder, "--frozen-lockfile", "--ignore-scripts", "--linker", "hoisted", "--registry", "http://registry.invalid/"],
				[join(folder, "node_modules/omo-ai/bin/omo.js"), "--version"],
			]);
			strictEqual(JSON.parse(readFileSync(join(w.target, m.ARTIFACT_RECEIPT), "utf8")).artifact, artifact.source().sha256);
			strictEqual(readlinkSync(join(w.target, "node_modules/.bin/omo")), join("..", "omo-ai", "bin", "omo.js"));
		});
	} },
	{ name: "an-engine-with-a-version-of-its-own-gets-the-folder-of-that-version-and-states-both-versions", run: async (m) => {
		const artifact = engineArtifact({ version: "0.0.1-beta" });
		await world(m, artifact, answers(artifact), async (w) => {
			const build = { version: "0.0.1-beta", revision: 2 };
			const info = await w.install(["/ok"], { build });
			deepStrictEqual([info.id, info.version, info.upstream.omo, info.packages.omo], ["0.0.1-beta", "0.0.1-beta", "1.0.0", "1.0.0-zigmini.0.0.1-beta"]);
			deepStrictEqual(readdirSync(w.omo), ["0.0.1-beta"]);
			deepStrictEqual(await w.install([], { build }), info);
			strictEqual(await w.refusal(["/ok"], { build: { version: "0.0.2-beta", revision: 3 } }), "engine_artifact_wrong_engine: 0.0.1-beta instead of 0.0.2-beta");
			strictEqual(await w.refusal(["/ok"], { build: { revision: 1 } }), "engine_artifact_wrong_engine: 0.0.1-beta instead of 1.0.0-zgw");
			deepStrictEqual(readdirSync(w.omo), ["0.0.1-beta"]);
		});
	} },
	{ name: "wrong-bytes-are-refused-with-host-and-cause-and-leave-nothing", run: async (m) => {
		const artifact = engineArtifact();
		const size = artifact.bytes.length;
		await world(m, artifact, answers(artifact), async (w) => {
			for (const [path, cause] of [["/changed", "wrong_sha256"], ["/short", `wrong_size: 10 of ${size} bytes`], ["/long", `too_many_bytes: more than ${size}`], ["/gone", "http_404"]] as const) {
				strictEqual(await w.refusal([path]), `engine_download_failed: ${w.host}: ${cause}`);
				deepStrictEqual(readdirSync(w.omo), []);
			}
		});
	} },
	{ name: "addresses-are-tried-in-order-until-one-gives-the-right-bytes", run: async (m) => {
		const artifact = engineArtifact();
		await world(m, artifact, answers(artifact), async (w) => {
			strictEqual((await w.install(["/gone", "/changed", "/ok", "/never"])).id, "1.0.0-zgw");
			deepStrictEqual(w.hits, ["/gone", "/changed", "/ok"]);
		});
	} },
	{ name: "an-npm-address-gives-the-engine-file-inside-the-package-from-the-chosen-registry", run: async (m) => {
		const artifact = engineArtifact();
		const pack = (files: Record<string, string | Uint8Array>) => new Response(Buffer.from(tarGz(new Map(
			Object.entries({ "package/package.json": "{}", ...files }).map(([path, content]) => [path, Buffer.from(content as string)])))));
		const answer = (path: string): Response => {
			if (path === "/npm/e/-/e-1.0.0-zgw.1.tgz") return pack({ "package/readme.md": "x", "package/e.tar.gz": artifact.bytes });
			if (path === "/npm/@a/e/-/e-1.0.0.tgz") return pack({ "package/other-name.bin": artifact.bytes });
			if (path === "/npm/other/-/other-1.0.0.tgz") return pack({ "package/e.tar.gz": artifact.bytes.subarray(1) });
			if (path === "/npm/changed/-/changed-1.0.0.tgz") return pack({ "package/e.tar.gz": Buffer.concat([artifact.bytes.subarray(0, -1), Buffer.from([artifact.bytes.at(-1)! ^ 1])]) });
			if (path === "/npm/broken/-/broken-1.0.0.tgz") return new Response("no archive");
			if (path === "/npm/big/-/big-1.0.0.tgz") return new Response(new Uint8Array(artifact.bytes.length + m.NPM_EXTRA_BYTES + 1));
			return answers(artifact)(path);
		};
		await world(m, artifact, answer, async (w) => {
			const from = (...urls: string[]) => ({ source: artifact.source(...urls), registry: `http://${w.host}/npm/` });
			for (const address of ["npm:e@1.0.0-zgw.1", "npm:@a/e@1.0.0"]) {
				strictEqual((await w.install([], from(address, `http://${w.host}/never`))).id, "1.0.0-zgw");
				rmSync(w.target, { recursive: true });
			}
			deepStrictEqual(w.hits, ["/npm/e/-/e-1.0.0-zgw.1.tgz", "/npm/@a/e/-/e-1.0.0.tgz"]);
			// Each failed package is followed by the next address; nothing of it stays.
			const failed = ["none", "other", "changed", "broken", "big"];
			strictEqual((await w.install([], from(...failed.map((name) => `npm:${name}@1.0.0`), `http://${w.host}/ok`))).id, "1.0.0-zgw");
			deepStrictEqual(w.hits.slice(2), [...failed.map((name) => `/npm/${name}/-/${name}-1.0.0.tgz`), "/ok"]);
			deepStrictEqual(readdirSync(w.target, { recursive: true }).filter((name) => String(name).endsWith(".tar.gz.tgz")), []);
			rmSync(w.target, { recursive: true });
			const limit = artifact.bytes.length + m.NPM_EXTRA_BYTES;
			strictEqual(await w.refusal([], from(...failed.map((name) => `npm:${name}@1.0.0`))), `engine_download_failed: ${["http_404", "package_without_engine_file",
				"package_without_engine_file", "package_unreadable", `too_many_bytes: more than ${limit}`].map((cause) => `${w.host}: ${cause}`).join("; ")}`);
			deepStrictEqual(readdirSync(w.omo), []);
		});
	} },
	{ name: "when-every-address-fails-each-host-is-named-without-its-credentials", run: async (m) => {
		const artifact = engineArtifact();
		await world(m, artifact, answers(artifact), async (w) => {
			const password = ["pa", "ss", "w0rd"].join("");
			const source = artifact.source(`http://someone:${password}@${w.host}/gone?key=${password}`, `http://${w.host}/short`);
			strictEqual(await w.refusal([], { source, override: join(w.home, "no-such-file") }),
				`engine_download_failed: ZIGMINI_ENGINE_ARTIFACT: ENOENT; ${w.host}: http_404; ${w.host}: wrong_size: 10 of ${artifact.bytes.length} bytes`);
		});
	} },
	{ name: "a-download-that-stalls-fails-after-30-seconds-without-data-and-the-next-address-is-tried", run: async (m) => {
		const artifact = engineArtifact();
		let sent = false;
		const stalling = () => new Response(new ReadableStream<Uint8Array>({ async pull(controller) {
			if (sent) await new Promise(() => {});
			sent = true;
			controller.enqueue(artifact.bytes.subarray(0, 10));
		} }));
		const limits: number[] = [];
		let open = 0;
		// The limit starts with the request and again with the first bytes; that second one runs out.
		const watch = (expired: () => void, ms: number) => {
			limits.push(ms);
			open++;
			if (limits.length === 2) expired();
			return () => { open--; };
		};
		await world(m, artifact, (path) => path === "/stall" ? stalling() : answers(artifact)(path), async (w) => {
			strictEqual(await w.refusal(["/stall"], {}, { watch }), `engine_download_failed: ${w.host}: stalled: nothing arrived for 30 s`);
			deepStrictEqual([limits, open, readdirSync(w.omo)], [[30_000, 30_000], 0, []]);
			sent = false;
			limits.length = 0;
			strictEqual((await w.install(["/stall", "/ok"], {}, { watch })).id, "1.0.0-zgw");
			deepStrictEqual([w.hits, open], [["/stall", "/stall", "/ok"], 0]);
		});
	} },
	{ name: "an-abort-during-the-download-ends-it-at-once-without-another-address", run: async (m) => {
		const artifact = engineArtifact();
		const stop = new AbortController();
		await world(m, artifact, () => {
			stop.abort(new Error("setup_stopped"));
			return new Promise<Response>(() => {});
		}, async (w) => {
			strictEqual(await w.refusal(["/ok", "/second"], { signal: stop.signal }), "setup_stopped");
			deepStrictEqual([w.hits, readdirSync(w.omo)], [["/ok"], []]);
		});
	} },
	{ name: "an-abort-during-install-or-version-check-leaves-nothing", run: async (m) => {
		const artifact = engineArtifact();
		await world(m, artifact, answers(artifact), async (w) => {
			for (const step of ["install", "--version"]) {
				const stop = new AbortController();
				strictEqual(await w.refusal(["/ok"], { signal: stop.signal }, { run: async (args, folder, signal) => {
					strictEqual(signal, stop.signal);
					const out = await fakeRun(args, folder);
					if (args.includes(step)) stop.abort(new Error(`stopped at ${step}`));
					return out;
				} }), `stopped at ${step}`);
				deepStrictEqual(readdirSync(w.omo), []);
			}
		});
	} },
	{ name: "a-failed-bun-install-leaves-nothing-and-a-full-disk-is-named", run: async (m) => {
		const artifact = engineArtifact();
		await world(m, artifact, answers(artifact), async (w) => {
			for (const [thrown, shown] of [
				["engine_command_failed:1: GET https://registry.example.com/x - 404", "engine_command_failed:1: GET https://registry.example.com/x - 404"],
				["engine_command_failed:1: error: ENOSPC extracting tarball", "engine_disk_full: the disk has no room for the engine"],
			] as const) {
				strictEqual(await w.refusal(["/ok"], {}, { run: async () => { throw new Error(thrown); } }), shown);
				deepStrictEqual(readdirSync(w.omo), []);
			}
		});
	} },
	{ name: "an-artifact-of-another-engine-or-with-a-broken-rule-is-refused-before-bun-install", run: async (m) => {
		const run = async () => { throw new Error("bun install was started"); };
		for (const [artifact, error] of [
			[engineArtifact({ revision: 2 }), /^engine_artifact_wrong_engine: 1\.0\.0-zgw\.2 instead of 1\.0\.0-zgw$/],
			[engineArtifact({ threadSchema: 4 }), /^engine_artifact_invalid:\nthread_schema$/],
		] as const) {
			await world(m, artifact, answers(artifact), async (w) => {
				match(await w.refusal(["/ok"], {}, { run }), error);
				deepStrictEqual(readdirSync(w.omo), []);
			});
		}
	} },
	{ name: "an-install-with-other-packages-another-version-or-a-foreign-launcher-is-never-published", run: async (m) => {
		const artifact = engineArtifact();
		const changed = (change: (folder: string) => void): Tools["run"] => async (args, folder) => {
			const out = await fakeRun(args, folder);
			if (args[1] === "install") change(folder);
			return out;
		};
		await world(m, artifact, answers(artifact), async (w) => {
			const launcher = join(w.home, "omo.js");
			writeFileSync(launcher, "");
			for (const [run, error] of [
				[changed((folder) => writeFileSync(join(folder, "node_modules/omo-ai/index.js"), "stale\n")), "engine_hash_mismatch:node_modules/omo-ai/index.js"],
				[changed((folder) => writeFileSync(join(folder, ENTRY), started(readFileSync(join(folder, ENTRY), "utf8")))), `engine_hash_mismatch:${ENTRY}`],
				[changed((folder) => {
					mkdirSync(join(folder, "node_modules/other/node_modules/omo-ai"), { recursive: true });
					writeFileSync(join(folder, "node_modules/other/node_modules/omo-ai/package.json"), '{"version":"9.9.9"}');
				}), "engine_packages_invalid: installed_copies:omo-ai:"],
				[changed((folder) => {
					rmSync(join(folder, "node_modules/.bin/omo"));
					symlinkSync(launcher, join(folder, "node_modules/.bin/omo"));
				}), "engine_candidate_executable_escape"],
				[async (args, folder) => args[1] === "install" ? await fakeRun(args, folder) : versionLine({ ...artifact.info, packages: artifact.info.upstream }), "engine_version_mismatch"],
			] as readonly (readonly [Tools["run"], string])[]) {
				const message = await w.refusal(["/ok"], {}, { run });
				strictEqual(message.slice(0, error.length), error);
				deepStrictEqual(readdirSync(w.omo), []);
			}
		});
	} },
	{ name: "a-finished-folder-is-reused-without-download-or-bun-install", run: async (m) => {
		const artifact = engineArtifact();
		await world(m, artifact, answers(artifact), async (w) => {
			await w.install(["/ok"]);
			deepStrictEqual(await w.install(["/ok"], {}, { run: async () => { throw new Error("a command was started"); } }), artifact.info);
			deepStrictEqual([w.hits, readdirSync(w.omo)], [["/ok"], ["1.0.0-zgw"]]);
		});
	} },
	{ name: "an-engine-that-has-run-is-reused-and-no-change-but-its-own-is-accepted", run: async (m) => {
		const artifact = engineArtifact();
		await world(m, artifact, answers(artifact), async (w) => {
			await w.install(["/ok"]);
			const entry = join(w.target, ENTRY), cli = join(w.target, "node_modules/@code-yeongyu/senpi/dist/cli.js");
			const ran = started(readFileSync(entry, "utf8")), body = ran.slice(ran.indexOf("\n"));
			for (const own of [`#!/usr/bin/env node${body}`, ran]) {
				writeFileSync(entry, own);
				deepStrictEqual(await w.install(["/never"], {}, { run: async () => { throw new Error("a command was started"); } }), artifact.info);
				strictEqual(readFileSync(entry, "utf8"), own);
			}
			for (const foreign of [`#!/bin/bash${body}`, `#!/bin/sh ${body}`, body.slice(1), `#!/bin/sh\n#!/usr/bin/env node${body}`, `${ran}\n`, ran.replace("exec bun", "exec bux"), "#!/bin/sh\n", ""]) {
				writeFileSync(entry, foreign);
				strictEqual(await w.refusal(["/never"]), `engine_hash_mismatch:${ENTRY}`, JSON.stringify(foreign.slice(0, 60)));
				strictEqual(readFileSync(entry, "utf8"), foreign);
			}
			rmSync(entry);
			strictEqual(await w.refusal(["/never"]), `engine_hash_mismatch:${ENTRY}`);
			writeFileSync(entry, ran);
			// Another program of the engine with the same first line: the engine leaves that one alone.
			writeFileSync(cli, started(readFileSync(cli, "utf8")));
			strictEqual(await w.refusal(["/never"]), "engine_hash_mismatch:node_modules/@code-yeongyu/senpi/dist/cli.js");
			deepStrictEqual(w.hits, ["/ok"]);
		});
	} },
	{ name: "a-damaged-or-foreign-folder-is-refused-and-left-as-it-is", run: async (m) => {
		const artifact = engineArtifact();
		const pack = artifact.info.packs[0]!.file;
		await world(m, artifact, answers(artifact), async (w) => {
			for (const [path, text, named] of [
				["node_modules/omo-ai/index.js", "changed\n", null],
				["node_modules/@code-yeongyu/senpi/LICENSE", null, null],
				[pack, "changed\n", null],
				[pack, null, null],
				["engine.json", null, null],
				["engine.json", `${JSON.stringify(artifact.info)} `, m.ARTIFACT_RECEIPT],
				[m.ARTIFACT_RECEIPT, "{}\n", null],
				[m.ARTIFACT_RECEIPT, null, null],
			] as const) {
				rmSync(w.target, { recursive: true, force: true });
				await w.install(["/ok"]);
				if (text === null) rmSync(join(w.target, path)); else writeFileSync(join(w.target, path), text);
				strictEqual(await w.refusal(["/ok"]), `engine_hash_mismatch:${named ?? path}`);
				strictEqual(existsSync(join(w.target, path)), text !== null);
			}
			rmSync(w.target, { recursive: true });
			await w.install(["/ok"]);
			const asked = w.hits.length;
			// The same version and revision, built again with other bytes.
			strictEqual(await w.refusal([], { source: engineArtifact({ note: "other" }).source(`http://${w.host}/ok`) }), `engine_hash_mismatch:${m.ARTIFACT_RECEIPT}`);
			strictEqual(w.hits.length, asked);
			rmSync(join(w.target, "node_modules/.bin/omo"));
			symlinkSync(w.home, join(w.target, "node_modules/.bin/omo"));
			strictEqual(await w.refusal(["/ok"]), "engine_candidate_executable_escape");
		});
	} },
	{ name: "bug-971-a-folder-with-any-damage-is-replaced-by-a-finished-one-when-no-engine-runs-from-it", run: async (m) => {
		const artifact = engineArtifact();
		const outside = "node_modules/from-npm/index.js";
		const run: Tools["run"] = async (args, folder) => {
			const out = await fakeRun(args, folder);
			if (args[1] === "install") {
				mkdirSync(dirname(join(folder, outside)), { recursive: true });
				writeFileSync(join(folder, outside), "whole\n");
			}
			return out;
		};
		await world(m, artifact, answers(artifact), async (w) => {
			const asked: string[] = [];
			const inUse = async (id: string) => { asked.push(id); return false; };
			await w.install(["/ok"], {}, { run });
			for (const [path, text] of [
				["node_modules/omo-ai/index.js", "changed\n"], [ENTRY, null], [outside, null], [outside, "cut\n"], [artifact.info.packs[0]!.file, null], ["engine.json", null], [m.ARTIFACT_RECEIPT, null], [m.ARTIFACT_RECEIPT, "{"],
				[m.FILE_LIST, "{"], ["node_modules", null],
			] as const) {
				rmSync(join(w.target, path), { recursive: true });
				if (text !== null) writeFileSync(join(w.target, path), text);
				asked.length = 0;
				deepStrictEqual(await w.install(["/ok"], {}, { run, inUse }), artifact.info, path);
				deepStrictEqual(asked, ["1.0.0-zgw", "1.0.0-zgw"], path);
				strictEqual(readFileSync(join(w.target, outside), "utf8"), "whole\n", path);
				deepStrictEqual(readdirSync(w.omo), ["1.0.0-zgw"], path);
				// Whole again: the next install finds nothing to do.
				deepStrictEqual(await w.install(["/never"], {}, { run: async () => { throw new Error("a command was started"); }, inUse: async () => { throw new Error("asked"); } }), artifact.info, path);
			}
			// The caller saw that the engine of a folder without visible damage does not start.
			const downloads = w.hits.length;
			await w.install(["/ok"], { broken: true }, { run, inUse });
			strictEqual(w.hits.length, downloads + 1);
		});
	} },
	{ name: "bug-971-a-damaged-folder-stays-as-it-is-while-its-engine-runs-and-when-the-repair-fails", run: async (m) => {
		const artifact = engineArtifact();
		await world(m, artifact, answers(artifact), async (w) => {
			await w.install(["/ok"]);
			const file = join(w.target, "node_modules/omo-ai/index.js");
			writeFileSync(file, "changed\n");
			const unchanged = (note: string) => deepStrictEqual([readdirSync(w.omo), readFileSync(file, "utf8")], [["1.0.0-zgw"], "changed\n"], note);
			const free = async () => false;
			const downloads = w.hits.length;
			strictEqual(await w.refusal(["/ok"], {}, { inUse: async () => true }), message("ko", "engineInUse"));
			strictEqual(w.hits.length, downloads);
			unchanged("in use before the download");
			let looks = 0;
			strictEqual(await w.refusal(["/ok"], {}, { inUse: async () => ++looks === 2 }), message("ko", "engineInUse"));
			unchanged("in use when the new one is ready");
			strictEqual(await w.refusal(["/gone"], {}, { inUse: free }), `engine_download_failed: ${w.host}: http_404`);
			unchanged("a failed download");
			const stop = new AbortController();
			strictEqual(await w.refusal(["/ok"], { signal: stop.signal }, { inUse: free, run: async () => { stop.abort(new Error("stopped")); return ""; } }), "stopped");
			unchanged("a stopped setup");
			// Another build of the same version is not ours to replace.
			strictEqual(await w.refusal([], { source: engineArtifact({ note: "other" }).source(`http://${w.host}/ok`) }, { inUse: free }), message("ko", "engineForeign", { path: tildeHome(w.target) }));
			unchanged("another build");
			const failing = (at: number, code: string) => {
				let moves = 0;
				return (from: string, to: string) => {
					if (++moves === at) throw Object.assign(new Error(code), { code });
					renameSync(from, to);
				};
			};
			strictEqual(await w.refusal(["/ok"], {}, { inUse: free, move: failing(1, "EBUSY"), platform: "win32" }), message("ko", "engineInUse"));
			unchanged("Windows refuses to move an open folder");
			strictEqual(await w.refusal(["/ok"], {}, { inUse: free, move: failing(1, "EACCES"), platform: "darwin" }), "EACCES");
			unchanged("missing rights on a Mac are no engine in use");
			strictEqual(await w.refusal(["/ok"], {}, { inUse: free, move: failing(2, "EPERM"), platform: "win32" }), "EPERM");
			unchanged("the old folder comes back");
			// Not even then: the old engine is never thrown away before the new one is in its place.
			let moves = 0;
			const stuck = (from: string, to: string) => {
				if (++moves > 1) throw Object.assign(new Error("EPERM"), { code: "EPERM" });
				renameSync(from, to);
			};
			strictEqual(await w.refusal(["/ok"], {}, { inUse: free, move: stuck, platform: "win32" }), "EPERM");
			const [left, ...others] = readdirSync(w.omo);
			deepStrictEqual([others, readFileSync(join(w.omo, left!, "node_modules/omo-ai/index.js"), "utf8")], [[], "changed\n"]);
		});
	} },
	{ name: "the-override-is-tried-first-as-path-file-url-or-address-and-keeps-size-and-hash", run: async (m) => {
		const artifact = engineArtifact();
		await world(m, artifact, answers(artifact), async (w) => {
			const file = join(w.home, "artifact.tar.gz");
			writeFileSync(file, artifact.bytes);
			for (const override of [file, pathToFileURL(file).href, `http://${w.host}/ok`]) {
				strictEqual((await w.install(["/never"], { override })).id, "1.0.0-zgw");
				rmSync(w.target, { recursive: true });
			}
			deepStrictEqual(w.hits, ["/ok"]);
			for (const [bytes, cause] of [[await answers(artifact)("/changed").bytes(), "wrong_sha256"], [Buffer.from("x"), `wrong_size: 1 of ${artifact.bytes.length} bytes`]] as const) {
				writeFileSync(file, bytes);
				strictEqual(await w.refusal([], { override: file }), `engine_download_failed: ZIGMINI_ENGINE_ARTIFACT: ${cause}`);
			}
			strictEqual((await w.install(["/ok"], { override: file })).id, "1.0.0-zgw");
		});
	} },
	{ name: "the-override-comes-from-the-environment-and-no-address-at-all-has-its-own-error", run: async (m) => {
		const artifact = engineArtifact();
		const before = process.env.ZIGMINI_ENGINE_ARTIFACT;
		await world(m, artifact, answers(artifact), async (w) => {
			try {
				match(await w.refusal([]), /^engine_artifact_no_address: .*ZIGMINI_ENGINE_ARTIFACT/);
				process.env.ZIGMINI_ENGINE_ARTIFACT = `http://${w.host}/ok`;
				strictEqual((await w.install([], { override: undefined })).id, "1.0.0-zgw");
			} finally {
				if (before === undefined) delete process.env.ZIGMINI_ENGINE_ARTIFACT; else process.env.ZIGMINI_ENGINE_ARTIFACT = before;
			}
		});
	} },
	{ name: "the-artifact-field-of-a-manifest-needs-a-sha256-a-size-and-web-addresses", run: (m) => {
		const good = { sha256: "a".repeat(64), size: 1, urls: ["npm:zigmini-engine@5.1.188-zgw.1", "npm:@a/b.c@1.0.0", "https://example.com/a.tar.gz", "http://127.0.0.1:1/a"] };
		deepStrictEqual(m.artifactSource(good), good);
		deepStrictEqual(m.artifactSource({ ...good, urls: [] }).urls, []);
		for (const [field, values] of Object.entries({
			sha256: [undefined, 5, "a".repeat(63), "A".repeat(64)], size: [undefined, "5", 0, 1.5], urls: [undefined, "https://example.com", [5], ["ftp://example.com/a"], ["https://["],
				["npm:e"], ["npm:e@latest"], ["npm:e@^1.0.0"], ["npm:../e@1.0.0"], ["npm:a/b/c@1.0.0"], ["npm:e@1.0.0/x"], ["xnpm:e@1.0.0"]],
		})) for (const value of values) throws(() => m.artifactSource({ ...good, [field]: value }), new RegExp(`^Error: engine_manifest_invalid:artifact\\.${field}$`));
		throws(() => m.artifactSource(null), /engine_manifest_invalid:artifact\.sha256/);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: "src/engine/artifact-install.ts", anchor: "const startedEntry =", lines: 1 }, { file: "src/runtime/move-folder.ts", anchor: "export function isBusy(" }, ...[
	"export function artifactSource(", "async function fetchTo(", "function packageUrl(", "function check(", "async function takeOut(", "async function download(", "async function assertInstalled(",
	"function receiptText(", "async function reuse(", "async function installNew(", "function installedFiles(", "function assertFiles(", "function receiptArtifact(", "async function replaceEngine(", "export async function installArtifact(",
].map((anchor) => ({ file: "src/engine/artifact-install.ts", anchor }))];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	...await import(join(src, "engine/install.ts")),
	...await import(join(src, "engine/artifact-install.ts")),
});
