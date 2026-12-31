#!/usr/bin/env bun
// Puts the programs that our engine would download from the GitHub of OMO's author into our own repositories (bug 1002, MIRRORS in
// host/omo-check/source/mirrors.ts): a release under upstream's tag with upstream's files, byte for byte. Upstream's releases name no licenses
// of the packages inside the programs, so ours carry them. For a new release of upstream's this comes before the engine build, which stops
// while a file is missing.
//   bun scripts/mirror-release.ts <desktop|checker> --prepare <new folder>   downloads and checks the files, collects the notices, scans the
//                                                       repository below the folder and commits it only when the scan finds nothing; needs
//                                                       cargo (it compiles nothing). Nothing is uploaded
//   bun scripts/mirror-release.ts <desktop|checker> --publish <that folder>  scans again, makes the repository on GitHub when it is not there,
//                                                       pushes it, makes the release and downloads every file again; needs a gh login
// A published release is never changed: gh refuses a tag that is there. Don't open an address before its release is there: GitHub remembers
// the 404 for some minutes.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fetchSource, Steps } from "../host/omo-check/source/build.ts";
import { type Checksums, type Fetch, fetchBytes, MIRROR_NAMES, type MirrorName, mirrorProblems, MIRRORS, sumsOf } from "../host/omo-check/source/mirrors.ts";
import { sha256, type SourceRef } from "../src/engine/artifact.ts";
import { defaultExec, type Exec } from "./release-publish.ts";

const MINUTE = 60_000;
const AUTHOR = ["-c", "user.name=owen-ever", "-c", "user.email=215776236+owen-ever@users.noreply.github.com"];
const NOTICES = "THIRD-PARTY-NOTICES.md";

/** Licenses that let a program be passed on with their text and nothing more. Another one stops the script, and a person reads it. */
const FREE = new Set(["MIT", "Apache-2.0", "Apache-2.0 WITH LLVM-exception", "BSD-2-Clause", "BSD-3-Clause", "0BSD", "ISC", "Zlib", "BSL-1.0", "Unicode-3.0", "Unlicense", "CC0-1.0"]);
/** The parts of a license expression that all apply, each with the licenses it offers. */
const parts = (license: string): string[][] => license.replaceAll("/", " OR ").split(" AND ").map((part) => part.split(" OR ").map((id) => id.replace(/[()]/g, "").trim()));
export const mayPassOn = (license: string): boolean => parts(license).every((offered) => offered.some((id) => FREE.has(id)));
/** Apache-2.0 asks for its text and a package's NOTICE with a program (section 4); the other licenses ask for the copyright lines, too. So it is taken where it is offered. */
export const underApache = (license: string): boolean => parts(license).every((offered) => offered.includes("Apache-2.0"));

export interface Crate { readonly id: string; readonly license: string; readonly folder: string }

/**
 * The packages in the output of `cargo tree --prefix none -f "{p}|{l}"` for each platform, with their folder in the first of `sources` that
 * has them. The program's own packages have a path there and are left out.
 */
export function cratesOf(trees: readonly string[], ...sources: readonly string[]): Crate[] {
	const crates = new Map<string, string>();
	for (const line of trees.flatMap((tree) => tree.trim().split("\n"))) {
		const found = /^(\S+) v(\S+)(?: \(proc-macro\))?( \(\/.*\))?\|(.*?)(?: \(\*\))?$/.exec(line);
		if (found === null) throw new Error(`mirror_package_unread: ${line}`);
		if (found[3] === undefined) crates.set(`${found[1]}-${found[2]}`, found[4]!);
	}
	const closed = [...crates].filter(([, license]) => !mayPassOn(license));
	if (closed.length > 0) throw new Error(`mirror_license_unknown: ${closed.map(([id, license]) => `${id} (${license || "none"})`).join(", ")}`);
	const folderOf = (id: string) => {
		const folder = sources.map((source) => join(source, id)).find((path) => existsSync(path));
		if (folder === undefined) throw new Error(`mirror_package_missing: ${id}`);
		return folder;
	};
	return [...crates].map(([id, license]) => ({ id, license, folder: folderOf(id) })).sort((a, b) => a.id < b.id ? -1 : 1);
}

