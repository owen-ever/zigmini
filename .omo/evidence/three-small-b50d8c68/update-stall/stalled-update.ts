/**
 * Bug 1038: the real update helper (src/update/helper.ts with the command runner of src/update/cli.ts) and the real Bun, in a home of its own, against a
 * registry on this computer whose line goes dead. Nothing of the installed zigmini is read: HOME and BUN_INSTALL are new folders, and the services are stand-ins.
 *
 *   env -i PATH="$PATH" bun stalled-update.ts <repository> <case> [NAME=value ...]
 *
 * The cases, all from the moment the new version is asked for:
 *   manifest  the registry takes the connection and the question, and never answers
 *   tarball   the registry sends the first 64 KB of the package, and then nothing
 *   connect   nobody takes the connection: an address of TEST-NET-1 that no computer has
 *   slow:<s>  the registry sends the package in eight parts with <s> seconds between them, and everything arrives
 *   good      everything arrives at once
 *   engine    the package arrives; then the line is dead, and the new version's engine step fails: only the way back meets the dead line
 *   late      the same, but the engine step fails after 310 s, when Bun no longer trusts what it knows of the package
 * NAME=value is added to the environment of every command of the helper. The time is measured, and a case that did not end after LIMIT_MIN minutes is stopped.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [repository, name, ...added] = process.argv.slice(2) as [string, string, ...string[]];
const LIMIT_MIN = Number(process.env.LIMIT_MIN ?? 40);
const FROM = "1.0.0", TO = "2.0.0";
const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-stall-")));
const started = Date.now();
const note = (line: string) => console.log(`${name} ${((Date.now() - started) / 1000).toFixed(1).padStart(7)} s  ${line.replaceAll(home, "<home>").replaceAll(/127\.0\.0\.1:\d+/g, "<registry>")}`);

const bunInstall = join(home, ".bun");
for (const key of Object.keys(process.env)) if (key !== "PATH") delete process.env[key];
Object.assign(process.env, { HOME: home, BUN_INSTALL: bunInstall, TMPDIR: home, ZIGMINI_HOME: join(home, "zigmini"), ZGW_HOME: join(home, "zigmini") });
const env = Object.fromEntries(added.map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]));

function pack(version: string): Buffer {
	const folder = join(home, `make-${version}`);
	mkdirSync(join(folder, "package", "src", "cli"), { recursive: true });
	writeFileSync(join(folder, "package", "package.json"), JSON.stringify({ name: "zigmini", version }));
	writeFileSync(join(folder, "package", "blob"), randomBytes(2_000_000));
	writeFileSync(join(folder, "package", "src", "cli", "main.ts"), 'console.error("the engine could not be loaded");\nprocess.exit(1);\n');
	const file = join(folder, "zigmini.tgz");
	Bun.spawnSync(["tar", "-czf", file, "-C", folder, "package"]);
	return readFileSync(file);
}
const packages = new Map([FROM, TO].map((version) => [version, pack(version)] as const));

/** What the line does now; the first installation needs a good one. */
let line = "good";
const open = new Set<Socket>();
const server = createServer((socket) => {
	open.add(socket);
	socket.on("close", () => open.delete(socket));
	socket.on("error", () => {});
	let asked = "";
	socket.on("data", (chunk) => {
		asked += chunk.toString("latin1");
		for (let end = asked.indexOf("\r\n\r\n"); end >= 0; end = asked.indexOf("\r\n\r\n")) {
			const path = asked.split(" ")[1]!;
			asked = asked.slice(end + 4);
			void answer(socket, path);
		}
	});
}).listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
const registry = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

async function answer(socket: Socket, path: string): Promise<void> {
	const now = line;
	note(`registry: asked for ${path} (line: ${now})`);
	const body = path.endsWith(".tgz") ? packages.get(path.slice(path.lastIndexOf("-") + 1, -4))! : Buffer.from(JSON.stringify({
		name: "zigmini", "dist-tags": { latest: TO },
		versions: Object.fromEntries([...packages].map(([version, file]) => [version, { name: "zigmini", version, dist: {
			tarball: `${registry}/zigmini/-/zigmini-${version}.tgz`, integrity: `sha512-${createHash("sha512").update(file).digest("base64")}`,
			shasum: createHash("sha1").update(file).digest("hex") } }])),
	}));
	if (now === "manifest") return;
	socket.write(`HTTP/1.1 200 OK\r\ncontent-type: ${path.endsWith(".tgz") ? "application/octet-stream" : "application/json"}\r\ncontent-length: ${body.length}\r\n\r\n`);
	if (path.endsWith(".tgz") && now === "tarball") {
		socket.write(body.subarray(0, 65_536));
		return;
	}
	if (path.endsWith(".tgz") && now.startsWith("slow:")) {
		const size = Math.ceil(body.length / 8);
		for (let part = 0; part < 8; part++) {
			if (part > 0) await Bun.sleep(Number(now.slice(5)) * 1000);
			socket.write(body.subarray(part * size, (part + 1) * size));
			note(`registry: part ${part + 1} of 8 sent`);
		}
		return;
	}
	socket.write(body);
}

