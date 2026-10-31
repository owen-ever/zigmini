import { spawnSync } from "node:child_process";

/** Package shape rules for the public `zigmini` npm package (plan npm-distribution, Todo 4). Nothing here publishes. */

export const MAX_PACKED_BYTES = 60 * 1024 * 1024;
export const REQUIRED_FILES: readonly string[] = [
	"bin/zigmini", "src/main.ts", "src/cli/main.ts", "web/index.html", "host/omo-bridge/bridge.ts", "LICENSE.md", "THIRD_PARTY_NOTICES.md",
	"docs/manual.md", "docs/manual.ko.md",
	"assets/agent/gateway-rules.md", "assets/agent/gateway-request-rules.md",
	"src/security/repo-scan.ts",
];
/** The user manual that GET /api/manual serves: the only files shipped from docs/. */
export const SHIPPED_DOCS: readonly string[] = ["docs/manual.md", "docs/manual.ko.md"];
export const FORBIDDEN_PREFIXES: readonly string[] = ["android/", ".omo/", "test/", "docs/", ".github/", ".githooks/"];
export const FORBIDDEN_BASENAMES: readonly string[] = [
	"Dockerfile", "compose.yaml", ".dockerignore",
	// Operator notes and per-install files: release history, agent rules, the patch-notes list and the installed rules.md.
	"CHANGELOG.md", "AGENTS.md", "CLAUDE.md", "patch-notes-next.md", "rules.md", "private-strings", "security-baseline.json",
];
/** Internal operator files under shipped folders. */
export const FORBIDDEN_PATHS: readonly string[] = ["host/omo-check/patches/README.md"];
export const FORBIDDEN_PATH_PREFIXES: readonly string[] = ["host/launchd/"];
export const FORBIDDEN_SCRIPTS: readonly string[] = ["preinstall", "install", "postinstall", "prepare", "prepublish", "prepublishOnly"];

export interface PackInfo {
	readonly files: readonly string[];
	/** Compressed tarball size in bytes. */
	readonly size: number;
}

/** Reads the output of `npm pack --dry-run --json`. */
export function parsePack(json: string): PackInfo {
	const parsed: unknown = JSON.parse(json);
	const entry = Array.isArray(parsed) ? (parsed[0] as { files?: { path: string }[]; size?: number } | undefined) : undefined;
	if (!entry || !Array.isArray(entry.files) || typeof entry.size !== "number") throw new Error("pack_output_unrecognized");
	return { files: entry.files.map((file) => file.path), size: entry.size };
}

export function packDryRun(cwd: string): PackInfo {
	const run = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
	if (run.status !== 0) throw new Error(`npm_pack_failed: ${run.stderr.split("\n")[0]}`);
	return parsePack(run.stdout);
}

function forbidden(path: string): boolean {
	if (SHIPPED_DOCS.includes(path)) return false;
	if ([...FORBIDDEN_PREFIXES, ...FORBIDDEN_PATH_PREFIXES].some((prefix) => path.startsWith(prefix)) || FORBIDDEN_PATHS.includes(path)) return true;
	if (path.split("/").includes("secrets")) return true;
	if (path.endsWith(".sqlite") || /\.test\.[cm]?[jt]sx?$/.test(path)) return true;
	const base = path.slice(path.lastIndexOf("/") + 1);
	return FORBIDDEN_BASENAMES.includes(base);
}

/** Problems in the packed file list; an empty array means the shape is right. */
export function findPackViolations(info: PackInfo): string[] {
	const problems: string[] = [];
	for (const required of REQUIRED_FILES) if (!info.files.includes(required)) problems.push(`missing: ${required}`);
	for (const path of info.files) if (forbidden(path)) problems.push(`forbidden: ${path}`);
	if (info.size > MAX_PACKED_BYTES) problems.push(`too_large: ${info.size} > ${MAX_PACKED_BYTES}`);
	return problems;
}

/** Problems in package.json fields that decide installability. */
export function findManifestViolations(pkg: Record<string, unknown>): string[] {
	const problems: string[] = [];
	if (pkg.name !== "zigmini") problems.push("name must be zigmini");
	if (pkg.private === true) problems.push("private must not be true");
	const bin = pkg.bin as Record<string, string> | undefined;
	if (bin?.zigmini !== "bin/zigmini") problems.push("bin.zigmini must be bin/zigmini");
	if (pkg.license !== "SEE LICENSE IN LICENSE.md") problems.push("license must point to LICENSE.md");
	if (JSON.stringify(pkg.os) !== '["darwin"]') problems.push("os must be [darwin]");
	if (JSON.stringify(pkg.cpu) !== '["arm64"]') problems.push("cpu must be [arm64]");
	if ((pkg.engines as Record<string, string> | undefined)?.bun !== ">=1.4.0") problems.push("engines.bun must be >=1.4.0");
	if (!Array.isArray(pkg.files) || pkg.files.length === 0) problems.push("files allow list is required");
	const scripts = (pkg.scripts ?? {}) as Record<string, string>;
	for (const name of FORBIDDEN_SCRIPTS) if (name in scripts) problems.push(`install-time script not allowed: ${name}`);
	return problems;
}