const plain = (text: string) => text.replaceAll("\r", "").trim();
const block = (title: string, text: string) => `\n### ${title}\n\n\`\`\`\`text\n${plain(text)}\n\`\`\`\`\n`;
/** One block for each text, with the names of all that have it. */
const blocks = (texts: ReadonlyMap<string, readonly string[]>) => [...texts].map(([text, names]) => block(names.join(", "), text)).join("");
const addTo = (texts: Map<string, string[]>, text: string, name: string) => { texts.set(text, [...new Set([...texts.get(text) ?? [], name])]); };

const LICENSE_FILE = /(?:^|\/)(?:(?:un)?licen[sc]e|copying|copyright|notice)[^/]*$/i;
/** Folders of a package whose files are not in a program. */
const BESIDE = /^(?:assets|benches|docs|examples|tests)\//;

/**
 * The notices the packages need, each text once with the packages that have it. A license file in a folder below the package is that of code
 * the package took from others. `standard` has the text of a license for a package without a file.
 */
export function crateNotices(crates: readonly Crate[], standard: ReadonlyMap<string, string>): string {
	const texts = new Map<string, string[]>();
	for (const { id, license, folder } of crates) {
		const files = (readdirSync(folder, { recursive: true }) as string[]).filter((path) => LICENSE_FILE.test(path) && !path.endsWith(".rs") && !BESIDE.test(path) && statSync(join(folder, path)).isFile()).sort();
		const own = files.filter((path) => path.includes("/") || !underApache(license) || /notice|third/i.test(path)).map((path) => plain(readFileSync(join(folder, path), "utf8")));
		if (!files.some((path) => !path.includes("/")) && !underApache(license)) {
			const text = [...standard].find(([name]) => parts(license).flat().includes(name))?.[1];
			if (text === undefined) throw new Error(`mirror_license_text_missing: ${id} (${license})`);
			const listed = /^authors\s*=\s*\[([^\]]*)\]/m.exec(readFileSync(join(folder, "Cargo.toml"), "utf8"))?.[1] ?? "";
			const authors = [...listed.matchAll(/"([^"<]+)[^"]*"/g)].map((name) => name[1]!.trim());
			own.push(`Copyright (c) ${authors.join(", ") || `the authors of ${id}`}. The package has no license file and names the license ${license}.\n\n${plain(text)}`);
		}
		for (const text of own) addTo(texts, text, id);
	}
	const apache = standard.get("Apache-2.0");
	if (apache === undefined) throw new Error("mirror_license_text_missing: Apache-2.0");
	const list = (taken: boolean) => crates.filter(({ license }) => underApache(license) === taken).map(({ id, license }) => `- ${id}: ${license}\n`).join("");
	return `## Rust packages under Apache-2.0\n\n${list(true)}${block("Apache License 2.0", apache)}\n## Other Rust packages, and code that a package took from others\n\n${list(false)}${blocks(texts)}`;
}

/** The bytes at `url`; a failed download ends the script. */
async function need(url: string, get: Fetch = fetch): Promise<Uint8Array> {
	const bytes = await fetchBytes(url, get);
	if (typeof bytes === "string") throw new Error(`download_failed: ${url}: ${bytes}`);
	return bytes;
}
const textAt = async (url: string) => new TextDecoder().decode(await need(url));

