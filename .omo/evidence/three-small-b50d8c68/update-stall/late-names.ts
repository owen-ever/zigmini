/**
 * Bug 1038, note 1037: an update replaces the package while the old version's program runs. Every name that a file of the new package, loaded late, asks of a
 * file that the old program has in memory must be there. Two checks for each old version: the names of every import, and a real load on top of the old files.
 *   bun late-names.ts <repository> <folder for the copies> <tag>...
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const [repository, work, ...tags] = process.argv.slice(2) as [string, string, ...string[]];
if (process.env.LATE_LOAD !== undefined) {
	const [dir, next, late, ...memory] = JSON.parse(process.env.LATE_LOAD) as string[];
	for (const file of memory) await import(join(dir!, file));
	for (const part of ["src", "host"]) { rmSync(join(dir!, part), { recursive: true }); cpSync(join(next!, part), join(dir!, part), { recursive: true }); }
	console.log(await import(join(dir!, late!)).then(() => "loaded", (error: Error) => `FAILED ${error.message.replaceAll(dir!, "<package>")}`));
	process.exit(0);
}
const LATE = ["src/supervisor/commands.ts", "src/supervisor/launch.ts", "src/cli/setup.ts", "src/cli/doctor-windows.ts", "src/cli/service-watch.ts"];
const scan = new Bun.Transpiler({ loader: "ts" });
const exported = (file: string) => new Set(scan.scan(readFileSync(file, "utf8")).exports);
/** Every name a file imports, with the file it asks. Type imports are gone after the transpiler. */
function imports(root: string, file: string): { readonly from: string; readonly names: readonly string[] }[] {
	const code = scan.transformSync(readFileSync(join(root, file), "utf8"));
	return [...code.matchAll(/^(?:import|export)\s*(?:\{([^}]*)\}|\* as \w+|\*)\s*from "(\.[^"]+)"/gm)].map(([, names, from]) => ({ from: relative(root, join(root, dirname(file), from!)),
		names: (names ?? "").split(",").map((name) => name.trim().split(/ as /)[0]!).filter((name) => name !== "") }));
}
for (const tag of tags) {
	const old = join(work, tag);
	rmSync(old, { recursive: true, force: true });
	mkdirSync(old, { recursive: true });
	await Bun.$`git -C ${repository} archive ${tag} src host package.json assets | tar -x -C ${old}`.quiet();
	let compared = 0;
	const missing: string[] = [];
	const seen = new Set<string>();
	const walk = (file: string) => {
		if (seen.has(file) || !existsSync(join(repository, file))) return;
		seen.add(file);
		for (const { from, names } of imports(repository, file)) {
			// The old program may or may not have it in memory; here it always has, so nothing is overlooked.
			if (existsSync(join(old, from)) && from.endsWith(".ts")) {
				const has = exported(join(old, from));
				compared += names.length;
				for (const name of names) if (!has.has(name)) missing.push(`${file} asks ${from} for ${name}`);
			}
			walk(from);
		}
	};
	LATE.filter((file) => existsSync(join(old, file))).forEach(walk);
	console.log(`${tag}: ${compared} names compared, ${missing.length} missing${missing.map((line) => `\n  ${line}`).join("")}`);
	for (const [late, ...memory] of [["src/supervisor/commands.ts", "src/update/cli.ts"], ["src/cli/setup.ts", "src/update/cli.ts", "src/engine/install.ts"], ["src/cli/doctor-windows.ts", "src/cli/doctor.ts"]]) {
		if (!existsSync(join(old, late!))) continue;
		const copy = join(work, "load");
		rmSync(copy, { recursive: true, force: true });
		cpSync(old, copy, { recursive: true });
		const child = Bun.spawn([process.execPath, import.meta.path, repository, work], { env: { PATH: process.env.PATH, HOME: work, LATE_LOAD: JSON.stringify([copy, repository, late, ...memory]) }, stdout: "pipe", stderr: "pipe" });
		const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
		console.log(`  ${late} on top of ${memory.join(", ")}: ${out.trim() || err.trim().split("\n").slice(-3).join(" | ").replaceAll(work, "<work>")}`);
	}
}
rmSync(work, { recursive: true, force: true });
