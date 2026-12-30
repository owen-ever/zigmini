import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { hashSecret, newDeviceCredentials } from "../../src/devices.ts";
import type { Envelope } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { freePort, waitForLine, within } from "../contract/harness.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

// Improvement 928: a work's conversation on the two ports of the phones, on a real gateway process without an engine. Only an approved phone
// reads it, writes to it and stops it, only on the port kind it was approved on, and it loses all of that at once when it is removed. The
// mutation run starts the same gateway from a mutated src.

const ROOT = join(import.meta.dir, "../..");
const AGENT = "zigmini-android/work-chat-phones";
const TITLE = "Sort the shelf";

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/main.ts", anchor: "if (encrypted && url.pathname === ENROLL_REQUEST_PATH) {", lines: 5 },
	{ file: "src/main.ts", anchor: "function removeDevice(id: string)" },
];
export const PHONE_OPERATORS: readonly MutationOperator[] = [
	{ name: "other-port-kind", pattern: /headers, encrypted\)/g, replace: () => "headers, !encrypted)" },
	{ name: "socket-stays-open", pattern: /closeDevice\(id\);/g, replace: () => "" },
];

/** A phone as the gateway sees it: the port it comes to and the credential it shows. */
interface Caller { readonly name: string; readonly base: string; readonly credential: string | null }
interface Phone { readonly id: string; readonly credential: string }
export interface Phones {
	readonly web: string;
	readonly plain: string;
	readonly encrypted: string;
	readonly work: string;
	readonly approved: { readonly plain: Phone; readonly encrypted: Phone };
	readonly removed: { readonly plain: Phone; readonly encrypted: Phone };
	stop(): Promise<void>;
}

/** Starts `bun <main>` on an isolated home with one work and four approved phones, two of each port kind. */
export async function startPhones(main: string): Promise<Phones> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-work-chat-phones-"))), home = join(root, "home"), dataDir = join(root, "data"), cwd = join(root, "work");
	for (const dir of [join(home, "secrets"), dataDir, cwd, join(root, "no-tailscale")]) mkdirSync(dir, { recursive: true });
	writeFileSync(join(home, "secrets", "omo-ws-token"), "work-chat-phones-bridge-token\n", { mode: 0o600 });
	const [webPort, plainPort, tlsPort, bridgePort] = [freePort(), freePort(), freePort(), freePort()];
	writeFileSync(join(home, "access.json"), JSON.stringify({ choice: "lan", url: `http://127.0.0.1:${plainPort}` }));
	const store = new Store(dataDir);
	const { work, command } = store.createWork({ ownerConv: "main", title: TITLE, goal: "a tidy shelf", cwd, sessionPath: join(root, "sessions", "work.jsonl"), requestKey: "work-chat-phones",
		sourceSessionPath: join(root, "sessions", "main.jsonl"), payload: { instructions: "Sort the shelf by colour." } });
	store.setWorkCommandDelivery(command.id, "accepted");
	const phone = (encrypted: boolean): Phone => {
		const { id, secret, code } = newDeviceCredentials();
		store.addDevice({ id, name: "Contract phone", model: "Contract", secretHash: hashSecret(secret), code, encrypted, replaces: null, now: Date.now() });
		return { id, credential: `${id}.${secret}` };
	};
	const approved = { plain: phone(false), encrypted: phone(true) }, removed = { plain: phone(false), encrypted: phone(true) };
	store.close();
	const proc = Bun.spawn([process.execPath, main], {
		cwd: dirname(dirname(main)), stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: {
			PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), HOME: root, TMPDIR: process.env.TMPDIR ?? tmpdir(), LANG: "en_US.UTF-8",
			ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(plainPort), ZGW_LAN_TLS_PORT: String(tlsPort),
			ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.test-work-chat-phones", BUN_INSTALL: join(root, "bun"), ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9",
			ZGW_DATA_DIR: dataDir, ZGW_MEDIA_DIR: join(root, "media"), ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_WEB_DIR: join(ROOT, "web"), ZGW_DOCUMENT_READER_DIR: join(ROOT, "assets", "document-reader"),
			// No bridge runs: the gateway keeps a text for the work until there is one.
			ZGW_OMO_URL: `ws://127.0.0.1:${bridgePort}`, ZGW_OMO_CWD: cwd, ZGW_OMO_SESSION_DIR: join(root, "sessions"), ...testTrashEnv(join(root, "test-trash")),
		},
	});
	let log = "";
	const monitor = waitForLine(proc, /zigmini-gateway listening/, "work chat phones gateway", 60_000, (text) => { log += text; });
	const stop = async () => {
		if (proc.exitCode === null) proc.kill("SIGTERM");
		await within(proc.exited, "work chat phones gateway exit", 30_000).catch(async () => {
			proc.kill("SIGKILL");
			await proc.exited;
		});
		await monitor.drained.catch(() => undefined);
		rmSync(root, { recursive: true, force: true });
	};
	try {
		await monitor.ready;
	} catch (error) {
		await stop();
		throw new Error(`${String(error)}\n${log.slice(-2000)}`);
	}
	return { web: `http://127.0.0.1:${webPort}`, plain: `http://127.0.0.1:${plainPort}`, encrypted: `https://127.0.0.1:${tlsPort}`, work: work.id, approved, removed, stop };
}

