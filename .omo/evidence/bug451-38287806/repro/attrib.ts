// Scratch: attribute compile-cache entries to the source path stored in each entry (bug 451 investigation).
// Usage: bun attrib.ts <cacheVersionDir> <sampleCount> [sinceEpochMs]
import { opendirSync, readFileSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";

const [dir, countArg, sinceArg] = process.argv.slice(2);
const want = Number(countArg);
const since = sinceArg ? Number(sinceArg) : 0;
const home = homedir();
const tmp = tmpdir().replace(/\/$/, "");
const URL_RE = /file:\/\/(\/[^\x00-\x1f"'`]+?\.(?:ts|tsx|js|mjs|cjs|jsx|mts|cts))/;

function category(path: string): string {
	let p = path.replace(/^\/private/, "");
	const t = tmp.replace(/^\/private/, "");
	p = p.replace(t, "$TMPDIR").replace(home, "~");
	const rules: [RegExp, string][] = [
		[/^~\/\.zigmini\/omo\//, "engine install (~/.zigmini/omo)"],
		[/^~\/\.zigmini\/generations\//, "gateway generation (~/.zigmini/generations)"],
		[/^~\/\.bun\/install\/global\//, "bun global install"],
		[/^(?:\$TMPDIR|\/tmp)\/zgw-mutant-/, "mutation copies (zgw-mutant-*)"],
		[/^(?:\$TMPDIR|\/tmp)\/zgw-contract-engine|contract-engine/, "contract engine cache"],
		[/^~\/Developer\/[^/]+(?:\/[^/]+)?\/node_modules\//, "worktree node_modules"],
		[/^~\/Developer\/zgw-wt\/[^/]+\/(?:src|host|scripts|web)\//, "worktree source (zgw-wt)"],
		[/^~\/Developer\/zgw-wt\/[^/]+\/test\//, "worktree tests (zgw-wt)"],
		[/^~\/Developer\//, "other ~/Developer"],
		[/^(?:\$TMPDIR|\/tmp)\//, "other temp"],
	];
	for (const [re, name] of rules) if (re.test(p)) return name;
	return "other";
}

function prefix(path: string): string {
	const p = path.replace(/^\/private/, "").replace(tmp.replace(/^\/private/, ""), "$TMPDIR").replace(home, "~");
	return p.split("/").slice(0, 4).join("/").replace(/-[A-Za-z0-9]{6}$/, "-XXXXXX");
}

const d = opendirSync(dir);
const cats = new Map<string, { n: number; bytes: number }>();
const prefixes = new Map<string, number>();
const days = new Map<string, number>();
let seen = 0, scanned = 0, noUrl = 0;
for (let e = d.readSync(); e !== null && seen < want; e = d.readSync()) {
	scanned++;
	const file = `${dir}/${e.name}`;
	let st;
	try { st = statSync(file); } catch { continue; }
	if (st.mtimeMs < since) continue;
	seen++;
	days.set(new Date(st.mtimeMs + 9 * 3600e3).toISOString().slice(0, 10), (days.get(new Date(st.mtimeMs + 9 * 3600e3).toISOString().slice(0, 10)) ?? 0) + 1);
	let url: string | undefined;
	try { url = URL_RE.exec(readFileSync(file).toString("latin1"))?.[1]; } catch { continue; }
	if (!url) { noUrl++; continue; }
	const c = category(decodeURIComponent(url));
	const v = cats.get(c) ?? { n: 0, bytes: 0 };
	v.n++; v.bytes += st.size; cats.set(c, v);
	const pre = prefix(decodeURIComponent(url));
	prefixes.set(pre, (prefixes.get(pre) ?? 0) + 1);
}
d.closeSync();
const out = {
	scanned, sampled: seen, noUrl,
	categories: [...cats].sort((a, b) => b[1].bytes - a[1].bytes).map(([k, v]) => ({ category: k, entries: v.n, share: +(v.n / seen).toFixed(3), MiB: +(v.bytes / 2 ** 20).toFixed(1) })),
	topPrefixes: [...prefixes].sort((a, b) => b[1] - a[1]).slice(0, 25),
	mtimeDaysKst: Object.fromEntries([...days].sort()),
};
console.log(JSON.stringify(out, null, 1));