/** A grammar without a license file at its pinned commit: the commit of the same repository that has it, and why that license holds. Another pin stops the script. */
const LICENSE_ELSEWHERE: Readonly<Record<string, { readonly rev: string; readonly at: string; readonly why: string }>> = {
	groovy: { rev: "a6cf8f80dd3d5246398ad4011c2e2caf995ee17f", at: "961de185860db4e523fd47fe26d7b16d0c44f9e5", why: `The pinned commit a6cf8f80 holds only the files generated from the grammar and has no license file. Its message says that it was
deployed from commit 961de185 of the same repository. Both commits are by the same author, Decodetalkers, and of the same minute
(2024-05-16 04:02 UTC). Commit 961de185 has the license below, and its package.json names the license MIT and the author Decodetalkers.` },
};
interface Grammar { readonly repo: string; readonly rev: string }

/** The licenses of the tree-sitter grammars that are compiled into the comment checker, from the commits that its language pack pins. */
export async function grammarNotices(grammars: Readonly<Record<string, Grammar>>, get: Fetch = fetch): Promise<string> {
	const texts = new Map<string, string[]>(), list: string[] = [], reasons: string[] = [];
	for (const [name, { repo, rev }] of Object.entries(grammars)) {
		const filesAt = async (commit: string): Promise<string[]> => {
			const found: string[] = [];
			for (const file of ["LICENSE", "LICENSE.md", "NOTICE"]) {
				const url = `${repo.replace("https://github.com/", "https://raw.githubusercontent.com/")}/${commit}/${file}`, bytes = await fetchBytes(url, get);
				if (typeof bytes !== "string") found.push(plain(new TextDecoder().decode(bytes)));
				else if (bytes !== "http_404") throw new Error(`download_failed: ${url}: ${bytes}`);
			}
			return found;
		};
		const own = await filesAt(rev), elsewhere = LICENSE_ELSEWHERE[name];
		if (own.length === 0 && elsewhere?.rev === rev) {
			own.push(...await filesAt(elsewhere.at));
			reasons.push(`\n${name}: ${elsewhere.why}\n`);
		}
		if (own.length === 0) throw new Error(`mirror_license_text_missing: grammar ${name} (${repo} ${rev})`);
		if (!own.every((text) => /Permission is hereby granted, free of charge|Apache License\s+Version 2\.0/.test(text))) throw new Error(`mirror_license_unknown: grammar ${name} (${repo} ${rev})`);
		list.push(`- ${name}: ${repo}, commit ${rev}\n`);
		for (const text of own) addTo(texts, text, name);
	}
	return `## Grammars\n\n${list.join("")}${reasons.join("")}${blocks(texts)}`;
}

interface Program {
	readonly name: string;
	/** The commit upstream built the release from. Its tag has to be that of the release. */
	readonly source: (root: string) => SourceRef;
	readonly license: string;
	readonly targets: readonly string[];
	/** The version of the Rust compiler upstream built with. The program names the compiler's commit, so another version stops the script. */
	readonly rust: (tree: string) => string | undefined;
	/** The file of the release that is looked into for that commit, and the program in it when it is an archive. */
	readonly sample: readonly [file: string, inside?: string];
	/** What is in the program besides OMO's code and Rust packages. */
	readonly parts: (tree: string, registry: string) => Promise<string>;
	readonly about: { readonly what: string; readonly when: string; readonly terms: string; readonly holds: string; readonly ko: string; readonly termsKo: string };
}

