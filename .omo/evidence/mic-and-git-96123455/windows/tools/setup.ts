// setup.ts <package folder> : brings zigmini's own Git with the product's code, and writes the product's own "zigmini" command for that package.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
const T = import.meta.dir, pkg = resolve(T, process.argv[2]!), home = process.env.ZIGMINI_HOME!;
if (home !== join(T, "home")) throw new Error("isolation_failed");
const load = (file: string) => import(pathToFileURL(join(pkg, "src", file)).href);
const git = await load("engine/own-git.ts"), account = await load("supervisor/account.ts");
const env = { PATH: process.env.PATH };
console.log("git works before:", git.gitWorks(env), "own git:", git.ownGitPath(home) !== null);
const from = performance.now();
await git.ensureGit({ home, env, onStart: () => console.log("downloads the pinned Git") });
console.log("own git now:", git.ownGitPath(home)?.replace(T, "<T>"), Math.round((performance.now() - from) / 1000) + " s");
mkdirSync(join(home, "bin"), { recursive: true });
for (const { name, text } of account.commandFiles({ home, bunPath: process.execPath, packageRoot: pkg })) { writeFileSync(join(home, "bin", name), text); if (name.endsWith(".cmd")) console.log(name, JSON.stringify(text)); }
writeFileSync(join(T, "list.txt"), "nothing-of-this-is-there\n");
const repo = join(T, "repo");
if (!existsSync(repo)) {
	const g = (...args: string[]) => { const r = Bun.spawnSync([join(git.ownGitPath(home), "git.exe"), "-C", repo, ...args]); if (r.exitCode !== 0) throw new Error(args.join(" ") + r.stderr); };
	mkdirSync(join(repo, "test", "mutation"), { recursive: true });
	g("init", "-q", "-b", "dev"); g("config", "user.name", "test"); g("config", "user.email", "test@example.com");
	writeFileSync(join(repo, "a.ts"), "export const a = 1;\n"); writeFileSync(join(repo, "test", "mutation", "a.test.ts"), "// test\n"); g("add", "."); g("commit", "-q", "-m", "one");
	g("switch", "-q", "-c", "fix/one"); writeFileSync(join(repo, "README.md"), "two\n"); g("add", "."); g("commit", "-q", "-m", "two");
}
