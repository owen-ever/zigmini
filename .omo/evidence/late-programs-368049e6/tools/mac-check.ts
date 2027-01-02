// Bug 1085 on a Mac: does the shell tool find a program that was installed after zigmini? One isolated zigmini with a fake model, from
// `zigmini setup` to the proof that nothing is left. It records what it saw and decides nothing.
// bun mac-check.ts --source <zigmini source tree> --label <before|after> --out <folder>
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { askShell, type Model, startModel } from "./ask-shell.ts";

const { values } = parseArgs({ options: { source: { type: "string" }, label: { type: "string" }, out: { type: "string" } } });
const { label } = values;
if (!values.source || !values.out || (label !== "before" && label !== "after")) throw new Error("usage: bun mac-check.ts --source <folder> --label <before|after> --out <folder>");
const source = resolve(values.source), out = resolve(values.out);
// The isolated install check of the repository already has the rules for records, processes and the fake model account.
const { fakeAgentFiles, labelsWithPrefix, recordFiles, runProcessIds } = await import(join(source, "scripts/fresh-install-check.ts"));
const { CONSENT_WORD } = await import(join(source, "src/consent/consent.ts"));
const { engine } = await import(join(source, "src/engine/index.ts"));
const { engineBuildId } = await import(join(source, "src/engine/build-id.ts"));
const { manifestOf } = await import(join(source, "src/engine/install.ts"));

// In /private/tmp, because the path of a socket below the home may have 103 characters at most.
const root = mkdtempSync("/private/tmp/lp1085-"), home = join(root, "z"), user = join(root, "user"), bunInstall = join(root, "bun"), tmp = join(root, "tmp");
const prefix = `zgw-lp1085.${root.slice(-6)}`, real = homedir(), bun = realpathSync(process.execPath);
// Two labels may run at the same time.
const base = label === "after" ? 32700 : 31700;
const ports = { ZGW_PORT: base, ZGW_OMO_PORT: base + 90, ZGW_STT_PORT: base + 87, ZGW_TTS_PORT: base + 45 }, MODEL = base + 94;
const env: Record<string, string> = {
	HOME: user, USER: process.env.USER ?? "", LOGNAME: process.env.USER ?? "", SHELL: "/bin/zsh", PATH: "/usr/bin:/bin:/usr/sbin:/sbin", TMPDIR: `${tmp}/`, LANG: "en_US.UTF-8", TERM: "dumb",
	ZIGMINI_HOME: home, ZGW_HOME: home, ZIGMINI_LAUNCHD_PREFIX: prefix, BUN_INSTALL: bunInstall, ...Object.fromEntries(Object.entries(ports).map(([key, port]) => [key, String(port)])),
};
const configFile = join(home, "config.env"), cli = join(bunInstall, "install/global/node_modules/zigmini/src/cli/main.ts"), shells = join(user, "shells");
const early = join(user, "bin-early"), late = join(user, "bin-late"), HANG = "sleep 600.1085";

