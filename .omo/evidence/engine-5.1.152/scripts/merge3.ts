// usage: bun merge3.ts <applyPatchModule> <patchDir> <manifest.json> <basePristine> <targetPristine> <out.json>
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [applyMod, patchDir, manifestPath, base, target, outPath] = process.argv.slice(2);
const { applyPatch } = await import(applyMod!);
const manifest = JSON.parse(readFileSync(manifestPath!, "utf8"));
const baseRoot = join(base!, manifest.patchRoot), targetRoot = join(target!, manifest.patchRoot);
const patched = new Map<string, string>();
const owners = new Map<string, string[]>();
for (const name of manifest.patches) {
	const changes: Map<string, string> = applyPatch(readFileSync(join(patchDir!, name), "utf8"), (p: string) => patched.get(p) ?? readFileSync(join(baseRoot, p), "utf8"));
	for (const [p, t] of changes) {
		patched.set(p, t);
		owners.set(p, [...(owners.get(p) ?? []), name.replace(/^omo-5\.1\.79-|\.patch$/g, "")]);
	}
}
const dir = mkdtempSync(join(tmpdir(), "merge3-"));
const files = [...patched.keys()].map((p) => {
	const tp = join(targetRoot, p);
	const orig = readFileSync(join(baseRoot, p), "utf8");
	const ours = patched.get(p)!;
	const lines = orig.split("\n").length;
	if (!existsSync(tp)) return { path: p, owners: owners.get(p), state: "missing" };
	const theirs = readFileSync(tp, "utf8");
	if (theirs === orig) return { path: p, owners: owners.get(p), state: "upstream_unchanged" };
	if (lines <= 3) return { path: p, owners: owners.get(p), state: "minified_changed" };
	writeFileSync(join(dir, "b"), orig); writeFileSync(join(dir, "o"), ours); writeFileSync(join(dir, "t"), theirs);
	const r = spawnSync("git", ["merge-file", "-p", join(dir, "o"), join(dir, "b"), join(dir, "t")], { encoding: "utf8", maxBuffer: 1 << 28 });
	const conflicts = (r.stdout.match(/^<<<<<<< /gm) ?? []).length;
	return { path: p, owners: owners.get(p), state: conflicts ? "conflict" : "auto_merge", conflicts };
});
rmSync(dir, { recursive: true, force: true });
const perPatch: Record<string, Record<string, number>> = {};
for (const f of files) for (const o of f.owners ?? []) {
	perPatch[o] ??= {};
	perPatch[o][f.state] = (perPatch[o][f.state] ?? 0) + 1;
	if (f.state === "conflict") perPatch[o].conflict_blocks = (perPatch[o].conflict_blocks ?? 0) + (f as any).conflicts;
}
writeFileSync(outPath!, JSON.stringify({ base: base!.replace(process.env.HOME!, "~"), target: target!.replace(process.env.HOME!, "~"), files, perPatch }, null, 1));
const tally: Record<string, number> = {};
for (const f of files) tally[f.state] = (tally[f.state] ?? 0) + 1;
console.log("files", files.length, JSON.stringify(tally));
for (const [k, v] of Object.entries(perPatch)) console.log(k.padEnd(34), JSON.stringify(v));
for (const f of files.filter((f) => f.state === "conflict" || f.state === "minified_changed")) console.log(" ", f.state, (f as any).conflicts ?? "", f.path, (f.owners ?? []).join(","));
