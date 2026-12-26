// Bug 835: asks for an update while the helper of the previous one still runs. `bun updater-repro.ts <folder with src/> <port>`.
// Real: requestUpdate, GenerationRouter, launchUpdater, the supervisor with its control server, and one process per helper job.
// Stand-ins: the engine links, the target lookup, the DB copy, and launchctl (rows marked "mac").
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(process.argv[2]!);
const port = Number(process.argv[3]);
const load = (path: string) => import(pathToFileURL(join(root, "src", path)).href);
const [launchd, request, state, generations, core, control, supervisorMain, commands, paths] = await Promise.all(["cli/launchd.ts", "update/request.ts",
	"update/state.ts", "omo/generations.ts", "supervisor/core.ts", "supervisor/control.ts", "supervisor/main.ts", "supervisor/commands.ts", "runtime/paths.ts"].map(load));

const base = mkdtempSync(join(tmpdir(), "zgw-835-"));
const home = join(base, "home"), pkg = join(base, "pkg"), backups = join(home, "data", "backups"), go = join(base, "go");
for (const folder of [join(home, "run"), join(home, "secrets"), join(home, "logs"), backups, join(pkg, "src", "cli")]) mkdirSync(folder, { recursive: true });
// The helper process: it runs until `go` exists, and never longer than three minutes.
writeFileSync(join(pkg, "src", "cli", "main.ts"), `import { existsSync } from "node:fs";
setInterval(() => { if (existsSync(${JSON.stringify(go)})) process.exit(0); }, 50);
setTimeout(() => process.exit(9), 180_000);
`);
const env = { ...process.env, HOME: base, USERPROFILE: base, ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "dev.zgwtest.w85c26181.repro", ZGW_PORT: String(port), ZGW_OMO_PORT: String(port + 1), LANG: "ko_KR.UTF-8" };
const ctx = { packageRoot: pkg, bunPath: process.execPath, paths: paths.runtimePaths(env, () => false), env, userHome: base, uid: 501 };
writeFileSync(ctx.paths.omoTokenFile, "stand-in\n");

const supervisor = core.createSupervisor(supervisorMain.systemDeps(ctx.paths.omoTokenFile), supervisorMain.fileStore(join(ctx.paths.run, supervisorMain.STORE_FILE), home));
const status = () => ({ protocol: control.SUPERVISOR_PROTOCOL, pid: process.pid, services: supervisor.status() });
const server = control.serveControl("stand-in-token", home, async (asked: { action: string }) => {
	if (asked.action !== "status") await control.applyRequest(supervisor, asked);
	return status();
});
writeFileSync(join(ctx.paths.run, supervisorMain.CONTROL_FILE), JSON.stringify({ pid: process.pid, port: server.port, token: "stand-in-token", protocol: control.SUPERVISOR_PROTOCOL }));
const pcDeps = { ...launchd.systemDeps("win32"), windows: async () => commands.systemWindowsDeps(ctx) };

const mac = { loaded: new Map<string, number | null>(), calls: [] as string[], broken: false };
const macDeps = { ...launchd.systemDeps("win32"), windows: undefined, launchctl: (args: readonly string[]) => {
	mac.calls.push(args.join(" "));
	const label = args.at(-1)!.split("/").at(-1)!.replace(/\.plist$/, "");
	if (args[0] === "print") {
		if (mac.broken) return { code: 112, stdout: "", stderr: "Could not find domain for user gui: 501" };
		if (!mac.loaded.has(label)) return { code: 113, stdout: "", stderr: `Could not find service "${label}"` };
		const pid = mac.loaded.get(label);
		return { code: 0, stdout: pid === null ? "x = {\n\tstate = not running\n}\n" : `x = {\n\tstate = running\n\tpid = ${pid}\n}\n`, stderr: "" };
	}
	if (args[0] === "bootout") mac.loaded.delete(label);
	if (args[0] === "bootstrap") mac.loaded.set(label, 5002);
	return { code: 0, stdout: "", stderr: "" };
} };

