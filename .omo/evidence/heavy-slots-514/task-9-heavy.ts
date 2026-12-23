// Improvement 514 todo 9 heavy check (kind: test). Run from the worktree root through the known-good launcher:
//   env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/heavy-known-good-a094f6da/host/heavy-slot.ts run test --clean-env --limit 10 -- bun .omo/evidence/heavy-slots-514/task-9-heavy.ts
// Starts this branch's gateway with a temp home and an isolated port, turns the heavy-slot switch on through the settings
// API, shows a fresh .capacity.json from a real sample and its renewal, adds a fake waiter marker of a live process and
// reads .work-order.json, turns the switch off and shows both files gone, then stops everything and proves it.
// `--dry-run` starts no gateway: it checks the file helpers on a temp folder and cleans up. Prints one JSON line; exit 1 on a failed step.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { CAPACITY_FILE, capacityFile, initialState, readCapacity, SAMPLE_MS, step, writeCapacity } from "../../../src/heavy-capacity.ts";
import { sampleHost } from "../../../src/runtime/resource-sample.ts";
import { WORK_ORDER_FILE } from "../../../src/heavy-schedule.ts";
import { isAlive } from "../../../src/heavy-slots.ts";

const ROOT = join(import.meta.dir, "../../..");
const DRY = process.argv.includes("--dry-run");
const steps: { step: string; ok: boolean; detail: unknown }[] = [];
const home = (path: string) => process.env.HOME ? path.replaceAll(process.env.HOME, "~") : path;

function check(step: string, ok: boolean, detail: unknown): void {
	steps.push({ step, ok, detail });
	if (!ok) throw new Error(`step failed: ${step} ${JSON.stringify(detail)}`);
}

/** Reads `read` again until `done` holds or the deadline passes; each pass re-reads the real file or port. */
async function until<T, U extends T>(label: string, read: () => T | Promise<T>, done: (value: T) => value is U, timeoutMs: number): Promise<U>;
async function until<T>(label: string, read: () => T | Promise<T>, done: (value: T) => boolean, timeoutMs: number): Promise<T>;
async function until<T>(label: string, read: () => T | Promise<T>, done: (value: T) => boolean, timeoutMs: number): Promise<T> {
	const deadline = performance.now() + timeoutMs;
	for (;;) {
		const value = await read();
		if (done(value)) return value;
		if (performance.now() > deadline) throw new Error(`timeout: ${label} last=${JSON.stringify(value)}`);
		await Bun.sleep(200);
	}
}

type Json = Record<string, unknown>;
const present = (file: Json | null): file is Json => file !== null;
const readJson = (path: string): Json | null => {
	try {
		return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
	} catch {
		return null;
	}
};

function freePort(): number {
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = server.port as number;
	server.stop(true);
	return port;
}

function waitMarker(slots: string, pid: number): string {
	const path = join(slots, `.wait-${pid}.json`);
	writeFileSync(path, JSON.stringify({ v: 1, kind: "test", command: "bun test fake-waiter", startedAt: new Date().toISOString(), session: "no-work-owns-this.jsonl" }));
	return path;
}

const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-hs514-t9-heavy-")));
const runtime = join(root, "home");
const slots = join(runtime, "heavy-slots");
const logFile = join(root, "gateway.log");
const procs: { gateway?: ReturnType<typeof Bun.spawn>; sleeper?: ReturnType<typeof Bun.spawn> } = {};
let failure: string | null = null;
const cleanup: Record<string, unknown> = {};

async function dryRun(): Promise<void> {
	mkdirSync(slots, { recursive: true });
	const sample = await sampleHost(runtime, async () => {
		throw new Error("dry run: no host commands");
	}).catch(() => null);
	check("dry: host sampler is wired and its probes fail closed without commands", sample === null, null);
	const fake = { logicalCores: 14, cpu: { idleMs: 0, totalMs: 0 }, memBytes: 24 * 1024 ** 3, pressureLevel: 1, availableBytes: 8 * 1024 ** 3, swapUsedBytes: 0, diskFreeBytes: 100 * 1024 ** 3 };
	const next = step(initialState(fake), fake, false);
	writeCapacity(slots, capacityFile(next, fake, Date.now(), process.pid));
	check("dry: capacity helper reads a fresh file", readCapacity(slots, Date.now()).source === "published", readCapacity(slots, Date.now()));
	const marker = waitMarker(slots, process.pid);
	check("dry: wait marker written", existsSync(marker), basename(marker));
	check("dry: free port probe", freePort() > 0, null);
	check("dry: gateway entry exists", existsSync(join(ROOT, "src/main.ts")), "src/main.ts");
}

