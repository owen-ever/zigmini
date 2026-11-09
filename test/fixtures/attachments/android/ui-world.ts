// Isolated gateway for the emulator UI run. The host-selector is the HOST_SELECTOR_TESTING fixture build in an owned
// ZGW_DOCUMENT_READER_DIR with an owned Home and Computer; the shipping selector is never opened. Only provider replies are scripted.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { $ } from "bun";
import { RuntimeWorld } from "../runtime/world.ts";

const ROOT = resolve(import.meta.dir, "../../../..");
const BASE_COMMIT = "81416c5b95443ec17cdfd0f981e6b9312c04757b";
const sha = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const owned: string[] = [];
const temporary = (prefix: string) => { const path = realpathSync(mkdtempSync(join(tmpdir(), prefix))); owned.push(path); return path; };
const say = (value: unknown) => console.log(JSON.stringify(value));
const noModelLogCopy = (world: RuntimeWorld) => { (world as unknown as { saveModelLog(): void }).saveModelLog = () => undefined; };

type Trace = Record<string, unknown>;
type Link = { up: WebSocket; queue: string[] };

function relay(appUrl: string) {
	const trace: Trace[] = [];
	const selected: string[] = [];
	let device: Record<string, string> = {};
	let loseNextMessage = false;
	const sockets = new Set<Bun.ServerWebSocket<Link>>();
	const summarize = (dir: string, raw: string): Trace => {
		const frame = JSON.parse(raw) as { type?: string; conv?: string; data?: Record<string, unknown> };
		const data = frame.data ?? {};
		return { dir, type: frame.type, conv: frame.conv, capabilities: data.capabilities, state: data.state, attachmentId: data.attachmentId,
			text: typeof data.text === "string" ? data.text.slice(0, 120) : undefined, attachments: data.attachments, images: data.images, submissionId: data.submissionId, origin: data.origin, seq: (frame as { seq?: unknown }).seq };
	};
	const server = Bun.serve<Link>({
		hostname: "127.0.0.1", port: 0, maxRequestBodySize: 64 * 1024 * 1024, idleTimeout: 0,
		async fetch(req, srv) {
			const url = new URL(req.url);
			const headers = new Headers(req.headers);
			headers.delete("host");
			if (headers.has("authorization") || [...headers.keys()].some(key => key.startsWith("x-zigmini"))) {
				device = Object.fromEntries([...headers].filter(([key]) => !["content-length", "content-type", "accept-encoding", "connection", "upgrade"].includes(key) && !key.startsWith("sec-websocket")));
			}
			if (url.pathname === "/ws") {
				const up = new WebSocket(`${appUrl.replace("http:", "ws:")}/ws${url.search}`, { headers: Object.fromEntries(headers) } as never);
				return srv.upgrade(req, { data: { up, queue: [] } }) ? undefined : new Response("upgrade", { status: 400 });
			}
			const body = req.method === "GET" || req.method === "HEAD" ? undefined : new Uint8Array(await req.arrayBuffer());
			const response = await fetch(`${appUrl}${url.pathname}${url.search}`, { method: req.method, headers, body, redirect: "manual" });
			const bytes = new Uint8Array(await response.arrayBuffer());
			trace.push({ dir: "http", method: req.method, path: url.pathname, status: response.status, requestBytes: body?.byteLength ?? 0, responseBytes: bytes.byteLength });
			if (/\/api\/host-file-pickers\/[^/]+\/select$/.test(url.pathname) && response.status === 202) {
				selected.push((JSON.parse(new TextDecoder().decode(bytes)) as { attachmentId: string }).attachmentId);
			}
			const out = new Headers(response.headers);
			out.delete("content-encoding"); out.delete("content-length");
			return new Response(bytes, { status: response.status, headers: out });
		},
		websocket: {
			maxPayloadLength: 64 * 1024 * 1024, idleTimeout: 0,
			open(ws) {
				sockets.add(ws);
				const { up, queue } = ws.data;
				up.addEventListener("open", () => { for (const message of queue.splice(0)) up.send(message); });
				up.addEventListener("message", event => {
					const text = String(event.data), row = summarize("down", text);
					if (loseNextMessage && row.type === "message.user") { loseNextMessage = false; trace.push({ ...row, dropped: true }); return; }
					trace.push(row);
					ws.send(text);
				});
				up.addEventListener("close", () => ws.close());
			},
			message(ws, raw) {
				const text = String(raw);
				trace.push(summarize("up", text));
				if (ws.data.up.readyState === WebSocket.OPEN) ws.data.up.send(text); else ws.data.queue.push(text);
			},
			close(ws) { sockets.delete(ws); ws.data.up.close(); },
		},
	});
	const { port } = server;
	if (port === undefined) throw new Error("relay_port_missing");
	return {
		port, trace, selected,
		headers: () => device,
		drop() { for (const ws of [...sockets]) ws.close(); trace.push({ dir: "control", drop: true }); },
		lose() { loseNextMessage = true; },
		stop() { for (const ws of [...sockets]) ws.close(); server.stop(true); },
	};
}
type Relay = ReturnType<typeof relay>;

