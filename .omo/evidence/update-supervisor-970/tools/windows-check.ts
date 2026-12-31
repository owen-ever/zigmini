// Bug 970 check on the Windows test PC, in an install of its own (work 827bae42). Runs with the copy of Bun in <T>\bun\bin.
// It never runs `zigmini start`, `setup` without --engine-only, `doctor --fix`, `install-command`, `pair` or `stop --uninstall`: those write the
// user PATH, the firewall rule or the menu, which the install in real use shares.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const T = process.env.ZGW970_ROOT!;
const REAL = process.env.ZGW970_REAL_PROFILE!;
const GIT = process.env.ZGW970_GIT!;
const home = join(T, "home"), profile = join(T, "profile"), bunRoot = join(T, "bun"), agent = join(profile, ".omo", "agent");
const bun = join(bunRoot, "bin", "bun.exe"), pkg = join(bunRoot, "install", "global", "node_modules", "zigmini"), cli = join(pkg, "src", "cli", "main.ts");
const PORT = 28700, BRIDGE = 28990, MODEL = 28994, PREFIX = "com.zigmini-test-970";
const system = process.env.SystemRoot ?? "C:\\Windows";
const PATH = [join(bunRoot, "bin"), join(GIT, "cmd"), join(system, "System32"), join(system, "System32", "WindowsPowerShell", "v1.0")].join(";");
const kept = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(ZGW|ZIGMINI|OMO|SENPI|PI|BUN|XDG)_/i.test(key) && !/^path$/i.test(key)));
const env: Record<string, string> = { ...kept as Record<string, string>, HOME: profile, USERPROFILE: profile, APPDATA: join(profile, "AppData", "Roaming"), LOCALAPPDATA: join(profile, "AppData", "Local"),
	TEMP: join(T, "tmp"), TMP: join(T, "tmp"), PATH, ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: PREFIX, BUN_INSTALL: bunRoot, BUN_INSTALL_GLOBAL_DIR: join(bunRoot, "install", "global"),
	BUN_INSTALL_BIN: join(bunRoot, "bin"), BUN_INSTALL_CACHE_DIR: join(bunRoot, "install", "cache") };

/** The agreed check right before every step: home, port, launchd prefix and Bun folder must differ from the install in use. */
function guard(): void {
	console.log(`GUARD home=${home.replace(REAL, "%REAL%")} port=${PORT} prefix=${PREFIX} bun=${bunRoot.replace(REAL, "%REAL%")}`);
	const same = [home.toLowerCase() === join(REAL, ".zigmini").toLowerCase(), PORT === 8700 as number, BRIDGE === 18990 as number, PREFIX === "com.zigmini" as string, bunRoot.toLowerCase() === join(REAL, ".bun").toLowerCase(),
		!T.toLowerCase().startsWith(join(REAL, "zgw970").toLowerCase())];
	if (same.some(Boolean)) throw new Error(`isolation_failed:${same}`);
}

const hide = (text: string) => text.replaceAll(T, "<T>").replaceAll(T.replaceAll("\\", "\\\\"), "<T>").replaceAll(REAL, "%REAL%").replaceAll(REAL.replaceAll("\\", "\\\\"), "%REAL%");
async function run(args: string[], input = "", cwd = T): Promise<{ code: number; out: string }> {
	const child = Bun.spawn(args, { cwd, env, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe", windowsHide: true });
	const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	return { code: await child.exited, out: hide(out + err).trim() };
}
const show = ({ code, out }: { code: number; out: string }, lines = 40) => { console.log(out.split("\n").slice(-lines).join("\n")); console.log(`EXIT ${code}`); };
const json = (path: string) => existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
async function health(): Promise<string> {
	try {
		const answer = await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(4000) });
		const version = await fetch(`http://127.0.0.1:${PORT}/api/update/status`, { signal: AbortSignal.timeout(4000) }).then((res) => res.json()).catch(() => null) as { current?: string } | null;
		return `HTTP ${answer.status} omo=${(await answer.json() as { omo?: string }).omo} version=${version?.current}`;
	} catch (error) { return `no answer (${(error as Error).name})`; }
}
async function startTimes(pids: (number | null)[]): Promise<Record<string, string>> {
	const wanted = pids.filter((pid): pid is number => typeof pid === "number");
	if (wanted.length === 0) return {};
	const { out } = await run(["powershell", "-NoProfile", "-Command", `Get-Process -Id ${wanted.join(",")} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.StartTime.ToString('HH:mm:ss'))" }`]);
	return Object.fromEntries(out.split(/\r?\n/).filter(Boolean).map((line) => line.trim().split(" ") as [string, string]));
}
function config(target: string | null): void {
	const lines = { ZGW_PORT: PORT, ZGW_OMO_PORT: BRIDGE, ZGW_STT_PORT: 28787, ZGW_TTS_PORT: 28745, ZGW_OMO_AGENT_DIR: agent, OMO_HOME: join(profile, ".omo"), OMO_MEMORY_HOME: join(profile, ".omo", "memory"),
		SENPI_GIT_BASH_PATH: join(GIT, "bin", "bash.exe"), PATH, ...(target === null ? {} : { ZIGMINI_UPDATE_SOURCE: join(T, target) }) };
	writeFileSync(join(home, "config.env"), Object.entries(lines).map(([key, value]) => `${key}=${value}\n`).join(""));
}
async function state(): Promise<void> {
	const control = json(join(home, "run", "supervisor.json"));
	const services = (json(join(home, "run", "supervisor-services.json"))?.services ?? []) as { spec: { name: string }; process: { pid: number } | null; stopped: boolean }[];
	const times = await startTimes([control?.pid ?? null, ...services.map(({ process }) => process?.pid ?? null)]);
	console.log(`installed ${json(join(pkg, "package.json"))?.version} | health ${await health()}`);
	console.log(`supervisor pid=${control?.pid} started=${times[control?.pid] ?? "not running"} version=${control?.version ?? "(none written)"}`);
	for (const { spec, process, stopped } of services) console.log(`service ${spec.name} pid=${process?.pid ?? "-"} started=${times[process?.pid ?? ""] ?? "-"} stopped=${stopped}`);
	const update = json(join(home, "update", "state.json"));
	console.log(`update ${hide(JSON.stringify(update, null, 1))}`);
}

