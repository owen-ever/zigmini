#!/usr/bin/env bun
/**
 * Writes one engine source patch from an upstream checkout. The git index of the checkout is the source with every earlier
 * patch of series.json applied, and the working tree adds the patch to write. The difference becomes
 * <repo>/<patch name>.patch, which src/engine/apply-patch.ts applies, and is then staged, so the next patch starts from it.
 * Nothing is committed in the checkout.
 *
 *   bun host/omo-check/source/export.ts <senpi|omo> <checkout> <patch name>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Series {
	readonly patches: readonly { readonly repo: string; readonly name: string }[];
}

function git(checkout: string, ...args: string[]): string {
	const out = Bun.spawnSync(["git", "-C", checkout, ...args], { stdout: "pipe", stderr: "pipe", windowsHide: true });
	if (out.exitCode !== 0) throw new Error(`engine_source_git_failed:${args[0]}:${out.stderr.toString().trim()}`);
	return out.stdout.toString();
}

/** Returns the files the patch changes. src/engine/apply-patch.ts changes existing files only, so a new file is refused. */
export function exportPatch(repo: string, checkout: string, name: string, folder = import.meta.dir): string[] {
	const series = JSON.parse(readFileSync(join(folder, "series.json"), "utf8")) as Series;
	if (!series.patches.some((patch) => patch.repo === repo && patch.name === name)) throw new Error(`engine_source_patch_unlisted:${repo}/${name}`);
	const added = git(checkout, "ls-files", "--others", "--exclude-standard").trim();
	if (added !== "") throw new Error(`engine_source_new_file:${added.split("\n")[0]}`);
	const diff = git(checkout, "diff", "--no-color", "--no-ext-diff", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/");
	if (diff === "") throw new Error(`engine_source_patch_empty:${repo}/${name}`);
	mkdirSync(join(folder, repo), { recursive: true });
	writeFileSync(join(folder, repo, `${name}.patch`), diff);
	git(checkout, "add", "--update");
	return diff.split("\n").filter((line) => line.startsWith("+++ b/")).map((line) => line.slice(6));
}

if (import.meta.main) {
	const [repo, checkout, name] = Bun.argv.slice(2);
	if (repo === undefined || checkout === undefined || name === undefined) throw new Error("usage: export.ts <senpi|omo> <checkout> <patch name>");
	console.log(`ENGINE_SOURCE_PATCH ${repo}/${name} ${exportPatch(repo, checkout, name).join(" ")}`);
}
