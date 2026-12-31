import { Database } from "bun:sqlite";
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import { hashSecret, newDeviceCredentials } from "../../src/devices.ts";
import type { ReminderPayload } from "../../src/schedule/reminders.ts";
import { Store } from "../../src/store.ts";
import { waitForLine, within } from "../contract/harness.ts";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

// Route guards for the /setup page of src/main.ts and for a home an older gateway set up for Notion (improvement 686:
// the Notion schedule, its routines and the token setting are gone). main.ts starts the gateway when it is imported, so
// the guards run against a real gateway process (bun <src>/main.ts) on an isolated temp home and free ports, with no
// bridge behind it. Every request goes through curl so the caller's Host and headers are exactly what the guard says; a
// body goes through stdin, never the command line. The mutation run (test/mutation/accounts-web.test.ts) starts the same
// gateway from a mutated copy of src.

const ROOT = join(import.meta.dir, "../..");
/** The old token file's stand-in text. It must never reach the gateway log. */
const OLD_FILE_TEXT = "stand-in text of the old file";
const FRONT = "front.example.net";
const APP_AGENT = "zigmini-android/setup-route-test";
const REMOVED: readonly (readonly [string, string])[] = [
	["GET", "/api/settings/notion-token"], ["PUT", "/api/settings/notion-token"], ["POST", "/api/settings/notion-token"], ["POST", "/api/routines/x/test"],
];

export interface Reply { readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly text: string; readonly json: unknown }

interface FileState { readonly bytes: string; readonly mode: number; readonly mtimeMs: number }

export interface Gateway {
	readonly home: string;
	readonly webPort: number;
	readonly appPort: number;
	readonly log: () => string;
	readonly phone: string;
	/** A phone that enrolled again and hasn't used its new credential yet, so its earlier registration is still there. */
	readonly renewed: { readonly credential: string; readonly earlier: string };
	/** The id of the reminder row an old gateway planned and never sent (fired_at NULL, fire_at a minute before the start). */
	readonly oldReminder: string;
	/** Requests the stand-in schedule service (the old schedule.json's apiBase) has answered. */
	readonly standInRequests: () => number;
	/** The old token file and schedule.json as they were before the gateway started. */
	readonly oldFiles: Readonly<Record<string, FileState>>;
	/** Sends the signal and resolves with the exit code; stop() is still needed for the folders. */
	kill(signal: "SIGINT" | "SIGTERM"): Promise<number>;
	stop(): Promise<void>;
}

function freePort(exclude = 0): number {
	for (;;) {
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
		const port = server.port as number;
		server.stop(true);
		if (port !== exclude) return port;
	}
}

function fileState(path: string): FileState {
	const stat = statSync(path);
	return { bytes: readFileSync(path).toString("base64"), mode: stat.mode & 0o777, mtimeMs: stat.mtimeMs };
}

