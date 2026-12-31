import { deepStrictEqual, match, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as Build from "../../host/omo-check/source/build.ts";
import type * as Mirrors from "../../host/omo-check/source/mirrors.ts";
import type * as Pack from "../../scripts/engine-pack.ts";
import type * as Release from "../../scripts/mirror-release.ts";
import type * as Artifact from "../../src/engine/artifact.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 1002: the programs our engine gets from our own repositories. These guards hold the checks around them: the build and the release stop
// while a file is missing, is not upstream's or while the engine names an address nobody has read, and nothing is uploaded that is changed,
// unscanned or under a license nobody read.

export interface Modules { readonly mirrors: typeof Mirrors; readonly release: typeof Release; readonly pack: typeof Pack; readonly build: typeof Build; readonly artifact: typeof Artifact }
export const load = async (_src: string, root: string): Promise<Modules> => ({
	mirrors: await import(join(root, "host/omo-check/source/mirrors.ts")) as typeof Mirrors,
	release: await import(join(root, "scripts/mirror-release.ts")) as typeof Release,
	pack: await import(join(root, "scripts/engine-pack.ts")) as typeof Pack,
	build: await import(join(root, "host/omo-check/source/build.ts")) as typeof Build,
	artifact: await import(join(root, "src/engine/artifact.ts")) as typeof Artifact,
});

const hash = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
const SSH = ["git", "github.com"].join("@");
const UP = { desktop: "https://github.com/code-yeongyu/oh-my-openagent/releases/download/v9.8.7/sums.txt", checker: "https://github.com/code-yeongyu/go-claude-code-comment-checker/releases/download/v0.1.0/checksums.txt" } as const;
const FILES = { desktop: ["program-a", "program-b.exe"], checker: ["program-c.tar.gz"] } as const;
const content = (file: string) => `the bytes of ${file}`;
const sums = (name: Mirrors.MirrorName) => FILES[name].map((file) => `${hash(content(file))}  ${name === "checker" ? "./" : ""}${file}\n`).join("");
const pinOf = (name: Mirrors.MirrorName): Mirrors.Checksums => ({ url: UP[name], sha256: hash(sums(name)) });
const oursOf = (name: Mirrors.MirrorName) => UP[name].replace("code-yeongyu/oh-my-openagent", "owen-ever/zigmini-desktop-engine").replace("code-yeongyu/go-claude-code-comment-checker", "owen-ever/zigmini-comment-checker");

/** Our releases with all files. `change` gives another text for a file, null for one that is not there. */
function internet(change: (file: string, text: string) => string | null = (_, text) => text) {
	const there = new Map((["desktop", "checker"] as const).flatMap((name) => [[oursOf(name), sums(name)] as const, ...FILES[name].map((file) => [new URL(file, oursOf(name)).href, content(file)] as const)]));
	const asked: string[] = [];
	const get: Mirrors.Fetch = async (url) => {
		asked.push(url);
		const text = there.has(url) ? change(url.split("/").at(-1)!, there.get(url)!) : null;
		return text === null ? new Response("", { status: 404 }) : new Response(text);
	};
	return { get, asked };
}

async function inTemp(run: (folder: string) => void | Promise<void>): Promise<void> {
	const folder = mkdtempSync(join(tmpdir(), "zgw-mirrors-"));
	try {
		await run(folder);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}
function write(folder: string, files: Readonly<Record<string, string | Uint8Array>>): string {
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(folder, path)), { recursive: true });
		writeFileSync(join(folder, path), text);
	}
	return folder;
}

