#!/usr/bin/env bun
/**
 * Bugs 838 and 840 on the real launchd. usage: bun real-mac.ts <package root> <engine binary> <folder for kept records>
 *
 * The ports stand only in config.env. The terminal names port 18890, where a decoy answers like another zigmini, so the old code
 * never reaches a real gateway. HOME is a temporary folder for the commands and, through config.env, for the services too: the
 * plists, the engine's agent folder and every record stay in it. Every job has the prefix below and is removed at the end.
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PREFIX = "dev.zgwtest.b4c3e1ea.cli";
const DECOY = 18890;
const COMMAND_LIMIT_MS = 180_000;
const [packageRoot, engine, keep] = process.argv.slice(2) as [string, string, string];
const uid = process.getuid!();
const root = realpathSync(mkdtempSync("/tmp/zgwt-cli-"));
const [home, user, trash, noTailscale] = [join(root, "z"), join(root, "u"), join(root, "refuse-trash"), join(root, "no-tailscale")];
const cli = join(packageRoot, "src/cli/main.ts");
const realHome = process.env.HOME!;
const say = (text: string) => console.log(text.replaceAll(root, "<temp>").replaceAll(packageRoot, "<package>").replaceAll(realHome, "~"));
const run = (...command: string[]) => Bun.spawnSync(command, { stdout: "pipe", stderr: "pipe" });

const asked: string[] = [];
const decoy = Bun.serve({ hostname: "127.0.0.1", port: DECOY, fetch: (req) => {
	const path = new URL(req.url).pathname;
	asked.push(path);
	return path === "/api/health" ? Response.json({ ok: true, omo: "ready", voice: "off", busy: false }) : Response.json({ error: "decoy" }, { status: 404 });
} });

const env = { HOME: user, ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: PREFIX, ZGW_PORT: String(DECOY), LANG: "en_US.UTF-8", TMPDIR: "/tmp",
	PATH: `${join(process.execPath, "..")}:/usr/bin:/bin:/usr/sbin:/sbin` };

function config(lines: Readonly<Record<string, string | number>>, extra = ""): void {
	const all = { HOME: user, ZGW_OMO_AGENT_DIR: join(root, "agent"), ZGW_OMO_BIN: engine, ZGW_TRASH_BIN: trash, ZGW_TAILSCALE_ROOT: noTailscale,
		ZGW_OMO_PORT: 18801, ZGW_STT_PORT: 18802, ZGW_TTS_PORT: 18803, ...lines };
	writeFileSync(join(home, "config.env"), `${Object.entries(all).map(([key, value]) => `${key}=${value}`).join("\n")}\n${extra}`, { mode: 0o600 });
}

async function zigmini(...argv: string[]): Promise<void> {
	asked.length = 0;
	const started = performance.now();
	const child = Bun.spawn([process.execPath, cli, ...argv], { env, cwd: root, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const timer = setTimeout(() => child.kill("SIGKILL"), COMMAND_LIMIT_MS);
	const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	clearTimeout(timer);
	say(`\n$ zigmini ${argv.join(" ")}\n${(out + err).trimEnd().split("\n").map((line) => `    ${line}`).join("\n")}`);
	say(`  exit ${code} after ${((performance.now() - started) / 1000).toFixed(1)} s; asked on the terminal's port ${DECOY}: ${asked.length === 0 ? "nothing" : asked.join(" ")}`);
}

const plist = (name: string) => join(user, "Library/LaunchAgents", `${PREFIX}.${name}.plist`);
function registered(name: string, key: string): string {
	const out = run("plutil", "-extract", `EnvironmentVariables.${key}`, "raw", "-o", "-", plist(name));
	return out.exitCode === 0 ? out.stdout.toString().trim() : "-";
}
const pidOf = (name: string) => /^\tpid = (\d+)$/m.exec(run("launchctl", "print", `gui/${uid}/${PREFIX}.${name}`).stdout.toString())?.[1] ?? "-";
const answers = async (port: number) => await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(5000) }).then(async (res) => `omo=${(await res.json() as { omo?: string }).omo}`, () => "no answer");
async function show(): Promise<void> {
	for (const name of ["gateway", "bridge"]) say(`  ${name}: pid ${pidOf(name)}, plist ZGW_PORT=${registered(name, "ZGW_PORT")} ZGW_OMO_PORT=${registered(name, "ZGW_OMO_PORT")} ZGW_LAN_PORT=${registered(name, "ZGW_LAN_PORT")} ZGW_APPROVAL_TIMEOUT_MS=${registered(name, "ZGW_APPROVAL_TIMEOUT_MS")}`);
	say(`  health: 18800 ${await answers(18800)}; 18810 ${await answers(18810)}`);
}
const production = () => run("launchctl", "list").stdout.toString().split("\n").filter((line) => line.includes("com.zigmini.")).sort().join("\n");

/** Conversations and token usage are never deleted, even those of a test home. Moves each folder that holds such a file; the engine unpacks its own program into `runtime`. */
function keepRecords(): void {
	for (const [name, dir] of [["sessions", join(home, "sessions")], ["data", join(home, "data")], ["agent", join(root, "agent")]] as const) {
		if (!existsSync(dir)) continue;
		const files = [...new Bun.Glob("**/*").scanSync({ cwd: dir, dot: true, onlyFiles: true })];
		const records = files.filter((file) => !file.startsWith("runtime/") && /\.jsonl$|usage|transcript|\.sqlite/i.test(file) && statSync(join(dir, file)).size > 0);
		say(`  ${name}: ${files.length} files, conversation, usage or database files: ${records.length === 0 ? "none" : records.join(", ")}`);
		if (records.length === 0) continue;
		const target = join(keep, `${root.split("/").pop()}-${name}`);
		mkdirSync(keep, { recursive: true });
		renameSync(dir, target);
		say(`  moved to ${target}`);
	}
}

