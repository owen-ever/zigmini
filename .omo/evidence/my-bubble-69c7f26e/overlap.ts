// Improvement 963: which files another work changes too, and where a three-way merge of the two would stop. It reads the other
// worktree as it is, also what is not committed there, and writes nothing outside a folder of its own.
//   bun .omo/evidence/my-bubble-69c7f26e/overlap.ts <name of a worktree>...
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

const ROOT = join(import.meta.dir, "../../..");
const git = async (root: string, ...args: string[]) => (await Bun.$`git -C ${root} ${args}`.nothrow().quiet()).stdout.toString();
const changed = async (root: string, base: string) => new Set([
	...(await git(root, "diff", "--name-only", base)).split("\n"), ...(await git(root, "ls-files", "--others", "--exclude-standard")).split("\n"),
].filter((file) => file && !file.startsWith(".omo/")));

const dir = mkdtempSync("/tmp/zgw-overlap.");
try {
	for (const name of process.argv.slice(2)) {
		const other = join(dirname(ROOT), name);
		const base = (await git(ROOT, "merge-base", "HEAD", (await git(other, "rev-parse", "HEAD")).trim())).trim();
		const mine = await changed(ROOT, base), theirs = await changed(other, base);
		console.log(`\n## ${name} (base ${base.slice(0, 9)})`);
		for (const file of [...mine].filter((entry) => theirs.has(entry)).sort()) {
			if (!existsSync(join(ROOT, file)) || !existsSync(join(other, file))) { console.log(`- ${file}: one side deleted it`); continue; }
			const old = join(dir, "base");
			await Bun.write(old, await git(ROOT, "show", `${base}:${file}`));
			const merged = (await Bun.$`git merge-file -p --diff3 -L mine -L base -L ${name} ${join(ROOT, file)} ${old} ${join(other, file)}`.nothrow().quiet()).stdout.toString();
			const lines = merged.split("\n"), stops = lines.flatMap((line, index) => line === "<<<<<<< mine" ? [index] : []);
			console.log(`- ${file}: ${stops.length === 0 ? "merges by itself" : `${stops.length} conflict(s)`}`);
			if (/CHANGELOG|patch-notes/.test(file)) continue;
			for (const at of stops) console.log(lines.slice(at, lines.indexOf(`>>>>>>> ${name}`, at) + 1).map((line) => `    ${line.slice(0, 220)}`).join("\n"));
		}
	}
} finally {
	rmSync(dir, { recursive: true, force: true });
}
