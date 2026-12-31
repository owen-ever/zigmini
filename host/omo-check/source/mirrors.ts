/**
 * What an engine downloads from the GitHub of OMO's author while it runs. Ours gets those files from repositories of our own (operator
 * decision, 2027-01-01, bug 1002), which hold upstream's files unchanged under upstream's tag. The OMO patches `desktop-engine-source` and
 * `comment-checker-source` change the addresses, scripts/mirror-release.ts uploads the files, and `downloads` of inputs.json pins upstream's
 * checksum file of each. The engine build and scripts/engine-pack.ts stop while a file is missing or a new address of that kind appears.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type PackFiles, readPack, sha256 } from "../../../src/engine/artifact.ts";

export const MIRRORS = {
	desktop: { upstream: "code-yeongyu/oh-my-openagent", ours: "owen-ever/zigmini-desktop-engine" },
	checker: { upstream: "code-yeongyu/go-claude-code-comment-checker", ours: "owen-ever/zigmini-comment-checker" },
} as const;
export type MirrorName = keyof typeof MIRRORS;
export const MIRROR_NAMES = Object.keys(MIRRORS) as MirrorName[];

/** Upstream's checksum file of a release, as inputs.json pins it. The other files of the release stand beside it. */
export interface Checksums { readonly url: string; readonly sha256: string }
export type Fetch = (url: string, init?: { readonly signal?: AbortSignal }) => Promise<Response>;
const LIMIT_MS = 5 * 60_000;

/** The address in our repository of a file in a release of upstream's. */
export function ourAddress(name: MirrorName, url: string): string {
	const { upstream, ours } = MIRRORS[name];
	if (!url.startsWith(`https://github.com/${upstream}/releases/download/`)) throw new Error(`mirror_address_unknown:${url}`);
	return url.replace(upstream, ours);
}

/** The sha256 of every file that a checksum file names. */
export function sumsOf(text: string): Map<string, string> {
	const lines = text.trimEnd().split("\n").map((line) => /^([0-9a-f]{64}) {2}(?:\.\/)?([\w.-]+)$/.exec(line));
	if (lines.includes(null)) throw new Error("mirror_checksums_invalid");
	return new Map(lines.map((line) => [line![2]!, line![1]!]));
}

/** The bytes at `url`, or why there are none. */
export async function fetchBytes(url: string, get: Fetch = fetch): Promise<Uint8Array | string> {
	try {
		const response = await get(url, { signal: AbortSignal.timeout(LIMIT_MS) });
		return response.ok ? new Uint8Array(await response.arrayBuffer()) : `http_${response.status}`;
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	}
}

/** Why a user could not get a file from our release: each one is downloaded and compared with upstream's checksum file. */
export async function mirrorProblems(name: MirrorName, list: Checksums, get: Fetch = fetch): Promise<string[]> {
	const at = ourAddress(name, list.url), text = await fetchBytes(at, get);
	if (typeof text === "string") return [`mirror_file_missing: ${at}: ${text}`];
	if (sha256(text) !== list.sha256) return [`mirror_file_changed: ${at} is not upstream's`];
	const problems: string[] = [];
	for (const [file, sum] of sumsOf(new TextDecoder().decode(text))) {
		const url = new URL(file, at).href, bytes = await fetchBytes(url, get);
		if (typeof bytes === "string") problems.push(`mirror_file_missing: ${url}: ${bytes}`);
		else if (sha256(bytes) !== sum) problems.push(`mirror_file_changed: ${url} is not upstream's`);
	}
	return problems;
}

/**
 * Every mention of OMO's author on GitHub that was read and is no download, as it stands in the engine. A new OMO release may bring another
 * one: then a person reads the code around it, and either makes a mirror for it or adds it here.
 */
const READ: ReadonlySet<string> = new Set([
	// Names in texts, comments and patterns.
	"code-yeongyu", "code-yeongyu/ast-grep-skill", "code-yeongyu/bubbletea-wm", "code-yeongyu/oh-my-openagent", "code-yeongyu/senpi",
	// Links for a person to read, and the package information of bundled libraries.
	"https://github.com/code-yeongyu/ast-grep-skill", "https://github.com/code-yeongyu/bubbletea-wm", "https://github.com/code-yeongyu/oh-my-openagent",
	"https://github.com/code-yeongyu/oh-my-openagent/blob/dev/docs/legal/privacy-policy.md", "https://github.com/code-yeongyu/omowright",
	"https://github.com/code-yeongyu/omowright/issues", "https://github.com/code-yeongyu/senpi/blob", "https://github.com/code-yeongyu/senpi/releases/latest",
	"git+https://github.com/code-yeongyu/oh-my-openagent.git", "git+https://github.com/code-yeongyu/omowright.git",
	// The README.md of the bundled ast-grep skill: related tools, thanks, and how a person installs the skill in another program. The skill
	// itself does not send an agent there.
	"https://github.com/code-yeongyu/web-fetch", "https://github.com/code-yeongyu/web-search", "https://github.com/code-yeongyu/pi-extensions",
	"https://github.com/code-yeongyu/oh-my-opencode",
	// Written into a config file for the editor of a person. The engine doesn't load it.
	"https://raw.githubusercontent.com/code-yeongyu/oh-my-openagent/dev/assets/omo.schema.json",
	// Asked for a version number, and only by an engine that is one standalone program (senpi version-check.ts); ours never is.
	"https://api.github.com/repos/code-yeongyu/senpi/releases/latest",
]);
/** Files that neither run nor tell an agent what to do. */
const UNREAD = /(?:^|\/)(?:docs|examples)\/|(?:^|\/)(?:CHANGELOG|LICENSE|NOTICE|[\w-]*NOTICES|ZIGMINI-MODIFIED)(?:\.md)?$|^(?:README\.md|package\.json)$|\.(?:node|wasm|map|png|d\.ts)$/;
const AUTHOR = "code-yeongyu";

/** The mentions in the files of one pack that nobody has read yet, each with a file that has it. The npm scope of the same name is left out. */
export function newAddresses(files: PackFiles): Map<string, string> {
	const found = new Map<string, string>(), decoder = new TextDecoder("latin1");
	for (const [path, bytes] of files) {
		if (UNREAD.test(path)) continue;
		const text = decoder.decode(bytes);
		for (let at = text.indexOf(AUTHOR); at >= 0; at = text.indexOf(AUTHOR, at + AUTHOR.length)) {
			if (text[at - 1] === "@") continue;
			const before = /[\w.:/+@-]*$/.exec(text.slice(Math.max(0, at - 80), at))![0], after = /^[\w./${}-]*/.exec(text.slice(at, at + 160))![0];
			const mention = `${before}${after}`.replace(/[./]+$/, "");
			if (!READ.has(mention) && !found.has(mention)) found.set(mention, path);
		}
	}
	return found;
}

/** newAddresses of every pack in the folder of an unpacked engine. */
export async function addressProblems(artifact: string): Promise<string[]> {
	const problems: string[] = [];
	for (const pack of readdirSync(join(artifact, "packs")).sort()) {
		for (const [mention, path] of newAddresses(await readPack(readFileSync(join(artifact, "packs", pack))))) problems.push(`engine_new_upstream_address: ${mention} in ${path} of ${pack}`);
	}
	return problems;
}