const { runHelper } = await import(join(repository, "src/update/helper.ts")) as typeof import("../../../../src/update/helper.ts");
const { runCommand } = await import(join(repository, "src/update/cli.ts")) as typeof import("../../../../src/update/cli.ts");
const packageRoot = join(bunInstall, "install", "global", "node_modules", "zigmini");
const installed = () => (JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as { version: string }).version;
mkdirSync(join(home, "zigmini", "update"), { recursive: true });
mkdirSync(join(home, "zigmini", "omo"), { recursive: true });
writeFileSync(join(home, "zigmini", "language"), "ko\n");

const first = await runCommand([process.execPath, "add", "-g", `zigmini@${FROM}`, "--registry", registry], home, { BUN_INSTALL: bunInstall });
// Bun asks again for what it knows of a package after five minutes. The last installation is older than that in an update.
const cache = join(bunInstall, "install", "cache");
for (const file of readdirSync(cache).filter((entry) => entry.endsWith(".npm"))) rmSync(join(cache, file));
note(`zigmini ${installed()} is installed (exit ${first.code})`);
const late = name === "engine" || name === "late";
line = late ? "good" : name;

const end = (code: number): never => {
	for (const socket of open) socket.destroy();
	rmSync(home, { recursive: true, force: true });
	process.exit(code);
};
const limit = setTimeout(() => {
	note(`NOT ENDED after ${LIMIT_MIN} minutes; stopped by this script. Installed: ${installed()}`);
	for (const child of children) child.kill(9);
	end(3);
}, LIMIT_MIN * 60_000);
limit.unref();

const children = new Set<{ kill(signal: number): void }>();
const spawn = Bun.spawn;
Bun.spawn = ((...args: Parameters<typeof spawn>) => {
	const child = spawn(...args);
	children.add(child);
	void child.exited.then(() => children.delete(child));
	return child;
}) as typeof spawn;

const services: string[] = [];
const touched = (what: string) => async () => { services.push(what); return null; };
const result = await runHelper({
	id: "00000000-0000-4000-8000-000000000000", from: FROM, to: TO, source: `zigmini@${TO}`, origin: "web", noticeChanged: false, engineChanged: late,
	backup: join(home, "none.sqlite"), requestedAt: new Date().toISOString(),
} as unknown as Parameters<typeof runHelper>[0], {
	home: join(home, "zigmini"), packageRoot, bunPath: process.execPath, bunInstall, registry: name === "connect" ? "http://192.0.2.1:8873" : registry,
	dataDir: join(home, "zigmini", "data"), omoCurrent: join(home, "zigmini", "omo", "current"), prepare: async () => {},
	run: async (args: readonly string[], cwd: string, own: Readonly<Record<string, string>>) => {
		const from = Date.now();
		note(`$ bun ${args.slice(1).join(" ")}`);
		if (late && args.includes("--engine-only")) line = "manifest";
		if (name === "late" && args.includes("--engine-only")) await Bun.sleep(310_000);
		const out = await runCommand(args, cwd, { ...own, ...env });
		note(`  exit ${out.code} after ${((Date.now() - from) / 1000).toFixed(1)} s: ${(out.stderr || out.stdout).trim().split("\n").slice(-3).join(" | ")}`);
		return out;
	},
	restart: touched("restart"), stop: touched("stop"), start: touched("start"), renewSupervisor: touched("supervisor"),
	probe: async () => ({ status: 200, omo: "ready", version: services.includes("restart") ? installed() : FROM }),
	strategy: { name: "restart", run: async ({ restart }: { restart(target: string): Promise<string | null> }) => await restart("gateway") },
	sleep: (ms: number) => Bun.sleep(ms), now: () => Date.now(),
} as unknown as Parameters<typeof runHelper>[1]);
note(`ENDED: ok=${result.ok} rolledBack=${result.rolledBack}, installed ${installed()}, services touched: ${services.join(", ") || "none"}`);
note(`MESSAGE: ${result.message}`);
const list = readFileSync(join(bunInstall, "install", "global", "bun.lock"), "utf8").split("\n").filter((entry) => /^\s*"zigmini":/.test(entry));
note(`install list: ${readFileSync(join(bunInstall, "install", "global", "package.json"), "utf8").replaceAll(/\s+/g, " ")} lock lines: ${list.length}`);
end(result.ok ? 0 : 1);