type Link = "ready" | "connecting" | "disconnected" | null;
/** The gateway's own view of the old engine (src/main.ts `draining`). */
function draining(link: Link): () => boolean {
	const seen = new Map<string, { onStatus(status: string): void }>();
	const router = new generations.GenerationRouter([...(link === null ? [] : [{ slot: "a", url: "ws://old" }]), { slot: "b", url: "ws://new" }], "b", {
		connect: (endpoint: { slot: string }, handlers: { onStatus(status: string): void }) => {
			seen.set(endpoint.slot, handlers);
			return { currentStatus: "ready", protocolInfo: null, command: async () => ({ sessions: [] }), send() {}, resumeUi: async () => null, start() {}, stop() {} };
		},
		liveness: async () => "unreachable", log: () => {},
	}, { onEvent() {}, onStatus() {} });
	seen.get("b")!.onStatus("ready");
	if (link !== null) seen.get("a")!.onStatus(link);
	return () => router.slots().some((view: { active: boolean; status: string }) => !view.active && view.status === "ready");
}

const helper = () => supervisor.status().find((service: { name: string }) => service.name === "updater");
const until = async (what: string, ok: () => boolean) => {
	for (const end = Date.now() + 30_000; !ok();) {
		if (Date.now() > end) throw new Error(`no ${what} in 30 s`);
		await Bun.sleep(20);
	}
};
const target = { version: "3.0.0", source: "zigmini@3.0.0", notice: { version: 1, text: "n" }, engine: null };
const start = (platform: string) => launchd.launchUpdater(platform === "mac" ? macDeps : pcDeps, ctx, platform === "mac" ? "darwin" : "win32");

async function row(name: string, link: Link, platform: "pc" | "mac" = "pc", during: () => Promise<unknown> = async () => {}): Promise<void> {
	const at = new Date().toISOString();
	const done = { ok: true, from: "1.0.0", to: "2.0.0", rolledBack: false, logPath: "", message: "done", omo: "ready", finishedAt: at };
	state.writeState(home, { id: "u-success", from: "1.0.0", to: "2.0.0", phase: "done", at, result: done });
	const copies = readdirSync(backups).length, before = helper()?.pid ?? null, macBefore = [...mac.loaded.values()][0] ?? null;
	mac.calls.length = 0;
	const answer = await request.requestUpdate({ version: "3.0.0" }, "web", {
		kind: "npm", home, backups, current: { version: "2.0.0", engineOmo: null }, resolve: async () => { await during(); return target; }, busy: () => false, questions: () => [],
		draining: draining(link), consent: () => ({ noticeVersion: 1, noticeSha256: "", acceptedAt: "", zigminiVersion: "" }), pending: () => null, store: () => ({ state: "missing" }),
		globalEngine: () => null, snapshot: (path: string) => writeFileSync(path, "copy"), launch: () => start(platform), now: () => new Date(),
		// Only the fixed code asks for it.
		helper: () => launchd.updaterJob(platform === "mac" ? macDeps : pcDeps, ctx, "npm", platform === "mac" ? "darwin" : "win32"),
	});
	const saved = state.readState(home);
	console.log(JSON.stringify({ row: name, status: answer.status, code: answer.body.code ?? "accepted", message: answer.body.message, state: saved.id === "u-success" ? "success kept" : saved.result === null ? "new update" : `failed: ${saved.result.message}`,
		copiesAdded: readdirSync(backups).length - copies,
		...(platform === "mac" ? { helperBefore: macBefore, helperAfter: [...mac.loaded.values()][0] ?? null, changes: mac.calls.filter((call) => !call.startsWith("print ")).map((call) => call.replaceAll(base, "TMP")) }
			: { sameHelper: before !== null && before === helper()?.pid }) }));
}

try {
	const started = await start("pc");
	if (started !== null) throw new Error(started);
	await row("1 connected", "ready");
	await row("2 still connecting", "connecting");
	await row("3 link closed", "disconnected");
	await row("4 slot gone from the list", null);
	mac.loaded.set(launchd.agentLabel(ctx.paths.launchdPrefix, "updater"), 4242);
	await row("5 mac, the helper runs", null, "mac");
	writeFileSync(go, "");
	await until("end of the helper", () => helper()?.pid === null);
	await row("6 after the helper ended", null);
	await until("end of the second helper", () => helper()?.pid === null);
	rmSync(go);
	await row("7 the helper starts during the target lookup", null, "pc", () => start("pc"));
	mac.loaded.set(launchd.agentLabel(ctx.paths.launchdPrefix, "updater"), null);
	await row("8 mac, a finished job is still loaded", null, "mac");
	mac.broken = true;
	await row("9 mac, launchd gives no answer", null, "mac");
	writeFileSync(go, "");
	await until("end of the third helper", () => helper()?.pid === null);
	await server.stop(true);
	await row("10 the supervisor runs but does not answer", null);
} finally {
	writeFileSync(go, "");
	await supervisor.stopAll();
	await server.stop(true);
	rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}
process.exit(0);