const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const headersOf = ({ credential }: Caller) => ({ "user-agent": AGENT, ...(credential === null ? {} : { authorization: `Bearer ${credential}` }) });
/** The gateway made the certificate of its encrypted port itself; the app knows it by its print. */
const ask = (caller: Caller, path: string, init: RequestInit = {}) => fetch(`${caller.base}${path}`, {
	...init, headers: { ...Object.fromEntries(new Headers(init.headers)), ...headersOf(caller) }, tls: { rejectUnauthorized: false }, signal: AbortSignal.timeout(20_000),
} as RequestInit);

/** The socket of a phone, or null when the gateway refuses it. */
async function connect(caller: Caller) {
	const socket = new WebSocket(`${caller.base.replace("http", "ws")}/ws`, { headers: headersOf(caller), tls: { rejectUnauthorized: false } } as unknown as string[]);
	const opened = Promise.withResolvers<boolean>(), closed = Promise.withResolvers<number>(), events: Envelope[] = [], waiters = new Set<() => void>();
	socket.addEventListener("open", () => opened.resolve(true));
	socket.addEventListener("error", () => opened.resolve(false));
	socket.addEventListener("close", ({ code }) => { opened.resolve(false); closed.resolve(code); });
	socket.addEventListener("message", ({ data }) => {
		events.push(JSON.parse(String(data)));
		for (const waiter of waiters) waiter();
	});
	if (!await within(opened.promise, `socket of ${caller.name}`, 20_000)) return null;
	return {
		events, closed: closed.promise, close: () => socket.close(), send: (type: string, data: unknown) => socket.send(JSON.stringify({ type, data })),
		async wait(what: string, wants: (event: Envelope) => boolean): Promise<Envelope> {
			const found = Promise.withResolvers<Envelope>();
			const look = () => { const event = events.find(wants); if (event) found.resolve(event); };
			waiters.add(look);
			look();
			try { return await within(found.promise, `${caller.name}: ${what}`, 20_000); } finally { waiters.delete(look); }
		},
	};
}

/** Opens the conversation as the app does, and waits for its page. */
async function watching(g: Phones, caller: Caller) {
	const socket = await connect(caller);
	ok(socket, `${caller.name} gets no socket`);
	socket.send("hello", { client: "zigmini-android", version: "3.3.2" });
	const snapshot = await socket.wait("the first frame", (event) => event.type === "state.snapshot");
	strictEqual((snapshot.data as { workChat?: unknown }).workChat, true);
	socket.send("work.chat.open", { workId: g.work });
	const page = await socket.wait("the page of the work", (event) => event.type === "work.chat.page" && event.conv === `work:${g.work}`);
	strictEqual((page.data as { work: { title: string } }).work.title, TITLE);
	return socket;
}

const says = (text: string) => (event: Envelope) => event.type === "work.chat.row" && (event.data as { row: { text?: string } }).row.text === text;
const ports = (g: Phones) => [["plain", g.plain], ["encrypted", g.encrypted]] as const;