const [step, arg] = process.argv.slice(2);
guard();
switch (step) {
	case "prepare": {
		for (const dir of [join(home, "logs"), join(home, "run"), join(home, "data"), agent, join(profile, "AppData", "Roaming"), join(profile, "AppData", "Local"), join(T, "tmp")]) mkdirSync(dir, { recursive: true });
		writeFileSync(join(home, "language"), "ko\n");
		writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { fake: { baseUrl: `http://127.0.0.1:${MODEL}/v1`, api: "openai-completions", apiKey: "fake", models: [{ id: "fake-1", reasoning: true }] } } }));
		writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fake", defaultModel: "fake-1", disabledBuiltinExtensions: ["mcp"] }));
		writeFileSync(join(agent, "auth.json"), JSON.stringify({ fake: { type: "api_key", key: "fake" } }));
		config(null);
		break;
	}
	case "install": show(await run([bun, "add", "-g", join(T, arg!)]), 8); console.log(`installed ${json(join(pkg, "package.json"))?.version}`); break;
	case "license": show(await run([bun, "-e", `const { acceptEngineLicense } = await import(${JSON.stringify(join(pkg, "src", "engine", "install.ts"))}); await acceptEngineLicense(${JSON.stringify(home)}, "", { acceptLicense: true }); console.log("receipt written");`])); break;
	case "engine": show(await run([bun, cli, "setup", "--non-interactive", "--engine-only", "--accept-license"], "동의\n"), 12); break;
	case "target": config(arg!); show(await run([bun, cli, "restart", "gateway"]), 6); break;
	case "up": {
		show(await run([bun, "-e", `const { launchSupervisor } = await import(${JSON.stringify(join(pkg, "src", "supervisor", "launch.ts"))}); const { systemContext } = await import(${JSON.stringify(join(pkg, "src", "cli", "launchd.ts"))}); launchSupervisor(systemContext(), []);`]), 5);
		for (const end = Date.now() + 50_000; Date.now() < end && !(await health()).includes("omo=ready");) await Bun.sleep(1000);
		await state();
		break;
	}
	case "update": show(await run([bun, cli, "update", ...(arg ? [arg] : [])]), 25); break;
	case "restart": show(await run([bun, cli, "restart", arg!]), 6); break;
	case "stop": show(await run([bun, cli, "stop"]), 12); break;
	case "doctor": show(await run([bun, cli, "doctor"]), 60); break;
	case "state": await state(); break;
	case "logs": {
		const dir = join(home, "logs");
		for (const name of ["updater.log", "supervisor.log"]) if (existsSync(join(dir, name))) console.log(`--- ${name}\n${hide(readFileSync(join(dir, name), "utf8")).split("\n").slice(-Number(arg ?? 40)).join("\n")}`);
		for (const name of existsSync(join(home, "update")) ? readdirSync(join(home, "update")).filter((file) => file.endsWith(".log")) : []) console.log(`--- ${name}\n${hide(readFileSync(join(home, "update", name), "utf8")).split("\n").slice(-Number(arg ?? 40)).join("\n")}`);
		break;
	}
	/** Back to a first start on the same engine: what the last scenario left is moved aside with its conversations and usage. */
	case "reset": {
		const keep = join(T, "records", arg!);
		mkdirSync(keep, { recursive: true });
		for (const name of ["run", "data", "update", "generations", "logs", "sessions"]) if (existsSync(join(home, name))) (await import("node:fs")).renameSync(join(home, name), join(keep, name));
		for (const name of ["logs", "run", "data"]) mkdirSync(join(home, name), { recursive: true });
		rmSync(pkg, { recursive: true, force: true });
		config(null);
		break;
	}
	default: throw new Error(`unknown step ${step}`);
}