const hide = (text: string) => text.replaceAll(root, "<T>").replaceAll(real, "~").replaceAll(new RegExp(`\\b${process.env.USER}\\b`, "g"), "<user>")
	.replaceAll(/\b(?:192\.168|10\.\d+|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+\b/g, "<address>");
const save = (name: string, text: string) => { appendFileSync(join(out, `${label}-${name}.txt`), `${hide(text).trimEnd()}\n`); console.log(hide(text).trimEnd()); };
const sync = (...args: string[]) => Bun.spawnSync(args, { stdout: "pipe", stderr: "pipe" }).stdout.toString();
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

let stopping = false;
const running = new Set<Bun.Subprocess>();
async function run(args: string[], input = "", cwd = user): Promise<string> {
	if (stopping) throw new Error("interrupted");
	const child = Bun.spawn(args, { cwd, env, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe" });
	running.add(child);
	const [text, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	running.delete(child);
	if (code !== 0) throw new Error(`exit ${code}: ${hide(args.join(" "))}\n${hide(text + errors)}`);
	return text + errors;
}
const terminal = (command: string, input?: string) => run(["/bin/zsh", "-ilc", command], input);

const labels = (): string[] => labelsWithPrefix(sync("launchctl", "list"), prefix);
const production = () => sync("launchctl", "list").split("\n").filter((line) => /\tcom\.zigmini\.(gateway|bridge)/.test(line)).sort().join(" | ");
const processes = (): number[] => existsSync(root) ? runProcessIds(sync("lsof", "-a", "-u", String(process.getuid!()), "-d", "cwd", "-Fpn"), sync("ps", "-axo", "pid=,ppid="), root, process.pid) : [];
const busy = () => [...Object.values(ports), ports.ZGW_OMO_PORT + 1, MODEL].filter((port) => sync("lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t") !== "");

const QUESTION = "type late-tool; late-tool; type early-tool; early-tool; type aside; aside";
async function ask(when: string, of: "main" | "work" = "main"): Promise<void> {
	const text = await askShell(model!, ports.ZGW_PORT, of);
	save("answers", `### ${when}, ${of}\n${text}\n`);
	const found = (...words: string[]) => words.filter((word) => text.includes(word)).join("+") || "not found";
	table.push([when, of, found("LATE_FOUND"), found("EARLY_FIRST", "WRONG_ONE"), found("ASIDE_FOUND")]);
}
/** The gateway runs the scripts of schedules itself, with its own PATH. */
async function askSchedule(when: string): Promise<void> {
	const web = `http://127.0.0.1:${ports.ZGW_PORT}`, answer = join(user, `schedule-${Date.now()}.txt`);
	const issued = await fetch(`${web}/api/agent-tool-client`, { method: "POST", headers: { origin: web, "x-zigmini-agent-tool-client": "1" } });
	const headers = { origin: web, "content-type": "application/json", "x-zigmini-agent-tool-client": "1", cookie: (issued.headers.get("set-cookie") ?? "").split(";")[0]!, "x-zigmini-page-nonce": (await issued.json() as any).pageNonce };
	const post = async (path: string, body?: object) => { const res = await fetch(`${web}/api/settings/scheduled-runs${path}`, { method: "POST", headers, ...(body ? { body: JSON.stringify(body) } : {}) }); if (!res.ok) throw new Error(`schedule ${res.status} ${await res.text()}`); return await res.json() as any; };
	const { schedule } = await post("", { name: `late ${when}`, rule: { kind: "once", date: "2099-12-31", time: "09:00" }, contentKind: "script", content: `{ ${QUESTION}; } > '${answer}.part' 2>&1\nmv '${answer}.part' '${answer}'\n`, cwd: join(user, "project") });
	await post(`/${schedule.id}/run`);
	for (const end = Date.now() + 30_000; !existsSync(answer);) { if (Date.now() > end) throw new Error("the script of the schedule did not run"); await Bun.sleep(100); }
	const text = readFileSync(answer, "utf8"), found = (...words: string[]) => words.filter((word) => text.includes(word)).join("+") || "not found";
	save("answers", `### ${when}, script of a schedule\n${text}\n`);
	table.push([when, "schedule", found("LATE_FOUND"), found("EARLY_FIRST", "WRONG_ONE"), found("ASIDE_FOUND")]);
}
const table: string[][] = [["when", "shell of", "late-tool", "early-tool", "aside"]];

const health = () => fetch(`http://127.0.0.1:${ports.ZGW_PORT}/api/health`, { signal: AbortSignal.timeout(2000) }).then((res) => res.json()).then((body: any) => String(body.omo), () => "no answer");
/** launchd starts a job again only 10 s after its last start (THROTTLE_SECONDS). A restart before that would measure the wait for it. */
const THROTTLE_MS = 10_000;
let lastStart = 0;
/** The time from the command to the first "ready" that stayed until the command ended. */
async function restart(what: string): Promise<number> {
	await Bun.sleep(Math.max(0, lastStart + THROTTLE_MS - performance.now()));
	const from = performance.now();
	let end: number | null = null, ready: number | null = null, away = false;
	const command = run([bun, cli, "restart"]).then(() => { end = performance.now() - from; });
	command.catch(() => {});
	while (end === null || ready === null) {
		const now = await health();
		if (now !== "ready") { away = true; ready = null; } else if (away) ready ??= performance.now() - from;
		if (performance.now() - from > 660_000) throw new Error(`not ready after a restart: ${what}`);
		await Promise.race([Bun.sleep(50), command]);
	}
	lastStart = performance.now();
	save("restarts", `${what}: ready after ${seconds(ready)}, the command ended after ${seconds(end)}`);
	return ready;
}

const tool = (folder: string, name: string, prints: string) => { mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, name), `#!/bin/sh\necho ${prints}\n`); chmodSync(join(folder, name), 0o755); };
/** The first line tells which shells read the file. */
const zshrc = (path: string, last = "") => writeFileSync(join(user, ".zshrc"), `echo $$ >> ${shells}\nexport BUN_INSTALL="${bunInstall}"\nexport PATH="${path}:${bunInstall}/bin:${dirname(bun)}:$PATH"\n${last}\n`);
const shellPids = () => readFileSync(shells, "utf8").trim().split("\n").map(Number);
const pathLine = () => readFileSync(configFile, "utf8").split("\n").find((line) => line.startsWith("PATH=")) ?? "no PATH line";

async function check(): Promise<void> {
	const began = performance.now(), version = engine.pinnedVersion(), id = engineBuildId(version, manifestOf(version));
	for (const folder of [join(home, "omo"), join(user, ".omo/agent"), join(user, "project"), tmp, bunInstall]) mkdirSync(folder, { recursive: true });
	for (const [name, text] of Object.entries(fakeAgentFiles(MODEL))) writeFileSync(join(user, ".omo/agent", name), String(text), { mode: 0o600 });
	// launchd gives its jobs the real HOME and TMPDIR.
	writeFileSync(configFile, `HOME=${user}\nTMPDIR=${tmp}/\nZGW_HOME=${home}\n`, { mode: 0o600 });
	tool(early, "early-tool", "EARLY_FIRST");
	zshrc(early);
	// A clone shares no file with the production engine. Setup compares every file of it with the manifest before it takes it.
	await run(["/bin/cp", "-cR", join(real, ".zigmini/omo", id), join(home, "omo", id)]);
	save("install", `engine ${id}: cloned (cp -c) after ${seconds(performance.now() - began)}`);
	const pack = join(root, "zigmini.tgz");
	await run([bun, "pm", "pack", "--filename", pack, "--ignore-scripts", "--quiet"], "", source);
	save("install", await terminal(`bun add -g '${pack}'`));
	save("install", await terminal("zigmini setup --non-interactive --accept-license --lang en", `${CONSENT_WORD}\n`));
	const saved = pathLine();
	save("install", `installed and started after ${seconds(performance.now() - began)}\n${saved}`);

	tool(late, "late-tool", "LATE_FOUND");
	tool(late, "early-tool", "WRONG_ONE");
	zshrc(`${late}:${early}`);
	await ask("installed later, no restart");
	tool(join(user, ".local/bin"), "aside", "ASIDE_FOUND");
	await ask("aside installed, no restart");
	await restart("first restart");
	await ask("after a restart");
	await ask("after a restart", "work");
	await askSchedule("after a restart");

	const times: number[] = [];
	for (let turn = 1; turn <= 5; turn += 1) times.push(await restart(`measured ${turn}`));
	const notes = [`restart to ready, 5 times: ${times.map(seconds).join(", ")}; middle ${seconds(times.toSorted((a, b) => a - b)[2]!)}`];

	for (const [name, last] of [["hangs", HANG], ["asks", "read answer"], ["fails", "exit 3"], ["prints a lot", "for i in {1..40000}; do echo \"line $i of a shell that prints a lot of text at its start\"; done"]] as const) {
		zshrc(`${late}:${early}`, last);
		const before = shellPids().length, ready = await restart(`.zshrc that ${name}`);
		await ask(`.zshrc that ${name}`);
		const started = shellPids().slice(before), from = performance.now();
		const left = () => sync("ps", "-axo", "pid=,pgid=,command=").split("\n").filter((line) => { const [pid, group] = line.trim().split(/\s+/).map(Number); return started.includes(pid!) || started.includes(group!) || line.includes(HANG); });
		while (left().length > 0 && performance.now() - from < 60_000) await Bun.sleep(250);
		notes.push(`.zshrc that ${name}: ready after ${seconds(ready)}, shells that read it ${started.length}, processes of them left ${left().length} (looked ${seconds(performance.now() - from)})`);
	}
	notes.push(`PATH line of config.env is the one setup wrote: ${pathLine() === saved}`, `whole run ${seconds(performance.now() - began)}`);
	const widths = table[0]!.map((_, column) => Math.max(...table.map((row) => row[column]!.length)));
	save("table", [...table.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join(" | ")), "", ...notes].join("\n"));
}

const before = production();
let model: Model | undefined;
async function cleanup(): Promise<void> {
	stopping = true;
	for (const child of running) child.kill();
	await Promise.all([...running].map((child) => child.exited));
	if (existsSync(cli)) save("cleanup", Bun.spawnSync([bun, cli, "stop", "--uninstall"], { cwd: user, env, stdout: "pipe", stderr: "pipe" }).stdout.toString());
	for (const name of labels()) { sync("launchctl", "bootout", `gui/${process.getuid!()}/${name}`); save("cleanup", `booted out ${name}`); }
	for (const signal of ["SIGTERM", "SIGKILL"] as const) {
		for (const pid of processes()) { save("cleanup", `${signal} ${sync("ps", "-o", "pid=,command=", "-p", String(pid)).trim()}`); try { process.kill(pid, signal); } catch { /* it has ended */ } }
		for (const end = Date.now() + 10_000; Date.now() < end && processes().length > 0;) await Bun.sleep(250);
	}
	await model?.server.stop(true);
	const left = processes();
	if (left.length === 0) {
		if (existsSync(join(home, "logs"))) for (const name of readdirSync(join(home, "logs")).filter((file) => file.endsWith(".log"))) appendFileSync(join(out, `${label}-logs.txt`), `--- ${name}\n${hide(readFileSync(join(home, "logs", name), "utf8"))}\n`);
		// Conversations and token usage are kept. A database keeps its usage tables only, as text.
		const records = join(out, "records", `${label}-${root.slice(-6)}`);
		const { Database } = await import("bun:sqlite");
		for (const file of recordFiles(root) as string[]) {
			const to = join(records, file);
			if (file.endsWith(".jsonl")) { mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, hide(readFileSync(join(root, file), "utf8"))); continue; }
			if (!/\.(sqlite|db)$/.test(file)) continue;
			const db = new Database(join(root, file)), names = (db.query("select name from sqlite_master where type = 'table'").all() as { name: string }[]).map(({ name }) => name).filter((name) => /usage|token/i.test(name) && name !== "enroll_tokens");
			if (names.length > 0) { mkdirSync(dirname(to), { recursive: true }); writeFileSync(`${to}.usage.json`, hide(JSON.stringify(Object.fromEntries(names.map((name) => [name, db.query(`select * from "${name}"`).all()])), null, 1))); }
			db.close();
		}
		rmSync(root, { recursive: true });
	}
	save("cleanup", `left of the test: launchd jobs ${labels().length}, processes ${left.length}, ports ${busy().length}, folder ${existsSync(root)}\nproduction services have the same pids: ${production() === before}`);
}

mkdirSync(out, { recursive: true });
for (const name of readdirSync(out)) if (name.startsWith(`${label}-`) && name.endsWith(".txt")) rmSync(join(out, name));
save("install", `isolation home=${home} port=${ports.ZGW_PORT} prefix=${prefix} bun=${bunInstall}`);
if (home === join(real, ".zigmini") || ports.ZGW_PORT === 8700 || prefix === "com.zigmini" || bunInstall === join(real, ".bun")) throw new Error("isolation_failed");
if (busy().length > 0) { rmSync(root, { recursive: true }); throw new Error(`ports in use: ${busy().join(", ")}`); }
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => { void cleanup().finally(() => process.exit(130)); });
try {
	model = startModel(MODEL, QUESTION, join(user, "project"));
	await check();
} catch (error) {
	// After a signal its handler cleans up and ends the process.
	if (stopping) await new Promise(() => {});
	save("install", `FAILED ${(error as Error).stack}`);
	process.exitCode = 1;
}
await cleanup();
