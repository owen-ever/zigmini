// Dry-run the gateway engine patches against a pristine engine tree. Read-only: never writes into the tree.
// usage: bun dryrun.ts <applyPatchModule> <patchDir> <manifest.json> <pristineRoot> <out.json>
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [applyMod, patchDir, manifestPath, pristine, outPath] = process.argv.slice(2);
const { applyPatch, REPLACE_BLOCK } = await import(applyMod!);
const manifest = JSON.parse(readFileSync(manifestPath!, "utf8"));
const root = join(pristine!, manifest.patchRoot);
const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

// 1. file comparison against manifest originalSha256
const files = manifest.files.map((f: any) => {
	const p = join(pristine!, f.path);
	if (!existsSync(p)) return { path: f.path, state: "missing" };
	const h = sha(readFileSync(p));
	return { path: f.path, state: h === f.originalSha256 ? "same" : h === f.patchedSha256 ? "already_patched" : "changed" };
});

// split a patch into per-file sections and hunks
function sections(patch: string) {
	const lines = patch.split("\n");
	const out: { path: string; text: string[] }[] = [];
	for (let i = 0; i < lines.length; i++) {
		const l = lines[i]!;
		if (l.startsWith("--- a/")) out.push({ path: l.slice(6).split("\t")[0]!, text: [l] });
		else if (out.length && !l.startsWith("diff ") && !l.startsWith("index ")) out.at(-1)!.text.push(l);
	}
	return out.map((s) => {
		while (s.text.at(-1) === "") s.text.pop();
		return { path: s.path, body: s.text.join("\n") + "\n" };
	});
}

function hunkLocate(body: string, text: string) {
	// per hunk: is the old side (context + removed) present exactly once anywhere in the file?
	const lines = body.split("\n");
	const res: { hunk: string; found: number; atLine?: number }[] = [];
	if (lines[2] === REPLACE_BLOCK) {
		for (let i = 2; i < lines.length; i++) {
			if (lines[i] !== REPLACE_BLOCK) continue;
			const old = lines[i + 1]!.slice(1);
			let n = 0, at = -1;
			while ((at = text.indexOf(old, at + 1)) >= 0) n++;
			res.push({ hunk: `replace ${old.slice(0, 60)}`, found: n });
		}
		return res;
	}
	for (let i = 0; i < lines.length; i++) {
		if (!lines[i]!.startsWith("@@ ")) continue;
		const head = lines[i]!;
		const old: string[] = [];
		let j = i + 1;
		while (j < lines.length && !lines[j]!.startsWith("@@ ") && lines[j] !== "") {
			const k = lines[j]![0];
			if (k === " " || k === "-") old.push(lines[j]!.slice(1));
			j++;
		}
		const needle = old.join("\n");
		let n = 0, at = -1, first = -1;
		while ((at = text.indexOf(needle, at + 1)) >= 0) { if (first < 0) first = at; n++; }
		res.push({ hunk: head.replace(/^(@@ [^@]+@@).*/, "$1"), found: n, atLine: first >= 0 ? text.slice(0, first).split("\n").length : undefined });
	}
	return res;
}

// 2. sequential chain dry-run
const state = new Map<string, string>();
const read = (p: string) => state.get(p) ?? readFileSync(join(root, p), "utf8");
const patches = manifest.patches.map((name: string) => {
	const patch = readFileSync(join(patchDir!, name), "utf8");
	try {
		const changes: Map<string, string> = applyPatch(patch, read);
		for (const [p, t] of changes) state.set(p, t);
		return { patch: name, result: "applies", files: [...changes.keys()] };
	} catch (e) {
		// diagnose per file section; apply each section that works so later patches see it
		const detail = sections(patch).map((s) => {
			if (!existsSync(join(root, s.path)) && !state.has(s.path)) return { path: s.path, result: "file_missing" };
			try {
				const c: Map<string, string> = applyPatch(s.body, read);
				for (const [p, t] of c) state.set(p, t);
				return { path: s.path, result: "applies" };
			} catch (err) {
				const hunks = hunkLocate(s.body, read(s.path));
				return { path: s.path, result: String((err as Error).message).split(":")[0], hunks };
			}
		});
		return { patch: name, result: "fails", error: String((e as Error).message).replaceAll(process.env.HOME!, "~"), files: detail };
	}
});

writeFileSync(outPath!, JSON.stringify({ pristine: pristine!.replace(process.env.HOME!, "~"), manifest: manifestPath!.replace(process.env.HOME!, "~"), files, patches }, null, 1));
const count = (k: string) => files.filter((f: any) => f.state === k).length;
console.log(`files ${files.length}: same ${count("same")} changed ${count("changed")} missing ${count("missing")} already_patched ${count("already_patched")}`);
for (const p of patches) console.log(`${p.result.padEnd(8)} ${p.patch}${p.result === "fails" ? "  " + p.files.filter((f: any) => f.result !== "applies").map((f: any) => `${f.path.split("/").slice(-2).join("/")}[${f.result}${f.hunks ? ":" + f.hunks.map((h: any) => h.found).join(",") : ""}]`).join(" ") : ""}`);
