import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import { waitForLine, within } from "../contract/harness.ts";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

// Web onboarding todo 7 (plan web-onboarding-login, IS-12): route guards for the Notion token route and the /setup page of
// src/main.ts. main.ts starts the gateway when it is imported, so the guards run against a real gateway process (bun
// <src>/main.ts) on an isolated temp home and free ports, with no bridge behind it. Every request goes through curl so the
// caller's Host and headers are exactly what the guard says; a body goes through stdin, never the command line.
// The mutation run (test/mutation/accounts-web.test.ts) starts the same gateway from a mutated copy of src.

const ROOT = join(import.meta.dir, "../..");
/** A stand-in Notion token. It must never appear in a response, an event, the gateway log or the data folder. */
export const NOTION_SENTINEL = "zgw-test-notion-token-9c1e";
const PATH = "/api/settings/notion-token";
const FRONT = "front.example.net";
const APP_AGENT = "zigmini-android/notion-route-test";
const bearer = (credential: string) => `Bearer ${credential}`;

export interface Reply { readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly text: string; readonly json: unknown }

export interface Gateway {
	readonly root: string;
	readonly home: string;
	readonly webPort: number;
	readonly appPort: number;
	/** `<home>/secrets/notion-token`: the default of src/runtime/paths.ts, no override in the environment. */
	readonly tokenFile: string;
	readonly dataDir: string;
	readonly log: () => string;
	/** Resolves when the gateway log holds `count` lines with `mark` (waits on the log itself, bounded). */
	logged(mark: string, count: number): Promise<void>;
	readonly frames: () => readonly string[];
	readonly replies: Reply[];
	readonly phone: string;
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

/** Starts `bun <main>` on an isolated home. `main` is src/main.ts of the repository or of a mutant tree. */
export async function startGateway(main: string): Promise<Gateway> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-notion-route-")));
	const home = join(root, "home");
	const dataDir = join(root, "data");
	mkdirSync(join(home, "secrets"), { recursive: true });
	writeFileSync(join(home, "secrets", "omo-ws-token"), "notion-route-test-bridge-token\n", { mode: 0o600 });
	mkdirSync(join(root, "no-tailscale"), { recursive: true });
	const webPort = freePort();
	const appPort = freePort(webPort);
	let log = "";
	const waiters: (() => void)[] = [];
	const marks = (mark: string) => log.split(mark).length - 1;
	const proc: Subprocess<"ignore", "pipe", "pipe"> = Bun.spawn([process.execPath, main], {
		cwd: dirname(dirname(main)), stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: {
			PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), HOME: root, TMPDIR: process.env.TMPDIR ?? tmpdir(), LANG: "en_US.UTF-8",
			ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort),
			ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(appPort), ZGW_DATA_DIR: dataDir, ...testTrashEnv(join(root, "test-trash")),
			// No bridge runs: the engine link retries a closed port, which the routes under test do not need.
			ZGW_OMO_URL: `ws://127.0.0.1:${freePort(appPort)}`, ZGW_OMO_CWD: join(root, "work"), ZGW_OMO_SESSION_DIR: join(root, "sessions"),
			ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_SCHEDULE_FILE: join(root, "schedule.json"),
			// The page and the document reader are read from the repository: a mutant tree holds only src and what it imports.
			ZGW_WEB_DIR: join(ROOT, "web"), ZGW_DOCUMENT_READER_DIR: join(ROOT, "assets", "document-reader"),
		},
	});
	const monitor = waitForLine(proc, /zigmini-gateway listening/, "notion route gateway", 60_000, (text) => {
		log += text;
		for (const waiter of [...waiters]) waiter();
	});
	const stopProcess = async (): Promise<void> => {
		if (proc.exitCode === null) proc.kill("SIGTERM");
		try {
			await within(proc.exited, "notion route gateway exit", 30_000);
		} catch {
			proc.kill("SIGKILL");
			await within(proc.exited, "notion route gateway forced exit", 10_000);
		}
		await within(monitor.drained.catch(() => {}), "notion route gateway pipes", 10_000);
	};
	try {
		await monitor.ready;
	} catch (error) {
		await stopProcess();
		rmSync(root, { recursive: true, force: true });
		throw error;
	}
	const frames: string[] = [];
	const socket = new WebSocket(`ws://127.0.0.1:${webPort}/ws`);
	const opened = Promise.withResolvers<void>();
	socket.addEventListener("open", () => { socket.send(JSON.stringify({ type: "hello" })); opened.resolve(); });
	socket.addEventListener("error", () => opened.reject(new Error("gateway websocket failed")));
	socket.addEventListener("message", (message) => { frames.push(String(message.data)); });
	await within(opened.promise, "notion route gateway websocket", 30_000);
	const phone = (await enrollDevice(`http://127.0.0.1:${webPort}`, `http://127.0.0.1:${appPort}`, home, APP_AGENT)).credential;
	// The front name a proxy passes as Host (Tailscale Serve, the operator's domain) comes from access.json (src/gateway-hosts.ts).
	writeFileSync(join(home, "access.json"), `${JSON.stringify({ choice: "domain", url: `https://${FRONT}` })}\n`);
	return {
		root, home, webPort, appPort, tokenFile: join(home, "secrets", "notion-token"), dataDir, log: () => log, frames: () => frames, replies: [], phone,
		logged: (mark, count) => within(new Promise<void>((resolve) => {
			const check = () => {
				if (marks(mark) < count) return;
				waiters.splice(waiters.indexOf(check), 1);
				resolve();
			};
			waiters.push(check);
			check();
		}), `gateway log line ${mark} x${count}`, 10_000),
		stop: async () => {
			socket.close();
			await stopProcess();
			if (root.startsWith(realpathSync(tmpdir()))) rmSync(root, { recursive: true, force: true });
		},
	};
}

