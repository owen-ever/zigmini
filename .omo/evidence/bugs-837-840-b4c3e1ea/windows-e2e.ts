import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Work b4c3e1ea, on the Windows PC only: `bun windows-e2e.ts <folder> [idle]`; with `idle` nothing runs while the update is made. The folder holds old.tgz (dev e14ce1b9c), new.tgz, engine-old.tar.gz
// (0.0.1-beta, 47db5ff7), engine-new.tar.gz (0.0.2-beta), update-install.ts and tree/ (the new source with its test fixtures). A real install
// in a user folder of its own: first the old code shows the bugs, then a real update, then the new code. The ports stand in config.env
// only; the terminal names a decoy port, so no command of the old code can reach another install on 8700.
const base = process.argv[2]!, idle = process.argv[3] === "idle";
const { windowsKernel } = await import(pathToFileURL(join(base, "tree/src/runtime/windows-kernel.ts")).href);
const user = join(base, "user"), home = join(user, ".zigmini"), probe = join(base, "probe"), agent = join(user, ".omo", "agent"), temp = join(base, "tmp");
const root = join(base, "bun/install/global/node_modules/zigmini");
const PORT = 18700, OTHER = 18720, DECOY = 18709, MODEL_PORT = 18790, BRIDGE = 18703, APP = 18701, OTHER_APP = 18731;
for (const dir of [home, probe, agent, temp, join(user, "AppData", "Roaming"), join(user, "AppData", "Local")]) mkdirSync(dir, { recursive: true });
const env: Record<string, string> = {
	...Object.fromEntries(Object.entries(process.env as Record<string, string>).filter(([key]) => !/^(ZGW|ZIGMINI|OMO|SENPI|PI)_/.test(key))),
	USERPROFILE: user, HOME: user, APPDATA: join(user, "AppData", "Roaming"), LOCALAPPDATA: join(user, "AppData", "Local"), TEMP: temp, TMP: temp,
	BUN_INSTALL: join(base, "bun"), BUN_INSTALL_CACHE_DIR: join(base, "cache"), ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "dev.zgwtest.b4c3e1ea.e2e", ZGW_PORT: String(DECOY),
	// The old setup writes the bridge of the terminal's port into the first slot (bug 838), and the update then takes the next port: on this PC
	// that one belongs to the operator's install.
	ZGW_OMO_PORT: String(BRIDGE),
	// Setup of the old code writes this one, or 8701 without it, into config.env.
	ZGW_LAN_PORT: String(APP),
};
const clean = (text: string) => text.replaceAll(base, "<e2e>").replaceAll(base.replaceAll("\\", "/"), "<e2e>").replaceAll(base.replaceAll("\\", "\\\\"), "<e2e>");
const say = (step: string, data: unknown = "") => console.log(clean(`${new Date().toISOString().slice(11, 19)} ${step} ${typeof data === "string" ? data : JSON.stringify(data)}`));

const decoyAsked: string[] = [];
const decoy = Bun.serve({ hostname: "127.0.0.1", port: DECOY, fetch: (request) => {
	decoyAsked.push(`${request.method} ${new URL(request.url).pathname}`);
	return new URL(request.url).pathname === "/api/health" ? Response.json({ ok: true, omo: "ready", voice: "off" }) : Response.json({ ok: false, code: "decoy", message: "decoy" }, { status: 404 });
} });
async function run(args: readonly string[], input = "", extra: Record<string, string> = {}) {
	decoyAsked.length = 0;
	const proc = Bun.spawn([process.execPath, ...args], { env: { ...env, ...extra }, cwd: user, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe", windowsHide: true });
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	return { code: await proc.exited, text: `${out}${err}`.trim(), decoy: [...new Set(decoyAsked)] };
}
const cli = async (label: string, args: readonly string[], input = "") => {
	const { code, text, decoy: asked } = await run([join(root, "src/cli/main.ts"), ...args], input);
	say(`${label} zigmini ${args.join(" ")}: exit ${code}`, { askedDecoy: asked, says: [...new Set(text.match(/127\.0\.0\.1:\d+/g) ?? [])], last: text.split(/\r?\n/).slice(-2).join(" | ").slice(0, 260) });
	return { code, text, asked };
};
async function until<T>(what: string, read: () => T | undefined | false | null | Promise<T | undefined | false | null>, seconds = 60): Promise<T> {
	for (const end = Date.now() + seconds * 1000; Date.now() < end; await Bun.sleep(100)) {
		const value = await read();
		if (value !== undefined && value !== false && value !== null) return value;
	}
	throw new Error(`not in ${seconds} s: ${what}`);
}
const alive = (pid: number) => windowsKernel().process(pid) !== null;
const health = async (port: number) => await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(3000) }).then((answer) => answer.json(), () => null) as { omo?: string } | null;
const ready = (port = PORT) => until(`gateway and engine ready on ${port}`, async () => (await health(port))?.omo === "ready", 180);