/** Starts `bun <main>` on an isolated home that an older gateway left set up for Notion. `main` is src/main.ts of the repository or of a mutant tree. */
export async function startGateway(main: string, env: Readonly<Record<string, string>> = {}): Promise<Gateway> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-setup-route-")));
	const home = join(root, "home");
	const dataDir = join(root, "data");
	mkdirSync(join(home, "secrets"), { recursive: true });
	writeFileSync(join(home, "secrets", "omo-ws-token"), "setup-route-test-bridge-token\n", { mode: 0o600 });
	mkdirSync(join(root, "no-tailscale"), { recursive: true });
	let standInRequests = 0;
	const standIn = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => {
		standInRequests++;
		// A refusal the old client did not retry: the old gateway then kept its planned rows and sent the due one.
		return Response.json({ code: "object_not_found", message: "stand-in" }, { status: 404 });
	} });
	// What an old setup left: the token file, the schedule file with both databases, and a planned reminder not yet sent.
	const tokenFile = join(home, "secrets", "notion-token");
	writeFileSync(tokenFile, `${OLD_FILE_TEXT}\n`, { mode: 0o600 });
	const scheduleFile = join(dataDir, "schedule.json");
	const ids = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
	mkdirSync(dataDir, { recursive: true });
	writeFileSync(scheduleFile, `${JSON.stringify({
		databaseId: ids(1), dataSourceId: ids(2), url: "https://schedule.example.com/old", apiBase: `http://127.0.0.1:${standIn.port}`,
		routines: { databaseId: ids(3), dataSourceId: ids(4), url: "https://schedule.example.com/routines" },
	}, null, 2)}\n`);
	const fireAt = Date.now() - 60_000;
	const oldReminder = `routine:old@${new Date(fireAt).toISOString()}`;
	const planned: ReminderPayload = { id: oldReminder, title: "Old routine", start: new Date(fireAt).toISOString(), end: null, allDay: false, minutesBefore: 0, note: "" };
	const store = new Store(dataDir);
	const [earlier, latest] = [newDeviceCredentials(), newDeviceCredentials()];
	for (const [device, replaces] of [[earlier, null], [latest, earlier.id]] as const) {
		store.addDevice({ id: device.id, name: "Renewed phone", model: "Contract", secretHash: hashSecret(device.secret), code: device.code, encrypted: false, replaces, now: Date.now() });
	}
	store.close();
	const db = new Database(join(dataDir, "gateway.sqlite"));
	db.query("INSERT INTO reminders (id, fire_at, data, fired_at) VALUES (?, ?, ?, NULL)").run(oldReminder, fireAt, JSON.stringify(planned));
	db.close();
	const oldFiles = { [tokenFile]: fileState(tokenFile), [scheduleFile]: fileState(scheduleFile) };
	const webPort = freePort();
	const appPort = freePort(webPort);
	let log = "";
	const proc: Subprocess<"ignore", "pipe", "pipe"> = Bun.spawn([process.execPath, main], {
		cwd: dirname(dirname(main)), stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: {
			PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), HOME: root, TMPDIR: process.env.TMPDIR ?? tmpdir(), LANG: "en_US.UTF-8",
			ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort),
			ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(appPort), ZGW_DATA_DIR: dataDir, ...testTrashEnv(join(root, "test-trash")),
			// No bridge runs: the engine link retries a closed port, which the routes under test do not need.
			ZGW_OMO_URL: `ws://127.0.0.1:${freePort(appPort)}`, ZGW_OMO_CWD: join(root, "work"), ZGW_OMO_SESSION_DIR: join(root, "sessions"),
			ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"),
			// The old setup's overrides, as an old config.env sets them.
			ZGW_NOTION_TOKEN_FILE: tokenFile, ZGW_SCHEDULE_FILE: scheduleFile,
			// The page and the document reader are read from the repository: a mutant tree holds only src and what it imports.
			ZGW_WEB_DIR: join(ROOT, "web"), ZGW_DOCUMENT_READER_DIR: join(ROOT, "assets", "document-reader"), ...env,
		},
	});
	const monitor = waitForLine(proc, /zigmini-gateway listening/, "setup route gateway", 60_000, (text) => { log += text; });
	const stopProcess = async (): Promise<void> => {
		if (proc.exitCode === null) proc.kill("SIGTERM");
		try {
			await within(proc.exited, "setup route gateway exit", 30_000);
		} catch {
			proc.kill("SIGKILL");
			await within(proc.exited, "setup route gateway forced exit", 10_000);
		}
		await within(monitor.drained.catch(() => {}), "setup route gateway pipes", 10_000);
		standIn.stop(true);
	};
	try {
		await monitor.ready;
	} catch (error) {
		await stopProcess();
		rmSync(root, { recursive: true, force: true });
		throw error;
	}
	const phone = (await enrollDevice(`http://127.0.0.1:${webPort}`, `http://127.0.0.1:${appPort}`, home, APP_AGENT)).credential;
	// The front name a proxy passes as Host (Tailscale Serve, the operator's domain) comes from access.json (src/gateway-hosts.ts).
	writeFileSync(join(home, "access.json"), `${JSON.stringify({ choice: "domain", url: `https://${FRONT}` })}\n`);
	return {
		home, webPort, appPort, log: () => log, phone, renewed: { credential: `${latest.id}.${latest.secret}`, earlier: earlier.id }, oldReminder, standInRequests: () => standInRequests, oldFiles,
		kill: async (signal) => {
			proc.kill(signal);
			return await within(proc.exited, `setup route gateway exit after ${signal}`, 30_000);
		},
		stop: async () => {
			await stopProcess();
			if (root.startsWith(realpathSync(tmpdir()))) rmSync(root, { recursive: true, force: true });
		},
	};
}

interface Call { readonly port?: number; readonly host?: string; readonly headers?: Readonly<Record<string, string>>; readonly body?: string }