export const PROGRAMS: Readonly<Record<MirrorName, Program>> = {
	desktop: {
		name: "senpi-desktop-engine",
		source: (root) => (JSON.parse(readFileSync(join(root, "host/omo-check/source/series.json"), "utf8")) as { sources: { omo: SourceRef } }).sources.omo,
		license: "LICENSE.md",
		targets: ["aarch64-apple-darwin", "x86_64-apple-darwin", "aarch64-unknown-linux-gnu", "x86_64-unknown-linux-gnu", "aarch64-pc-windows-msvc", "x86_64-pc-windows-msvc"],
		rust: (tree) => /^channel = "(\d+\.\d+\.\d+)"$/m.exec(readFileSync(join(tree, "rust-toolchain.toml"), "utf8"))?.[1],
		sample: ["senpi-desktop-engine-linux-x64"],
		parts: async () => `## oh-my-pi\n\nParts of the program are ported from https://github.com/can1357/oh-my-pi.\n${block("oh-my-pi", await textAt("https://raw.githubusercontent.com/can1357/oh-my-pi/main/LICENSE"))}`,
		about: {
			what: "the small program that looks at the screen and moves the mouse and the keyboard for the computer use of\n[OMO (oh-my-openagent)](https://github.com/code-yeongyu/oh-my-openagent)",
			when: "the first time someone uses computer use",
			terms: "OMO is under the Sustainable Use License 1.0: [`LICENSE.md`](LICENSE.md). These files are passed on free of charge and for non-commercial purposes only, and that license asks the same of you.\n  The source of this program names the MIT License in its `Cargo.toml`.",
			holds: "oh-my-pi, the Rust standard library and Rust packages of other authors",
			ko: "은 OMO의 컴퓨터 유즈가 화면을 보고 마우스와 키보드를 다룰 때 쓰는 작은 프로그램입니다. zigmini의 엔진은 컴퓨터 유즈를 처음 쓸 때",
			termsKo: "무료이고 비상업인 목적으로만 나눕니다.",
		},
	},
	checker: {
		name: "comment-checker",
		source: () => ({ url: `https://github.com/${MIRRORS.checker.upstream}`, tag: "v0.8.0", commit: "ec3c30c1f4c51a245ab82ffca74241868f902f3f" }),
		license: "LICENSE",
		targets: ["aarch64-apple-darwin", "x86_64-apple-darwin", "aarch64-unknown-linux-gnu", "x86_64-unknown-linux-gnu", "x86_64-pc-windows-msvc"],
		// Upstream built with "stable", which was this version on the day of the release.
		rust: () => "1.95.0",
		sample: ["comment-checker_v0.8.0_linux_amd64.tar.gz", "comment-checker"],
		parts: async (tree, registry) => {
			const names = /^TSLP_LANGUAGES = "([\w,]+)"$/m.exec(readFileSync(join(tree, ".cargo/config.toml"), "utf8"))?.[1]!.split(",");
			const pack = readdirSync(registry).find((name) => name.startsWith("tree-sitter-language-pack-"));
			if (names === undefined || pack === undefined) throw new Error("mirror_grammars_unread");
			const all = JSON.parse(readFileSync(join(registry, pack, "language_definitions.json"), "utf8")) as Record<string, Grammar>;
			return await grammarNotices(Object.fromEntries(names.map((name) => [name, all[name]!])));
		},
		about: {
			what: "the small program that finds comments in code for\n[OMO (oh-my-openagent)](https://github.com/code-yeongyu/oh-my-openagent), which asks an agent to look at the comments it wrote again",
			when: "the first time an agent changes a file",
			terms: "The program is under the MIT License: [`LICENSE`](LICENSE).",
			holds: "31 tree-sitter grammars, the Rust standard library and Rust packages of other authors",
			ko: "는 OMO가 에이전트에게 새로 쓴 주석을 다시 보게 할 때, 코드에서 주석을 찾는 작은 프로그램입니다. zigmini의 엔진은 에이전트가 파일을 처음 고칠 때",
			termsKo: "프로그램의 라이선스는 MIT입니다.",
		},
	},
};