async function turn(text: string, port = PORT): Promise<void> {
	const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
	const done = Promise.withResolvers<void>();
	let asked = false;
	const seen: string[] = [];
	socket.onmessage = ({ data }) => {
		const event = JSON.parse(String(data)) as { type: string; conv?: string };
		seen.push(event.type);
		if (event.type.includes("error") || event.type.includes("rejected")) say("event", String(data).slice(0, 400));
		if (event.type === "state.snapshot" && !asked) {
			asked = true;
			socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
		} else if (asked && event.type === "turn.completed" && event.conv === "main") done.resolve();
	};
	socket.onerror = () => done.reject(new Error("web socket"));
	socket.onopen = () => socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
	const limit = setTimeout(() => done.reject(new Error(`the turn did not end in 120 s; events: ${seen.join(" ")}`)), 120_000);
	try { await done.promise; } finally { clearTimeout(limit); socket.close(); }
}
let calls = 0;
/** Runs JavaScript in the eval tool of the real engine. The code goes in as hex, so the engine checks only what the cell itself calls. */
async function cell(code: string, port = PORT): Promise<string> {
	const file = join(probe, `answer-${++calls}.json`);
	await turn(`ZGW_TEST_TOOL ${JSON.stringify({ name: "eval", id: `call_e2e_${calls}`, args: { language: "js", summary: "e2e", code: `await new (Object.getPrototypeOf(async function () {}).constructor)("tool", Buffer.from("${Buffer.from(`const answer = await (async () => { ${code} })().catch((error) => ({ text: "ERROR " + error })); await Bun.write(${JSON.stringify(file)}, JSON.stringify(answer ?? {}));`).toString("hex")}", "hex").toString())(tool);` } })}`, port);
	return await until("the answer of the cell", () => existsSync(file) && readFileSync(file, "utf8"));
}
const slashes = (path: string) => path.replaceAll("\\", "/");

/** Bug 836: long Korean text in quotes, as a report or a commit message carries it. */
async function korean(label: string): Promise<void> {
	const answer = JSON.parse(await cell(`const said = {};
		for (const length of [100, 300, 320, 400, 511, 600, 5000, 20000, 33000, 40000, 60000]) said[length + " letters"] = (await tool.bash({ command: 'printf %s "' + "가".repeat(length) + '/x" | wc -c' }).then((result) => result.text.trim(), (error) => String(error?.message ?? error))).slice(-200).replace(/가{9,}/g, "<long>");
		for (const count of [31, 35, 63]) said[count + " files"] = (await tool.bash({ command: 'FILES="' + Array.from({ length: count }, (_, index) => "test/unit/heavy-slot-windows-" + index + ".test.ts").join(" ") + '"; echo $FILES | wc -w' }).then((result) => result.text.trim(), (error) => String(error?.message ?? error))).slice(-200);
		return said;`)) as Record<string, string>;
	say(`${label} quoted Korean text in bash (836)`, Object.fromEntries(Object.entries(answer).map(([name, text]) => {
		const refusal = /the lookup failed with \w+\. Nothing was run/.exec(text)?.[0];
		return [name, refusal !== undefined ? `REFUSED: ${refusal}` : /^\d+$/.test(text) ? `ran: ${text}` : `not refused, the shell says: ${text.slice(0, 120)}`];
	})));
}