async function live(): Promise<void> {
	mkdirSync(join(runtime, "secrets"), { recursive: true });
	const token = join(runtime, "secrets", "omo-ws-token");
	writeFileSync(token, `${crypto.randomUUID()}\n`);
	mkdirSync(join(root, "no-tailscale"), { recursive: true });
	const port = freePort();
	const closed = freePort();
	const base = `http://127.0.0.1:${port}`;
	const log = Bun.file(logFile).writer();
	const gateway = procs.gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
		cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: {
			PATH: [dirname(process.execPath), "/usr/bin", "/bin", "/usr/sbin"].join(":"), HOME: root, LANG: "en_US.UTF-8", TMPDIR: root,
			ZIGMINI_HOME: runtime, ZGW_HOME: runtime, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"),
			ZGW_OMO_URL: `ws://127.0.0.1:${closed}`, ZGW_OMO_TOKEN_FILE: token, ZGW_OMO_CWD: root, ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "",
		},
	});
	const pid = gateway.pid;
	let output = "";
	for (const stream of [gateway.stdout, gateway.stderr] as ReadableStream<Uint8Array>[]) {
		void (async () => {
			for await (const chunk of stream) {
				const text = new TextDecoder().decode(chunk);
				output += text;
				log.write(text);
			}
		})();
	}
	await until("gateway listening", () => output, (text) => text.includes("zigmini-gateway listening") || gateway.exitCode !== null, 60_000);
	check("gateway started on the isolated port", gateway.exitCode === null, { port, pid });
	const api = async (method: string, body?: unknown) => {
		const response = await fetch(`${base}/api/settings/heavy-slots`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
		return { status: response.status, json: await response.json().catch(() => null) };
	};
	check("switch off before: GET says off and no folder exists", JSON.stringify(await api("GET")) === JSON.stringify({ status: 200, json: { enabled: false } }) && !existsSync(slots), await api("GET"));
	check("switch on through the settings API", (await api("PUT", { enabled: true })).status === 200, null);
	const first = await until("fresh capacity file", () => readJson(join(slots, CAPACITY_FILE)), present, 10_000);
	const sample = first.sample as Partial<Record<string, number>>;
	check("fresh capacity file from a real sample", first.v === 1 && first.pid === pid && readCapacity(slots, Date.now()).source === "published" && (sample.cores ?? 0) > 0 && (sample.diskGiB ?? 0) > 0, first);
	const renewed = await until("renewed capacity file", () => readJson(join(slots, CAPACITY_FILE)), (file): file is Json => present(file) && file.at !== first.at, SAMPLE_MS + 15_000);
	check("capacity file renewed at the next sample", Date.parse(String(renewed.at)) > Date.parse(String(first.at)), { first: first.at, renewed: renewed.at, total: renewed.total, reason: renewed.reason });
	const sleeper = procs.sleeper = Bun.spawn(["/bin/sleep", "600"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	const marker = waitMarker(slots, sleeper.pid);
	const order = await until("work order file", () => readJson(join(slots, WORK_ORDER_FILE)), present, SAMPLE_MS + 15_000);
	check("work order leaves out a waiter that no work owns", order.v === 1 && JSON.stringify(order.waiters) === "{}", { marker: basename(marker), order });
	const afterMarker = await until("capacity after marker", () => readJson(join(slots, CAPACITY_FILE)), (file): file is Json => present(file) && file.at !== renewed.at, SAMPLE_MS + 15_000);
	check("gateway keeps publishing with a waiter present", afterMarker.pid === pid && gateway.exitCode === null, { at: afterMarker.at, total: afterMarker.total });
	const offAt = performance.now();
	check("switch off through the settings API", (await api("PUT", { enabled: false })).status === 200, null);
	await until("both files removed", () => [existsSync(join(slots, CAPACITY_FILE)), existsSync(join(slots, WORK_ORDER_FILE))], (gone) => !gone[0] && !gone[1], 2_000);
	check("both files gone at once after switch off", true, { ms: Math.round(performance.now() - offAt) });
	const quietUntil = performance.now() + SAMPLE_MS + 2_000;
	await until("one sample interval with the switch off", () => performance.now() > quietUntil || existsSync(join(slots, CAPACITY_FILE)), (done) => done, SAMPLE_MS + 5_000);
	check("no file comes back while off", !existsSync(join(slots, CAPACITY_FILE)) && !existsSync(join(slots, WORK_ORDER_FILE)), null);
	const lines = output.split("\n").filter((line) => line.startsWith("heavy slots:"));
	check("publisher logged its total", lines.length > 0, lines);
	const prod = join(process.env.HOME ?? "", ".zigmini", "heavy-slots", CAPACITY_FILE);
	const prodFile = existsSync(prod) ? readJson(prod) : null;
	check("the real slot folder was not written by this gateway", prodFile?.pid !== pid, { exists: prodFile !== null });
	await log.flush();
}

try {
	await (DRY ? dryRun() : live());
} catch (error) {
	failure = error instanceof Error ? error.message : String(error);
} finally {
	const { gateway, sleeper } = procs;
	if (sleeper) {
		sleeper.kill("SIGKILL");
		await sleeper.exited;
		cleanup.sleeperAlive = isAlive(sleeper.pid);
	}
	if (gateway) {
		if (gateway.exitCode === null) gateway.kill("SIGTERM");
		const exited = await Promise.race([gateway.exited.then(() => true), Bun.sleep(30_000).then(() => false)]);
		if (!exited) {
			gateway.kill("SIGKILL");
			await gateway.exited;
		}
		cleanup.gatewayExit = gateway.exitCode;
		cleanup.gatewayAlive = isAlive(gateway.pid);
		if (failure && existsSync(logFile)) cleanup.gatewayLogTail = readFileSync(logFile, "utf8").split("\n").slice(-30).map(home);
	}
	rmSync(root, { recursive: true, force: true });
	cleanup.tempRemoved = !existsSync(root);
	if (cleanup.sleeperAlive === true || cleanup.gatewayAlive === true || cleanup.tempRemoved !== true) failure ??= "cleanup failed";
}

console.log(JSON.stringify({ task: "improvement-514-todo-9-heavy", dry: DRY, ok: failure === null, failure, steps, cleanup }));
process.exit(failure === null ? 0 : 1);
