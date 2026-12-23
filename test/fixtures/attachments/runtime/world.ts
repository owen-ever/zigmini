// One isolated gateway + native OMO candidate + real helpers, driven like a browser or phone over real HTTP and WS.
// The selector is the same source built with its test flag, because the shipping binary always resolves the real
// account home through getpwuid; the document reader is the unmodified packaged binary.
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, watch, writeFileSync } from "node:fs";
import { createServer, type Server as NetServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { candidateExecutable } from "../../../../src/engine/install.ts";
import { buildCandidate, engineRoot } from "../engine/candidate.ts";
import { cleanup as cleanupSelector, fixture as selectorFixture, root as repository, type World as SelectorWorld } from "../host-selector/harness.ts";
import { connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../../inbox-server.ts";
import type { HarnessOptions } from "../../../contract/harness.ts";
import { removeOwnedTemp } from "../../owned-temp.ts";

export const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
export const safe = (value: string) => value.replaceAll(homedir(), "~");
export type Route = "ocr" | "pages" | "native-document";
const packaged = join(repository, "assets/document-reader");

export interface Ledger { readonly resources: { kind: string; path?: string; pid?: number; state: string }[] }
export const ledger: Ledger = { resources: [] };
const trash = async (root: string) => {
	removeOwnedTemp(root);
	ledger.resources.push({ kind: "gateway-root", path: safe(root), state: "removed" });
};

// One test-flag selector build per source digest: a per-world compile and module cache was the main disk cost of a run.
const selectorSources = ["Protocol.swift", "HostSelector.swift", "main.swift"].map(name => join(repository, "host/document-reader", name));
let selectorCache: string | undefined;
async function cachedSelector(): Promise<string> {
	const key = sha(Buffer.concat(selectorSources.map(path => readFileSync(path)))).slice(0, 16);
	const root = join(tmpdir(), `attachment-selector-${key}`);
	const binary = join(root, "selector");
	selectorCache = root;
	if (existsSync(binary)) return binary;
	mkdirSync(root, { recursive: true });
	const version = (await Bun.$`sw_vers -productVersion`.text()).trim();
	const partial = join(root, "selector-partial");
	await Bun.$`xcrun swiftc -warnings-as-errors -target ${`arm64-apple-macosx${version}`} -D HOST_SELECTOR_TESTING -module-cache-path ${join(root, "cache")} ${selectorSources} -o ${partial}`.quiet();
	renameSync(partial, binary);
	ledger.resources.push({ kind: "selector-cache", path: safe(root), state: "created" });
	return binary;
}
process.once("exit", () => {
	if (!selectorCache || process.env.ATTACHMENT_KEEP_CACHE === "1" || !existsSync(selectorCache)) return;
	removeOwnedTemp(selectorCache);
});
async function assets(temp: string, readerControl: string | null): Promise<string> {
	const selector = await cachedSelector();
	const dir = join(temp, "assets");
	mkdirSync(dir, { mode: 0o700 });
	copyFileSync(selector, join(dir, "host-selector"));
	chmodSync(join(dir, "host-selector"), 0o755);
	const manifest = JSON.parse(readFileSync(join(packaged, "manifest.json"), "utf8"));
	if (readerControl) {
		const real = join(dir, "real-document-reader");
		copyFileSync(join(packaged, "document-reader"), real);
		chmodSync(real, 0o755);
		mkdirSync(readerControl, { mode: 0o700 });
		await Bun.$`mkfifo ${join(readerControl, "release")}`.quiet();
		// Holds one real reader child inside the read lease; every later child runs straight through.
		writeFileSync(join(dir, "document-reader"), `#!/bin/sh\nif /bin/rm "${join(readerControl, "armed")}" 2>/dev/null; then\n  : > "${join(readerControl, "reached")}"\n  /bin/cat "${join(readerControl, "release")}" > /dev/null\nfi\nexec "${real}" "$@"\n`);
		chmodSync(join(dir, "document-reader"), 0o755);
		manifest.executables["document-reader"].buildSha256 = sha(readFileSync(join(dir, "document-reader")));
	} else copyFileSync(join(packaged, "document-reader"), join(dir, "document-reader"));
	manifest.executables["host-selector"].buildSha256 = sha(readFileSync(join(dir, "host-selector")));
	writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
	return dir;
}
// The bridge starts the engine once, right after the harness writes the catalog, so a vision route has to replace the
// catalog inside that launch. The harness itself stays untouched.
function routeWrapper(temp: string, route: Route): string {
	const path = join(temp, "omo-route");
	writeFileSync(path, `#!/bin/sh\n"${process.execPath}" "${join(import.meta.dir, "route-catalog.ts")}" "$ZGW_OMO_AGENT_DIR" "${route}" || exit 70\nexec "${candidateExecutable(engineRoot)}" "$@"\n`);
	chmodSync(path, 0o755);
	return path;
}
export class WebClient {
	cookie: string | null = null;
	socket: InboxSocket | null = null;
	constructor(readonly base: string) {}
	headers(extra: Record<string, string> = {}): Record<string, string> {
		return { origin: this.base, "x-zigmini-host-files": "1", "content-type": "application/json", ...(this.cookie ? { cookie: this.cookie } : {}), ...extra };
	}
	async post(path: string, body: unknown, headers?: Record<string, string>): Promise<Response> {
		const response = await fetch(this.base + path, { method: "POST", headers: headers ?? this.headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
		const set = response.headers.get("set-cookie");
		if (set) this.cookie = set.split(";")[0] ?? null;
		return response;
	}
	get(path: string, headers?: Record<string, string>): Promise<Response> {
		return fetch(this.base + path, { headers: headers ?? this.headers({ referer: `${this.base}/` }), signal: AbortSignal.timeout(60_000) });
	}
	async connect(): Promise<InboxSocket> {
		this.socket = await connectInboxSocket(this.base.replace("http:", "ws:") + "/ws", { origin: this.base, ...(this.cookie ? { cookie: this.cookie } : {}) });
		const ready = this.socket.wait(event => event.type === "state.snapshot");
		this.socket.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "1" } }));
		await ready;
		return this.socket;
	}
}