interface Started { readonly pids: readonly number[]; readonly ticks: string }
/** A background command of main that counts into a file, with a detached child and a detached grandchild. */
async function command(name: string): Promise<Started> {
	const pids = join(probe, `${name}.pids`), ticks = join(probe, `${name}.ticks`);
	const text = `"${slashes(process.execPath)}" "${slashes(join(base, "tree/test/fixtures/windows-heavy-tree.ts"))}" root "${slashes(pids)}" & i=0; while :; do i=$((i+1)); echo $i >> "${slashes(ticks)}"; sleep 0.2; done`;
	const answer = await cell(`return await tool.bash({ command: ${JSON.stringify(text)}, run_in_background: true });`);
	if (!/bash_\d+/.test(answer)) throw new Error(`no background command: ${clean(answer).slice(0, 400)}`);
	const tree = await until("the pids of the tree", () => existsSync(pids) && readFileSync(pids, "utf8").startsWith("[") && JSON.parse(readFileSync(pids, "utf8")) as number[]);
	await until("ticks", () => existsSync(ticks) && count(ticks).length > 3);
	return { pids: tree, ticks };
}
const count = (file: string) => readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map(Number);
async function goesOn(label: string, each: Started): Promise<void> {
	const at = count(each.ticks).length;
	await until("more ticks", () => count(each.ticks).length > at + 3);
	const seen = count(each.ticks);
	say(`${label} the background command goes on`, { ticks: seen.length, unbroken: seen.every((value, index) => value === index + 1), samePids: each.pids.every(alive) });
}
interface Saved { readonly services: { spec: { name: string; env: Record<string, string> }; process: { pid: number } | null }[] }
const saved = () => (JSON.parse(readFileSync(join(home, "run/supervisor-services.json"), "utf8")) as Saved).services;
const service = (name: "bridge" | "gateway") => saved().find((entry) => entry.process !== null && alive(entry.process.pid) && (name === "gateway" ? entry.spec.name === name : entry.spec.name.startsWith(name)));
const now = async () => ({ gateway: { pid: service("gateway")?.process?.pid, savedPort: service("gateway")?.spec.env.ZGW_PORT }, bridge: { pid: service("bridge")?.process?.pid, savedPort: service("bridge")?.spec.env.ZGW_PORT },
	answers: { [PORT]: await health(PORT) !== null, [OTHER]: await health(OTHER) !== null } });
const engine = () => ({ id: (JSON.parse(readFileSync(join(home, "omo/current/engine.json"), "utf8")) as { id: string }).id, artifact: (JSON.parse(readFileSync(join(home, "omo/current/zigmini-artifact.json"), "utf8")) as { artifact: string }).artifact.slice(0, 8), folders: readdirSync(join(home, "omo")) });

/** The ports the Start menu entry opens. */
const menu = () => readdirSync(join(user, "AppData", "Roaming"), { recursive: true }).map(String).filter((name) => /\.(url|lnk|cmd)$/i.test(name))
	.flatMap((name) => readFileSync(join(user, "AppData", "Roaming", name), "latin1").match(/127\.0\.0\.1:\d+/g) ?? []);

const phone = { "user-agent": "zigmini-android/qa", "content-type": "application/json" };
let credential: string | null = null;
const call = async (port: number, path: string, init: RequestInit = {}) => await fetch(`http://127.0.0.1:${port}${path}`, { ...init, signal: AbortSignal.timeout(20_000) })
	.then(async (answer) => ({ status: answer.status, body: await answer.json().catch(() => null) as Record<string, unknown> | null }), (error) => ({ status: 0, body: { error: String(error).slice(0, 80) } as Record<string, unknown> }));
async function enroll(label: string): Promise<void> {
	const minted = await call(PORT, "/api/enroll/tokens", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ createdBy: "qa" }) });
	const traded = await call(APP, "/api/enroll/exchange", { method: "POST", headers: phone, body: JSON.stringify({ token: minted.body?.token, deviceName: "qa", model: "qa" }) });
	credential = typeof traded.body?.credential === "string" ? traded.body.credential : null;
	say(`${label} a phone is enrolled`, { token: minted.status, exchange: traded.status, credential: credential !== null, ...(traded.status === 0 ? traded.body : {}) });
}
const phoneWorks = async (label: string) => say(`${label} the enrolled phone is let in`, { status: (await call(APP, "/api/gateway", { headers: { ...phone, authorization: `Bearer ${credential}` } })).status });