const readme = (name: MirrorName, { url, tag, commit }: SourceRef, rows: readonly string[]) => {
	const { name: program, license, about } = PROGRAMS[name];
	return `# ${MIRRORS[name].ours.split("/")[1]}

\`${program}\` is ${about.what}. The engine of [zigmini](https://github.com/owen-ever/zigmini) is built from OMO with changes. It
downloads this program from the releases here ${about.when}, and checks its SHA-256.

- **Nothing here is changed.** Every file of the program and the checksum file are the files of upstream's own release, byte for byte.
- **The tag is that of upstream's release** the files come from. zigmini didn't write this program, so don't report problems of a copy from here to its authors.
- There's nothing to install by hand.

## ${tag}

From <${url}/releases/tag/${tag}>, built from commit \`${commit}\`.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
${rows.join("\n")}

## Licenses

- ${about.terms}
- The program contains code of ${about.holds}: [\`${NOTICES}\`](${NOTICES}).

## 한국어

\`${program}\`${about.ko} 이 프로그램을 여기의 릴리스에서 받고 SHA-256을 확인합니다.

- **바꾼 것이 없습니다.** 프로그램과 체크섬 파일은 공식 릴리스의 파일 그대로입니다. 태그도 공식 릴리스와 같습니다.
- 직접 설치할 것은 없습니다.
- ${about.termsKo} 라이선스와 고지는 \`${license}\`와 \`${NOTICES}\`에 있습니다.
`;
};

const pinned = (name: MirrorName, root: string): Checksums =>
	(JSON.parse(readFileSync(join(root, "host/omo-check/source/inputs.json"), "utf8")) as { downloads: Record<MirrorName, Checksums> }).downloads[name];
const tagOf = ({ url }: Checksums) => url.split("/").at(-2)!;

