import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Work 85c26181, on the Windows PC only: `bun e2e.ts <folder>`. The folder holds old.tgz, new.tgz, next.tgz, engine.tar.gz and tree/ (the
// new source with its test fixtures). A real install in a user folder of its own: old code first, then two real updates.
const base = process.argv[2]!;
const { windowsKernel } = await import(pathToFileURL(join(base, "tree/src/runtime/windows-kernel.ts")).href);
const user = join(base, "user"), home = join(user, ".zigmini"), probe = join(base, "probe"), agent = join(user, ".omo", "agent"), temp = join(base, "tmp");
const PORT = 18700, MODEL_PORT = 18790;
for (const dir of [home, probe, agent, temp, join(user, "AppData", "Roaming"), join(user, "AppData", "Local")]) mkdirSync(dir, { recursive: true });
const env: Record<string, string> = {
	...process.env as Record<string, string>,
	USERPROFILE: user, HOME: user, APPDATA: join(user, "AppData", "Roaming"), LOCALAPPDATA: join(user, "AppData", "Local"), TEMP: temp, TMP: temp,
	BUN_INSTALL: join(base, "bun"), BUN_INSTALL_CACHE_DIR: join(base, "cache"), ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "dev.zgwtest.w85c26181.e2e",
	ZIGMINI_ENGINE_ARTIFACT: join(base, "engine.tar.gz"), ZGW_PORT: String(PORT), ZGW_OMO_PORT: "18703",
};
const clean = (text: string) => text.replaceAll(base, "<e2e>").replaceAll(base.replaceAll("\\", "/"), "<e2e>").replaceAll(base.replaceAll("\\", "\\\\"), "<e2e>");
const say = (step: string, data: unknown = "") => console.log(clean(`${new Date().toISOString().slice(11, 19)} ${step} ${typeof data === "string" ? data : JSON.stringify(data)}`));
const cli = async (args: readonly string[], input = "") => {
	const proc = Bun.spawn([process.execPath, join(base, "bun/install/global/node_modules/zigmini/src/cli/main.ts"), ...args], { env, cwd: user, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe", windowsHide: true });
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	const code = await proc.exited;
	say(`zigmini ${args.join(" ")}: exit ${code}`, `${out}${err}`.trim().split(/\r?\n/).slice(-3).join(" | ").slice(0, 400));
	return code;
};
async function until<T>(what: string, read: () => T | undefined | false | null | Promise<T | undefined | false | null>, seconds = 60): Promise<T> {
	for (const end = Date.now() + seconds * 1000; Date.now() < end; await Bun.sleep(100)) {
		const value = await read();
		if (value !== undefined && value !== false && value !== null) return value;
	}
	throw new Error(`not in ${seconds} s: ${what}`);
}
const alive = (pid: number) => windowsKernel().process(pid) !== null;
const health = async () => await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(3000) }).then((answer) => answer.json(), () => null) as { omo?: string } | null;
const ready = () => until("gateway and engine ready", async () => (await health())?.omo === "ready", 180);

async function turn(text: string): Promise<void> {
	const socket = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
	const done = Promise.withResolvers<void>();
	let asked = false;
	const seen: string[] = [];
	socket.onmessage = ({ data }) => {
		const event = JSON.parse(String(data)) as { type: string; conv?: string };
		seen.push(event.type);
		if (event.type.includes("error") || event.type.includes("rejected")) say("event", String(data).slice(0, 400));
		if (asked && event.type === "turn.completed" && event.conv === "main") done.resolve();
	};
	socket.onerror = () => done.reject(new Error("web socket"));
	socket.onopen = async () => {
		socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
		await Bun.sleep(1500);
		asked = true;
		socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
	};
	const limit = setTimeout(() => done.reject(new Error(`the turn did not end in 120 s; events: ${seen.join(" ")}`)), 120_000);
	try { await done.promise; } finally { clearTimeout(limit); socket.close(); }
}
let calls = 0;
async function cell(code: string): Promise<string> {
	const file = join(probe, `answer-${++calls}.json`);
	await turn(`ZGW_TEST_TOOL ${JSON.stringify({ name: "eval", id: `call_e2e_${calls}`, args: { language: "js", summary: "e2e", code: `await new (Object.getPrototypeOf(async function () {}).constructor)("tool", Buffer.from("${Buffer.from(`const answer = await (async () => { ${code} })().catch((error) => ({ text: "ERROR " + error })); await Bun.write(${JSON.stringify(file)}, JSON.stringify(answer ?? {}));`).toString("hex")}", "hex").toString())(tool);` } })}`);
	return await until("the answer of the cell", () => existsSync(file) && readFileSync(file, "utf8"));
}
const slashes = (path: string) => path.replaceAll("\\", "/");
interface Started { readonly id: string; readonly pids: readonly number[]; readonly ticks: string; readonly keeper: number; readonly consoles: readonly number[] }
/** A background command of main: it counts into a file and has a detached child and a detached grandchild without a parent. */
async function command(name: string): Promise<Started> {
	const pids = join(probe, `${name}.pids`), ticks = join(probe, `${name}.ticks`);
	const text = `"${slashes(process.execPath)}" "${slashes(join(base, "tree/test/fixtures/windows-heavy-tree.ts"))}" root "${slashes(pids)}" & i=0; while :; do i=$((i+1)); echo $i >> "${slashes(ticks)}"; sleep 0.2; done`;
	const answer = await cell(`return await tool.bash({ command: ${JSON.stringify(text)}, run_in_background: true });`);
	const id = /bash_\d+/.exec(answer)?.[0];
	if (id === undefined) throw new Error(`no background command: ${clean(answer).slice(0, 400)}`);
	const tree = await until("the pids of the tree", () => existsSync(pids) && readFileSync(pids, "utf8").startsWith("[") && JSON.parse(readFileSync(pids, "utf8")) as number[]);
	await until("ticks", () => existsSync(ticks) && count(ticks).length > 3);
	const keeper = readdirSync(join(home, "run/keepers")).filter((file) => file.endsWith(".keeper")).map((file) => Number.parseInt(file, 10)).filter(alive).at(-1)!;
	const consoles = windowsKernel().processes().filter((entry) => entry.parent === keeper && entry.name.toLowerCase() === "conhost.exe").map((entry) => entry.pid);
	return { id, pids: tree, ticks, keeper, consoles };
}
const count = (file: string) => readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map(Number);
const left = (started: Started) => ({ command: alive(started.pids[0]!), child: alive(started.pids[1]!), grandchild: alive(started.pids[2]!), consoles: started.consoles.filter(alive).length });
const tidy = (started: Started) => { for (const pid of [...started.pids, ...started.consoles]) if (alive(pid)) process.kill(pid, "SIGKILL"); };
const kill = async (started: Started) => { const at = Date.now(); await cell(`return await tool.kill_bash({ bash_id: ${JSON.stringify(started.id)} });`); return Date.now() - at; };
function folder(): string {
	const keepers = join(home, "run/keepers");
	try {
		renameSync(keepers, `${keepers}-moved`);
		renameSync(`${keepers}-moved`, keepers);
		return "free";
	} catch (error) {
		return `locked (${(error as NodeJS.ErrnoException).code})`;
	}
}
interface State { readonly id: string; readonly to: string; readonly phase: string; readonly result: { readonly ok: boolean; readonly message: string } | null }
const state = () => existsSync(join(home, "update/state.json")) ? JSON.parse(readFileSync(join(home, "update/state.json"), "utf8")) as State : null;
const copies = () => existsSync(join(home, "data/backups")) ? readdirSync(join(home, "data/backups")).length : 0;
const ask = async () => {
	const answer = await fetch(`http://127.0.0.1:${PORT}/api/update`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: "latest", force: true, confirmSchema: false, origin: "cli" }), signal: AbortSignal.timeout(30_000) }).catch(() => null);
	return answer === null ? null : { status: answer.status, ...await answer.json() as { code?: string; message?: string; id?: string } };
};
const finished = (id: string) => until("the update has a result", () => { const now = state(); return now?.id === id && now.result !== null && now; }, 300);
const updaterRuns = () => {
	const saved = JSON.parse(readFileSync(join(home, "run/supervisor-services.json"), "utf8")) as { services: { spec: { name: string }; process: { pid: number } | null }[] };
	const pid = saved.services.find((service) => service.spec.name === "updater")?.process?.pid;
	return pid !== undefined && alive(pid);
};