async function enrollment(world: RuntimeWorld, port: number) {
	writeFileSync(join(dirname(world.server.dataDir), "access.json"), JSON.stringify({ url: `http://10.0.2.2:${port}` }));
	const response = await fetch(`${world.server.webUrl}/api/enroll/tokens`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ createdBy: "android-qa" }) });
	if (![200, 201].includes(response.status)) throw new Error(`enroll_token:${response.status}:${await response.text()}`);
	const body = await response.json() as { token: string; payload: string };
	const params = new URLSearchParams(body.payload.split("?")[1]);
	params.set("u", `http://10.0.2.2:${port}`);
	return { secret: body.token, payload: `zigmini://enroll?${params}` };
}

async function statuses(link: Relay, appUrl: string) {
	return Promise.all(link.selected.map(async id => {
		const response = await fetch(`${appUrl}/api/attachments/${id}`, { headers: link.headers() });
		const row = await response.json() as Record<string, unknown>;
		return { id, status: response.status, name: row.name, state: row.state, sha256: row.sha256, bytes: row.bytes, readMode: row.readMode, error: row.error };
	}));
}

const toolResults = (world: RuntimeWorld) => world.requests().flatMap(request => {
	const messages = (request.body.messages ?? []) as { role?: string; content?: unknown }[];
	return messages.filter(message => message.role === "tool").map(message => typeof message.content === "string" ? message.content : JSON.stringify(message.content));
});

const corpus = temporary("zgw-android-corpus-");
await $`xcrun swiftc -parse-as-library -target arm64-apple-macosx27.0 -module-cache-path ${join(corpus, "cache")} ${join(ROOT, "test/fixtures/attachments/documents/Generate.swift")} -o ${join(corpus, "generate")} -framework PDFKit -framework CoreText`.quiet();
mkdirSync(join(corpus, "out"));
await $`${join(corpus, "generate")} ${join(corpus, "out")}`.quiet();

const world = await RuntimeWorld.start("ocr", { barrierStage: "copy.before" });
noModelLogCopy(world);
const fixtures: Record<string, Uint8Array> = {
	"q02-note.html": new TextEncoder().encode("<!doctype html><title>q02</title><p>Q02 HTML AMBER 311</p>"),
	"q02-note.md": new TextEncoder().encode("# q02\n\nQ02 MD CORAL 422\n"),
	"q02-note.txt": new TextEncoder().encode("Q02 TXT INDIGO 533\n"),
	"q03-text.pdf": new Uint8Array(readFileSync(join(corpus, "out/text.pdf"))),
	"q03-scan.pdf": new Uint8Array(readFileSync(join(corpus, "out/scan.pdf"))),
};
for (const [name, bytes] of Object.entries(fixtures)) world.files.file(name, bytes);
const link = relay(world.server.appUrl);
let old: { world: RuntimeWorld; link: Relay } | null = null;
let oldRoot: string | null = null;