export async function prepare(name: MirrorName, folder: string, root: string): Promise<void> {
	const program = PROGRAMS[name], pin = pinned(name, root), source = program.source(root);
	const assets = join(folder, "assets"), repository = join(folder, "repository"), work = join(folder, "work"), tree = join(work, "source");
	if (existsSync(folder)) throw new Error("folder_exists: give a folder that is not there yet");
	if (source.tag !== tagOf(pin)) throw new Error(`mirror_source_of_another_release: ${source.tag} and ${tagOf(pin)}`);
	for (const path of [assets, join(work, "logs"), join(work, "rust"), join(work, "sample")]) mkdirSync(path, { recursive: true });
	const list = await need(pin.url);
	if (sha256(list) !== pin.sha256) throw new Error(`mirror_file_changed: ${pin.url} is not the one of inputs.json`);
	writeFileSync(join(assets, basename(pin.url)), list);
	const rows: string[] = [];
	for (const [file, sum] of sumsOf(new TextDecoder().decode(list))) {
		const bytes = await need(new URL(file, pin.url).href);
		if (sha256(bytes) !== sum) throw new Error(`mirror_file_changed: ${file}`);
		writeFileSync(join(assets, file), bytes);
		rows.push(`| \`${file}\` | ${bytes.length} | \`${sum}\` |`);
	}

	// RUSTUP_TOOLCHAIN: cargo only lists the packages here, and upstream's rust-toolchain.toml would install another compiler for that.
	const cargoHome = join(work, "cargo"), env = { PATH: process.env.PATH ?? "", HOME: homedir(), CARGO_HOME: cargoHome, RUSTUP_TOOLCHAIN: "stable", GIT_TERMINAL_PROMPT: "0" };
	const steps = new Steps(env, join(work, "logs"), new AbortController().signal);
	await fetchSource(steps, name, source, tree);
	const [sample, inside] = program.sample, rust = program.rust(tree);
	if (rust === undefined) throw new Error("mirror_rust_version_unread");
	if (inside !== undefined) await steps.run("sample", ["/usr/bin/tar", "-xzf", join(assets, sample), "-C", join(work, "sample")], work, MINUTE);
	const compiler = /rustc\/([0-9a-f]{40})/.exec(readFileSync(inside === undefined ? join(assets, sample) : join(work, "sample", inside), "latin1"))?.[1];
	if (compiler === undefined || !(await textAt(`https://static.rust-lang.org/dist/channel-rust-${rust}.toml`)).includes(`git_commit_hash = "${compiler}"`)) throw new Error(`mirror_rust_version_differs: ${rust} is not of commit ${compiler}`);

	const packagesOf = async (label: string, cwd: string, ...from: string[]): Promise<string[]> => {
		const trees: string[] = [];
		for (const target of program.targets) trees.push(await steps.run(`${label}-${target}`, ["env", "RUSTC_BOOTSTRAP=1", "cargo", "tree", "--locked", ...from, "--target", target, "-e", "normal", "--prefix", "none", "-f", "{p}|{l}"], cwd, 10 * MINUTE));
		return trees;
	};
	const trees = await packagesOf("packages", tree, "-p", program.name), registries = join(cargoHome, "registry/src"), registry = join(registries, readdirSync(registries)[0]!);
	// The program holds the standard library of its compiler. RUSTC_BOOTSTRAP: only then a released cargo reads the library's manifest.
	const archive = `https://static.rust-lang.org/dist/rust-src-${rust}.tar.xz`, library = join(work, "rust/rust-src/lib/rustlib/src/rust/library"), bytes = await need(archive);
	if (sha256(bytes) !== (await textAt(`${archive}.sha256`)).split(" ")[0]) throw new Error("download_failed: the Rust source is not the one of its checksum");
	writeFileSync(join(work, "rust-src.tar.xz"), bytes);
	await steps.run("rust-source", ["/usr/bin/tar", "-xJf", join(work, "rust-src.tar.xz"), "-C", join(work, "rust"), "--strip-components", "1"], work, 5 * MINUTE);
	const packages = [...cratesOf(trees, registry), ...cratesOf(await packagesOf("library", library, "-p", "sysroot", "--features", "backtrace"), join(library, "vendor"), registry)];
	const crates = [...new Map(packages.map((crate) => [crate.id, crate])).values()].sort((a, b) => a.id < b.id ? -1 : 1);
	const standard = new Map<string, string>();
	for (const id of ["MIT", "Apache-2.0", "BSL-1.0", "Unicode-3.0"]) standard.set(id, await textAt(`https://raw.githubusercontent.com/spdx/license-list-data/main/text/${id}.txt`));

	const ours = MIRRORS[name].ours, known = await fetchBytes(`https://api.github.com/repos/${ours}`);
	if (typeof known === "string" && known !== "http_404") throw new Error(`download_failed: ${ours}: ${known}`);
	const git = (step: string, cwd: string, ...args: string[]) => steps.run(`repository-${step}`, ["git", ...args], cwd, 5 * MINUTE);
	if (typeof known === "string") await git("new", folder, "init", "--quiet", "--initial-branch=main", repository);
	else await git("clone", folder, "clone", "--quiet", `https://github.com/${ours}.git`, repository);
	const about = `Rust ${rust}, ${crates.length} packages`, own = (path: string) => readFileSync(join(library, "compiler-builtins", path), "utf8");
	writeFileSync(join(repository, "README.md"), readme(name, source, rows));
	writeFileSync(join(repository, program.license), readFileSync(join(tree, program.license)));
	writeFileSync(join(repository, NOTICES), `# Notices of ${program.name} ${source.tag}

What the programs of this release contain besides the code of their authors (${about}). The list is that of all platforms together, so one program
can have less than the list. Where a package offers Apache-2.0 beside other licenses, it is passed on here under Apache-2.0.

${await program.parts(tree, registry)}
## Rust standard library

Copyright The Rust Project Developers (see https://thanks.rust-lang.org). Passed on under Apache-2.0, which stands below. These parts have terms of their own:
${block("compiler-builtins", own("LICENSE.txt"))}${block("libm", own("libm/LICENSE.txt"))}${block("Unicode tables", standard.get("Unicode-3.0")!)}
${crateNotices(crates, standard)}`);
	rmSync(work, { recursive: true });
	const committed = await commitScanned(repository, root, `${program.name} ${source.tag}: where the files come from, their SHA-256 and the notices`);
	if (committed !== null) throw new Error(committed);
	console.log(`mirror-release: ${rows.length} files and the notices (${about}) are in ${assets} and ${repository}. Nothing is uploaded.`);
}