export interface StartOptions {
	readonly barrierManual?: boolean;
	readonly readerBarrier?: boolean;
	readonly barrierStage?: string;
	readonly gatewayEntry?: () => string;
	readonly agentsOpen?: boolean;
	readonly env?: Record<string, string>;
	readonly omoBin?: string;
	/** Input kinds the fake model declares, for the "ocr" route on another engine. */
	readonly modelInput?: HarnessOptions["modelInput"];
	readonly q03?: HarnessOptions["q03"];
}
export interface Selected { readonly attachmentId: string; readonly operationId: string; readonly pickerId: string; readonly entryToken: string }

export class RuntimeWorld {
	private reached = Promise.withResolvers<void>();
	private released = Promise.withResolvers<void>();
	private barrier: NetServer | null = null;
	private constructor(
		readonly server: InboxServer, readonly files: SelectorWorld, readonly web: WebClient,
		readonly route: Route, readonly modelLog: string, readonly q03: boolean,
	) {}
	private armed = { value: true };
	private readerControl: string | null = null;
	barrierArm(): void { this.armed.value = true; }
	armReader(): void { writeFileSync(join(this.readerControl!, "armed"), ""); }
	async readerReached(): Promise<void> {
		const control = this.readerControl!, marker = join(control, "reached");
		const seen = Promise.withResolvers<void>();
		const watcher = watch(control, () => { if (existsSync(marker)) seen.resolve(); });
		if (existsSync(marker)) seen.resolve();
		const timer = setTimeout(() => seen.reject(new Error("reader_barrier_not_reached")), 60_000);
		try { await seen.promise; } finally { clearTimeout(timer); watcher.close(); }
	}
	readerRelease(): void { writeFileSync(join(this.readerControl!, "release"), "go\n"); }
	barrierReached(): Promise<void> { return this.reached.promise; }
	barrierRelease(): void { this.released.resolve(); }
	private bindControls(armed: { value: boolean }, readerControl: string | null): void { this.armed = armed; this.readerControl = readerControl; }
	private attach(barrier: NetServer, reached: ReturnType<typeof Promise.withResolvers<void>>, released: ReturnType<typeof Promise.withResolvers<void>>): void { this.barrier = barrier; this.reached = reached; this.released = released; }
	static async start(route: Route = "ocr", options: StartOptions = {}): Promise<RuntimeWorld> {
		const files = selectorFixture();
		const readerControl = options.readerBarrier ? join(files.temp, "reader-control") : null;
		let dir: string;
		try { dir = await assets(files.temp, readerControl); }
		catch (error) {
			if (options.q03) cleanupSelector();
			throw error;
		}
		const armed = { value: !options.barrierManual };
		let log = "";
		const reached = Promise.withResolvers<void>(), released = Promise.withResolvers<void>();
		const env: Record<string, string> = { ...options.env };
		let barrier: NetServer | null = null;
		if (options.barrierStage) {
			const path = join(files.temp, "b");
			const server = createServer(socket => {
				socket.on("error", () => undefined);
				socket.once("data", () => {
					if (!armed.value) { socket.end("go\n"); return; }
					reached.resolve();
					void released.promise.then(() => socket.end("go\n"));
				});
			});
			await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(path, resolve); });
			barrier = server;
			env.HOST_SELECTOR_TEST_BARRIER = path;
			env.HOST_SELECTOR_TEST_STAGE = options.barrierStage;
		}
		if (!options.q03 && !options.omoBin) await buildCandidate();
		const server = await startInboxServer({
			cleanupRoot: trash,
			omoBin: options.q03 ? undefined : (options.omoBin ?? (route === "ocr" ? candidateExecutable(engineRoot) : routeWrapper(files.temp, route))),
			modelFixture: options.q03 ? undefined : join(import.meta.dir, "model.ts"),
			q03: options.q03,
			modelInput: options.modelInput,
			gatewayEntry: options.gatewayEntry,
			agentsOpen: options.agentsOpen,
			env: { ZGW_DOCUMENT_READER_DIR: dir, HOST_SELECTOR_TEST_HOME: files.home, HOST_SELECTOR_TEST_COMPUTER: files.computer, ...env },
			prepare: harness => { log = harness.fakeModelLog; },
		}).catch((error: unknown) => {
			if (options.q03) {
				barrier?.close();
				try { cleanupSelector(); } catch (cleanup) { throw new AggregateError([error, cleanup], "Q03 startup cleanup failed"); }
			}
			throw error;
		});
		ledger.resources.push({ kind: "gateway", pid: server.gatewayPid ?? -1, state: "started" });
		const web = new WebClient(server.webUrl);
		const world = new RuntimeWorld(server, files, web, route, log, options.q03 !== undefined);
		world.bindControls(armed, readerControl);
		if (barrier) world.attach(barrier, reached, released);
		return world;
	}
	async modelEntered(gate: string): Promise<void> { await fetch(`${this.server.harness.fakeModelUrl}/__control/entered/${gate}`); }
	async modelRelease(gate: string): Promise<void> { await fetch(`${this.server.harness.fakeModelUrl}/__control/release/${gate}`); }
	async history(conv: string): Promise<{ type: string; seq: number }[]> {
		const socket = this.web.socket!;
		const after = socket.events.length;
		socket.socket.send(JSON.stringify({ type: "history.get", conv, limit: 500 }));
		const event = await socket.wait(e => e.type === "history" && e.conv === conv, after, 30_000);
		return (event.data as { events: { type: string; seq: number }[] }).events;
	}
	private async reconnect(): Promise<void> {
		await this.web.socket?.close().catch(() => undefined);
		await this.web.connect();
	}
	/** Real crash: the gateway gets no chance to flush, then starts again on the same data. */
	async crashAndRestart(whileStopped?: () => void): Promise<void> {
		const pid = this.server.gatewayPid;
		if (pid === null) throw new Error("gateway_not_running");
		process.kill(pid, "SIGKILL");
		await this.server.restart(async () => { whileStopped?.(); });
		ledger.resources.push({ kind: "gateway", pid: this.server.gatewayPid ?? -1, state: "restarted-after-crash" });
		await this.reconnect();
	}
	async restartWith(whileStopped: () => void): Promise<void> {
		await this.server.restart(async () => { whileStopped(); });
		ledger.resources.push({ kind: "gateway", pid: this.server.gatewayPid ?? -1, state: "restarted" });
		await this.reconnect();
	}
	requests(): { path: string; body: Record<string, unknown> }[] {
		if (this.q03) throw new Error("q03_fixture_requests_unavailable");
		if (!existsSync(this.modelLog)) return [];
		return readFileSync(this.modelLog, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
	}
	private saveModelLog(): void {
		if (this.q03) return;
		// Bug 405: a plain run keeps the log in this world's temp folder; QA names its evidence folder with ZGW_TEST_EVIDENCE_DIR
		// (the 293 QA used .omo/evidence/attachments-293/runtime), and the log goes to its model-logs folder.
		const evidence = process.env.ZGW_TEST_EVIDENCE_DIR;
		const dir = evidence ? join(evidence, "model-logs") : this.files.temp;
		mkdirSync(dir, { recursive: true });
		const rows = this.requests().map(row => { const { tools: _tools, ...rest } = row.body; return { path: row.path, body: rest }; });
		writeFileSync(join(dir, `${basename(this.files.temp)}-${this.route}.json`), safe(JSON.stringify(rows, null, 1)));
	}
	draft(): string { return crypto.randomUUID(); }
	async open(conv: string, draftId: string, client = this.web) {
		const response = await client.post("/api/host-file-pickers", { convId: conv, draftId });
		if (response.status !== 200) throw new Error(`picker_open:${response.status}:${await response.text()}`);
		return await response.json() as { pickerId: string; currentDirectoryToken: string };
	}
	async pick(conv: string, draftId: string, name: string, client = this.web, folder?: string): Promise<Selected> {
		const picker = await this.open(conv, draftId, client);
		const listing = async (directoryToken: string) => {
			const listed = await client.post(`/api/host-file-pickers/${picker.pickerId}/list`, { directoryToken });
			if (listed.status !== 200) throw new Error(`picker_list:${listed.status}:${await listed.text()}`);
			return (await listed.json() as { entries: { name: string; entryToken: string }[] }).entries;
		};
		let rows = await listing(picker.currentDirectoryToken);
		if (folder) {
			const directory = rows.find(entry => entry.name === folder);
			if (!directory) throw new Error(`picker_folder_missing:${folder}`);
			rows = await listing(directory.entryToken);
		}
		const row = rows.find(entry => entry.name === name);
		if (!row) throw new Error(`picker_entry_missing:${name}`);
		const operationId = crypto.randomUUID();
		const selected = await client.post(`/api/host-file-pickers/${picker.pickerId}/select`, { entryToken: row.entryToken, operationId });
		if (selected.status !== 202) throw new Error(`picker_select:${selected.status}:${await selected.text()}`);
		const receipt = await selected.json() as { attachmentId: string };
		return { attachmentId: receipt.attachmentId, operationId, pickerId: picker.pickerId, entryToken: row.entryToken };
	}
	/** Waits for the real status event, never a timer. A terminal failure returns too, so the caller can assert it. */
	async settled(id: string, states: readonly string[] = ["ready", "error", "unavailable", "discarded", "revoked", "bound"], client = this.web): Promise<Record<string, unknown>> {
		const socket = client.socket;
		if (!socket) throw new Error("socket_required");
		const event = socket.wait(e => e.type === "attachment.updated" && (e.data as { attachmentId?: string; state?: string }).attachmentId === id && states.includes(String((e.data as { state?: string }).state)), 0, 90_000);
		event.catch(() => undefined);
		const current = await client.get(`/api/attachments/${id}`);
		const status = await current.json() as Record<string, unknown>;
		if (states.includes(String(status.state))) return status;
		await event;
		return await (await client.get(`/api/attachments/${id}`)).json() as Record<string, unknown>;
	}
	send(conv: string, text: string, attachments: string[], submissionId: string = crypto.randomUUID(), client = this.web, extra: Record<string, unknown> = {}): string {
		if (!client.socket) throw new Error("socket_required");
		client.socket.socket.send(JSON.stringify({ type: "input.text", conv, data: { text, attachments, submissionId, ...extra } }));
		return submissionId;
	}
	async stop(): Promise<void> {
		const errors: unknown[] = [];
		this.saveModelLog();
		this.released.resolve();
		try { await this.web.socket?.close(); } catch (error) { errors.push(error); }
		try { await this.server.stop(); } catch (error) { errors.push(error); }
		this.barrier?.close();
		try { cleanupSelector(); } catch (error) { errors.push(error); }
		ledger.resources.push({ kind: "gateway", state: errors.length ? "stop-failed" : "stopped" });
		if (errors.length) throw new AggregateError(errors, "runtime world stop failed");
	}
}