const before = new Set(windowsKernel().processes().map((entry) => entry.pid));
const model = { baseUrl: `http://127.0.0.1:${MODEL_PORT}/v1`, api: "openai-completions", apiKey: "fake", models: [{ id: "fake-1", reasoning: true }] };
writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { fake: model } }));
writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fake", defaultModel: "fake-1", permissionPreset: "full-access", disabledBuiltinExtensions: ["mcp"] }));
writeFileSync(join(agent, "auth.json"), JSON.stringify({ fake: { type: "api_key", key: "canonical-key" } }));
writeFileSync(join(user, ".omo", "omo.json"), JSON.stringify({ memory: { enabled: false } }));
writeFileSync(join(home, "language"), "en\n");
writeFileSync(join(home, "config.env"), `ZGW_PORT=${PORT}\nZGW_OMO_PORT=18703\nZGW_OMO_PERMISSION_PRESET=full-access\nZIGMINI_UPDATE_SOURCE=${join(base, "source.tgz")}\nZIGMINI_ENGINE_ARTIFACT=${env.ZIGMINI_ENGINE_ARTIFACT}\n`);
const fake = Bun.spawn([process.execPath, join(base, "tree/test/fixtures/fake-model.ts")], { env: { ...env, FAKE_MODEL_PORT: String(MODEL_PORT), FAKE_MODEL_LOG: join(base, "fake-model.jsonl") }, stdin: "ignore", stdout: "ignore", stderr: "ignore", windowsHide: true });
const started: Started[] = [];
const begin = async (name: string) => { const one = await command(name); started.push(one); return one; };
let failed = false;
try {
	const installed = existsSync(join(base, "bun/install/global/node_modules/zigmini/package.json"));
	const add = Bun.spawn(installed ? [process.execPath, "--version"] : [process.execPath, "add", "-g", join(base, "old.tgz")], { env, cwd: user, stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
	const said = await new Response(add.stderr).text();
	if (await add.exited !== 0) throw new Error(`bun add: ${said}`);
	// The consent prompt of a test home that is deleted at the end, as scripts/fresh-install-check.ts answers it.
	await cli(["consent"], "동의\n");
	if (!installed && await cli(["setup", "--non-interactive", "--accept-license", "--no-open"]) !== 0) throw new Error("setup");
	await cli(["start"]);
	await ready();

	const a = await begin("old-kill");
	const slow = await kill(a);
	say("OLD agent stops the command (833)", { left: left(a), ms: slow });
	tidy(a);
	const b = await begin("old-stop");
	await cli(["stop"]);
	say("OLD zigmini stop (834)", { left: left(b), keepersFolder: folder() });
	tidy(b);
	await Bun.sleep(500);
	say("OLD after the leftovers were ended", { keepersFolder: folder() });

	copyFileSync(join(base, "new.tgz"), join(base, "source.tgz"));
	await cli(["start"]);
	await ready();
	const c = await begin("through-first-update");
	const first = await ask();
	say("UPDATE 1 asked, old -> new", first);
	const one = await finished(first!.id!);
	say("UPDATE 1 result", { ok: one.result!.ok, message: one.result!.message, helperStillRuns: updaterRuns() });
	copyFileSync(join(base, "next.tgz"), join(base, "source.tgz"));
	const had = copies();
	say("NEW asked again at once (835)", { answer: await ask(), helperRuns: updaterRuns(), record: state()!.result!.ok, addedCopies: copies() - had });
	await cli(["restart", "gateway"]);
	await until("the gateway answers again", async () => await health() !== null, 60);
	say("NEW asked again after a gateway restart (835)", { answer: await ask(), helperRuns: updaterRuns(), record: state()!.id === one.id && state()!.result!.ok, addedCopies: copies() - had });
	await ready();
	const d = await begin("through-second-update");
	let refused = 0;
	const second = await until("the second update is accepted", async () => {
		const answer = await ask();
		if (answer?.status === 202) return answer;
		if (answer !== null) {
			refused++;
			if (answer.code !== "in_progress" || copies() !== had || state()!.id !== one.id) throw new Error(`refused another way: ${JSON.stringify(answer)}`);
		}
		await Bun.sleep(1000);
		return undefined;
	}, 240);
	say("NEW accepted after the helper ended (835)", { refusedBefore: refused, answer: second.status });
	const two = await finished(second.id!);
	say("UPDATE 2 result, new -> next", { ok: two.result!.ok, message: two.result!.message });
	await ready();
	for (const [name, each] of [["started by the old version", c], ["started by the new version", d]] as const) {
		const at = count(each.ticks).length;
		await until("more ticks", () => count(each.ticks).length > at + 3);
		const seen = count(each.ticks);
		say(`command ${name} went on through the updates`, { ticks: seen.length, unbroken: seen.every((value, index) => value === index + 1), samePids: each.pids.every(alive) });
	}
	say("agent stops the command that the old version started", { ms: await kill(c), left: left(c) });
	tidy(c);
	say("NEW agent stops the command (833), two engines later", { ms: await kill(d), left: left(d) });
	const e = await begin("new-stop");
	await cli(["stop"]);
	say("NEW zigmini stop (834)", { left: left(e), keeper: alive(e.keeper), keepersFolder: folder(), files: readdirSync(join(home, "run/keepers")) });
} catch (error) {
	failed = true;
	say("FAILED", error instanceof Error ? `${error.message}\n${error.stack}` : String(error));
	for (const log of ["supervisor.log", "gateway.log", "bridge.log", "updater.log"]) if (existsSync(join(home, "logs", log))) say(`-- ${log}`, readFileSync(join(home, "logs", log), "utf8").slice(-1500));
} finally {
	await cli(["stop", "--uninstall"]);
	for (const each of started) tidy(each);
	fake.kill();
	await fake.exited;
	await Bun.sleep(1000);
	const mine = windowsKernel().processes().filter((entry) => !before.has(entry.pid) && /^(bun|conhost|bash|sh|sleep|node|omo)\.exe$/i.test(entry.name) && entry.pid !== process.pid);
	say("processes that were not there before", mine);
	say(failed ? "E2E FAILED" : "E2E DONE");
	process.exit(failed ? 1 : 0);
}