/** One curl request to 127.0.0.1 with `host` as its Host header. */
export async function call(g: Gateway, method: string, path: string, options: Call = {}): Promise<Reply> {
	const port = options.port ?? g.webPort;
	const args = ["curl", "-sS", "-i", "--max-time", "20", "-X", method, "-H", `Host: ${options.host ?? `127.0.0.1:${port}`}`];
	for (const [name, value] of Object.entries(options.headers ?? {})) args.push("-H", `${name}: ${value}`);
	if (options.body !== undefined) args.push("-H", "content-type: application/json", "--data-binary", "@-");
	args.push(`http://127.0.0.1:${port}${path}`);
	const proc = Bun.spawn(args, { stdin: options.body === undefined ? "ignore" : new TextEncoder().encode(options.body), stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	if (code !== 0) throw new Error(`curl ${method} ${path} failed (${code}): ${err}`);
	const cut = out.indexOf("\r\n\r\n");
	const head = out.slice(0, cut).split("\r\n");
	const text = out.slice(cut + 4);
	const headers: Record<string, string> = {};
	for (const line of head.slice(1)) headers[line.slice(0, line.indexOf(":")).toLowerCase()] = line.slice(line.indexOf(":") + 1).trim();
	let json: unknown = null;
	try { json = JSON.parse(text); } catch { /* A page or a plain refusal is not JSON. */ }
	return { status: Number(head[0]?.split(" ")[1]), headers, text, json };
}

const frontCaller = { host: FRONT, headers: { origin: `https://${FRONT}`, "sec-fetch-site": "same-origin" } };
const phoneCaller = (g: Gateway): Call => ({ port: g.appPort, headers: { authorization: `Bearer ${g.phone}`, "user-agent": APP_AGENT } });

interface Frame { readonly type: string; readonly data: { readonly id?: string; readonly title?: string; readonly note?: string; readonly message?: string } }

/** The app's background connection (/ws?role=notify) of the enrolled phone. */
async function notifySocket(g: Gateway) {
	const frames: Frame[] = [];
	const waiters: (() => void)[] = [];
	const socket = new WebSocket(`ws://127.0.0.1:${g.appPort}/ws?role=notify`, { headers: { authorization: `Bearer ${g.phone}`, "user-agent": APP_AGENT } } as unknown as string[]);
	const opened = Promise.withResolvers<void>();
	socket.addEventListener("open", () => opened.resolve());
	socket.addEventListener("error", () => opened.reject(new Error("notify websocket failed")));
	socket.addEventListener("message", (message) => {
		frames.push(JSON.parse(String(message.data)) as Frame);
		for (const waiter of [...waiters]) waiter();
	});
	await within(opened.promise, "notify websocket open", 10_000);
	/** Resolves with the index of the first frame at or after `from` that matches. */
	const until = (label: string, match: (frame: Frame) => boolean, from: number) => within(new Promise<number>((resolve) => {
		const check = () => {
			const at = frames.findIndex((frame, index) => index >= from && match(frame));
			if (at < 0) return;
			waiters.splice(waiters.indexOf(check), 1);
			resolve(at);
		};
		waiters.push(check);
		check();
	}), label, 10_000);
	return {
		frames,
		until,
		send: (message: unknown) => socket.send(JSON.stringify(message)),
		/**
		 * The gateway answers malformed JSON before anything else, and it handles one socket's messages in order without
		 * waiting, so this answer arrives after every frame the earlier messages produced.
		 */
		barrier: async () => {
			const from = frames.length;
			socket.send("{");
			return until("invalid_json barrier", (frame) => frame.type === "error" && frame.data.message === "invalid_json", from);
		},
		close: () => socket.close(),
	};
}

const reminders = (frames: readonly Frame[]) => frames.filter((frame) => frame.type === "reminder").map((frame) => frame.data);

export const GUARDS: readonly Guard<Gateway>[] = [
	{ name: "setup-serves-the-web-app-and-no-other-path-does", run: async (g) => {
		const index = readFileSync(join(ROOT, "web/index.html"), "utf8");
		const root = await call(g, "GET", "/");
		deepStrictEqual([root.status, root.text === index], [200, true]);
		const setup = await call(g, "GET", "/setup");
		deepStrictEqual([setup.status, setup.text === index, setup.headers["content-type"]], [200, true, root.headers["content-type"]]);
		// The page loads its files by absolute path, so /setup needs no copies of them.
		const css = await call(g, "GET", "/style.css");
		deepStrictEqual([css.status, css.text === readFileSync(join(ROOT, "web/style.css"), "utf8")], [200, true]);
		strictEqual((await call(g, "GET", "/setup/more")).status, 404);
		strictEqual((await call(g, "GET", "/setup-x")).status, 404);
		// A front host gets the same page; what it may do there is decided by the routes (status only).
		const front = await call(g, "GET", "/setup", frontCaller);
		deepStrictEqual([front.status, front.text === index], [200, true]);
		strictEqual((await call(g, "GET", "/setup", phoneCaller(g))).status, 404);
	} },
	{ name: "every-page-names-the-icon-of-its-tab-the-web-port-gives-it-and-the-app-port-does-not", run: async (g) => {
		const icon = readFileSync(join(ROOT, "web/zigmini-tab.svg"), "utf8");
		for (const [path, caller] of [["/", {}], ["/setup", {}], ["/", frontCaller]] as const) {
			const address = /<link rel="icon"[^>]* href="([^"]+)"/.exec((await call(g, "GET", path, caller)).text)?.[1];
			ok(address, `${path} names no icon`);
			const reply = await call(g, "GET", address, caller);
			deepStrictEqual([path, reply.status, reply.headers["content-type"], reply.text === icon], [path, 200, "image/svg+xml", true]);
		}
		strictEqual((await call(g, "GET", "/zigmini-tab.svg", phoneCaller(g))).status, 404);
		strictEqual((await call(g, "GET", "/zigmini-tab.svg", { port: g.appPort })).status, 401);
	} },
	{ name: "the-token-setting-and-routine-test-routes-are-gone-for-the-mac-and-the-phone", run: async (g) => {
		for (const [name, caller] of [["mac", {}], ["approved phone", phoneCaller(g)]] as const) {
			// The phone is approved: an app route answers it.
			if (caller.port) strictEqual((await call(g, "GET", "/api/device/status", caller)).status, 200);
			strictEqual((await call(g, "GET", "/api/setup-route-unknown", caller)).status, 404, `${name}: an unknown path`);
			for (const [method, path] of REMOVED) {
				const reply = await call(g, method, path, { ...caller, ...(method === "GET" ? {} : { body: JSON.stringify({ token: OLD_FILE_TEXT }) }) });
				strictEqual(reply.status, 404, `${name}: ${method} ${path} answered ${reply.status} ${reply.text.slice(0, 80)}`);
			}
		}
	} },
	{ name: "an-old-planned-reminder-is-never-sent-and-a-notice-reaches-the-phone-once", run: async (g) => {
		const title = `setup route notice ${crypto.randomUUID()}`;
		const first = await notifySocket(g);
		let second: Awaited<ReturnType<typeof notifySocket>> | undefined;
		try {
			first.send({ type: "hello", data: { client: "android", version: "test" } });
			await first.barrier();
			deepStrictEqual(reminders(first.frames).filter((r) => r.id === g.oldReminder), [], "the hello offered the old planned reminder");
			for (const body of ["{}", JSON.stringify({ title: "  " })]) {
				const refused = await call(g, "POST", "/api/notify", { body });
				deepStrictEqual([refused.status, refused.json], [400, { error: "title_required" }], body);
			}
			const from = first.frames.length;
			const sent = await call(g, "POST", "/api/notify", { body: JSON.stringify({ title, note: "setup route" }) });
			strictEqual(sent.status, 200);
			const id = (sent.json as { sent?: ReminderPayload } | null)?.sent?.id;
			ok(id, `POST /api/notify answered ${sent.text.slice(0, 80)}`);
			await first.until(`reminder ${title}`, (frame) => frame.type === "reminder" && frame.data.title === title, from);
			await first.barrier();
			deepStrictEqual(reminders(first.frames.slice(from)).map((r) => [r.id, r.title, r.note]), [[id, title, "setup route"]]);
			first.send({ type: "reminder.ack", data: { id } });
			await first.barrier();
			second = await notifySocket(g);
			second.send({ type: "hello", data: { client: "android", version: "test" } });
			await second.barrier();
			deepStrictEqual(reminders(second.frames).filter((r) => r.title === title || r.id === g.oldReminder), [], "a new connection was offered an acked or old reminder");
			deepStrictEqual(reminders(first.frames).filter((r) => r.id === g.oldReminder), [], "the old planned reminder was sent");
		} finally {
			first.close();
			second?.close();
		}
	} },
	{ name: "the-old-schedule-service-is-never-contacted-and-the-old-files-stay-as-they-were", run: async (g) => {
		// The old gateway answered this route only after asking the schedule service for its routines.
		await call(g, "POST", "/api/routines/x/test");
		strictEqual(g.standInRequests(), 0, "the gateway contacted the old schedule service");
		for (const [path, before] of Object.entries(g.oldFiles)) deepStrictEqual(fileState(path), before, path.slice(g.home.length));
	} },
	{ name: "the-gateway-log-holds-no-old-token-and-no-notion-word", run: async (g) => {
		strictEqual((await call(g, "GET", "/api/health")).status, 200);
		ok(!g.log().includes(OLD_FILE_TEXT), "the gateway log shows the old token");
		const line = g.log().split("\n").find((text) => /notion/i.test(text));
		strictEqual(line, undefined, "the gateway log mentions Notion");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/main.ts", anchor: "const rel = pathname ===", lines: 1 },
	{ file: "src/main.ts", anchor: `if (url.pathname === "/api/notify" && req.method === "POST")` },
	{ file: "src/main.ts", anchor: "const reminders = new PhoneReminders(", lines: 8 },
];

/** The gateway of a mutant tree (runMutant copies src and what it imports); the run's supervisor ends it with the child. */
export const load = async (src: string): Promise<Gateway> => startGateway(join(src, "main.ts"));