say({ ready: true, selectorBuild: "HOST_SELECTOR_TESTING fixture", relayPort: link.port });
for await (const line of console) {
	const [command, argument] = line.trim().split(" ");
	try {
		if (command === "token") say({ token: await enrollment(world, link.port) });
		else if (command === "barrier") { await Promise.race([world.barrierReached(), Bun.sleep(60_000).then(() => { throw new Error("barrier_not_reached"); })]); say({ barrier: true }); }
		else if (command === "release") { world.barrierRelease(); say({ released: true }); }
		else if (command === "status") say({ status: await statuses(link, world.server.appUrl) });
		else if (command === "drop") { link.drop(); say({ dropped: true }); }
		else if (command === "lose") { link.lose(); say({ lose: true }); }
		else if (command === "digests") {
			const rows = [];
			for (const row of await statuses(link, world.server.appUrl)) {
				const response = await fetch(`${world.server.appUrl}/api/attachments/${row.id}/download`, { headers: link.headers() });
				const expected = typeof row.name === "string" ? fixtures[row.name] : undefined;
				const bytes = response.status === 200 ? new Uint8Array(await response.arrayBuffer()) : null;
				rows.push({ name: row.name, state: row.state, status: response.status, statusSha256: row.sha256, downloadSha256: bytes ? sha(bytes) : null, fixtureSha256: expected ? sha(expected) : null });
			}
			say({ digests: rows });
		} else if (command === "payload") say({ payload: toolResults(world).map(text => text.slice(0, 600)), requests: world.requests().length });
		else if (command === "probe") {
			const post = (headers: Record<string, string>) => fetch(`${world.server.appUrl}/api/host-file-pickers`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ convId: "main", draftId: crypto.randomUUID() }) });
			const rows = [];
			for (const [label, headers] of Object.entries<Record<string, string>>({ unenrolled: {}, browserOrigin: { origin: world.server.appUrl, "user-agent": "Mozilla/5.0" }, forgedBearer: { authorization: ["Bearer", "forged-not-a-device"].join(" ") } })) {
				const response = await post(headers);
				rows.push({ label, status: response.status, body: (await response.text()).slice(0, 200) });
			}
			say({ probes: rows });
		} else if (command === "revoke") {
			const devices = await (await fetch(`${world.server.webUrl}/api/devices`)).json() as { id: string; name?: string }[];
			const removed = [];
			for (const device of devices) removed.push((await fetch(`${world.server.webUrl}/api/devices/${device.id}`, { method: "DELETE" })).status);
			const after = await fetch(`${world.server.appUrl}/api/host-file-pickers`, { method: "POST", headers: { "content-type": "application/json", ...link.headers() }, body: JSON.stringify({ convId: "main", draftId: crypto.randomUUID() }) });
			say({ revoke: { removed, pickerStatusAfter: after.status, pickerBodyAfter: (await after.text()).slice(0, 200) } });
		} else if (command === "old") {
			oldRoot = temporary("zgw-android-old-");
			await $`git -C ${ROOT} archive ${BASE_COMMIT} | tar -x -C ${oldRoot}`.quiet();
			symlinkSync(join(ROOT, "node_modules"), join(oldRoot, "node_modules"));
			const entry = join(oldRoot, "src/main.ts");
			const oldWorld = await RuntimeWorld.start("ocr", { gatewayEntry: () => entry });
			noModelLogCopy(oldWorld);
			const oldLink = relay(oldWorld.server.appUrl);
			old = { world: oldWorld, link: oldLink };
			say({ old: await enrollment(oldWorld, oldLink.port) });
		} else if (command === "trace") {
			const target = argument === "old" && old ? old.link : link;
			say({ trace: target.trace, selected: target.selected });
		} else if (command === "modellog") {
			say({ modellog: world.requests().map(row => { const { tools: _tools, ...rest } = row.body; return { path: row.path, body: rest }; }) });
		} else if (command === "stop") break;
	} catch (error) {
		say({ [`${command}`]: null, commandError: String(error) });
	}
}
const errors: string[] = [];
link.stop();
old?.link.stop();
for (const target of [old?.world, world]) {
	if (target) await target.stop().catch(error => errors.push(String(error)));
}
for (const path of owned) renameSync(path, join(homedir(), ".Trash", `${basename(path)}-${Date.now()}`));
say({ stopped: true, errors, ownedTrashed: owned.length });
process.exit(0);