/** Bug 838: a second setup of an install with a chosen access method; the terminal names another app port than config.env. */
async function setupAgain(label: string, artifact: string): Promise<void> {
	configure(PORT, artifact);
	const again = await run([join(root, "src/cli/main.ts"), "setup", "--non-interactive", "--accept-license", "--no-open"], "", { ZIGMINI_ENGINE_ARTIFACT: join(base, artifact), ZGW_LAN_PORT: String(OTHER_APP) });
	say(`${label} zigmini setup again: exit ${again.code} (838)`, { askedDecoy: again.decoy, says: [...new Set(again.text.match(/127\.0\.0\.1:\d+/g) ?? [])], appPort: /^ZGW_LAN_PORT=(.*)$/m.exec(readFileSync(join(home, "config.env"), "utf8"))?.[1], wanted: APP });
	configure(PORT, artifact);
	await cli(label, ["start"]);
	await ready();
}

const lines = (port: number, artifact: string) => [`ZGW_PORT=${port}`, `ZGW_OMO_PORT=${BRIDGE}`, `ZGW_LAN_PORT=${APP}`, "ZGW_LAN_HOST=0.0.0.0", "ZGW_OMO_PERMISSION_PRESET=full-access", `ZIGMINI_UPDATE_SOURCE=${join(base, "source.tgz")}`, `ZIGMINI_ENGINE_ARTIFACT=${join(base, artifact)}`];
const configure = (port: number, artifact: string, more: readonly string[] = []) => writeFileSync(join(home, "config.env"), `${[...lines(port, artifact), ...more].join("\n")}\n`);

/** Bug 840: the web port changes in config.env, then `zigmini restart`. */
async function restarts(label: string, artifact: string): Promise<void> {
	configure(OTHER, artifact);
	say(`${label} config.env says ${OTHER} (840)`, await now());
	await cli(label, ["restart"]);
	say(`${label} after zigmini restart (840)`, await now());
	configure(PORT, artifact);
	await cli(label, ["start"]);
	await ready();
}

/** Bug 837: the update helper cannot start. The supervisor is gone while the gateway lives, or a line of config.env is broken. */
async function failedRequest(label: string, artifact: string): Promise<void> {
	const folder = join(home, "update"), copies = () => existsSync(join(home, "data/backups")) ? readdirSync(join(home, "data/backups")).length : 0;
	mkdirSync(folder, { recursive: true });
	if (!existsSync(join(folder, "state.json"))) {
		// Odd spacing on purpose: only the same bytes may come back.
		writeFileSync(join(folder, "state.json"), `{"id":"uOLD",  "from":"1.0.0","to":"1.0.1","phase":"done","at":"2026-12-25T00:00:00.000Z","result":{"ok":true,"from":"1.0.0","to":"1.0.1","rolledBack":false,"logPath":"","message":"Updated to 1.0.1","omo":"ready","finishedAt":"2026-12-25T00:00:00.000Z"}}`);
		writeFileSync(join(folder, "request.json"), `{"id":"uOLD"  }`);
	}
	const bytes = () => ["state.json", "request.json"].map((name) => existsSync(join(folder, name)) ? readFileSync(join(folder, name), "utf8") : null);
	const kept = bytes(), had = copies();
	const ask = async (how: string) => {
		const at = copies();
		const answer = await fetch(`http://127.0.0.1:${PORT}/api/update`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: "latest", force: true, confirmSchema: true }), signal: AbortSignal.timeout(120_000) });
		say(`${label} the helper cannot start: ${how} (837)`, { status: answer.status, ...await answer.json() as object, sameBytes: bytes().map((text, index) => text === kept[index]), copiesAdded: copies() - at, files: readdirSync(folder).filter((name) => !name.endsWith(".log")).sort() });
		["state.json", "request.json"].forEach((name, index) => { if (kept[index] !== null) writeFileSync(join(folder, name), kept[index]!); });
	};
	configure(PORT, artifact, ["THIS LINE IS BROKEN"]);
	await ask("broken line in config.env");
	const doctor = await cli(label, ["doctor"]);
	say(`${label} doctor with a broken line goes on (838)`, { lines: doctor.text.split(/\r?\n/).length });
	const refused = await cli(label, ["restart"]);
	say(`${label} restart with a broken line refuses (838)`, { exit: refused.code, stillAnswers: await health(PORT) !== null });
	configure(PORT, artifact);
	const supervisor = (JSON.parse(readFileSync(join(home, "run/supervisor.json"), "utf8")) as { pid: number }).pid;
	process.kill(supervisor, "SIGKILL");
	await until("the supervisor is gone", () => !alive(supervisor));
	await ask("the supervisor is gone");
	await cli(label, ["start"]);
	await ready();
	say(`${label} copies added in all (837)`, copies() - had);
}

