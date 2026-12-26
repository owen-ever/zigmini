import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Work b4c3e1ea, on Windows: updates one installed zigmini to a local package and a local engine file, and compares what the user has
// before and after. `bun update-install.ts <package root> <new.tgz> <engine file> [--look]`, with the environment of that install.
// The rehearsal and the operator's install run this same file. It prints counts and hashes only, never a value of the user.
const [root, tarball, engineFile, mode] = process.argv.slice(2);
if (root === undefined || (mode !== "--look" && (tarball === undefined || engineFile === undefined))) throw new Error("usage: <package root> <new.tgz> <engine file> [--look]");
const load = (path: string) => import(pathToFileURL(join(root, path)).href);
const { runtimePaths } = await load("src/runtime/paths.ts");
const { parseConfigEnv, systemContext, systemDeps } = await load("src/cli/launchd.ts");
const { restartGateway } = await load("src/supervisor/commands.ts");

const home: string = runtimePaths(process.env).home;
const configFile = join(home, "config.env");
const config = readFileSync(configFile);
// The file wins over the terminal, as in a service. The code of the installed version does not do that yet (bug 838).
const port: number = runtimePaths({ ...process.env, ...parseConfigEnv(config.toString()) }).ports.web;
const base = `http://127.0.0.1:${port}`;
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex").slice(0, 16);
const say = (step: string, data: unknown = "") => console.log(`${new Date().toISOString().slice(11, 19)} ${step} ${typeof data === "string" ? data : JSON.stringify(data)}`.replaceAll(homedir(), "~").replaceAll(homedir().replaceAll("\\", "\\\\"), "~"));
const get = async (path: string): Promise<unknown> => await fetch(`${base}${path}`, { signal: AbortSignal.timeout(20_000) }).then((answer) => answer.json(), () => null);
async function until<T>(what: string, read: () => Promise<T | null | false>, seconds: number): Promise<T> {
	for (const end = Date.now() + seconds * 1000; Date.now() < end; await Bun.sleep(250)) {
		const value = await read();
		if (value !== null && value !== false) return value;
	}
	throw new Error(`not in ${seconds} s: ${what}`);
}
interface Health { readonly omo?: string; readonly busy?: boolean; readonly accounts?: unknown; readonly runtime?: { readonly slots?: readonly { readonly sessions?: number }[] } }
const ready = () => until("the gateway and its engine", async () => { const now = await get("/api/health") as Health | null; return now?.omo === "ready" && now; }, 180);

interface Event { readonly id: string; readonly seq: number }
/** Every stored event of every conversation, as the web page reads them. */
async function conversations(): Promise<Record<string, { events: number; last: number; hash: string }>> {
	const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
	const waiting: ((message: { type: string; conv?: string; data: Record<string, unknown> }) => boolean)[] = [];
	socket.onmessage = ({ data }) => {
		const message = JSON.parse(String(data));
		const index = waiting.findIndex((take) => take(message));
		if (index !== -1) waiting.splice(index, 1);
	};
	const next = (type: string, conv?: string) => new Promise<Record<string, unknown>>((resolve, reject) => {
		const limit = setTimeout(() => reject(new Error(`no ${type}`)), 20_000);
		waiting.push((message) => {
			if (message.type !== type || (conv !== undefined && message.conv !== conv)) return false;
			clearTimeout(limit);
			resolve(message.data);
			return true;
		});
	});
	try {
		await new Promise<void>((resolve, reject) => { socket.onopen = () => resolve(); socket.onerror = () => reject(new Error("web socket")); });
		const snapshot = next("state.snapshot");
		socket.send(JSON.stringify({ type: "hello", data: { client: "update-check", version: "0.1.0" } }));
		const list = (await snapshot).conversations as { id: string }[];
		const result: Record<string, { events: number; last: number; hash: string }> = {};
		for (const { id } of list) {
			const seen: Event[] = [];
			for (let before: number | undefined, more = true; more;) {
				const page = next("history", id);
				socket.send(JSON.stringify({ type: "history.get", conv: id, limit: 200, ...(before === undefined ? {} : { before }) }));
				const { events, hasMore } = await page as { events: Event[]; hasMore: boolean };
				seen.unshift(...events);
				before = events[0]?.seq;
				more = hasMore === true && before !== undefined;
			}
			result[id === "main" ? id : hash(id)] = { events: seen.length, last: seen.at(-1)?.seq ?? 0, hash: hash(seen.map((event) => event.seq).join()) };
		}
		return result;
	} finally {
		socket.close();
	}
}

