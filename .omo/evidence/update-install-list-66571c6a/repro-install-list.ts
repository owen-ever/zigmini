// Symptom 2 of the 2.1.0-beta update failure on another Mac: a rollback leaves the global bun install list tangled, and
// the same update tried again keeps the old version. Runs the REAL update helper (runHelper of <src>) with the real
// `bun add -g` in an isolated BUN_INSTALL and HOME, against the public npm registry. Only the restart and the health
// probe are fakes: the first attempt fails like the handoff check did (an untouched failure), the second attempt succeeds.
// Usage: bun repro-install-list.ts <src dir of the gateway under test> <empty work dir> [from] [to]
// REPRO_SECOND_SRC=<src dir> runs the second attempt with another helper: the first attempt with the old helper leaves
// the tangled list an existing install already has, and the second one shows what the new helper does with it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [src, work, from = "2.0.0-beta", to = "2.1.0-beta"] = process.argv.slice(2) as [string, string, string?, string?];
const bunInstall = join(work, "bun");
const home = join(work, "home");
const zhome = join(work, "zhome");
for (const dir of [bunInstall, home, join(zhome, "data"), join(zhome, "omo")]) mkdirSync(dir, { recursive: true });
writeFileSync(join(zhome, "language"), "en\n");
writeFileSync(join(zhome, "data", "gateway.sqlite"), "live");
writeFileSync(join(zhome, "backup.sqlite"), "backup");
const env = { ...process.env, BUN_INSTALL: bunInstall, HOME: home };
const globalDir = join(bunInstall, "install", "global");
const packageRoot = join(globalDir, "node_modules", "zigmini");
const scrub = (text: string) => text.replaceAll(work, "<work>");

function installed(): string {
	try {
		return (JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as { version: string }).version;
	} catch {
		return "none";
	}
}

function listState(label: string): void {
	const lock = readFileSync(join(globalDir, "bun.lock"), "utf8");
	const deps = lock.split("\n").filter((line) => /^\s*"zigmini":\s*"/.test(line)).map((line) => scrub(line.trim()));
	const spec = (JSON.parse(readFileSync(join(globalDir, "package.json"), "utf8")) as { dependencies?: Record<string, string> }).dependencies?.zigmini;
	console.log(`STATE ${label}: installed=${installed()} package.json=${scrub(String(spec))} bun.lock dependency lines=${deps.length} ${JSON.stringify(deps)}`);
}

const setup = Bun.spawnSync([process.execPath, "add", "-g", `zigmini@${from}`], { env, stdout: "pipe", stderr: "pipe" });
console.log(`$ bun add -g zigmini@${from} -> ${setup.exitCode}`);
listState("installed from the registry");

const calls: string[] = [];

async function attempt(n: number, handoffFails: boolean, code = src) {
	const helper = await import(join(code, "update/helper.ts"));
	const cli = await import(join(code, "update/cli.ts"));
	const request = { id: `repro${n}`, from: installed(), to, source: `zigmini@${to}`, noticeChanged: false, engineChanged: false,
		backup: join(zhome, "backup.sqlite"), origin: "cli", requestedAt: new Date().toISOString() };
	const result = await helper.runHelper(request, {
		home: zhome, packageRoot, bunPath: process.execPath, bunInstall, registry: null, dataDir: join(zhome, "data"), omoCurrent: join(zhome, "omo", "current"),
		run: (args: readonly string[], cwd: string, extra: Record<string, string>) => cli.runCommand(args, cwd, { ...extra, HOME: home }),
		restart: async (target: string) => { calls.push(`restart ${target}`); return null; },
		stop: async (target: string) => { calls.push(`stop ${target}`); },
		start: async (target: string) => { calls.push(`start ${target}`); return null; },
		probe: async () => ({ status: 200, omo: "ready", version: installed() }),
		strategy: { name: "handoff", run: async () => handoffFails ? { untouched: true, message: "Check of the new generation (slot a) failed: Could not connect to slot a" } : null },
		sleep: (ms: number) => Bun.sleep(Math.min(ms, 10)),
		now: () => Date.now(),
		readyWaitMs: 2000,
	});
	console.log(`RESULT attempt ${n}: ok=${result.ok} rolledBack=${result.rolledBack} message=${scrub(result.message)}`);
	console.log(`SERVICE_CALLS attempt ${n}: ${JSON.stringify(calls.splice(0))}`);
	console.log(`DB attempt ${n}: ${readFileSync(join(zhome, "data", "gateway.sqlite"), "utf8")}`);
	console.log(scrub(readFileSync(result.logPath, "utf8")).trim().split("\n").map((line) => `LOG attempt ${n}: ${line.slice(25)}`).join("\n"));
	listState(`after attempt ${n}`);
	return result;
}

await attempt(1, true);
const second = await attempt(2, false, process.env.REPRO_SECOND_SRC || src);
console.log(`VERDICT ${second.ok && installed() === to ? "PASS" : "FAIL"}: the same update tried again ${second.ok ? "installed" : "did not install"} ${to} (installed ${installed()})`);