/** Commits the repository when the scan finds nothing; else the reason why it is only staged. */
export async function commitScanned(repository: string, root: string, message: string, exec: Exec = defaultExec): Promise<string | null> {
	for (const [cmd, cwd, problem] of [
		[["git", "add", "--all"], repository, "git_failed"],
		[[join(root, "bin/zigmini"), "scan", "--scope", "staged", repository], root, "scan_failed"],
		[["git", ...AUTHOR, "commit", "--quiet", "-m", message], repository, "git_failed"],
	] as const) {
		const { code, stdout, stderr } = await exec(cmd, cwd);
		if (code !== 0) return `${problem}: ${cmd.slice(0, 2).map((word) => basename(word)).join(" ")} ended with ${code}; nothing is committed\n${stdout}${stderr}`.trim();
	}
	return null;
}

/** Why the release is not there for every platform; none means every file was downloaded again and is upstream's. */
export async function publish(name: MirrorName, folder: string, root: string, exec: Exec = defaultExec, get: Fetch = fetch): Promise<string[]> {
	const pin = pinned(name, root), tag = tagOf(pin), program = PROGRAMS[name], ours = MIRRORS[name].ours;
	const assets = join(folder, "assets"), repository = join(folder, "repository"), list = readFileSync(join(assets, basename(pin.url)));
	if (sha256(list) !== pin.sha256) return [`mirror_file_changed: ${basename(pin.url)}`];
	const sums = [...sumsOf(list.toString())], changed = sums.filter(([file, sum]) => sha256(readFileSync(join(assets, file))) !== sum);
	if (changed.length > 0) return changed.map(([file]) => `mirror_file_changed: ${file}`);
	const scan = await exec([join(root, "bin/zigmini"), "scan", repository], root);
	if (scan.code !== 0) return [`scan_failed: zigmini scan ended with ${scan.code}`];
	const state = await exec(["git", "status", "--porcelain"], repository), head = await exec(["git", "rev-parse", "HEAD"], repository);
	if (state.code !== 0 || state.stdout !== "" || head.code !== 0) return ["repository_not_committed: run --prepare again"];
	const there = await exec(["gh", "repo", "view", ours, "--json", "name"], repository);
	const files = [...sums.map(([file]) => join(assets, file)), join(assets, basename(pin.url)), ...[program.license, NOTICES].map((file) => join(repository, file))];
	for (const command of [
		...there.code === 0 ? [] : [["gh", "repo", "create", ours, "--public", "--description", `Unchanged ${program.name} releases of upstream's, for the engine of zigmini`]],
		["git", "push", `https://github.com/${ours}.git`, "HEAD:refs/heads/main"],
		["gh", "release", "create", tag, ...files, "--repo", ours, "--target", head.stdout.trim(), "--title", `${program.name} ${tag}`, "--notes-file", join(repository, "README.md")],
	]) {
		const { code, stderr } = await exec(command, repository);
		if (code !== 0) return [`${command.slice(0, 3).join(" ")}: ${stderr.trim().split("\n").at(-1) ?? ""}`];
	}
	return await mirrorProblems(name, pin, get);
}

if (import.meta.main) {
	const root = join(import.meta.dir, ".."), [given, action, folder, ...rest] = process.argv.slice(2), name = MIRROR_NAMES.find((one) => one === given);
	if (name === undefined || !["--prepare", "--publish"].includes(action ?? "") || folder === undefined || rest.length > 0) {
		console.error(`usage: bun scripts/mirror-release.ts <${MIRROR_NAMES.join("|")}> --prepare <new folder> | --publish <that folder>`);
		process.exit(2);
	}
	if (action === "--prepare") await prepare(name, resolve(folder), root);
	else {
		const problems = await publish(name, resolve(folder), root);
		for (const problem of problems) console.error(`mirror-release: ${problem}`);
		if (problems.length > 0) process.exit(1);
		console.log(`mirror-release: every file of ${MIRRORS[name].ours} ${tagOf(pinned(name, root))} is there and is upstream's`);
	}
}