const files = (folder: string): string[] => existsSync(folder) ? readdirSync(folder, { recursive: true }).map(String).filter((name) => statSync(join(folder, name)).isFile()) : [];
/** Fields that change by themselves: times, and whether something is being looked at right now. */
const steady = (value: unknown): string => JSON.stringify(value, (key, entry) => /(At|Seen|Until|Time|age|online|connected)$/i.test(key) ? undefined : entry as unknown);
async function look() {
	const artifact = join(home, "omo", "current", "zigmini-artifact.json");
	const devices = await get("/api/devices") as { devices?: unknown[] } | unknown[] | null;
	const list = Array.isArray(devices) ? devices : devices?.devices ?? [];
	// Right after a start the gateway has not read the accounts yet and answers with a short "not known".
	const accounts = await until("the list of accounts", async () => { const answer = await get("/api/accounts/status"); return steady(answer).length > 200 && answer; }, 60);
	const access = await get("/api/access") as Record<string, unknown> | null;
	return {
		version: (JSON.parse(readFileSync(join(root!, "package.json"), "utf8")) as { version: string }).version,
		engine: { id: (JSON.parse(readFileSync(join(home, "omo", "current", "engine.json"), "utf8")) as { id: string }).id, artifact: (JSON.parse(readFileSync(artifact, "utf8")) as { artifact: string }).artifact },
		kept: {
			conversations: await conversations(),
			sessionFiles: files(join(home, "sessions")).length,
			accounts: { signedIn: hash(steady(accounts)), size: steady(accounts).length },
			devices: { count: list.length, hash: hash(steady(list)) },
			access: hash(steady(access)),
			profile: hash(steady(await get("/api/profile"))),
			model: hash(steady(await get("/api/model"))),
			...Object.fromEntries(["config.env", "access.json", "language", "consent.json", "rules.md"].map((name) => [name, existsSync(join(home, name)) ? hash(readFileSync(join(home, name))) : "none"])),
		},
	};
}
const isAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** `keepers`: programs that hold a background command of an agent; `idle`: a restart of the bridge would cut nothing. */
async function running() {
	const health = await get("/api/health") as Health | null;
	const status = await get("/api/work-status") as { items?: { state?: string }[]; queued?: number } | null;
	const keepers = files(join(home, "run", "keepers")).filter((name) => /^\d+\.keeper$/.test(name) && isAlive(Number.parseInt(name, 10))).length;
	const states = status?.items?.map((item) => item.state);
	return { omo: health?.omo, busy: health?.busy, sessions: health?.runtime?.slots?.map((slot) => slot.sessions), states, queued: status?.queued, keepers,
		idle: health?.busy === false && keepers === 0 && status?.queued === 0 && states?.every((state) => state === "idle") === true };
}
interface Saved { readonly services: { spec: { name: string; env: Record<string, string> }; process: { pid: number } | null }[] }
const saved = () => (JSON.parse(readFileSync(join(home, "run", "supervisor-services.json"), "utf8")) as Saved).services;

const before = await look();
say("before", before);
say("running", await running());
if (mode === "--look") process.exit(0);

let accepted = false;
try {
	const wanted = `${config.toString().replace(/\n*$/, "\n")}ZIGMINI_UPDATE_SOURCE=${tarball}\nZIGMINI_ENGINE_ARTIFACT=${engineFile}\n`;
	writeFileSync(configFile, wanted);
	// `zigmini restart gateway` of the installed version keeps the old environment (bug 840); this inner restart reads the file.
	const failed: string | null = await restartGateway(systemDeps(), systemContext(), parseConfigEnv(wanted));
	if (failed !== null) throw new Error(`gateway restart: ${failed}`);
	await until("the restarted gateway", async () => await get("/api/health") !== null, 60);
	await ready();
	const answer = await fetch(`${base}/api/update`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: "latest", force: false, confirmSchema: false }), signal: AbortSignal.timeout(180_000) });
	const body = await answer.json() as { id?: string; from?: string; to?: string };
	say("asked", { status: answer.status, ...body });
	if (answer.status !== 202) throw new Error("the update was refused");
	accepted = true;
	// The helper has both paths in its own environment, so the file is the user's again from here on.
	writeFileSync(configFile, config);
	const state = await until("the result", async () => {
		const now = JSON.parse(readFileSync(join(home, "update", "state.json"), "utf8")) as { id: string; result: { ok: boolean; message: string; rolledBack: boolean } | null };
		return now.id === body.id && now.result !== null && now.result;
	}, 600);
	say("result", state);
	if (!state.ok) throw new Error("the update failed");
} finally {
	writeFileSync(configFile, config);
	if (!accepted) say("not updated", await restartGateway(systemDeps(), systemContext(), parseConfigEnv(config.toString())));
}
await ready();
// The helper goes on until the old engine has let go of its sessions; a restart in between would cut that short.
await until("the end of the update helper", async () => !saved().some(({ spec, process: ran }) => spec.name === "updater" && ran !== null && isAlive(ran.pid)), 900);
const then = await running();
say("running", then);
// Both services started with the two test variables. With nothing to cut, both start again without them; else the gateway alone.
const again = Bun.spawn([process.execPath, join(root, "src/cli/main.ts"), "restart", ...(then.idle ? [] : ["gateway"])], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
const said = `${await new Response(again.stdout).text()}${await new Response(again.stderr).text()}`;
say(then.idle ? "zigmini restart" : "zigmini restart gateway", { exit: await again.exited, last: said.trim().split(/\r?\n/).at(-1) });
await ready();
say("the test variables are still in", saved().filter(({ spec }) => "ZIGMINI_UPDATE_SOURCE" in spec.env || "ZIGMINI_ENGINE_ARTIFACT" in spec.env).map(({ spec, process: ran }) => `${spec.name}${ran !== null && isAlive(ran.pid) ? "" : " (ended)"}`));
const after = await look();
say("after", after);
const changed = Object.keys(before.kept).filter((key) => JSON.stringify(before.kept[key as keyof typeof before.kept]) !== JSON.stringify(after.kept[key as keyof typeof after.kept]));
say("changed", changed.length === 0 ? "nothing" : changed);
say("running", await running());