const before = production();
let failed: unknown = null;
try {
	for (const dir of [home, noTailscale, join(user, "Library/LaunchAgents"), join(root, "agent")]) mkdirSync(dir, { recursive: true });
	writeFileSync(trash, "#!/bin/sh\necho refused >&2\nexit 1\n");
	chmodSync(trash, 0o755);

	say("== config.env has ZGW_PORT=18800 and the other ports; the terminal names 18890");
	config({ ZGW_PORT: 18800 });
	await zigmini("start");
	await show();
	await zigmini("status");
	await zigmini("doctor");

	say("\n== nothing changed: restart keeps the plists");
	const written = () => ["gateway", "bridge"].map((name) => statSync(plist(name)).mtimeMs).join(" ");
	const times = written();
	await zigmini("restart");
	await show();
	say(`  plists rewritten: ${times === written() ? "no" : "yes"}`);

	say("\n== ZGW_PORT=18810 in config.env, then restart");
	config({ ZGW_PORT: 18810 });
	await zigmini("restart");
	await show();

	say("\n== ZGW_APPROVAL_TIMEOUT_MS=123456 in config.env, then restart gateway: the bridge keeps its pid");
	config({ ZGW_PORT: 18810, ZGW_APPROVAL_TIMEOUT_MS: 123456 });
	await zigmini("restart", "gateway");
	await show();

	say("\n== a broken line and a port that is none: restart refuses, status and stop still work");
	config({ ZGW_PORT: 18810, ZGW_APPROVAL_TIMEOUT_MS: 123456 }, "this is no setting\n");
	await zigmini("restart");
	await zigmini("status");
	config({ ZGW_PORT: "abc" });
	await zigmini("restart");
	await show();
	await zigmini("stop");
	await show();
} catch (error) {
	failed = error;
} finally {
	say("\n== clean up");
	config({ ZGW_PORT: 18810 });
	await zigmini("stop", "--uninstall");
	for (const line of run("launchctl", "list").stdout.toString().split("\n")) {
		const label = line.split("\t")[2] ?? "";
		if (label.startsWith(`${PREFIX}.`)) run("launchctl", "bootout", `gui/${uid}/${label}`);
	}
	const jobs = run("launchctl", "list").stdout.toString().split("\n").filter((line) => line.includes(PREFIX));
	const left = run("ps", "-axww", "-o", "pid=,command=").stdout.toString().split("\n").filter((line) => line.includes(root) && !line.includes("real-mac.ts"));
	say(`  jobs left: ${jobs.length}; plists left: ${readdirSync(join(user, "Library/LaunchAgents")).length}; processes left: ${left.length === 0 ? "none" : left.join(" | ")}`);
	keepRecords();
	if (left.length === 0 && root.startsWith("/private/tmp/zgwt-cli-")) rmSync(root, { recursive: true });
	say(`  temporary folder left: ${existsSync(root)}`);
	const after = production();
	say(`  com.zigmini.* jobs and pids unchanged: ${before === after}\n${after}`);
	await decoy.stop(true);
}
if (failed !== null) throw failed;