interface Call { readonly port?: number; readonly host?: string; readonly headers?: Readonly<Record<string, string>>; readonly body?: string }

/** One curl request to 127.0.0.1 with `host` as its Host header. The answer is recorded in `g.replies`. */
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
	const reply = { status: Number(head[0]?.split(" ")[1]), headers, text, json };
	g.replies.push(reply);
	return reply;
}

const put = (g: Gateway, token: unknown, options: Call = {}) => call(g, "PUT", PATH, { ...options, body: JSON.stringify({ token }) });
const mode = (path: string) => statSync(path).mode & 0o777;
const reset = (g: Gateway) => rmSync(g.tokenFile, { force: true });
const frontCaller = { host: FRONT, headers: { origin: `https://${FRONT}`, "sec-fetch-site": "same-origin" } };

function everyFile(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? everyFile(join(dir, entry.name)) : [join(dir, entry.name)]);
}

export const GUARDS: readonly Guard<Gateway>[] = [
	{ name: "get-answers-only-whether-a-token-is-set", run: async (g) => {
		reset(g);
		const unset = await call(g, "GET", PATH);
		deepStrictEqual([unset.status, unset.json, unset.headers["cache-control"]], [200, { set: false }, "no-store"]);
		writeFileSync(g.tokenFile, NOTION_SENTINEL, { mode: 0o600 });
		const set = await call(g, "GET", PATH);
		deepStrictEqual([set.status, set.json, set.headers["cache-control"]], [200, { set: true }, "no-store"]);
		ok(!set.text.includes(NOTION_SENTINEL), "GET shows the token");
	} },
	{ name: "put-writes-the-token-file-with-mode-0600-and-answers-without-the-token", run: async (g) => {
		reset(g);
		const first = await put(g, `  ${NOTION_SENTINEL}\n`);
		deepStrictEqual([first.status, first.json, first.headers["cache-control"]], [200, { ok: true, set: true }, "no-store"]);
		// Stored the way `zigmini setup --notion-token-file` stores it: the trimmed token, nothing else (src/cli/setup.ts notionStep).
		strictEqual(readFileSync(g.tokenFile, "utf8"), NOTION_SENTINEL);
		strictEqual(mode(g.tokenFile), 0o600);
		deepStrictEqual((await call(g, "GET", PATH)).json, { set: true });
		// A file another tool left readable by others is closed again, and the secrets folder already existing is no error.
		chmodSync(g.tokenFile, 0o644);
		const second = await put(g, "zgw-test-notion-token-second");
		deepStrictEqual([second.status, second.json], [200, { ok: true, set: true }]);
		strictEqual(readFileSync(g.tokenFile, "utf8"), "zgw-test-notion-token-second");
		strictEqual(mode(g.tokenFile), 0o600);
	} },
	{ name: "put-creates-the-secrets-folder-when-it-is-missing", run: async (g) => {
		const kept = readFileSync(join(g.home, "secrets", "omo-ws-token"));
		rmSync(join(g.home, "secrets"), { recursive: true, force: true });
		try {
			strictEqual((await put(g, NOTION_SENTINEL)).status, 200);
			strictEqual(readFileSync(g.tokenFile, "utf8"), NOTION_SENTINEL);
			strictEqual(mode(join(g.home, "secrets")), 0o700);
		} finally {
			mkdirSync(join(g.home, "secrets"), { recursive: true });
			writeFileSync(join(g.home, "secrets", "omo-ws-token"), kept, { mode: 0o600 });
		}
	} },
	{ name: "an-empty-or-malformed-token-is-refused-and-nothing-is-written", run: async (g) => {
		reset(g);
		for (const token of ["", "   ", "two words", "line\nbreak", 5, null, ["x"]]) {
			const refused = await put(g, token);
			deepStrictEqual([refused.status, refused.json, refused.headers["cache-control"]], [400, { ok: false, error: "invalid_token" }, "no-store"], JSON.stringify(token));
		}
		for (const body of ["", "{", "[]", "null", "{}"]) {
			const refused = await call(g, "PUT", PATH, { body });
			deepStrictEqual([refused.status, refused.json], [400, { ok: false, error: "invalid_token" }], body);
		}
		strictEqual(existsSync(g.tokenFile), false);
	} },
	{ name: "only-get-and-put-are-served", run: async (g) => {
		reset(g);
		for (const method of ["POST", "DELETE", "PATCH"]) {
			const refused = await call(g, method, PATH, { body: JSON.stringify({ token: NOTION_SENTINEL }) });
			deepStrictEqual([refused.status, refused.json, refused.headers["cache-control"]], [405, { error: "method_not_allowed" }, "no-store"], method);
		}
		strictEqual(existsSync(g.tokenFile), false);
	} },
	{ name: "the-front-host-a-proxied-caller-and-a-browser-without-the-owner-proof-are-refused-for-read-and-write", run: async (g) => {
		reset(g);
		const loopback = `127.0.0.1:${g.webPort}`;
		const callers: readonly [string, Call][] = [
			["front host", frontCaller],
			["front host without browser headers", { host: FRONT }],
			["loopback Host behind a proxy", { headers: { "x-forwarded-for": "203.0.113.5" } }],
			["loopback Host with a Tailscale identity header", { headers: { "tailscale-user-login": "operator@example.com" } }],
			["browser on the Mac without the owner proof", { headers: { origin: `http://${loopback}`, "sec-fetch-site": "same-origin" } }],
			["foreign origin", { headers: { origin: "https://evil.example.com", "sec-fetch-site": "cross-site" } }],
		];
		for (const [name, caller] of callers) {
			for (const reply of [await call(g, "GET", PATH, caller), await put(g, NOTION_SENTINEL, caller)]) {
				strictEqual(reply.status, 403, name);
				const body = reply.json as { ok?: unknown; code?: unknown } | null;
				deepStrictEqual([body?.ok, body?.code, reply.headers["cache-control"]], [false, "mac_only", "no-store"], name);
			}
		}
		strictEqual(existsSync(g.tokenFile), false);
		// The refusal is this route's: the same front host still reads a route that is open to it.
		strictEqual((await call(g, "GET", "/api/health", frontCaller)).status, 200);
	} },
	{ name: "an-approved-phone-on-the-app-listener-is-refused", run: async (g) => {
		reset(g);
		const phone = { port: g.appPort, headers: { authorization: bearer(g.phone), "user-agent": APP_AGENT } };
		// The phone is approved: another app route answers it.
		strictEqual((await call(g, "GET", "/api/device/status", phone)).status, 200);
		for (const reply of [await call(g, "GET", PATH, phone), await put(g, NOTION_SENTINEL, phone)]) {
			strictEqual(reply.status, 403);
			strictEqual((reply.json as { code?: unknown } | null)?.code, "mac_only");
		}
		strictEqual((await put(g, NOTION_SENTINEL, { port: g.appPort })).status, 401);
		strictEqual(existsSync(g.tokenFile), false);
	} },
	{ name: "the-token-reaches-no-response-no-event-not-the-gateway-log-and-not-the-data-folder", run: async (g) => {
		reset(g);
		const before = g.log().split("notion_token_change").length - 1;
		strictEqual((await put(g, "")).status, 400);
		strictEqual((await put(g, NOTION_SENTINEL)).status, 200);
		// The audit line of the accepted write is the signal that everything the write logs is in the captured log.
		await g.logged("notion_token_change", before + 1);
		strictEqual((await call(g, "GET", "/api/health")).status, 200);
		for (const reply of g.replies) ok(!reply.text.includes(NOTION_SENTINEL), `a response shows the token: ${reply.text.slice(0, 80)}`);
		for (const frame of g.frames()) ok(!frame.includes(NOTION_SENTINEL), "an event shows the token");
		ok(g.frames().length > 0, "the event socket received nothing");
		ok(!g.log().includes(NOTION_SENTINEL), "the gateway log shows the token");
		// One audit line per accepted write, none for the refused one.
		strictEqual(g.log().split("notion_token_change").length - 1, before + 1);
		for (const file of everyFile(g.dataDir)) ok(!readFileSync(file).includes(NOTION_SENTINEL), `the data folder holds the token: ${file.slice(g.root.length)}`);
		ok(everyFile(g.dataDir).length > 0, "the data folder is empty");
	} },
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
		strictEqual((await call(g, "GET", "/setup", { port: g.appPort, headers: { authorization: bearer(g.phone), "user-agent": APP_AGENT } })).status, 404);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/main.ts", anchor: "async function notionTokenApi(" },
	{ file: "src/main.ts", anchor: "if (url.pathname === NOTION_TOKEN_PATH)", lines: 1 },
	{ file: "src/main.ts", anchor: "const rel = pathname ===", lines: 1 },
];

/** The gateway of a mutant tree (runMutant copies src and what it imports); the run's supervisor ends it with the child. */
export const load = async (src: string): Promise<Gateway> => startGateway(join(src, "main.ts"));