export const GUARDS: readonly Guard<Phones>[] = [
	{ name: "an approved phone reads a work's conversation and writes to it on the port it was approved on", run: async (g) => {
		for (const [kind, base] of ports(g)) {
			const caller = { name: `approved phone, ${kind} port`, base, credential: g.approved[kind].credential }, socket = await watching(g, caller), text = `from the ${kind} port ${crypto.randomUUID()}`;
			try {
				strictEqual((await ask(caller, `/api/works/${g.work}/chat/messages`, json({ id: crypto.randomUUID(), text }))).status, 200, caller.name);
				await socket.wait("its own text", says(text));
				const page = await ask(caller, `/api/works/${g.work}/chat`);
				strictEqual(page.status, 200, caller.name);
				ok(((await page.json()) as { rows: { text?: string }[] }).rows.some((row) => row.text === text), `${caller.name} reads its own text`);
			} finally { socket.close(); }
		}
	} },
	{ name: "a phone without an approval for this port reaches no conversation, and what it asks for changes nothing", run: async (g) => {
		const web = async (path: string, init?: RequestInit) => (await fetch(`${g.web}${path}`, init)).json() as Promise<any>;
		const { token } = await web("/api/enroll/tokens", json({ createdBy: "web" }));
		const asked = await ask({ name: "new phone", base: g.encrypted, credential: null }, "/api/enroll/exchange", json({ token, deviceName: "Waiting phone", model: "Contract" }));
		strictEqual(asked.status, 202, "the computer has to allow a phone on the encrypted port");
		const { claim } = await asked.json() as { claim: string };
		// All that this claim is good for: the phone may ask on the encrypted port what became of its request.
		for (const [kind, base] of ports(g)) {
			const answer = await ask({ name: "waiting phone", base, credential: claim }, "/api/enroll/request"), { state = null } = await answer.json() as { state?: string };
			deepStrictEqual([answer.status, state], kind === "encrypted" ? [200, "pending"] : [401, null], `the waiting phone asks for its request, ${kind} port`);
		}
		const everything = async () => {
			const { items, slots } = await web("/api/work-status");
			return { rows: (await web(`/api/works/${g.work}/chat`)).rows, items, slots };
		};
		const kept = await everything(), chat = `/api/works/${g.work}/chat`;
		const callers: Caller[] = ports(g).flatMap(([kind, base]) => [
			{ name: `phone without a credential, ${kind} port`, base, credential: null }, { name: `phone with an invented credential, ${kind} port`, base, credential: `0123456789abcdef.${"x".repeat(43)}` },
			{ name: `phone that waits for its approval, ${kind} port`, base, credential: claim },
			{ name: `phone approved on the other port, ${kind} port`, base, credential: g.approved[kind === "plain" ? "encrypted" : "plain"].credential },
		]);
		for (const caller of callers) {
			const form = new FormData();
			form.append("image", new Blob([new Uint8Array(8)], { type: "image/png" }), "photo.png");
			const requests: readonly (readonly [string, RequestInit?])[] = [
				[chat], [`${chat}?before=x`], [`${chat}/messages`, json({ id: crypto.randomUUID(), text: "not approved" })], [`${chat}/stop`, json({ id: crypto.randomUUID(), what: "answer" })],
				[`${chat}/stop`, json({ id: crypto.randomUUID(), what: "work" })], ["/api/work-status/dismiss", json({ id: g.work })], ["/api/upload", { method: "POST", body: form }],
			];
			for (const [path, init] of requests) strictEqual((await ask(caller, path, init)).status, 401, `${caller.name}: ${init?.method ?? "GET"} ${path}`);
			strictEqual(await connect(caller), null, `${caller.name}: the socket opened`);
		}
		deepStrictEqual(await everything(), kept);
	} },
	{ name: "a removed phone loses its open socket at once and gets nothing of the work after it", run: async (g) => {
		const remove = async (id: string) => (await fetch(`${g.web}/api/devices/${id}`, { method: "DELETE" })).status;
		strictEqual(await remove("0123456789abcdef"), 404, "a phone that nobody knows");
		for (const [kind, base] of ports(g)) {
			const caller = { name: `removed phone, ${kind} port`, base, credential: g.removed[kind].credential }, socket = await watching(g, caller), text = `after the removal ${crypto.randomUUID()}`;
			try {
				strictEqual(await remove(g.removed[kind].id), 200, caller.name);
				strictEqual(await within(socket.closed, `${caller.name}: the close of its socket`, 10_000), 4401);
				strictEqual((await fetch(`${g.web}/api/works/${g.work}/chat/messages`, json({ id: crypto.randomUUID(), text }))).status, 200);
				ok(!socket.events.some(says(text)), `${caller.name} heard of a text after its removal`);
				strictEqual((await ask(caller, `/api/works/${g.work}/chat`)).status, 401, caller.name);
				strictEqual(await connect(caller), null, `${caller.name}: a new socket opened`);
			} finally { socket.close(); }
		}
	} },
];

/** Starts the gateway of a mutant tree for its guards (test/fixtures/mutation.ts runs this in a child process). */
export const load = (src: string): Promise<Phones> => startPhones(join(src, "main.ts"));