/** A repository of zigmini that pins the releases, and a prepared folder with the files of one. */
const pinned = (root: string) => write(root, { "host/omo-check/source/inputs.json": JSON.stringify({ downloads: { desktop: pinOf("desktop"), checker: pinOf("checker") } }) });
const prepared = (folder: string, name: Mirrors.MirrorName) => write(folder, { [`assets/${UP[name].split("/").at(-1)}`]: sums(name), ...Object.fromEntries(FILES[name].map((file) => [`assets/${file}`, content(file)])), "repository/README.md": "about" });
const bytes = (files: Readonly<Record<string, string>>) => new Map(Object.entries(files).map(([path, text]) => [path, new TextEncoder().encode(text)]));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an address of upstream's release is the same one in our repository, and any other address is refused", run: ({ mirrors }) => {
		for (const name of mirrors.MIRROR_NAMES) strictEqual(mirrors.ourAddress(name, UP[name]), oursOf(name));
		for (const url of [UP.checker, "https://example.com/code-yeongyu/oh-my-openagent/releases/download/v1/a", oursOf("desktop")]) throws(() => mirrors.ourAddress("desktop", url), /^Error: mirror_address_unknown:/, url);
	} },
	{ name: "both of upstream's checksum files are read, and a line that is none is refused", run: ({ mirrors }) => {
		deepStrictEqual([...mirrors.sumsOf(sums("desktop")), ...mirrors.sumsOf(sums("checker"))], [...FILES.desktop, ...FILES.checker].map((file) => [file, hash(content(file))]));
		for (const bad of ["", `${sums("desktop")}not a line\n`, sums("desktop").replace("  ", " "), sums("desktop").replace(/^./, "x"), `${hash("x")}  ../up\n`]) throws(() => mirrors.sumsOf(bad), /^Error: mirror_checksums_invalid$/, bad);
	} },
	{ name: "a release that has all files of upstream has no problem, and every file was downloaded", async run({ mirrors }) {
		const net = internet();
		for (const name of mirrors.MIRROR_NAMES) deepStrictEqual(await mirrors.mirrorProblems(name, pinOf(name), net.get), []);
		deepStrictEqual(net.asked, (["desktop", "checker"] as const).flatMap((name) => [oursOf(name), ...FILES[name].map((file) => new URL(file, oursOf(name)).href)]));
	} },
	{ name: "a missing file, a changed file and a changed checksum file are each named", async run({ mirrors }) {
		const problems = (change: Parameters<typeof internet>[0], get = internet(change).get) => mirrors.mirrorProblems("desktop", pinOf("desktop"), get);
		const at = (file: string) => new URL(file, oursOf("desktop")).href;
		deepStrictEqual(await problems((file, text) => file === "program-a" ? null : file === "program-b.exe" ? "virus" : text), [`mirror_file_missing: ${at("program-a")}: http_404`, `mirror_file_changed: ${at("program-b.exe")} is not upstream's`]);
		deepStrictEqual(await problems((file, text) => file === "sums.txt" ? null : text), [`mirror_file_missing: ${at("sums.txt")}: http_404`]);
		// Both changed so that they fit each other: only the pin of inputs.json sees it.
		const other = sums("desktop").replace(hash(content("program-b.exe")), hash("virus"));
		deepStrictEqual(await problems((file, text) => file === "sums.txt" ? other : file === "program-b.exe" ? "virus" : text), [`mirror_file_changed: ${at("sums.txt")} is not upstream's`]);
		deepStrictEqual(await problems(undefined, async () => { throw new Error("no network"); }), [`mirror_file_missing: ${at("sums.txt")}: no network`]);
	} },
	{ name: "the engine build stops while the engine's own code cannot get upstream's file for a platform", run: (m) => inTemp(async (folder) => {
		// Stand-ins for the engine's three modules: what they ask for and give is under the control of `state`.
		const tree = write(join(folder, "tree"), {
			"packages/senpi-desktop-engine/src/acquire.ts": `import { state } from "../../state.ts";
export async function acquireDesktopEngine({ version, host, cacheDir, locatorOptions }) {
	state.asked.push([version, host, cacheDir, ...Object.values(locatorOptions)]);
	return state.lost === host ? { path: null, diagnostic: { cause: "HTTP 404" } } : { path: "/cache/desktop-" + host, sha256: state.other === host ? "other" : "sum of desktop-" + host };
}\n`,
			"packages/comment-checker-core/src/release.ts": `export const resolveCommentCheckerReleaseAsset = (platform, arch) => platform + arch === "win32arm64" ? null : { assetName: "checker-" + platform + "-" + arch, sha256: "sum of checker-" + platform + "-" + arch };\n`,
			"packages/omo-senpi/src/components/comment-checker/downloader.ts": `import { state } from "../../../../state.ts";
export async function downloadSenpiCommentCheckerBinary({ platform, arch, cacheDir, logger }) {
	state.asked.push([platform, arch, cacheDir]);
	logger.info("downloading");
	if (state.lost === "checker-" + platform + "-" + arch) { logger.warn("download failed", { error: "SHA-256 mismatch" }); return null; }
	return cacheDir;
}\n`,
			"packages/state.ts": "export const state = { asked: [], lost: null, other: null };\n",
		});
		const { state } = await import(join(tree, "packages/state.ts")) as { state: { asked: unknown[]; lost: string | null; other: string | null } };
		const hosts = [...m.artifact.NATIVE_TARGETS], checkers = hosts.filter((host) => host !== "win32-arm64"), empty = join(folder, "empty");
		const named = (kind: string, of: readonly string[]) => new Map(of.map((host) => [`${kind}-${host}`, `sum of ${kind}-${host}`]));
		const run = (desktop = named("desktop", hosts), checker = named("checker", checkers)) => m.build.assertDownloads(tree, "ours", { desktop, checker }, empty);
		await run();
		deepStrictEqual(state.asked, hosts.flatMap((host) => [["ours", host, join(empty, "desktop"), "", empty, empty, empty], ...host === "win32-arm64" ? [] : [[...host.split("-"), join(empty, "checker", host)]]]));
		state.lost = "win32-x64";
		await rejects(run(), /^Error: engine_build_download:win32-x64:HTTP 404$/);
		state.lost = "checker-darwin-x64";
		await rejects(run(), /^Error: engine_build_download:checker-darwin-x64:SHA-256 mismatch$/);
		state.lost = null;
		state.other = "linux-x64";
		await rejects(run(), /^Error: engine_build_download:desktop-linux-x64:not upstream's file$/);
		state.other = null;
		await rejects(run(undefined, new Map([...named("checker", checkers), ["checker-linux-x64", "another pin"]])), /^Error: engine_build_download:checker-linux-x64:not upstream's file$/);
		await rejects(run(undefined, named("checker", [...checkers, "freebsd-x64"])), /^Error: engine_build_download_unused:checker-freebsd-x64$/);
	}) },
	{ name: "the check before a release fails for a missing file of every mirror, too", run: (m) => inTemp(async (root) => {
		pinned(root);
		const pin = { version: "1.0.0-beta", file: "engine.tar.gz", source: { urls: [], size: 1, sha256: "x", packages: {} } } as unknown as Parameters<typeof Pack.checkAddresses>[1];
		deepStrictEqual(await m.pack.checkAddresses(root, pin, undefined, internet().get), ["engine_address_missing"]);
		deepStrictEqual(await m.pack.checkAddresses(root, pin, undefined, internet((file, text) => ["program-a", "program-c.tar.gz"].includes(file) ? null : text).get),
			["engine_address_missing", `mirror_file_missing: ${new URL("program-a", oursOf("desktop")).href}: http_404`, `mirror_file_missing: ${new URL("program-c.tar.gz", oursOf("checker")).href}: http_404`]);
	}) },
	{ name: "a mention of OMO's author that nobody has read is found, however the address is put together", run: ({ mirrors }) => {
		const found = (files: Readonly<Record<string, string>>) => [...mirrors.newAddresses(bytes(files))];
		deepStrictEqual(found({ "a.js": 'import "@code-yeongyu/senpi";x="https://github.com/code-yeongyu/oh-my-openagent";y=`https://api.github.com/repos/code-yeongyu/senpi/releases/latest`;// code-yeongyu/senpi#12.' }), []);
		for (const [text, mention] of [
			["f(`https://github.com/code-yeongyu/oh-my-openagent/releases/download/v${n}/${i}`)", "https://github.com/code-yeongyu/oh-my-openagent/releases/download/v${n}/${i}"],
			['base="https://github.com/code-yeongyu/oh-my-openagent/releases/download"', "https://github.com/code-yeongyu/oh-my-openagent/releases/download"],
			['repo:"code-yeongyu/new-tool"', "code-yeongyu/new-tool"], [`git clone ${SSH}:code-yeongyu/new-tool.git`, `${SSH}:code-yeongyu/new-tool.git`],
			[`${"y".repeat(500)} https://raw.githubusercontent.com/code-yeongyu/x/main/install.sh`, "https://raw.githubusercontent.com/code-yeongyu/x/main/install.sh"],
		] as const) deepStrictEqual(found({ "plugin/skills/some/README.md": text }), [[mention, "plugin/skills/some/README.md"]], text);
		const unread = "code-yeongyu/new-tool";
		deepStrictEqual(found({ "README.md": unread, "package.json": unread, "docs/a.md": unread, "plugin/CHANGELOG.md": unread, "THIRD-PARTY-NOTICES.md": unread, "plugin/NOTICE": unread, "a.d.ts": unread, "b.wasm": unread }), []);
		deepStrictEqual(found({ "plugin/README.md": unread, "docs.js": unread }), [[unread, "plugin/README.md"]]);
	} },
	{ name: "every pack of an engine is looked through, and each new mention is named with its file", run: (m) => inTemp(async (folder) => {
		const pack = (files: Readonly<Record<string, string>>) => m.artifact.tarGz(new Map([...bytes(files)].map(([path, text]) => [`package/${path}`, text])));
		write(folder, { "packs/a.tgz": pack({ "a.js": "code-yeongyu/one" }), "packs/b.tgz": pack({ "lib/b.js": "code-yeongyu/two code-yeongyu/two", "c.js": "nothing" }) });
		deepStrictEqual(await m.mirrors.addressProblems(folder), ["engine_new_upstream_address: code-yeongyu/one in a.js of a.tgz", "engine_new_upstream_address: code-yeongyu/two in lib/b.js of b.tgz"]);
	}) },
	{ name: "a license is passed on only when every part of it offers one that asks for nothing but its text", run: ({ release }) => {
		for (const license of ["MIT", "MIT/Apache-2.0", "Zlib OR Apache-2.0 OR MIT", "(MIT OR Apache-2.0) AND Unicode-3.0", "MIT OR Apache-2.0 OR LGPL-2.1-or-later", "Apache-2.0 WITH LLVM-exception", "CC0-1.0"]) ok(release.mayPassOn(license), license);
		for (const license of ["", "GPL-3.0", "MPL-2.0", "MIT AND GPL-2.0-only", "LGPL-2.1-or-later", "BUSL-1.1"]) ok(!release.mayPassOn(license), license);
		deepStrictEqual(["Apache-2.0 OR MIT", "MIT/Apache-2.0", "Apache-2.0 WITH LLVM-exception OR MIT", "MIT", "(MIT OR Apache-2.0) AND Unicode-3.0", "Unlicense OR MIT"].map(release.underApache), [true, true, false, false, false, false]);
	} },
	{ name: "the packages of all platforms are listed once with their folder, without the program's own, and an unknown license stops the list", run: ({ release }) => inTemp((folder) => {
		const first = write(join(folder, "first"), { "bytes-1.12.1/LICENSE": "", "libc-0.2.189/LICENSE": "" }), second = write(join(folder, "second"), { "libc-0.2.189/LICENSE": "", "serde_derive-1.0.229/LICENSE": "" });
		const mac = "senpi-desktop-engine v0.0.0 (/tree/crates/senpi-desktop-engine)|MIT\nserde_derive v1.0.229 (proc-macro)|MIT OR Apache-2.0\nlibc v0.2.189|MIT OR Apache-2.0\nlibc v0.2.189|MIT OR Apache-2.0 (*)\n";
		deepStrictEqual(release.cratesOf([mac, "libc v0.2.189|MIT OR Apache-2.0\nbytes v1.12.1|MIT\n"], first, second), [{ id: "bytes-1.12.1", license: "MIT", folder: join(first, "bytes-1.12.1") },
			{ id: "libc-0.2.189", license: "MIT OR Apache-2.0", folder: join(first, "libc-0.2.189") }, { id: "serde_derive-1.0.229", license: "MIT OR Apache-2.0", folder: join(second, "serde_derive-1.0.229") }]);
		throws(() => release.cratesOf(["gone v1.0.0|MIT\n"], first), /^Error: mirror_package_missing: gone-1\.0\.0$/);
		throws(() => release.cratesOf(["copyleft v1.0.0|GPL-3.0\nnothing v2.0.0|\n"], first), /^Error: mirror_license_unknown: copyleft-1\.0\.0 \(GPL-3\.0\), nothing-2\.0\.0 \(none\)$/);
		throws(() => release.cratesOf(["warning: something"], first), /^Error: mirror_package_unread: warning: something$/);
	}) },
	{ name: "every package keeps the notice its license asks for, also of code it took from others, and one without a file gets the text of its license", run: (m) => inTemp((folder) => {
		const licenses: Record<string, string> = { "both-1": "MIT OR Apache-2.0", "mit-1": "MIT", "mit-2": "MIT", "bare-1": "Zlib OR MIT", "nobody-1": "MIT" };
		write(folder, { "both-1/LICENSE-MIT": "both: mit text", "both-1/NOTICE": "both: notice", "both-1/LICENSE-THIRD-PARTY": "both: others", "both-1/src/tables/LICENSE": "both: tables", "mit-1/LICENSE": "one text\r\nof two packages\n", "mit-1/licenses/keep.txt": "a folder",
			"mit-2/license-mit": "one text\nof two packages", "mit-2/COPYING": "second text", "mit-2/LICENSE": "second text", "mit-2/src/license.rs": "fn license() {}", "mit-2/tests/LICENSE": "of a test", "bare-1/src/COPYING": "inside",
			"bare-1/Cargo.toml": `authors = [\n    "A Person <${["a", "example.com"].join("@")}>",\n    "B Person",\n]\n`, "nobody-1/Cargo.toml": "name = 1\n" });
		const crates = Object.entries(licenses).map(([id, license]) => ({ id, license, folder: join(folder, id) }));
		const text = m.release.crateNotices(crates, new Map([["MIT", "the mit text"], ["Apache-2.0", "the apache text"]]));
		for (const wanted of ["both: notice", "both: others", "both: tables", "the apache text", "### mit-1, mit-2\n\n````text\none text\nof two packages\n````", "### mit-2\n\n````text\nsecond text\n````", "### bare-1\n\n````text\ninside\n````", "Copyright (c) A Person, B Person.",
			"Copyright (c) the authors of nobody-1."]) strictEqual(text.split(wanted).length, 2, wanted);
		strictEqual(text.split("the mit text").length, 3);
		for (const unwanted of ["both: mit text", "fn license()", "of a test", "@"]) ok(!text.includes(unwanted), unwanted);
		match(text, /^## Rust packages under Apache-2\.0\n\n- both-1: MIT OR Apache-2\.0\n\n### /);
		match(text, /\n## Other Rust packages, and code that a package took from others\n\n- mit-1: MIT\n- mit-2: MIT\n- bare-1: Zlib OR MIT\n- nobody-1: MIT\n\n### /);
		throws(() => m.release.crateNotices([], new Map([["MIT", "x"]])), /^Error: mirror_license_text_missing: Apache-2\.0$/);
		throws(() => m.release.crateNotices([{ id: "nobody-1", license: "ISC", folder: join(folder, "nobody-1") }], new Map([["Apache-2.0", "x"]])), /^Error: mirror_license_text_missing: nobody-1 \(ISC\)$/);
	}) },
	{ name: "every grammar brings the license of its pinned commit, and one without a license or with an unknown one stops the script", async run({ release }) {
		const MIT = "Permission is hereby granted, free of charge", groovy = { repo: "https://github.com/Decodetalkers/tree-sitter-groovy", rev: "a6cf8f80dd3d5246398ad4011c2e2caf995ee17f" };
		const raw = "https://raw.githubusercontent.com/", there: Record<string, string> = { [`${raw}o/a/1/LICENSE`]: `${MIT} a`, [`${raw}o/b/2/LICENSE.md`]: `${MIT} a\n`, [`${raw}o/c/3/LICENSE`]: "Apache License\n   Version 2.0", [`${raw}o/c/3/NOTICE`]: `${MIT} notice`,
			[`${raw}Decodetalkers/tree-sitter-groovy/961de185860db4e523fd47fe26d7b16d0c44f9e5/LICENSE`]: `${MIT} groovy`, [`${raw}o/gpl/5/LICENSE`]: "GNU GENERAL PUBLIC LICENSE", [`${raw}o/mixed/7/LICENSE`]: `${MIT} mixed`, [`${raw}o/mixed/7/NOTICE`]: "Parts are under the GNU GENERAL PUBLIC LICENSE" };
		const get: Mirrors.Fetch = async (url) => url.includes("/broken/") ? new Response("", { status: 500 }) : there[url] === undefined ? new Response("", { status: 404 }) : new Response(there[url]);
		const at = (name: string, rev: string) => ({ repo: `https://github.com/o/${name}`, rev });
		const text = await release.grammarNotices({ a: at("a", "1"), b: at("b", "2"), c: at("c", "3"), groovy }, get);
		for (const wanted of ["- b: https://github.com/o/b, commit 2\n", `### a, b\n\n\`\`\`\`text\n${MIT} a\n`, "### c\n\n````text\nApache License", `### c\n\n\`\`\`\`text\n${MIT} notice`, `### groovy\n\n\`\`\`\`text\n${MIT} groovy`, "\ngroovy: The pinned commit a6cf8f80 "]) strictEqual(text.split(wanted).length, 2, wanted);
		await rejects(release.grammarNotices({ none: at("none", "4") }, get), /^Error: mirror_license_text_missing: grammar none \(https:\/\/github\.com\/o\/none 4\)$/);
		await rejects(release.grammarNotices({ groovy: { ...groovy, rev: "newer" } }, get), /^Error: mirror_license_text_missing: grammar groovy /);
		await rejects(release.grammarNotices({ gpl: at("gpl", "5") }, get), /^Error: mirror_license_unknown: grammar gpl /);
		await rejects(release.grammarNotices({ mixed: at("mixed", "7") }, get), /^Error: mirror_license_unknown: grammar mixed /);
		await rejects(release.grammarNotices({ broken: at("broken", "6") }, get), /^Error: download_failed: .*: http_500$/);
	} },
	{ name: "the repository is committed only after a scan that found nothing", async run({ release }) {
		const calls: string[] = [];
		const run = (failing: string | null) => {
			calls.length = 0;
			return release.commitScanned("/made", "/root", "a message", (cmd, cwd) => {
				const call = `${cwd}: ${cmd.filter((word) => !word.startsWith("user.") && word !== "-c").join(" ")}`;
				calls.push(call);
				return call.includes(failing ?? "\0") ? { code: 1, stdout: "email a.md:1\n", stderr: "" } : { code: 0, stdout: "", stderr: "" };
			});
		};
		const all = ["/made: git add --all", "/root: /root/bin/zigmini scan --scope staged /made", "/made: git commit --quiet -m a message"];
		deepStrictEqual([await run(null), [...calls]], [null, all]);
		deepStrictEqual([await run("scan"), [...calls]], ["scan_failed: zigmini scan ended with 1; nothing is committed\nemail a.md:1", all.slice(0, 2)]);
		match(await run("commit") ?? "", /^git_failed: git -c ended with 1/);
	} },
	{ name: "the files are published after the scan, in one release under upstream's tag, and then downloaded again", run: (m) => inTemp(async (folder) => {
		const root = pinned(join(folder, "root")), made = prepared(join(folder, "made"), "desktop"), repository = join(made, "repository"), ours = m.mirrors.MIRRORS.desktop.ours;
		const calls: string[][] = [];
		const run = (answers: Readonly<Record<string, number | string>> = {}, net = internet(), name: Mirrors.MirrorName = "desktop", at = made) => {
			calls.length = 0;
			return m.release.publish(name, at, root, (cmd, cwd) => {
				calls.push([...cmd]);
				strictEqual(cwd, cmd[1] === "scan" ? root : join(at, "repository"));
				const answer = answers[cmd.slice(cmd[1] === "scan" ? 1 : 0, 3).join(" ")] ?? (cmd[1] === "rev-parse" ? "abc\n" : 0);
				return { code: typeof answer === "number" ? answer : 0, stdout: typeof answer === "string" ? answer : "", stderr: "first\nlast line\n" };
			}, net.get);
		};
		const short = () => calls.map((cmd) => cmd.slice(0, 3).join(" ").replace(root, ""));
		const before = [`/bin/zigmini scan ${repository}`, "git status --porcelain", "git rev-parse HEAD", "gh repo view"], push = `git push https://github.com/${ours}.git`;
		deepStrictEqual(await run(), []);
		deepStrictEqual(short(), [...before, push, "gh release create"]);
		const release = calls.at(-1)!;
		deepStrictEqual(release.slice(3, 9), ["v9.8.7", ...[...FILES.desktop, "sums.txt"].map((file) => join(made, "assets", file)), join(repository, "LICENSE.md"), join(repository, "THIRD-PARTY-NOTICES.md")]);
		deepStrictEqual([release[release.indexOf("--repo") + 1], release[release.indexOf("--target") + 1]], [ours, "abc"]);
		deepStrictEqual(await run({ "gh repo view": 1 }), []);
		deepStrictEqual(short().slice(4), ["gh repo create", push, "gh release create"]);
		deepStrictEqual(await run({}, internet((file, text) => file === "program-a" ? null : text)), [`mirror_file_missing: ${new URL("program-a", oursOf("desktop")).href}: http_404`]);
		deepStrictEqual(await run({}, internet(), "checker", prepared(join(folder, "checker"), "checker")), []);
		deepStrictEqual(calls.at(-1)!.slice(3, 7).map((word) => word.replace(join(folder, "checker"), "")), ["v0.1.0", "/assets/program-c.tar.gz", "/assets/checksums.txt", "/repository/LICENSE"]);

		deepStrictEqual(await run({ [`scan ${repository}`]: 1 }), ["scan_failed: zigmini scan ended with 1"]);
		deepStrictEqual(short(), before.slice(0, 1));
		for (const [command, answer] of [["git status --porcelain", " M README.md\n"], ["git status --porcelain", 1], ["git rev-parse HEAD", 128]] as const) {
			deepStrictEqual(await run({ [command]: answer }), ["repository_not_committed: run --prepare again"]);
			ok(!short().some((call) => /push|create/.test(call)));
		}
		deepStrictEqual(await run({ "gh release create": 1 }), ["gh release create: last line"]);

		writeFileSync(join(made, "assets/program-b.exe"), "virus");
		deepStrictEqual([await run(), short()], [["mirror_file_changed: program-b.exe"], []]);
		const list = join(made, "assets/sums.txt");
		writeFileSync(list, readFileSync(list, "utf8").replace(hash(content("program-b.exe")), hash("virus")));
		deepStrictEqual([await run(), short()], [["mirror_file_changed: sums.txt"], []]);
	}) },
];

const MIRRORS = "host/omo-check/source/mirrors.ts", RELEASE = "scripts/mirror-release.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export function ourAddress(", "export function sumsOf(", "export async function fetchBytes(", "export async function mirrorProblems(", "export function newAddresses(", "export async function addressProblems("].map((anchor) => ({ file: MIRRORS, anchor })),
	{ file: "host/omo-check/source/build.ts", anchor: "export async function assertDownloads(" },
	{ file: "scripts/engine-pack.ts", anchor: "export async function checkAddresses(" },
	{ file: RELEASE, anchor: "export const mayPassOn", lines: 1 },
	{ file: RELEASE, anchor: "export const underApache", lines: 1 },
	...["export function cratesOf(", "export function crateNotices(", "export async function grammarNotices(", "export async function commitScanned(", "export async function publish("].map((anchor) => ({ file: RELEASE, anchor })),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "every-for-some", pattern: /\.some\(/g, replace: () => ".every(" },
	{ name: "some-for-every", pattern: /\.every\(/g, replace: () => ".some(" },
	{ name: "mirrors-unchecked", pattern: /, \.\.\.mirrors\]/g, replace: () => "]" },
	{ name: "looks-beside-the-builder", pattern: /runtimeDir: ""/g, replace: () => 'runtimeDir: "x"' },
	{ name: "nothing-stops", pattern: /^(\t+)if \((?:closed|changed|left)\.(?:length|size) > 0\) .*$/g, replace: () => "" },
	{ name: "scope-taken-for-a-mention", pattern: /if \(text\[at - 1\] === "@"\) continue;/g, replace: () => "" },
];
