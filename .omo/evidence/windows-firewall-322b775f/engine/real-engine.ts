// Bug 850 with the real engine 0.0.3-beta, in an isolated home on this Mac. No launchd job, no gateway: only `setup --engine-only`.
// bun real-engine.ts <tree with the old installer> <tree with the fix> <engine file>
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const [oldTree, newTree, artifact] = process.argv.slice(2) as [string, string, string];
// The engine does not start when its socket path is over 103 bytes, so the folder has a short name.
const root = mkdtempSync(join(homedir(), ".zq850-")), real = realpathSync(root);
const home = join(root, "h"), zigmini = join(home, ".zigmini"), agent = join(home, ".omo", "agent");
const clean = (text: string) => text.replaceAll(root, "<run>").replaceAll(real, "<run>").replaceAll(homedir(), "~");
const say = (text: string) => console.log(clean(text));
let bad = 0;
const check = (name: string, ok: boolean, detail = "") => { if (!ok) bad++; say(`${ok ? "PASS" : "FAIL"} ${name}${detail === "" ? "" : ` | ${detail}`}`); };
const env = { HOME: home, ZIGMINI_HOME: zigmini, ZGW_HOME: zigmini, PI_CODING_AGENT_DIR: agent, TMPDIR: join(root, "t"), PATH: `${join(process.execPath, "..")}:/usr/bin:/bin`,
	USER: process.env.USER!, LOGNAME: process.env.LOGNAME!, LANG: "en_US.UTF-8", ZIGMINI_ENGINE_ARTIFACT: artifact, ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-850" };
const entry = join(zigmini, "omo/0.0.3-beta/node_modules/omo-ai/bin/omo.js");
const firstLine = () => readFileSync(entry, "utf8").split("\n")[0]!;

async function run(command: string[], cwd: string): Promise<{ code: number; text: string }> {
	const child = Bun.spawn(command, { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 240_000 });
	const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	return { code, text: Bun.stripANSI(`${out}${err}`).trim() };
}
const setup = (tree: string, ...more: string[]) => run([process.execPath, join(tree, "src/cli/main.ts"), "setup", "--non-interactive", "--engine-only", "--lang", "en", ...more], tree);
const last = (text: string) => text.split("\n").slice(-2).join(" / ").slice(0, 260);

try {
	for (const folder of [agent, env.TMPDIR]) mkdirSync(folder, { recursive: true, mode: 0o700 });
	// `--engine-only` is for a home whose owner has accepted the license before; the full setup would also start the services.
	mkdirSync(join(zigmini, "omo"), { recursive: true, mode: 0o700 });
	const { acceptEngineLicense } = await import(join(newTree, "src/engine/install.ts")) as { acceptEngineLicense: (home: string, candidate: string, options: { acceptLicense: boolean }) => Promise<void> };
	await acceptEngineLicense(zigmini, "", { acceptLicense: true });
	const first = await setup(newTree);
	check("a new home gets the engine", first.code === 0 && existsSync(entry), `exit ${first.code} ${last(first.text)}`);
	const version = await run([join(zigmini, "omo/current/node_modules/.bin/omo"), "--version"], home);
	check("the engine runs from its own launcher", version.code === 0, version.text);
	check("the engine has changed its first line", firstLine() === "#!/bin/sh", firstLine());
	const prepared = readFileSync(entry, "utf8");

	const before = await setup(oldTree);
	check("the old installer refuses the same folder (the bug)", before.code !== 0 && before.text.includes("engine_hash_mismatch:node_modules/omo-ai/bin/omo.js"), `exit ${before.code} ${last(before.text)}`);
	const after = await setup(newTree);
	check("the fixed one uses it again", after.code === 0, `exit ${after.code} ${last(after.text)}`);
	check("omo.js is as the engine left it", readFileSync(entry, "utf8") === prepared);
	const repair = await setup(newTree, "--accept-license");
	check("the repair command of the page and the log works", repair.code === 0, `exit ${repair.code}`);

	// The engine step of an update that failed later: the helper puts the link back to the old engine and leaves the new folder.
	const current = join(zigmini, "omo/current");
	cpSync(join(zigmini, "omo/0.0.3-beta"), join(zigmini, "omo/previous"), { recursive: true, verbatimSymlinks: true });
	const { setEngineLink } = await import(join(newTree, "src/runtime/engine-link.ts")) as { setEngineLink: (link: string, target: string) => void };
	setEngineLink(current, "previous");
	const link = readlinkSync(current);
	const oldRetry = await setup(oldTree);
	check("retry after a rollback, old installer: refused, the link stays", link === "previous" && oldRetry.code !== 0 && readlinkSync(current) === "previous", `exit ${oldRetry.code}`);
	const retry = await setup(newTree);
	check("retry after a rollback, fixed: the link names the new engine", retry.code === 0 && readlinkSync(current) === "0.0.3-beta", `exit ${retry.code}, ${readlinkSync(current)}`);

	const other = join(zigmini, "omo/0.0.3-beta/node_modules/omo-ai/bin/lib/bun-bin-shim.js"), original = readFileSync(other, "utf8");
	for (const [name, file, text, back] of [
		["one byte more in omo.js", entry, `${prepared} `, prepared], ["another first line", entry, prepared.replace("#!/bin/sh", "#!/bin/bash"), prepared],
		["another file", other, `${original}\n`, original],
	] as const) {
		writeFileSync(file, text);
		const refused = await setup(newTree);
		check(`still refused: ${name}`, refused.code !== 0 && refused.text.includes("engine_hash_mismatch:node_modules/omo-ai/bin/"), `exit ${refused.code} ${last(refused.text)}`);
		writeFileSync(file, back);
	}
	check("and accepted again with the right bytes", (await setup(newTree)).code === 0);
} finally {
	const left = Bun.spawnSync(["pgrep", "-f", root]).stdout.toString().trim();
	check("no process is left", left === "", left);
	rmSync(root, { recursive: true, force: true });
	say(`folder removed: ${!existsSync(root)}`);
}
say(`bad=${bad}`);
process.exit(bad === 0 ? 0 : 1);