const before = new Set(windowsKernel().processes().map((entry: { pid: number }) => entry.pid));
const model = { baseUrl: `http://127.0.0.1:${MODEL_PORT}/v1`, api: "openai-completions", apiKey: "fake", models: [{ id: "fake-1", reasoning: true }] };
writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { fake: model } }));
writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fake", defaultModel: "fake-1", permissionPreset: "full-access", disabledBuiltinExtensions: ["mcp"] }));
writeFileSync(join(agent, "auth.json"), JSON.stringify({ fake: { type: "api_key", key: "canonical-key" } }));
writeFileSync(join(user, ".omo", "omo.json"), JSON.stringify({ memory: { enabled: false } }));
writeFileSync(join(home, "language"), "en\n");
writeFileSync(join(home, "access.json"), `{"choice":"domain","url":"https://zgw-test.example.com"}\n`);
configure(PORT, "engine-old.tar.gz");
copyFileSync(join(base, "new.tgz"), join(base, "source.tgz"));
const fake = Bun.spawn([process.execPath, join(base, "tree/test/fixtures/fake-model.ts")], { env: { ...env, FAKE_MODEL_PORT: String(MODEL_PORT), FAKE_MODEL_LOG: join(base, "fake-model.jsonl") }, stdin: "ignore", stdout: "ignore", stderr: "ignore", windowsHide: true });
const started: Started[] = [];
let failed = false;
try {
	const add = await run(["add", "-g", join(base, "old.tgz")]);
	if (add.code !== 0) throw new Error(`bun add: ${add.text}`);
	// The consent prompt of a test home that is deleted at the end, as scripts/fresh-install-check.ts answers it.
	await run([join(root, "src/cli/main.ts"), "consent"], "동의\n");
	const setup = await run([join(root, "src/cli/main.ts"), "setup", "--non-interactive", "--accept-license", "--no-open"], "", { ZIGMINI_ENGINE_ARTIFACT: join(base, "engine-old.tar.gz") });
	say(`OLD zigmini setup: exit ${setup.code}`, { askedDecoy: setup.decoy, says: [...new Set(setup.text.match(/127\.0\.0\.1:\d+/g) ?? [])] });
	if (setup.code !== 0) throw new Error(setup.text.slice(-600));
	await ready();
	say("OLD installed", { version: (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string }).version, engine: engine() });
	for (const args of [["start"], ["status"], ["doctor"]]) await cli("OLD", args);
	await enroll("OLD");
	await phoneWorks("OLD");
	await korean("OLD");
	await setupAgain("OLD", "engine-old.tar.gz");
	await restarts("OLD", "engine-old.tar.gz");
	await failedRequest("OLD", "engine-old.tar.gz");

	// The rehearsal of the operator's install: the same file, the same order, and a config.env without the two test lines.
	writeFileSync(join(home, "config.env"), `${lines(PORT, "engine-old.tar.gz").slice(0, 5).join("\n")}\n`);
	await cli("OLD", ["start"]);
	await ready();
	const through = idle ? null : await command("through-the-update");
	if (through !== null) started.push(through);
	const update = await run([join(base, "update-install.ts"), root, join(base, "new.tgz"), join(base, "engine-new.tar.gz")]);
	say(`UPDATE exit ${update.code}`, { askedDecoy: update.decoy });
	console.log(clean(update.text));
	if (update.code !== 0) throw new Error("update");
	say("NEW installed", { version: (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string }).version, engine: engine() });
	if (through !== null) await goesOn("NEW after the update", through);
	await phoneWorks("NEW");
	await korean("NEW");

	configure(PORT, "engine-new.tar.gz");
	await until("the helper of the update has ended", () => !saved().some((entry) => entry.spec.name === "updater" && entry.process !== null && alive(entry.process.pid)), 240);
	for (const args of [["start"], ["status"], ["doctor"], ["update"], ["pair"], ["rotate-main"]]) await cli("NEW", args);
	await setupAgain("NEW", "engine-new.tar.gz");
	const beside = await command("beside-the-restarts");
	started.push(beside);
	const kept = await now();
	configure(OTHER, "engine-new.tar.gz");
	await cli("NEW", ["restart", "gateway"]);
	const gatewayOnly = await now();
	say("NEW restart gateway alone (840)", { ...gatewayOnly, sameBridge: gatewayOnly.bridge.pid === kept.bridge.pid, menu: menu() });
	await goesOn("NEW after restart gateway", beside);
	configure(PORT, "engine-new.tar.gz");
	await cli("NEW", ["restart", "gateway"]);
	await ready();
	const back = await now();
	say("NEW and back (840)", { ...back, sameBridge: back.bridge.pid === kept.bridge.pid, menu: menu() });
	await cli("NEW", ["restart", "gateway"]);
	const same = await now();
	say("NEW restart gateway without a change", { newGateway: same.gateway.pid !== back.gateway.pid, sameBridge: same.bridge.pid === kept.bridge.pid });
	copyFileSync(join(base, "next.tgz"), join(base, "source.tgz"));
	await failedRequest("NEW", "engine-new.tar.gz");
	const retry = await call(PORT, "/api/update", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: "latest", force: true, confirmSchema: true }) });
	const retried = retry.status !== 202 ? null : await until("the update after the failed ones", () => { const state = JSON.parse(readFileSync(join(home, "update/state.json"), "utf8")) as { id: string; result: { ok: boolean; message: string } | null }; return state.id === retry.body?.id && state.result; }, 300);
	say("NEW the same request works once the cause is gone (837)", { status: retry.status, result: retried === null ? retry.body : { ok: retried.ok, message: retried.message } });
	await ready();
	await until("the helper of the second update has ended", () => !saved().some((entry) => entry.spec.name === "updater" && entry.process !== null && alive(entry.process.pid)), 240);
	await restarts("NEW", "engine-new.tar.gz");
	await cli("NEW", ["stop"]);
	say("NEW stop", { commandsLeft: beside.pids.filter(alive).length });
} catch (error) {
	failed = true;
	say("FAILED", error instanceof Error ? `${error.message}\n${error.stack}` : String(error));
	for (const log of ["supervisor.log", "gateway.log", "bridge.log", "bridge-b.log", "updater.log"]) if (existsSync(join(home, "logs", log))) say(`-- ${log}`, readFileSync(join(home, "logs", log), "utf8").slice(-1500));
} finally {
	await cli("END", ["stop", "--uninstall"]);
	for (const { pids } of started) for (const pid of pids) if (alive(pid)) process.kill(pid, "SIGKILL");
	fake.kill();
	await fake.exited;
	await decoy.stop(true);
	await Bun.sleep(1000);
	const mine = windowsKernel().processes().filter((entry: { pid: number; name: string }) => !before.has(entry.pid) && /^(bun|conhost|bash|sh|sleep|node|omo)\.exe$/i.test(entry.name) && entry.pid !== process.pid) as { pid: number; parent: number; name: string }[];
	say("processes that were not there before", mine);
	for (const { pid, parent, name } of mine) if (name.toLowerCase() === "conhost.exe" && !alive(parent)) process.kill(pid, "SIGKILL");
	say(failed ? "E2E FAILED" : "E2E DONE");
	process.exit(failed ? 1 : 0);
}
