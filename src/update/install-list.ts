import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Text } from "../server-text.ts";

/**
 * The install list of Bun's global folder (package.json and bun.lock next to node_modules/zigmini). A rollback with
 * `bun add -g <prev.tgz>` after a registry install left bun.lock with two zigmini dependency lines (Bun 1.4.2); a later
 * `bun add -g zigmini@<that same target>` then exits 0 but keeps the old version. Installing the installed version again
 * from the same registry rewrites both files to one line. The update helper checks the list before it installs and after
 * a rollback, and `zigmini doctor --fix` runs the same repair.
 */

export interface InstallList {
	readonly spec: string;
	/** `"zigmini": "<spec>"` lines of bun.lock, counted in the raw text: a JSON reader keeps only the last duplicate key. */
	readonly lockLines: number;
	/** What bun.lock resolves zigmini to (the part after `zigmini@`), or null when bun.lock has no zigmini package. */
	readonly resolved: string | null;
	readonly installed: string | null;
}

export type ListState =
	| { readonly state: "clean" }
	/** Installed from a file, for example a development build: there is no registry version to install again. */
	| { readonly state: "file" }
	| { readonly state: "tangled"; readonly problem: "duplicate" | "file_resolution" | "version_mismatch" };

export interface RepairDeps {
	readonly bunPath: string;
	readonly bunInstall: string;
	readonly registry: string | null;
	readonly run: (args: readonly string[], cwd: string, env: Readonly<Record<string, string>>) => Promise<{ readonly code: number; readonly stdout: string; readonly stderr: string }>;
}

export interface Repair {
	readonly command: string;
	readonly code: number;
	readonly after: InstallList | null;
	readonly fixed: boolean;
	readonly detail: string;
}

export const PROBLEM_TEXT: Readonly<Record<"duplicate" | "file_resolution" | "version_mismatch", Text>> = {
	duplicate: { en: "bun.lock lists zigmini {lines} times", ko: "bun.lock에 zigmini가 {lines}번 있습니다" },
	file_resolution: { en: "bun.lock resolves zigmini to a file, not to the registry version {spec}", ko: "bun.lock이 zigmini를 레지스트리의 {spec} 버전이 아니라 파일로 해석합니다" },
	version_mismatch: { en: "the installed version {installed} does not match {spec}", ko: "설치된 {installed} 버전이 지정한 {spec} 버전과 맞지 않습니다" },
};

export function globalFolder(packageRoot: string): string {
	return dirname(dirname(packageRoot));
}

/** A version or range the registry answers; a path, a tarball, a URL or an alias is not. */
export function registrySpec(spec: string): boolean {
	return !/[/\\:]/.test(spec) && !/\.(tgz|tar\.gz)$/.test(spec);
}

/** Null when the package is not in a Bun global folder (no global package.json with a zigmini dependency). */
export function readInstallList(packageRoot: string): InstallList | null {
	const folder = globalFolder(packageRoot);
	let spec: unknown;
	let installed: unknown;
	try {
		spec = (JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { dependencies?: Record<string, unknown> }).dependencies?.zigmini;
	} catch {
		return null;
	}
	if (typeof spec !== "string") return null;
	try {
		installed = (JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as { version?: unknown }).version;
	} catch {
		installed = null;
	}
	let lock = "";
	try {
		lock = readFileSync(join(folder, "bun.lock"), "utf8");
	} catch {
		lock = "";
	}
	const lockLines = lock.split("\n").filter((line) => /^\s*"zigmini":\s*"/.test(line)).length;
	const resolved = /^\s*"zigmini":\s*\["zigmini@([^"]*)"/m.exec(lock)?.[1] ?? null;
	return { spec, lockLines, resolved, installed: typeof installed === "string" ? installed : null };
}

export function judgeInstallList(list: InstallList): ListState {
	if (list.lockLines > 1) return { state: "tangled", problem: "duplicate" };
	if (!registrySpec(list.spec)) return { state: "file" };
	if (list.resolved !== null && !registrySpec(list.resolved)) return { state: "tangled", problem: "file_resolution" };
	// Only an exact version is compared: the update helper always installs `zigmini@<version>`, and a range or a tag
	// (`^2.0.0-beta`, `beta`) from the first install says nothing about which version is wanted.
	if (list.installed !== null && /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(list.spec) && list.installed !== list.spec) {
		return { state: "tangled", problem: "version_mismatch" };
	}
	return { state: "clean" };
}

export function problemValues(list: InstallList): Record<string, string | number> {
	return { lines: list.lockLines, spec: list.spec, installed: list.installed ?? "?" };
}

/**
 * Installs the installed version again from the same registry: no version change, and the same install the update
 * helper already runs while the services run. A version the registry lacks (a development build) or no network makes
 * the install fail without touching the list, so the list is only checked and the failure is reported.
 */
export async function repairInstallList(packageRoot: string, list: InstallList, deps: RepairDeps): Promise<Repair> {
	const args = ["add", "-g", `zigmini@${list.installed}`, ...(deps.registry === null ? [] : ["--registry", deps.registry])];
	const command = `bun ${args.join(" ")}`;
	if (list.installed === null) return { command, code: -1, after: list, fixed: false, detail: "no installed version" };
	const out = await deps.run([deps.bunPath, ...args], globalFolder(packageRoot), { BUN_INSTALL: deps.bunInstall });
	const after = readInstallList(packageRoot);
	const fixed = after !== null && judgeInstallList(after).state === "clean" && after.installed === list.installed;
	const detail = fixed ? "" : (out.stderr || out.stdout).trim().split("\n").filter((line) => line.trim() !== "").slice(-2).join(" | ");
	return { command, code: out.code, after, fixed, detail };
}
