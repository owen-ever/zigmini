// Work 469c844d: work chat on the app port, first over plain HTTP and WebSocket, then pressed by hand in the app on an owned emulator.
//   bun phone.ts gateway-check [lang=ko|en]
//   bun phone.ts shoot <apk> <emulator.sh> <out folder> from=<older apk> [lang=ko|en]   the older app enrolls, <apk> goes over it
//   bun phone.ts menu <apk> <emulator.sh> <out folder> [first=<name>] [old=<name>:<apk>,…] [pace=slow] [rounds=<n>] [stop=<failures>] [daily=yes] [trace=yes] [busy=<loops>] [lang=ko|en]
//   bun phone.ts shoot <apk> <emulator.sh> <out folder> [only=<comma list of scenes>] [size=phone|fold|both] [lang=ko|en] [theme=light|dark|both] [hand=right|left]
// size=both takes the scenes of the phone and then those of the fold; theme=both repeats the still pictures of STILLS in dark. Without the apk it ends with code 3.
// <emulator.sh> is the shared script of this Mac (then the emulator's folder is made and deleted here) or the one that its "start-adb" wrote into a
// work folder (then that folder stays with whoever made it). Both run a real gateway, bridge and engine on an isolated home; works.ts has the works.
import { Database } from "bun:sqlite";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Envelope } from "../../../src/protocol.ts";
import { Store } from "../../../src/store.ts";
import type { WorkChatRow, WorkChatWork } from "../../../src/work-chat.ts";
import type { WorkStatusData } from "../../../src/work-status.ts";
import { freePort } from "../../../test/contract/harness.ts";
import { buildContractEngine } from "../../../test/fixtures/contract-engine.ts";
import { connectInboxSocket, type InboxSocket, startInboxServer } from "../../../test/fixtures/inbox-server.ts";
import { ANSWER_END, type InventedWork, type Lang, type Part, people, QUESTION, seedWorks, works } from "./works.ts";

const SCENES = ["board", "running-open", "completed-open", "clear-from-bubble", "send-and-answer", "detail-and-back", "menu-and-back", "keyboard", "question", "older", "ended-foot", "left-hand",
	"clear-from-detail", "fold-open-running", "fold-open-detail", "fold-turn"] as const;
type Scene = typeof SCENES[number];
/** Each scene still finds its work: first what only looks, then what writes to a work, then what empties a slot. The number of a picture is its place in SCENES. */
const LOOKING: readonly Scene[] = ["board", "running-open", "completed-open", "detail-and-back", "menu-and-back", "keyboard", "question", "older", "ended-foot", "left-hand"];
const CHANGING: readonly Scene[] = ["send-and-answer", "clear-from-bubble", "clear-from-detail"];
const FOLDED: readonly Scene[] = ["fold-open-running", "fold-open-detail", "fold-turn"];
const STILLS: readonly Scene[] = ["board", "running-open", "detail-and-back", "question", "ended-foot", "keyboard", "fold-open-detail"];
const USAGE = `usage: phone.ts gateway-check [lang=ko|en]\n       phone.ts shoot <apk> <emulator.sh> <out folder> [only=<${SCENES.join(",")}>] [size=phone|fold|both] [lang=ko|en] [theme=light|dark|both] [hand=right|left]`;
const wrong = (why: string): never => { console.error(`${why}\n${USAGE}`); process.exit(2); };

const [mode, ...rest] = process.argv.slice(2);
if (mode !== "gateway-check" && mode !== "shoot" && mode !== "menu") wrong("say gateway-check, shoot or menu");
const files = rest.slice(0, mode === "gateway-check" ? 0 : 3), given = new Map(rest.slice(files.length).map((word) => [word.split("=", 1)[0]!, word.slice(word.indexOf("=") + 1)]));
const choice = <T extends string>(name: string, ...values: readonly [T, ...T[]]): T => {
	const value = given.get(name) ?? values[0];
	given.delete(name);
	return values.find((one) => one === value) ?? wrong(`${name} is one of ${values.join(", ")}`);
};
const lang = choice("lang", "ko", "en"), size = choice("size", "phone", "fold", "both"), theme = choice("theme", "light", "dark", "both"), hand = choice("hand", "right", "left");
const only = given.get("only")?.split(",");
given.delete("only");
const old = given.get("old");
given.delete("old");
const first = given.get("first") ?? "merged";
given.delete("first");
const daily = given.get("daily") === "yes", stopAfter = Number(given.get("stop") ?? Infinity);
given.delete("daily");
const traced = given.get("trace") === "yes", upgradeFrom = given.get("from"), ringWith = given.get("ring"), focusWith = given.get("focus");
given.delete("focus");
given.delete("from");
given.delete("ring");
given.delete("trace");
given.delete("stop");
const busy = Number(given.get("busy") ?? 0);
given.delete("busy");
const paces = given.get("pace") === "slow" ? ["slow"] as const : ["slow", "quick"] as const, rounds = Number(given.get("rounds") ?? 5);
given.delete("pace");
given.delete("rounds");
if (given.size > 0) wrong(`unknown: ${[...given.keys()].join(", ")}`);
const unknown = only?.filter((name) => !SCENES.includes(name as Scene)) ?? [];
if (unknown.length > 0) wrong(`no such scene: ${unknown.join(", ")}`);
const isWanted = (name: Scene) => only ? only.includes(name) : size === "both" || name.startsWith("fold-") === (size === "fold");
type Theme = "light" | "dark";
/** A scene in a theme; `still` leaves out its films and everything that changes a work. */
interface Take { readonly scene: Scene; readonly theme: Theme; readonly still: boolean }
const takes: readonly Take[] = [[LOOKING, true], [CHANGING, false], [FOLDED, true]].flatMap(([group, repeats]) => {
	const scenes = (group as readonly Scene[]).filter(isWanted);
	return [...scenes.map((scene): Take => ({ scene, theme: theme === "dark" ? "dark" : "light", still: false })),
		...(theme === "both" && repeats ? scenes.filter((scene) => STILLS.includes(scene)).map((scene): Take => ({ scene, theme: "dark", still: true })) : [])];
});
const [apk, emulatorScript, out] = files as [string, string, string];
if (mode !== "gateway-check") {
	if (files.length < 3 || files.some((word) => word.includes("="))) wrong("shoot needs the apk, the emulator script and a folder");
	if (!existsSync(apk)) {
		console.error(`no such file: ${apk}`);
		process.exit(3);
	}
	if (!existsSync(emulatorScript)) wrong(`no such file: ${emulatorScript}`);
	mkdirSync(out, { recursive: true });
}

const checks: { name: string; pass: boolean; detail?: unknown }[] = [];
/** Said behind the name of a check while a scene is repeated in dark. */
let repeated = "";
const check = (what: string, pass: boolean, detail?: unknown) => {
	const name = `${what}${repeated}`;
	checks.push({ name, pass, ...(pass ? {} : { detail }) });
	console.log(pass ? "PASS" : "FAIL", name, pass ? "" : JSON.stringify(detail)?.slice(0, 900) ?? "");
};
const said = (error: unknown) => error instanceof Error ? error.message : String(error);
/** Reads a state of another process again until it holds; the state ends the wait, the deadline only bounds it. */
async function settled<T>(what: string, read: () => T | Promise<T>, seconds = 45): Promise<NonNullable<T>> {
	for (const end = Date.now() + seconds * 1000; ; await Bun.sleep(100)) {
		const value = await read();
		if (value) return value as NonNullable<T>;
		if (Date.now() > end) throw new Error(`not within ${seconds} s: ${what}`);
	}
}

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "zgw-app-work-chat-")));
const invented = Object.fromEntries(works(lang).map((work) => [work.part, work])) as Record<Part, InventedWork>;
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function boot() {
	const omoBin = await buildContractEngine();
	const go = join(scratch, "go"), tlsPort = freePort();
	// The bridge and the model take these from this process.
	Object.assign(process.env, { WORK_CHAT_LANG: lang, WORK_CHAT_GO: go, BUN_INSTALL: join(scratch, "bun"), ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.test-app-work-chat" });
	let ids = {} as Record<Part, string>;
	const server = await startInboxServer({
		omoBin, modelFixture: join(import.meta.dir, "works.ts"), gatewayEntry: () => join(import.meta.dir, "works.ts"), modelInput: ["text", "image"],
		env: { ZGW_LAN_TLS_PORT: String(tlsPort), ZGW_OMO_PERMISSION_PRESET: "full-access", ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.test-app-work-chat", BUN_INSTALL: join(scratch, "bun"), ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9" },
		prepare: (harness, dataDir) => {
			const store = new Store(dataDir);
			let times: ReturnType<typeof seedWorks>["times"];
			try {
				({ ids, times } = seedWorks(store, lang, { sessions: harness.sessionDir, cwd: harness.workDir, main: join(harness.sessionDir, "zgw-main.jsonl") }));
				store.setSetting("workStatus.slots", JSON.stringify({ slots: Object.values(ids), queue: [] }));
			} finally { store.close(); }
			const db = new Database(join(dataDir, "gateway.sqlite"));
			try {
				// The cards that the shared fixture puts into the inbox are not part of this story.
				db.run("DELETE FROM decisions");
				// The store writes the present time only, and a conversation of yesterday belongs to commands of yesterday.
				for (const { table, id, at } of times) db.run(table === "work_commands" ? "UPDATE work_commands SET created_at = ?1, accepted_at = ?1 WHERE id = ?2" : "UPDATE work_items SET updated_at = ?1 WHERE id = ?2", [at, id]);
				db.run("UPDATE work_items SET created_at = (SELECT created_at FROM work_commands WHERE work_id = work_items.id AND seq = 1)");
				db.run("UPDATE work_updates SET received_at = (SELECT updated_at FROM work_items WHERE id = work_updates.work_id)");
				db.run("UPDATE work_user_notes SET at = (SELECT created_at FROM work_commands WHERE id = work_user_notes.command_id)");
			} finally { db.close(); }
		},
	});
	let screen: InboxSocket | undefined;
	const stop = async () => {
		await screen?.close().catch(() => undefined);
		await server.stop();
	};
	try {
		console.log(server.log().split("\n").find((line) => line.startsWith("ISOLATED "))!);
		const web = async (path: string, init?: RequestInit) => {
			const answer = await fetch(`${server.webUrl}${path}`, init);
			if (!answer.ok) throw new Error(`${path}: ${answer.status} ${(await answer.text()).slice(0, 200)}`);
			return answer.json() as Promise<any>;
		};
		await web("/api/settings/language", json("PUT", { language: lang }));
		await web("/api/profile", json("PUT", people(lang)));
		screen = await connectInboxSocket(`${server.webUrl.replace("http:", "ws:")}/ws`);
		// The running work takes a new text between two steps, so a text ends the step it is in.
		const known = new Set<string>();
		screen.socket.addEventListener("message", (message) => {
			const { type, data } = JSON.parse(String(message.data)) as { type: string; data: { row?: WorkChatRow } };
			if (type !== "work.chat.row" || data.row?.type !== "user" || known.has(data.row.id)) return;
			known.add(data.row.id);
			writeFileSync(go, "");
		});
		screen.socket.send(JSON.stringify({ type: "hello", data: { client: "work-chat-check", version: "1" } }));
		for (const workId of Object.values(ids)) screen.socket.send(JSON.stringify({ type: "work.chat.open", data: { workId } }));
		const board = () => web("/api/work-status") as Promise<WorkStatusData>;
		const state = async (part: Part) => (await board()).items.find((item) => item.id === ids[part])?.state;
		const slotted = async (part: Part) => (await board()).slots.some((slot) => slot?.id === ids[part]);
		const expected = { running: "running", question: "waiting_input", failed: "failed", completed: "completed", cancelled: "cancelled", waiting: "waiting" } as const;
		await settled("the six states of the board", async () => {
			const items = (await board()).items;
			return Object.entries(expected).every(([part, wants]) => items.find((item) => item.id === ids[part as Part])?.state === wants);
		}, 90).catch(async (error) => { throw new Error(`${said(error)}: ${JSON.stringify((await board()).items.map(({ title, state: is, note }) => ({ title, is, note })))}`); });
		return { server, tlsUrl: `https://127.0.0.1:${tlsPort}`, ids, web, screen, board, state, slotted, stop };
	} catch (error) {
		console.log(server.log().slice(-6000).replaceAll(process.env.HOME!, "~"));
		await stop();
		throw error;
	}
}
type Gateway = Awaited<ReturnType<typeof boot>>;

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
/** Section 3 of the plan, by the kind of a row. What a row has beyond it is told, not failed. */
const CONTRACT: Record<WorkChatRow["type"], readonly string[]> = {
	user: ["seq", "text", "images", "delivery"], instruction: ["seq", "text"], answer: ["itemId", "text"], tool: ["itemId", "name", "summary", "status", "output"], note: ["note", "text"],
};

/** Written only when a phone without access is not refused. */
const FINDING = join(tmpdir(), "zgw-app-work-chat-finding.txt"), UA = { "user-agent": "zigmini-android/3.3.2" };
/** A phone as the gateway sees it: a port and what it says about itself. */
interface Caller { readonly name: string; readonly base: string; readonly credential: string | null }
const ask = ({ base, credential }: Pick<Caller, "base" | "credential">, path: string, init: RequestInit = {}) => fetch(`${base}${path}`, {
	...init, headers: { ...Object.fromEntries(new Headers(init.headers)), ...UA, ...(credential === null ? {} : { authorization: `Bearer ${credential}` }) },
	// The gateway made its certificate itself, and the app knows it by its print.
	tls: { rejectUnauthorized: false }, signal: AbortSignal.timeout(20_000),
} as RequestInit);

/**
 * A WebSocket client that goes on after the gateway closed the connection: it neither answers the close frame nor stops sending. The one
 * of Bun would stop by itself, and then nothing would show what the gateway does with a phone that does not.
 */
async function stubbornSocket({ base, credential }: Pick<Caller, "base" | "credential">) {
	const { hostname, port, protocol } = new URL(base), events: Envelope[] = [];
	const answer = Promise.withResolvers<number>(), closed = Promise.withResolvers<string>(), secured = Promise.withResolvers<void>();
	let rest: Buffer = Buffer.alloc(0), status = 0, ended = false;
	const read = () => {
		if (status === 0) {
			const end = rest.indexOf("\r\n\r\n");
			if (end < 0) return;
			status = Number(rest.toString("latin1", 9, 12));
			answer.resolve(status);
			rest = rest.subarray(end + 4);
		}
		if (status !== 101) return;
		while (rest.length >= 2) {
			const short = rest[1]! & 127, head = short === 126 ? 4 : short === 127 ? 10 : 2;
			if (rest.length < head) return;
			const length = short === 126 ? rest.readUInt16BE(2) : short === 127 ? Number(rest.readBigUInt64BE(2)) : short;
			if (rest.length < head + length) return;
			const kind = rest[0]! & 15, body = rest.subarray(head, head + length);
			if (kind === 1) events.push(JSON.parse(body.toString()));
			if (kind === 8) closed.resolve(`close frame ${length >= 2 ? body.readUInt16BE(0) : ""}`);
			rest = rest.subarray(head + length);
		}
	};
	const socket = await Bun.connect({ hostname, port: Number(port), ...(protocol === "https:" ? { tls: { rejectUnauthorized: false } } : {}), socket: {
		data(_, chunk) { rest = Buffer.concat([rest, chunk]); read(); },
		// What is written before the two sides agreed on their keys never leaves this computer.
		handshake() { secured.resolve(); },
		close() { ended = true; secured.resolve(); answer.resolve(0); closed.resolve("connection ended"); },
		error(_, error) { answer.reject(error); },
	} });
	if (protocol === "https:") await secured.promise;
	socket.write([`GET /ws HTTP/1.1`, `Host: ${hostname}:${port}`, "Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==",
		`User-Agent: ${UA["user-agent"]}`, ...(credential === null ? [] : [`Authorization: Bearer ${credential}`]), "", ""].join("\r\n"));
	return {
		status: await answer.promise, events, closed: closed.promise, end: () => socket.end(),
		send(type: string, data: unknown): "sent" | "connection ended" {
			if (ended) return "connection ended";
			const body = Buffer.from(JSON.stringify({ type, data }));
			const head = body.length < 126 ? Buffer.from([0x81, 0x80 | body.length]) : Buffer.from([0x81, 0xfe, body.length >> 8, body.length & 255]);
			// A key of zeros leaves the text as it is; the protocol only wants one.
			socket.write(Buffer.concat([head, Buffer.alloc(4), body]));
			return "sent";
		},
	};
}

/** Work chat is for approved phones only: every address and every socket message, on both ports a phone can reach. */
async function refusals({ server, tlsUrl, ids, web, screen, board }: Gateway): Promise<void> {
	const step = async (name: string, body: () => Promise<{ pass: boolean; detail: unknown }>) => {
		try {
			const { pass, detail } = await body();
			check(name, pass, detail);
		} catch (error) { check(name, false, said(error)); }
	};
	const finding = (caller: Caller, request: string, answer: string) => {
		mkdirSync(dirname(FINDING), { recursive: true });
		appendFileSync(FINDING, `${new Date().toISOString()} NOT REFUSED\nphone: ${caller.name}\nrequest: ${request}\nanswer: ${answer}\n\n`);
	};
	const media = join(dirname(server.dataDir), "media");
	/** What a refused request must leave as it is. The steps of the running work go on by themselves, so they are not compared. */
	const everything = async () => {
		const { items, slots } = await board();
		const rows = await Promise.all(Object.entries(ids).map(async ([part, id]) => ((await web(`/api/works/${id}/chat`)).rows as WorkChatRow[]).filter((row) => part !== "running" || (row.type !== "tool" && row.type !== "answer"))));
		return { rows, states: Object.values(ids).map((id) => items.find((item) => item.id === id)?.state), slots: slots.map((slot) => slot?.id ?? null), media: existsSync(media) ? readdirSync(media).sort() : [] };
	};
	const before = (await web(`/api/works/${ids.waiting}/chat`)).before as string;
	const refusedAll = async (caller: Caller) => {
		const kept = await everything(), chat = `/api/works/${ids.running}/chat`, id = () => crypto.randomUUID(), form = new FormData();
		form.append("image", new Blob([PNG], { type: "image/png" }), "photo.png");
		const requests: readonly (readonly [string, string, RequestInit?])[] = [
			["GET chat", chat], ["GET chat?before=", `/api/works/${ids.waiting}/chat?before=${encodeURIComponent(before)}`],
			["POST chat/messages", `${chat}/messages`, json("POST", { id: id(), text: "not from an approved phone" })],
			["POST chat/stop answer", `${chat}/stop`, json("POST", { id: id(), what: "answer" })], ["POST chat/stop work", `${chat}/stop`, json("POST", { id: id(), what: "work" })],
			["POST work-status/dismiss", "/api/work-status/dismiss", json("POST", { id: ids.completed })], ["POST upload", "/api/upload", { method: "POST", body: form }],
		];
		await Promise.all(requests.map(([name, path, init]) => step(`${caller.name}: ${name} is refused`, async () => {
			const answer = await ask(caller, path, init), text = await answer.text(), pass = answer.status === 401 || answer.status === 403;
			if (!pass) finding(caller, `${init?.method ?? "GET"} ${path} ${typeof init?.body === "string" ? init.body : ""}`, `${answer.status} ${text.slice(0, 2000)}`);
			return { pass, detail: { status: answer.status, text: text.slice(0, 300) } };
		})));
		await step(`${caller.name}: the WebSocket upgrade is refused`, async () => {
			const socket = await stubbornSocket(caller);
			socket.end();
			const pass = socket.status === 401 || socket.status === 403;
			// 0: the connection ended without an answer, so nothing was opened and nothing was proved.
			if (!pass && socket.status !== 0) finding(caller, "GET /ws with Upgrade: websocket", String(socket.status));
			return { pass, detail: socket.status };
		});
		await step(`${caller.name}: the conversations, the states, the board and the pictures are unchanged`, async () => {
			const now = await everything(), pass = Bun.deepEquals(now, kept);
			if (!pass) finding(caller, "all of the requests above", `the gateway changed: ${JSON.stringify({ kept, now }).slice(0, 4000)}`);
			return { pass, detail: { states: [kept.states, now.states], slots: [kept.slots, now.slots], media: [kept.media.length, now.media.length] } };
		});
	};
	/** Takes the access away while the phone looks at a work, lets that work write an answer, and looks at what still reaches the phone. */
	const removed = async (caller: Caller, id: string) => {
		const conv = `work:${ids.failed}`, open = await stubbornSocket(caller);
		try {
			await step(`${caller.name}, while approved: it reads the work, also over its socket`, async () => {
				open.send("hello", { client: "zigmini-android", version: "3.3.2" });
				open.send("work.chat.open", { workId: ids.failed });
				await settled("the page of the work", () => open.events.some((event) => event.type === "work.chat.page" && event.conv === conv), 20);
				const { status } = await ask(caller, `/api/works/${ids.failed}/chat`);
				return { pass: open.status === 101 && status === 200, detail: { socket: open.status, status } };
			});
			const gone = await fetch(`${server.webUrl}/api/devices/${id}`, { method: "DELETE" }), after = open.events.length;
			const sent = [open.send("work.chat.open", { workId: ids.waiting }), open.send("work.chat.close", { workId: ids.failed }), open.send("work.chat.open", { workId: ids.failed })];
			await step(`${caller.name}: the open socket is closed`, async () => {
				const how = await Promise.race([open.closed, Bun.sleep(10_000).then(() => null)]);
				return { pass: gone.status === 200 && how !== null, detail: { removed: gone.status, how } };
			});
			const from = screen.events.length;
			await web(`/api/works/${ids.failed}/chat/messages`, json("POST", { id: crypto.randomUUID(), text: "written on the computer" }));
			await screen.wait((event) => event.type === "work.chat.row" && event.conv === conv && JSON.stringify(event.data).includes(ANSWER_END(lang)), from, 90_000);
			sent.push(open.send("work.chat.open", { workId: ids.failed }));
			await step(`${caller.name}: the old socket gets no work.chat frame and no answer to what it sends`, async () => {
				// An answer of the gateway to this comes after anything it still had for the old socket.
				await web("/api/work-status");
				const got = open.events.slice(after).filter((event) => event.type.startsWith("work."));
				if (got.length > 0) finding(caller, `the socket that was open before the removal sent work.chat.open and work.chat.close (${sent.join(", ")})`, JSON.stringify(got).slice(0, 4000));
				return { pass: got.length === 0, detail: { sent, got: got.map((event) => event.type) } };
			});
			console.log(`AFTER_REMOVAL ${caller.name}: messages ${sent.join(", ")}`);
		} finally { open.end(); }
		await refusedAll(caller);
	};

	const plain = server.appUrl, invented = `${"0123456789abcdef"}.${"x".repeat(43)}`;
	await refusedAll({ name: "phone without a credential", base: plain, credential: null });
	await refusedAll({ name: "phone with an invented credential", base: plain, credential: invented });
	const access = join(server.harness.home, "access.json"), token = async () => (await web("/api/enroll/tokens", json("POST", { createdBy: "web" }))).token as string;
	const exchange = async (base: string, deviceName: string) => ask({ base, credential: null }, "/api/enroll/exchange", json("POST", { token: await token(), deviceName, model: "Invented" }));
	writeFileSync(access, JSON.stringify({ url: plain }));
	const first = await (await exchange(plain, "Second phone")).json() as { deviceId: string; credential: string };
	await removed({ name: "removed phone", base: plain, credential: first.credential }, first.deviceId);

	writeFileSync(access, JSON.stringify({ choice: "lan", url: plain }));
	const waits = await exchange(tlsUrl, "Waiting phone"), { claim, code } = await waits.json() as { claim: string; code: string };
	check("the encrypted port asks for approval at the computer", waits.status === 202 && typeof claim === "string", waits.status);
	await refusedAll({ name: "encrypted port, phone without a credential", base: tlsUrl, credential: null });
	await refusedAll({ name: "encrypted port, phone with an invented credential", base: tlsUrl, credential: invented });
	await refusedAll({ name: "encrypted port, phone that waits for approval", base: tlsUrl, credential: claim });
	await refusedAll({ name: "phone that waits for approval", base: plain, credential: claim });
	const request = (await web("/api/devices") as { id: string; code: string }[]).find((one) => one.code === code)!;
	await web(`/api/devices/${request.id}/approve`, { method: "POST" });
	const second = await (await ask({ base: tlsUrl, credential: claim }, "/api/enroll/request")).json() as { deviceId: string; credential: string };
	await removed({ name: "encrypted port, removed phone", base: tlsUrl, credential: second.credential }, second.deviceId);
}

async function gatewayCheck(gateway: Gateway): Promise<void> {
	const { server, ids } = gateway;
	const device = await server.pair(), beyond = new Set<string>();
	const socket = await device.connect();
	try {
		const of = (part: Part) => `work:${ids[part]}`;
		const send = (type: string, data: unknown) => socket.socket.send(JSON.stringify({ type, data }));
		const row = (part: Part, wants: (row: WorkChatRow) => boolean) => (event: Envelope) => event.type === "work.chat.row" && event.conv === of(part) && wants((event.data as { row: WorkChatRow }).row);
		const rowOf = (event: Envelope) => (event.data as { row: WorkChatRow }).row;
		const work = (part: Part, wants: (work: WorkChatWork) => boolean) => (event: Envelope) => event.type === "work.chat.work" && event.conv === of(part) && wants((event.data as { work: WorkChatWork }).work);
		const post = async (part: Part, what: "messages" | "stop", body: Record<string, unknown>) => {
			const answer = await device.request(`/api/works/${ids[part]}/chat/${what}`, json("POST", { id: crypto.randomUUID(), ...body }));
			return { status: answer.status, body: await answer.json() as Record<string, any> };
		};
		const get = async (path: string) => (await device.request(path)).json() as Promise<any>;
		const stateOf = async (part: Part) => (await get("/api/work-status") as WorkStatusData).items.find((item) => item.id === ids[part])?.state;
		const step = async (name: string, body: () => Promise<{ pass: boolean; detail: unknown }>) => {
			try {
				const { pass, detail } = await body();
				check(name, pass, detail);
			} catch (error) { check(name, false, said(error)); }
		};
		const open = async (part: Part) => {
			const after = socket.events.length;
			send("work.chat.open", { workId: ids[part] });
			return (await socket.wait((event) => event.type === "work.chat.page" && event.conv === of(part), after)).data as { workId: string; rows: WorkChatRow[]; before: string | null; live: unknown; work: WorkChatWork };
		};
		/** Waits for the whole answer to a text and tells how it came. */
		const answered = async (part: Part, after: number) => {
			const done = rowOf(await socket.wait(row(part, (r) => r.type === "answer" && r.text.includes(ANSWER_END(lang))), after, 90_000)) as Extract<WorkChatRow, { type: "answer" }>;
			const deltas = socket.events.slice(after).filter((event) => event.type === "work.chat.delta" && event.conv === of(part)).map((event) => event.data as { itemId: string; delta: string }).filter((delta) => delta.itemId === done.itemId);
			return { done, deltas, written: deltas.map((delta) => delta.delta).join("") };
		};

		await step("state.snapshot has workChat true", async () => {
			send("hello", { client: "zigmini-android", version: "3.3.2" });
			const { data } = await socket.wait((event) => event.type === "state.snapshot");
			return { pass: (data as { workChat?: unknown }).workChat === true, detail: Object.keys(data as object) };
		});
		await step("the board has the six works in their states", async () => {
			const { items, slots } = await get("/api/work-status") as WorkStatusData;
			const seen = Object.fromEntries(Object.entries(ids).map(([part, id]) => { const item = items.find((one) => one.id === id); return [part, `${item?.state}${item?.waitingFor ? `/${item.waitingFor}` : ""}`]; }));
			const want = { running: "running", question: "waiting_input", failed: "failed", completed: "completed", cancelled: "cancelled", waiting: "waiting/instruction" };
			return { pass: Bun.deepEquals(seen, want) && Object.values(ids).every((id) => slots.some((slot) => slot?.id === id)), detail: seen };
		});
		await step("the asking work has its open question in the inbox", async () => {
			const { decisions } = await get("/api/decisions") as { decisions: { workId: string | null; status: string; payload: unknown }[] };
			const mine = decisions.filter((one) => one.workId === ids.question);
			return { pass: mine.some((one) => one.status === "pending" && JSON.stringify(one.payload).includes(QUESTION(lang))), detail: decisions };
		});
		for (const part of Object.keys(ids) as Part[]) await step(`work.chat.open gives work.chat.page: ${part}`, async () => {
			const page = await open(part), text = JSON.stringify(page.rows);
			for (const { id: _, at: __, type, ...fields } of page.rows) for (const field of Object.keys(fields)) if (!CONTRACT[type].includes(field)) beyond.add(`${type}.${field}`);
			const midnight = new Date().setHours(0, 0, 0, 0), days = new Set(page.rows.map(({ at }) => Date.parse(at) >= midnight));
			const pass = page.workId === ids[part] && page.work.title === invented[part].title && page.work.canWrite && text.includes(JSON.stringify(invented[part].last).slice(1, -1)) &&
				page.work.ended === ["failed", "completed", "cancelled"].includes(part) && page.work.clearable === ["completed", "cancelled"].includes(part) && (part === "waiting" ? page.before !== null : days.size === 2);
			return { pass, detail: { rows: page.rows.length, before: page.before, days: [...days], work: page.work } };
		});
		await step("GET ?before= gives older rows, down to the first", async () => {
			const page = await open("waiting"), all = [...page.rows];
			let before = page.before, older = 0;
			for (; before; older++) {
				const next = await get(`/api/works/${ids.waiting}/chat?before=${encodeURIComponent(before)}`) as { rows: WorkChatRow[]; before: string | null };
				if (next.rows.length === 0 || next.rows.at(-1)!.at > all[0]!.at) return { pass: false, detail: { older, rows: next.rows.length } };
				all.unshift(...next.rows);
				before = next.before;
			}
			const first = all[0]!;
			return { pass: older > 0 && all.length > 120 && new Set(all.map((r) => r.id)).size === all.length && first.type === "instruction" && first.text === invented.waiting.first, detail: { older, rows: all.length, first } };
		});
		await step("an empty text, five pictures and a picture that is not there are refused with 400 invalid_work_message", async () => {
			const got = await Promise.all([{ text: " " }, { text: "x", images: Array(5).fill("none.png") }, { text: "x", images: ["none.png"] }].map((body) => post("waiting", "messages", body)));
			return { pass: got.every(({ status, body }) => status === 400 && body.error === "invalid_work_message"), detail: got };
		});
		await step("an unknown work gets no page", async () => {
			const after = socket.events.length, workId = crypto.randomUUID();
			send("work.chat.open", { workId });
			// The gateway answers in order, so the page of the next work comes after an answer to the first one.
			await open("waiting");
			return { pass: !socket.events.slice(after).some((event) => event.conv === `work:${workId}`), detail: socket.events.slice(after).map((event) => event.type) };
		});
		send("work.chat.close", { workId: ids.failed });
		await open("waiting");
		const left = socket.events.length;
		await refusals(gateway).catch((error) => check("the checks of phones that are not approved came to their end", false, said(error)));
		await step("after work.chat.close nothing of that work arrives, although it answered twice", async () => {
			const texts = ((await get(`/api/works/${ids.failed}/chat`)).rows as WorkChatRow[]).filter((r) => r.type === "answer" && r.text.includes(ANSWER_END(lang))).length;
			const got = socket.events.slice(left).filter((event) => event.conv === of("failed"));
			return { pass: texts === 2 && got.length === 0, detail: { texts, got: got.map((event) => event.type) } };
		});
		await step("a text to the running work: 200, its row, the delta frames and the answer row", async () => {
			const after = socket.events.length, id = crypto.randomUUID(), text = lang === "ko" ? "흐린 사진은 지우지 말고 모아 줘." : "Do not delete the blurred photos.";
			const sent = await post("running", "messages", { id, text });
			const own = rowOf(await socket.wait(row("running", (r) => r.type === "user" && r.text === text && r.delivery === "sent"), after, 60_000));
			const { done, deltas, written } = await answered("running", after);
			const times = { deltas: deltas.length, sameText: done.text.startsWith(written), written: written.length, whole: done.text.length };
			const again = await post("running", "messages", { id, text });
			return { pass: sent.status === 200 && ["waiting", "sent"].includes(sent.body.delivery) && own.type === "user" && own.seq === sent.body.commandSeq && own.messageId === id && deltas.length >= 10 && times.sameText && written.length > done.text.length / 2 &&
				again.body.commandSeq === sent.body.commandSeq && await stateOf("running") === "running", detail: { sent, own, times, again } };
		});
		await step("a photo of /api/upload is accepted in images, and stop answer ends the running answer", async () => {
			const form = new FormData();
			form.append("image", new Blob([PNG], { type: "image/png" }), "photo.png");
			const uploaded = await device.request("/api/upload", { method: "POST", body: form }), { name } = await uploaded.json() as { name: string };
			const after = socket.events.length, sent = await post("running", "messages", { text: "", images: [name] });
			const own = rowOf(await socket.wait(row("running", (r) => r.type === "user" && r.images?.[0] === name), after));
			await socket.wait((event) => event.type === "work.chat.delta" && event.conv === of("running"), after, 60_000);
			const stopped = await post("running", "stop", { what: "answer" });
			await socket.wait(row("running", (r) => r.type === "note" && r.note === "stopped"), after);
			await socket.wait(work("running", (w) => !w.answering && w.state === "waiting"), after);
			const whole = socket.events.slice(after).some(row("running", (r) => r.type === "answer" && r.text.includes(ANSWER_END(lang)))), again = await post("running", "stop", { what: "answer" });
			return { pass: uploaded.status === 200 && sent.status === 200 && own.type === "user" && stopped.status === 200 && stopped.body.stopped === true && !whole && again.status === 409 && again.body.error === "not_running",
				detail: { upload: uploaded.status, sent, stopped, whole, again } };
		});
		await step("a text to the completed work is answered and the work stays completed", async () => {
			const after = socket.events.length, sent = await post("completed", "messages", { text: lang === "ko" ? "보고서는 어디에 있어?" : "Where is the report?" });
			const { deltas } = await answered("completed", after);
			await socket.wait(work("completed", (w) => !w.answering), socket.events.map((event) => event.type).lastIndexOf("work.chat.delta"));
			const now = await stateOf("completed");
			return { pass: sent.status === 200 && deltas.length >= 10 && now === "completed", detail: { sent, deltas: deltas.length, now } };
		});
		await step("POST /api/work-status/dismiss empties the slot of the completed work", async () => {
			const before = (await get("/api/work-status") as WorkStatusData).slots.some((slot) => slot?.id === ids.completed);
			const answer = await device.request("/api/work-status/dismiss", json("POST", { id: ids.completed }));
			const after = (await get("/api/work-status") as WorkStatusData).slots.some((slot) => slot?.id === ids.completed);
			return { pass: before && answer.status === 200 && !after, detail: { before, status: answer.status, after } };
		});
		await step("reopen:true opens the completed work again", async () => {
			const after = socket.events.length, sent = await post("completed", "messages", { text: lang === "ko" ? "다음 주 계획도 넣어 줘." : "Add the plan for next week.", reopen: true });
			await socket.wait(work("completed", (w) => !w.ended && w.state === "running"), after);
			return { pass: sent.status === 200, detail: sent };
		});
		await step("stop work on a running work makes it cancelled", async () => {
			const after = socket.events.length, sent = await post("running", "messages", { text: lang === "ko" ? "이어서 해 줘." : "Please go on." });
			await socket.wait(work("running", (w) => w.answering && w.state === "running"), after);
			const stopped = await post("running", "stop", { what: "work" });
			await socket.wait(work("running", (w) => w.state === "cancelled" && w.ended), after, 60_000);
			const again = await post("running", "stop", { what: "work" });
			return { pass: sent.status === 200 && stopped.status === 200 && await stateOf("running") === "cancelled" && again.status === 409 && again.body.error === "work_ended", detail: { sent, stopped, again } };
		});
		console.log(`BEYOND_CONTRACT ${[...beyond].sort().join(" ") || "nothing"}`);
	} finally { await socket.close(); }
}

const PKG = "dev.zigmini.app", API = "35";
const PHONE = ["1080x2340", "420"] as const, OPENED = ["1812x2176", "360"] as const;
type Size = typeof PHONE | typeof OPENED;
/** The words on the screen, Korean and English. */
const W = Object.fromEntries(Object.entries({
	chat: ["딸깍", "Chat"], inbox: ["확인함", "Inbox"], work: ["작업", "Work"], more: ["더보기", "More"], left: ["왼손", "Left hand"], right: ["오른손", "Right hand"],
	back: ["뒤로", "Back"], details: ["작업 상세", "Work details"], write: ["이 작업에 글 쓰기", "Write to this work"], picture: ["사진", "Picture"], send: ["보내기", "Send"], reopen: ["다시 열기", "Reopen"],
	answering: ["작업이 답을 쓰고 있습니다.", "The work is writing an answer."], stopAnswer: ["지금 답만 멈추기", "Stop this answer"], stopWork: ["작업 전체 멈추기", "Stop the whole work"],
	empty: ["칸 비우기", "Empty the slot"], copy: ["ID 복사", "Copy ID"], copyWork: ["작업 ID 복사", "Copy work ID"], ended: ["끝난 작업입니다.", "This work has ended."],
}).map(([key, [ko, en]]) => [key, lang === "ko" ? ko : en])) as Record<"chat" | "inbox" | "work" | "more" | "left" | "right" | "back" | "details" | "write" | "picture" | "send" | "reopen" | "answering" | "stopAnswer" | "stopWork" | "empty" | "copy" | "copyWork" | "ended", string>;

let emulator = emulatorScript, emulatorFolder: string | undefined, emulatorRun: Bun.Subprocess | undefined, adbStarted = false;
const execute = async (command: string[]): Promise<Uint8Array> => {
	const child = Bun.spawn(command, { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [bytes, errors] = await Promise.all([new Response(child.stdout).bytes(), new Response(child.stderr).text()]);
	if (await child.exited !== 0) throw new Error(`${command.slice(1, 6).join(" ")}: ${errors.slice(0, 400)}`);
	return bytes;
};
const run = (...args: string[]) => execute([emulator, ...args]);
const adb = async (...args: string[]) => new TextDecoder().decode(await run("adb", API, ...args)).trim();
const shell = (line: string) => adb("shell", line);

/** The adb server goes on after this command, so it gets a file and no pipe whose end somebody waits for. */
async function startAdb(command: string[]): Promise<void> {
	const log = Bun.file(join(scratch, "start-adb.log"));
	if (await Bun.spawn(command, { stdin: "ignore", stdout: log, stderr: log }).exited !== 0) throw new Error(`start-adb: ${(await log.text()).slice(0, 400)}`);
}
async function startEmulator(): Promise<void> {
	if (existsSync(join(dirname(emulatorScript), "ZgwEmulator.app"))) {
		// The emulator puts sockets below its folder, and the path of a socket may have about a hundred letters only.
		emulatorFolder = mkdtempSync("/private/tmp/zgw-emu-");
		await startAdb([emulatorScript, emulatorFolder, "start-adb"]);
		emulator = join(emulatorFolder, "emulator.sh");
	} else await startAdb([emulatorScript, "start-adb"]);
	adbStarted = true;
	emulatorRun = Bun.spawn([emulator, "run", API], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	await Promise.race([run("wait", API), emulatorRun.exited.then((code) => { throw new Error(`the emulator ended with ${code} before Android started`); })]);
}
/** The emulator starts through LaunchServices and outlives this process, so it is asked to end and then waited for. */
async function stopEmulator(): Promise<void> {
	if (emulatorRun) {
		await run("stop", API).catch((error) => console.log(`emulator stop: ${said(error)}`));
		await Promise.race([emulatorRun.exited, Bun.sleep(30_000)]);
		emulatorRun.kill();
	}
	if (adbStarted) await run("stop-adb").catch((error) => console.log(`adb stop: ${said(error)}`));
	if (emulatorFolder) rmSync(emulatorFolder, { recursive: true, force: true });
}

interface Node { readonly text: string; readonly said: string; readonly cls: string; readonly enabled: boolean; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
type Find = (nodes: Node[]) => Node | undefined;
const plain = (s: string) => s.replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code))).replaceAll("&quot;", "\"").replaceAll("&apos;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
async function look(): Promise<Node[]> {
	const dumped = await shell("uiautomator dump /sdcard/qa.xml >/dev/null 2>&1; cat /sdcard/qa.xml; rm -f /sdcard/qa.xml").catch(() => "");
	return [...dumped.matchAll(/<node ([^>]*)>/g)].map((match) => {
		const attr = (name: string) => { const found = new RegExp(`(?:^| )${name}=(?:"([^"]*)"|'([^']*)')`).exec(match[1]!); return plain(found?.[1] ?? found?.[2] ?? ""); };
		const [left, top, right, bottom] = (attr("bounds").match(/\d+/g) ?? ["0", "0", "0", "0"]).map(Number) as [number, number, number, number];
		return { text: attr("text"), said: attr("content-desc"), cls: attr("class"), enabled: attr("enabled") === "true", left, top, right, bottom };
	});
}
const words = (nodes: Node[]) => nodes.map((n) => n.text || n.said).filter(Boolean).join(" | ");
const is = (name: string) => (n: Node) => n.text === name || n.said === name || n.text.split(/, |\n/)[0] === name;
const named = (name: string): Find => (nodes) => nodes.find(is(name));
const holds = (part: string): Find => (nodes) => nodes.find((n) => n.text.includes(part) || n.said.includes(part));
/** A screen reader hears the longer name of the button. */
const copyId: Find = (nodes) => nodes.find((n) => [W.copy, W.copyWork].some((name) => is(name)(n)));
const editors = (nodes: Node[]) => nodes.filter((n) => n.cls === "android.widget.EditText");
const at = (n: Node) => `${Math.round((n.left + n.right) / 2)} ${Math.round((n.top + n.bottom) / 2)}`;
const tap = (n: Node) => shell(`input tap ${at(n)}`);
const BACK = "input keyevent 4";
/** The windows of Android that were closed on the way. */
let dialogs = 0;
/** A phone screen has no event that adb can wait for, so this reads it again until the answer or the deadline. */
async function until<T>(what: string, find: (nodes: Node[]) => T | undefined | false | null, seconds = 30): Promise<T> {
	let nodes: Node[] = [];
	for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
		nodes = await look();
		const allow = (holds("always run in background")(nodes) ?? holds("gnore battery optimizations")(nodes)) && nodes.find((n) => /^(allow|yes)$/i.test(n.text));
		if (allow) { dialogs++; console.log(`DIALOG of Android closed while waiting for: ${what}`); await tap(allow); continue; }
		const found = find(nodes);
		if (found) return found;
	}
	throw new Error(`not on the screen within ${seconds} s: ${what}; shown: ${words(nodes).slice(0, 700)}`);
}
const press = async (name: string) => tap(await until(name, named(name)));
const keyboardUp = async () => (await shell("dumpsys input_method | grep -c mInputShown=true || true")) !== "0";
const keyboardAway = async () => {
	if (!await keyboardUp()) return;
	await shell(BACK);
	await settled("the keyboard is away", async () => !await keyboardUp(), 15);
};
let shownSize: Size = PHONE;
const setSize = async (next: Size) => { await shell(`wm size ${next[0]}; wm density ${next[1]}`); shownSize = next; };
let shownTheme: Theme = theme === "dark" ? "dark" : "light";
const setTheme = async (next: Theme) => { await shell(`cmd uimode night ${next === "dark" ? "yes" : "no"}`); shownTheme = next; };
const start = () => shell(`am start -W -n ${PKG}/.MainActivity`);
/** An item of the bar at the bottom, or of the rail at the left of the opened phone; the same word can stand on the page as well. */
const barItem = (name: string): Find => (nodes) => nodes.filter((n) => n.text === name || n.said === name || n.text.startsWith(`${name}, `) || n.said.startsWith(`${name}, `))
	.sort((a, b) => shownSize === OPENED ? a.left - b.left : b.top - a.top)[0];
/** What two looks find at the same place: the menu slides away for the keyboard and up again after it, and the composer goes along. */
const resting = (what: string, find: Find) => {
	let seen = -1;
	return until(`${what} at rest`, (nodes) => { const node = find(nodes), rests = node !== undefined && node.top === seen; seen = node?.top ?? -1; return rests && node; });
};
const pressBar = async (name: string) => tap(await resting(`${name} in the menu`, barItem(name)));
const card = (part: Part) => holds(invented[part].title);
const inConversation = (part: Part) => (nodes: Node[]) => named(W.back)(nodes) !== undefined && named(W.send)(nodes) !== undefined && card(part)(nodes) !== undefined;
const onBoard = (nodes: Node[]) => card("running")(nodes) !== undefined && card("failed")(nodes) !== undefined && named(W.send)(nodes) === undefined && copyId(nodes) === undefined;

const pictureName = (scene: Scene, part?: string) => `${String(SCENES.indexOf(scene) + 1).padStart(2, "0")}-${scene}${part ? `-${part}` : ""}-${shownSize === OPENED ? "fold" : scene.startsWith("fold-") ? "foldclosed" : "phone"}-${lang}-${shownTheme}`;
const shoot = async (scene: Scene, part?: string) => { await Bun.write(join(out, `${pictureName(scene, part)}.png`), await run("adb", API, "exec-out", "screencap", "-p")); };
/** Records the screen while [body] runs. Android writes the end of the file when the recorder is asked to stop, and the recorder ends after that. */
const film = (scene: Scene, body: () => Promise<void>) => record(join(out, `${pictureName(scene)}.mp4`), body);
async function record(file: string, body: () => Promise<void>): Promise<void> {
	await shell("rm -f /sdcard/film.mp4");
	const recording = shell("screenrecord --bit-rate 12000000 --time-limit 120 /sdcard/film.mp4").then(() => "", said);
	await settled("the recorder writes", async () => await shell("[ -e /sdcard/film.mp4 ] && pidof screenrecord || true") !== "", 15);
	try { await body(); } finally {
		await shell("pkill -INT screenrecord; true");
		await recording;
	}
	await Bun.write(file, await run("adb", API, "exec-out", "cat", "/sdcard/film.mp4"));
	await shell("rm -f /sdcard/film.mp4");
}
/** How long a person looks at a screen in a film before the next press. */
const beat = (ms = 1200) => Bun.sleep(ms);

const costs: { scene: Scene; theme: Theme; seconds: number }[] = [];
const SETTINGS = `settings put global window_animation_scale 1.0; settings put global transition_animation_scale 1.0; settings put global animator_duration_scale 1.0; settings put system font_scale 1.0; svc power stayon true; input keyevent 82; logcat -c || true`;
/** Installs [file] anew and enrolls it by hand, up to the moment when the menu of the app is there. */
async function enrolled({ server, web }: Gateway, file: string): Promise<void> {
	if (await shell(`pm list packages ${PKG}`) !== "") await adb("uninstall", PKG);
	await adb("install", file);
	await shell(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
	await start();
	// An emulator reaches this computer as 10.0.2.2.
	writeFileSync(join(server.harness.home, "access.json"), JSON.stringify({ url: `http://10.0.2.2:${new URL(server.appUrl).port}` }));
	const { payload } = await web("/api/enroll/tokens", json("POST", { createdBy: "web" }));
	await tap((await until("the two fields of the enrollment", (nodes) => editors(nodes).length >= 2 && editors(nodes), 60))[1]!);
	await shell(`input text '${payload}'`);
	await keyboardAway();
	let seenAt = -1;
	await tap(await until("the enroll button at rest", (nodes) => { const n = nodes.find((node) => ["등록", "Enroll"].includes(node.text) && node.enabled); const still = n !== undefined && n.top === seenAt; seenAt = n?.top ?? -1; return still && n; }));
	await until("the menu of the app", barItem(W.work), 60);
}

/**
 * Whether the menu takes presses right after an enrollment: "Chat" and then "Work", five times as slowly as the first capture of the merged app
 * did it (a look at the screen before each press), and five times without a pause, so the mark of the menu is on its way. After each quick round the
 * same two presses come five times more from the Work page. [old] are other builds to compare with.
 */
async function menuPresses(gateway: Gateway): Promise<void> {
	await startEmulator();
	await setSize(PHONE);
	await shell(SETTINGS);
	const frames = async () => (/Total frames rendered: (\d+)/.exec(await shell(`dumpsys gfxinfo ${PKG}`))?.[1] ?? "?");
	const seen = (nodes: Node[]) => [W.chat, W.inbox, W.work, W.more].map((name) => { const n = barItem(name)(nodes); return `${name} ${n ? `[${n.left},${n.top}][${n.right},${n.bottom}]` : "-"}`; }).join(" ");
	const apps = [[first, apk], ...(old?.split(",").map((one) => one.split(":") as [string, string]) ?? [])] as [string, string][];
	// The presses fail now and then, so the builds take turns. With busy= idle loops keep the phone slow from the second turn on.
	const turns = paces.length === 1 ? Array.from({ length: rounds }, (_, i) => apps.map(([app, file]) => ({ app, file, pace: "slow" as const, round: i + 1 }))).flat()
		: apps.flatMap(([app, file]) => paces.flatMap((pace) => Array.from({ length: rounds }, (_, i) => ({ app, file, pace, round: i + 1 }))));
	const placesOf = new Map<string, readonly [Node, Node]>();
	let loops = false;
	if (traced) {
		// Android then writes down to which window it gives each press. It reads this setting when its services start.
		await shell("su 0 sh -c 'setprop log.tag.InputDispatcherOutboundEvent DEBUG; setprop sys.boot_completed 0; stop; start'");
		await settled("Android is there again", async () => (await shell("getprop sys.boot_completed").catch(() => "")).trim() === "1", 120);
		await settled("its start screen is there", async () => /mCurrentFocus=.*[Ll]auncher/.test(await shell("dumpsys window | grep mCurrentFocus").catch(() => "")), 60);
		await setSize(PHONE);
		await shell(SETTINGS);
	}
	/** Which windows got the presses since the log was emptied, by Android's own record. */
	const givenTo = async (name: string) => {
		const log = await shell("logcat -d -v time -s InputDispatcher:*");
		await Bun.write(join(out, `${name.replaceAll(" ", "-")}-dispatch.txt`), log);
		const got = [...log.matchAll(/^\S+ (\S+) .*channel '([^']*)' ~ startDispatchCycle/gm)].map(([, time, channel]) => `${time} ${channel!.replace(/^[0-9a-f]+ /, "").replace(/ \((server|client)\)$/, "").split("/").at(-1)}`);
		console.log(`GIVEN ${name}: ${got.slice(-14).join(" | ") || "no record"}`);
	};
	/** Presses [node] and says which windows lie there at that moment, from the top: the first one that takes presses gets it. */
	const watchedTap = async (name: string, node: Node) => {
		// A look before the press takes a tenth of a second, and with it no press was lost any more: a traced run looks after the press.
		const before = traced ? "" : await shell("dumpsys input");
		await tap(node);
		const dump = traced ? await shell("dumpsys input") : before;
		const [x, y] = at(node).split(" ").map(Number) as [number, number];
		const windows = dump.split("\n").filter((line) => /name='?[^,]*'?,.*touchableRegion=/.test(line));
		const there = windows.filter((line) => [...(/touchableRegion=((?:\[[^\]]*\])*)/.exec(line)?.[1] ?? "").matchAll(/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/g)].some(([, l, t, r, b]) => x >= Number(l) && x < Number(r) && y >= Number(t) && y < Number(b)));
		console.log(`WINDOW ${name}: ${there.map((line) => `${/name='?([^',]*)/.exec(line)?.[1]} (${/inputConfig=([^=]*?), alpha/.exec(line)?.[1] ?? "?"})`).join(" > ") || "none"}`);
		await Bun.write(join(out, `${name.replaceAll(" ", "-")}-windows.txt`), dump);
	};
	/** Every day: the app is enrolled already, the keyboard was open in the chat and closed, and two seconds later one press asks for the work. */
	const everyDay = async (app: string) => {
		await shell(`am force-stop ${PKG}`);
		await start();
		await until("the menu after a new start", barItem(W.work), 60);
		await beat(12_000);
		for (let round = 1; round <= 5; round++) {
			const name = `${app} everyday ${round}`;
			await tap(await resting("the message field", (nodes) => editors(nodes).at(-1)));
			await settled("the keyboard is up", keyboardUp, 15);
			await beat(1000);
			await shell(BACK);
			const closed = Date.now();
			await settled("the keyboard is away", async () => !await keyboardUp(), 15);
			const work = await until("the work in the menu", barItem(W.work));
			await beat(Math.max(0, 2000 - (Date.now() - closed)));
			const after = Date.now() - closed;
			await watchedTap(name, work);
			const board = await until("the board", onBoard, 4).catch(() => null);
			console.log(`MENU ${name} ${board ? "ok" : "NOT"} pressed ${at(work)} once, ${after} ms after the keyboard closed`);
			check(`menu: ${name}`, board !== null);
			if (!board) {
				await Bun.write(join(out, `${name.replaceAll(" ", "-")}.txt`), `${await shell("logcat -d -v time | tail -400")}`);
				await tap(work);
				console.log(`MENU ${name} the same press again: ${await until("the board", onBoard, 5).then(() => "ok", () => "NOT")}`);
			}
			await pressBar(W.chat);
			await until("the chat again", (nodes) => editors(nodes).at(-1));
		}
	};
	let lost = 0;
	for (const { app, file, pace, round } of turns) {
		if (lost >= stopAfter) break;
		if (busy > 0 && round > 1 && !loops) {
			await shell(`for i in $(seq ${busy}); do nohup sh -c 'while :; do :; done' >/dev/null 2>&1 & done`);
			loops = true;
			console.log(`BUSY ${busy} loops on ${await shell("nproc")} cores`);
		}
		const places = placesOf.get(app);
		{
			const name = `${app} ${pace} ${round}`;
			const arrives = async (what: string, pressed: readonly [Node, Node], gap: string) => {
				const closed = dialogs, from = Date.now(), moment = await run("adb", API, "exec-out", "screencap", "-p");
				const board = await until("the board", onBoard, 4).catch(() => null), drawn = await frames();
				console.log(`MENU ${what} ${board ? "ok" : "NOT"} pressed ${at(pressed[0])} and ${at(pressed[1])}, ${gap} ms apart, ${Date.now() - from} ms, frames ${drawn}`);
				check(`menu: ${what}`, board !== null, { pressed: pressed.map(at) });
				if (board) return true;
				const file = join(out, what.replaceAll(" ", "-")), id = await shell(`pidof ${PKG}`), root = (line: string) => shell(`su 0 ${line} 2>&1 || true`);
				const threads = await root(`debuggerd -j ${id}`), later = await frames(), again = await root(`debuggerd -j ${id}`);
				await Bun.write(`${file}-moment.png`, moment);
				await Bun.write(`${file}.txt`, [`windows of Android closed: ${dialogs - closed}`, `frames: ${drawn}, then ${later}`,
					await shell(`top -b -n 1 -H -p ${id} | head -20`), await shell("dumpsys activity activities | grep -E 'ResumedActivity|state=|visible=' | head -20"),
					await shell("dumpsys input | grep -A 14 RecentQueue"), await shell(`dumpsys gfxinfo ${PKG} | head -60`), threads, again, await shell("logcat -d -v time | tail -400")].join("\n\n========\n\n"));
				// Whether only this press is lost or the whole screen stands: another item, the list, and then the same press again and again.
				const tells = async (did: string, done: (nodes: Node[]) => unknown) => {
					const nodes = await look();
					console.log(`MENU ${what} ${did}, ${Math.round((Date.now() - from) / 1000)} s after: ${done(nodes) ? "ok" : "NOT"}; frames ${await frames()}; ${seen(nodes)}`);
					return Boolean(done(nodes));
				};
				await tap(pressed[1]);
				if (await tells("the same press again", onBoard)) return false;
				const before = words(await look());
				await shell("input swipe 540 1000 540 1500 300");
				await tells("the list drawn down", (nodes) => words(nodes) !== before);
				await Bun.write(`${file}-swiped.png`, await run("adb", API, "exec-out", "screencap", "-p"));
				for (const seconds of [15, 30]) {
					await beat(Math.max(0, seconds * 1000 - (Date.now() - from)));
					await tap(pressed[1]);
					if (await tells("the same press again", onBoard)) break;
				}
				return false;
			};
			try {
				await enrolled(gateway, file);
				if (pace === "slow" || !places) {
					await keyboardAway();
					await keyboardAway();
					const chat = await until("the chat in the menu", barItem(W.chat));
					await tap(chat);
					const from = Date.now(), work = await until("the work in the menu", barItem(W.work));
					await watchedTap(name, work);
					const gap = String(Date.now() - from);
					if (traced) await givenTo(name);
					if (await arrives(name, [chat, work], gap)) placesOf.set(app, [chat, work]);
					else lost++;
					if (daily && round === 1) await everyDay(app).catch((error) => check(`menu: ${app} everyday came to its end`, false, said(error)));
					continue;
				}
				const [chat, work] = places;
				const quick = async () => {
					const [first, second] = (await shell(`date +%s%N; input tap ${at(chat)}; date +%s%N; input tap ${at(work)}`)).split("\n").map(Number) as [number, number];
					return String(Math.round((second - first) / 1e6));
				};
				await arrives(name, places, await quick());
				for (let more = 1; more <= 5; more++) await arrives(`${name} again ${more}`, places, await quick());
			} catch (error) { check(`menu: ${name} came to its end`, false, said(error)); }
		}
	}
	const died = await shell(`logcat -d -b crash; logcat -d | grep -E 'ANR in ${PKG}' || true`);
	check("the app never crashed and never hung", !died.includes(PKG), died.slice(0, 800));
}

async function phone(gateway: Gateway): Promise<void> {
	const { ids, web, screen, state, slotted } = gateway;
	await startEmulator();
	await setSize(size === "fold" ? OPENED : PHONE);
	await shell(SETTINGS);
	await setTheme(shownTheme);
	await enrolled(gateway, upgradeFrom ?? apk);
	await keyboardAway();

	const useHand = async (which: "left" | "right") => {
		await pressBar(W.more);
		const [w, h] = shownSize[0].split("x").map(Number) as [number, number];
		for (let i = 0; i < 12; i++) {
			const found = named(W[which])(await look());
			if (found && found.bottom < h * 0.86) return tap(found);
			await shell(`input swipe ${w / 2} ${Math.round(h * 0.7)} ${w / 2} ${Math.round(h * 0.45)} 400`);
		}
		throw new Error(`not on the More page: ${W[which]}`);
	};
	const toBoard = async () => {
		await keyboardAway();
		await pressBar(W.chat);
		await pressBar(W.work);
		// Android asks once, right after the enrollment, whether the app may run in the background. Its window takes a press that comes at that
		// moment. Only then the menu is pressed again: without that window a press that changes nothing is a failure of the app.
		const closed = dialogs;
		if (await until("the board", (nodes) => onBoard(nodes) ? "board" : dialogs > closed && "window") === "window") {
			console.log("PRESSED AGAIN: a window of Android took the press on the menu");
			await pressBar(W.work);
			await until("the board after that window", onBoard);
		}
	};
	const openWork = async (part: Part) => {
		await tap(await until(`the card ${invented[part].title}`, card(part)));
		await until(`the conversation of ${invented[part].title}`, inConversation(part));
	};
	const field = () => until("the message field", (nodes) => editors(nodes).at(-1));
	const write = async (text: string) => {
		await tap(await field());
		await settled("the keyboard is up", keyboardUp, 15);
		await shell(`input text '${text.replaceAll(" ", "%s")}'`);
		await until("the text in the field", written(text));
	};
	const written = (text: string) => (nodes: Node[]) => editors(nodes).some((n) => n.text === text);
	/** The end of the text in the field is wiped as a person does it, with the delete key. */
	const wipe = async (text: string) => { await shell(`input keyevent KEYCODE_MOVE_END ${"67 ".repeat(text.length).trim()}`); await until("the empty field", (nodes) => !written(text)(nodes)); };
	const openDetails = async () => { await press(W.details); await until("the details", copyId); };
	const answerEnds = (part: Part, after: number) => screen.wait((event) => event.type === "work.chat.row" && event.conv === `work:${ids[part]}` && ((event.data as { row: WorkChatRow }).row as { text?: string }).text?.includes(ANSWER_END(lang)) === true, after, 90_000);

	const scenes: Record<Scene, (still: boolean) => Promise<void>> = {
		async board() {
			const nodes = await until("all six cards", (seen) => (Object.keys(ids) as Part[]).every((part) => card(part)(seen)) && seen);
			await shoot("board");
			check("board: the six cards and the menu", [W.chat, W.inbox, W.work, W.more].every((name) => barItem(name)(nodes)), words(nodes));
		},
		async "running-open"() {
			await openWork("running");
			const nodes = await look();
			await shoot("running-open");
			check("running-open: the conversation with the way to the details, the field and its buttons", [W.back, W.picture, W.send, ...(shownSize === OPENED ? [] : [W.details])].every((name) => named(name)(nodes)) && holds(W.write)(nodes) !== undefined, words(nodes));
		},
		async "completed-open"() {
			await openWork("completed");
			await shoot("completed-open");
			check("completed-open: a press opens the conversation and does not empty the slot", await slotted("completed"));
		},
		async "clear-from-bubble"() {
			const place = at(await until("the cancelled card", card("cancelled")));
			await shell(`input swipe ${place} ${place} 900`);
			const button = await until("the bubble", (nodes) => copyId(nodes) && named(W.empty)(nodes));
			await shoot("clear-from-bubble", "bubble");
			await tap(button);
			await settled("the slot is empty at the gateway", async () => !await slotted("cancelled"), 15);
			const nodes = await until("the board without the card", (seen) => !card("cancelled")(seen) && seen);
			await shoot("clear-from-bubble");
			check("clear-from-bubble: the slot is empty and no conversation opened", onBoard(nodes), words(nodes));
		},
		async "send-and-answer"() {
			const text = "Keep the photos from the sea";
			const first = await until("the running card", card("running"));
			await openWork("running");
			const low = await field();
			await write(text);
			const high = await until("the send button", (nodes) => nodes.find((n) => is(W.send)(n) && n.enabled));
			await wipe(text);
			await toBoard();
			const after = screen.events.length;
			await film("send-and-answer", async () => {
				await tap(first);
				await beat();
				await tap(low);
				await beat();
				await shell(`input text '${text.replaceAll(" ", "%s")}'`);
				await beat();
				await tap(high);
				await screen.wait((event) => event.type === "work.chat.delta" && event.conv === `work:${ids.running}`, after, 60_000);
				await beat(3000);
				await Bun.write(join(out, `${pictureName("send-and-answer", "writing")}.png`), await run("adb", API, "exec-out", "screencap", "-p"));
				await answerEnds("running", after);
				await beat(2000);
			});
			await until("the end of the answer", holds(ANSWER_END(lang)));
			await shoot("send-and-answer", "end");
			const got = screen.events.slice(after).filter((event) => event.type === "work.chat.row").map((event) => (event.data as { row: WorkChatRow }).row).filter((row) => row.type === "user" && row.text === text);
			check("send-and-answer: the text arrived once and its answer is on the screen", new Set(got.map((row) => row.id)).size === 1, got);
			// A second text shows the line and the button of an answer on its way without the film.
			await keyboardAway();
			await write("And the second day");
			const again = screen.events.length;
			await tap(await until("the send button", (nodes) => nodes.find((n) => is(W.send)(n) && n.enabled)));
			await screen.wait((event) => event.type === "work.chat.delta" && event.conv === `work:${ids.running}`, again, 60_000);
			await until("the line and the button of a running answer", (nodes) => holds(W.answering)(nodes) && named(W.stopAnswer)(nodes));
			check("send-and-answer: the line and the stop button show while it answers", true);
		},
		async "detail-and-back"(still) {
			const first = await until("the running card", card("running"));
			await openWork("running");
			const details = await until("the details button", named(W.details));
			await openDetails();
			const nodes = await until("the button that stops the work", (seen) => named(W.stopWork)(seen) && seen);
			await shoot("detail-and-back", "detail");
			check("detail-and-back: the details have their buttons", named(W.details)(nodes) !== undefined, words(nodes));
			if (still) return;
			await toBoard();
			await film("detail-and-back", async () => { for (const line of [`input tap ${at(first)}`, `input tap ${at(details)}`, BACK, BACK]) { await shell(line); await beat(); } });
			await until("the board after two steps back", onBoard);
			check("detail-and-back: back leads to the conversation and then to the board", true);
			await openWork("running");
			await openDetails();
			await shell(BACK);
			await until("the conversation after one step back", (seen) => inConversation("running")(seen) && !copyId(seen));
			await press(W.back);
			await until("the board after the back button", onBoard);
			check("detail-and-back: the back button of the conversation leads to the board", true);
		},
		async "menu-and-back"() {
			const nodes = await look(), first = card("running")(nodes)!, chat = barItem(W.chat)(nodes)!, work = barItem(W.work)(nodes)!;
			await film("menu-and-back", async () => { for (const node of [first, chat, work]) { await tap(node); await beat(); } });
			await until("the board and no conversation", onBoard);
			await shoot("menu-and-back");
			check("menu-and-back: the menu leads back to the board", true);
		},
		async keyboard() {
			await openWork("waiting");
			await tap(await field());
			await settled("the keyboard is up", keyboardUp, 15);
			const nodes = await until("the last row above the field", (seen) => { const last = holds(invented.waiting.last)(seen), edit = editors(seen).at(-1); return last && edit && last.bottom <= edit.top && seen; });
			await shoot("keyboard");
			check("keyboard: the last row of the conversation is in sight above the field", true, words(nodes));
		},
		async question() {
			await openWork("question");
			await until("the question in the conversation", holds(QUESTION(lang)));
			await shoot("question");
			check("question: the card of the question stands in the conversation", true);
		},
		async older() {
			await openWork("waiting");
			const [w, h] = shownSize[0].split("x").map(Number) as [number, number];
			await settled("the first row of the conversation", async () => {
				for (let i = 0; i < 4; i++) await shell(`input swipe ${w / 2} ${Math.round(h * 0.3)} ${w / 2} ${Math.round(h * 0.75)} 120`);
				return holds(invented.waiting.first)(await look());
			}, 120);
			await shoot("older");
			check("older: scrolling up reaches the first row", true);
		},
		async "ended-foot"() {
			await openWork("completed");
			const nodes = await until("the line of an ended work and its button", (seen) => holds(W.ended)(seen) && named(W.reopen)(seen) && seen);
			await shoot("ended-foot");
			check("ended-foot: the line, Reopen and Send", named(W.send)(nodes) !== undefined, words(nodes));
		},
		async "left-hand"() {
			await openWork("running");
			const right = named(W.send)(await look())!;
			await useHand(hand === "left" ? "right" : "left");
			try {
				await shoot("left-hand", "setting");
				await toBoard();
				await openWork("running");
				const other = named(W.send)(await look())!;
				await shoot("left-hand");
				check("left-hand: the send button changes sides", hand === "left" ? other.left > right.left : other.left < right.left, { before: right, after: other });
			} finally { await useHand(hand); }
		},
		async "clear-from-detail"() {
			await openWork("completed");
			if (shownSize !== OPENED) await openDetails();
			// The foot of the conversation has the same button; the one of the details comes after it.
			const button = await until("the button that empties the slot", (nodes) => nodes.filter(is(W.empty)).at(-1));
			await shoot("clear-from-detail", "detail");
			await tap(button);
			await settled("the slot is empty at the gateway", async () => !await slotted("completed"), 15);
			await toBoard();
			const nodes = await until("the board without the card", (seen) => !card("completed")(seen) && seen);
			await shoot("clear-from-detail");
			check("clear-from-detail: the slot is empty and the work is still completed", await state("completed") === "completed", words(nodes));
		},
		async "fold-open-running"() {
			await openWork("running");
			await shoot("fold-open-running");
			check("fold-open-running: the conversation opens on the opened phone", true);
		},
		async "fold-open-detail"() {
			await openWork("running");
			const nodes = await until("the details beside the conversation", (seen) => copyId(seen) && named(W.stopWork)(seen) && inConversation("running")(seen) && seen);
			await shoot("fold-open-detail");
			const id = copyId(nodes)!, send = named(W.send)(nodes)!;
			check("fold-open-detail: the details stand beside the conversation and no button leads there", id.left > send.right && !nodes.some((n) => n.said === W.details), { id, send, shown: words(nodes) });
		},
		async "fold-turn"() {
			// Typed on the keyboard of the screen: "input text" sends key presses, and those turn on Android's focus frame, which a finger never does.
			await openWork("running");
			await tap(await field());
			await settled("the keyboard is up", keyboardUp, 15);
			// The composer ends 20dp under its send button, on the keyboard. That has a strip of 40dp for suggestions, which asks about contacts when it
			// is pressed, and under it four rows of keys down to the bar of Android, 48dp high.
			const [w, h] = shownSize[0].split("x").map(Number) as [number, number], dp = Number(shownSize[1]) / 160;
			const keys = (await resting("the send button over the keyboard", named(W.send))).bottom + 60 * dp, row = (h - 48 * dp - keys) / 4;
			console.log(`KEYBOARD keys from ${Math.round(keys)} of ${h}, row ${Math.round(row)}`);
			for (const [x, line] of [[0.2, 0], [0.45, 0], [0.7, 0], [0.3, 1], [0.6, 1]] as const) await shell(`input tap ${Math.round(w * x)} ${Math.round(keys + row * (line + 0.5))}`);
			const hint = W.write, text = await until("letters typed by finger", (nodes) => { const typed = editors(nodes).at(-1)?.text ?? ""; return typed !== hint && typed; });
			await keyboardAway();
			await shoot("fold-turn", "1-open");
			await setSize(PHONE);
			await until("the text on the closed phone", (nodes) => inConversation("running")(nodes) && written(text)(nodes));
			await shoot("fold-turn", "2-closed");
			await setSize(OPENED);
			await until("the text on the phone opened again", (nodes) => inConversation("running")(nodes) && written(text)(nodes));
			await shoot("fold-turn", "3-open");
			check("fold-turn: the conversation and the half written text stay", true);
			await tap(await field());
			await wipe(text);
		},
	};

	/** The new app over the old one, as the user installs it: nothing is removed first. Then every page, a conversation of a work and two messages. */
	const upgraded = async () => {
		const picture = async (name: string) => { await Bun.write(join(out, `${name}.png`), await run("adb", API, "exec-out", "screencap", "-p")); };
		const about = async () => /versionCode=(\d+)[\s\S]*?versionName=(\S+)[\s\S]*?lastUpdateTime=([^\n]+)[\s\S]*?firstInstallTime=([^\n]+)/.exec(await shell(`dumpsys package ${PKG}`))?.slice(1).map((s) => s.trim()) ?? [];
		const saved = async () => new Map((await shell(`su 0 sh -c 'cd /data/data/${PKG}/shared_prefs && md5sum *.xml'`)).split("\n").map((line) => line.trim().split(/\s+/)).filter((row) => row.length === 2).map(([sum, file]) => [file!, sum!] as const));
		await beat(15_000);
		const left = await useHand("left").then(() => true, () => false);
		console.log(`UPGRADE the old app: left hand ${left ? "chosen" : "is not on offer there"}`);
		await pressBar(W.chat);
		await beat(3000);
		await picture("1-old-app");
		await shell(`am force-stop ${PKG}`);
		const [oldAbout, oldSaved] = [await about(), await saved()];
		check("upgrade: the new app installs over the old one", /Success/.test(await adb("install", "-r", apk).catch(said)));
		const [newAbout, newSaved] = [await about(), await saved()];
		console.log(`UPGRADE version ${oldAbout[1]} (${oldAbout[0]}) -> ${newAbout[1]} (${newAbout[0]}); first installed ${newAbout[3]}, updated ${newAbout[2]}`);
		check("upgrade: it is an update and no new installation", oldAbout[3] !== undefined && oldAbout[3] === newAbout[3] && oldAbout[1] !== newAbout[1], { oldAbout, newAbout });
		const lostFiles = [...oldSaved].filter(([file, sum]) => newSaved.get(file) !== sum).map(([file]) => file);
		check("upgrade: every saved file of the app is still there and the same", oldSaved.size > 0 && lostFiles.length === 0, { files: oldSaved.size, lostFiles });
		await start();
		await until("the menu of the new app", barItem(W.work), 60);
		check("upgrade: the app opens enrolled, without the enrollment screen", editors(await look()).length < 4 && !holds("QR")(await look()));
		// In the chat the send button has another name than in the conversation of a work.
		const chatSend = lang === "ko" ? "전송" : "Send", inChat = named(chatSend);
		await until("the chat with its messages", (nodes) => inChat(nodes) && holds(invented.completed.title.slice(0, 2))(nodes) || inChat(nodes), 30);
		await beat(3000);
		await picture("2-new-chat");
		const send = await until("the send button", inChat), middle = 540;
		if (left) check("upgrade: the hand that was chosen before still holds: send is at the left", (send.left + send.right) / 2 < middle, at(send));
		await pressBar(W.inbox);
		await until("the inbox with its question", (nodes) => inChat(nodes) === undefined && holds(lang === "ko" ? "일요일" : "Sunday")(nodes));
		await picture("3-new-inbox");
		check("upgrade: the inbox opens", true);
		await pressBar(W.more);
		await until("the More page", (nodes) => inChat(nodes) === undefined && holds(lang === "ko" ? "모델 계정" : "Model accounts")(nodes));
		await picture("4-new-more");
		check("upgrade: More opens", true);
		await pressBar(W.work);
		await until("the board", onBoard);
		await picture("5-new-work");
		check("upgrade: Work opens with its cards", true);
		await openWork("running");
		await picture("6-new-conversation");
		check("upgrade: a press on a work opens its conversation", true);
		const words1 = "Keep the photos from the sea", from = screen.events.length;
		await write(words1);
		await tap(await until("the send button of the work", (nodes) => nodes.find((n) => is(W.send)(n) && n.enabled)));
		await screen.wait((event) => event.type === "work.chat.row" && event.conv === `work:${ids.running}` && ((event.data as { row: { text?: string } }).row.text ?? "") === words1, from, 30_000);
		await until("the text among the rows", (nodes) => nodes.some((n) => n.text === words1) && !written(words1)(nodes));
		await picture("7-new-work-sent");
		check("upgrade: a text to the work arrives at the gateway and shows in the conversation", true);
		await keyboardAway();
		await pressBar(W.chat);
		const words2 = "Good evening";
		await write(words2);
		const go = await until("the send button of the chat", inChat);
		await tap(go);
		await beat(1500);
		// Where Ultra and Swarm are on offer the first press opens the ways to send, and the second one on the same place is the plain send.
		const ways = holds(lang === "ko" ? "일반 전송" : "Plain send")(await look()) !== undefined;
		console.log(`UPGRADE the first press on send ${ways ? "opened the ways to send" : "sent the text"}`);
		if (ways) {
			await picture("8-new-ways-to-send");
			await tap(go);
		}
		await until("my text in the chat", (nodes) => nodes.some((n) => n.text === words2) && !written(words2)(nodes));
		await beat(2000);
		await picture("9-new-chat-sent");
		check("upgrade: a text to the chat is sent", true);
		const exits = await shell(`dumpsys activity exit-info ${PKG} | grep -E "reason=(4|5|6) " || true`);
		check("upgrade: Android has no record of a crash or a hang", exits === "", exits.slice(0, 400));
	};
	/** After a visit to the inbox by finger only: does the bar show a focus frame at its item? Pictures of both builds tell. */
	if (ringWith) {
		for (const [app, file] of [["package", apk], ["dawn", ringWith]] as const) {
			if (app !== "package") await enrolled(gateway, file);
			await beat(12_000);
			await shell(`am force-stop ${PKG}`);
			await start();
			await until("the menu", barItem(W.work), 60);
			await beat(3000);
			await pressBar(W.inbox);
			await beat(2000);
			await pressBar(W.more);
			await beat(1500);
			await Bun.write(join(out, `ring-${app}.png`), await run("adb", API, "exec-out", "screencap", "-p"));
			const focused = /<node[^>]*focused="true"[^>]*>/.exec(await shell("uiautomator dump /sdcard/f.xml >/dev/null 2>&1; cat /sdcard/f.xml"))?.[0] ?? "";
			console.log(`RING ${app}: focused item ${/content-desc="([^"]*)"/.exec(focused)?.[1] || /text="([^"]*)"/.exec(focused)?.[1] || (focused ? "without a name" : "none")} ${/bounds="([^"]*)"/.exec(focused)?.[1] ?? ""}`);
			check(`ring: ${app} was looked at`, true);
		}
		return;
	}
	/** Where the focus is: under a finger nowhere on the bar, with the keys of a keyboard where they went. The second app is the one before the repair. */
	const focusRun = async (app: string, repaired: boolean) => {
		const snap = async (name: string) => { await Bun.write(join(out, `${app}-${name}.png`), await run("adb", API, "exec-out", "screencap", "-p")); };
		const pages = [W.chat, W.inbox, W.work, W.more];
		/** The item of the bar that has the focus, else what else has it, else nothing. */
		const focus = async () => {
			const xml = await shell("uiautomator dump /sdcard/f.xml >/dev/null 2>&1; cat /sdcard/f.xml; rm -f /sdcard/f.xml");
			const nodes = [...xml.matchAll(/<node ([^>]*)>/g)].map(([, line]) => ({ line: line!, box: (/bounds="([^"]*)"/.exec(line!)?.[1]?.match(/\d+/g) ?? []).map(Number) as [number, number, number, number] }));
			const has = nodes.filter(({ line, box }) => line.includes('focused="true"') && box[3] - box[1] < 1500).at(-1);
			if (!has) return { bar: undefined, what: "nothing" };
			const [l, t, r, b] = has.box, all = await look();
			const bar = pages.find((page) => { const item = barItem(page)(all); if (!item) return false; const [x, y] = at(item).split(" ").map(Number) as [number, number]; return x >= l && x < r && y >= t && y < b && t > 1900; });
			return { bar, what: bar ?? `${/class="([^"]*)"/.exec(has.line)?.[1]?.split(".").at(-1)} [${has.box}]` };
		};
		const told = async (step: string) => { const now = await focus(); console.log(`FOCUS ${app} ${step}: ${now.what}`); return now; };
		await beat(12_000);
		await shell(`am force-stop ${PKG}`);
		await start();
		await until("the menu", barItem(W.work), 60);
		await beat(3000);
		// By finger only.
		const under: string[] = [];
		const finger = async (step: string) => { await beat(1500); await snap(step); const { bar } = await told(step); if (bar) under.push(`${step}: ${bar}`); };
		await finger("1-chat");
		await pressBar(W.inbox); await finger("2-inbox");
		await pressBar(W.more); await finger("3-more");
		await pressBar(W.work); await until("the board", onBoard); await finger("4-work");
		await openWork("running"); await finger("5-conversation");
		if (repaired) check("focus: from page to page by finger the bar has no focus", under.length === 0, under);
		else check("focus: the app before the repair shows the frame in the same steps", under.length > 0, under);
		// The keyboard of the phone comes and goes.
		await pressBar(W.chat);
		const rest = (await resting("the bar", barItem(W.work))).top;
		const place = await resting("the message field", (nodes) => editors(nodes).at(-1));
		await record(join(out, `${app}-keyboard.mp4`), async () => {
			await beat(800);
			await tap(place);
			await settled("the keyboard is up", keyboardUp, 15);
			await beat(2000);
			await shell(BACK);
			await beat(2500);
		});
		await tap(await resting("the message field again", (nodes) => editors(nodes).at(-1)));
		await settled("the keyboard is up", keyboardUp, 15);
		await beat(1500);
		await snap("6-keyboard-open");
		check(`focus: ${app}: the bar is away while the keyboard is open`, barItem(W.work)(await look()) === undefined);
		// Keys while the keyboard is open: whatever has the focus then, the bar has not.
		const wrong: string[] = [];
		for (const [name, keys] of [["down", "input keyevent 20"], ["down", "input keyevent 20"], ["right", "input keyevent 22"], ["back tab", "input keycombination 59 61"], ["tab", "input keyevent 61"]] as const) {
			if (!await keyboardUp()) { console.log(`FOCUS ${app} the keyboard went away before ${name}`); break; }
			await shell(keys);
			await beat(700);
			const up = await keyboardUp(), now = await told(`keyboard ${up ? "open" : "closed"}, key ${name}`);
			if (up && now.bar) wrong.push(`${name}: ${now.bar}`);
		}
		check(`focus: ${app}: no key brings the focus to the bar while the keyboard is open`, wrong.length === 0, wrong);
		await keyboardAway();
		const again = (await resting("the bar again", barItem(W.work))).top;
		check(`focus: ${app}: the bar is back at its place after the keyboard`, again === rest, { rest, again });
		// The keys of a keyboard, from the More page, which has no field that takes the tab for itself.
		await pressBar(W.more);
		await beat(1500);
		let reached = await focus(), tabs = 0;
		while (reached.bar !== W.inbox && tabs < 40) { await shell("input keyevent 61"); tabs++; await beat(250); reached = await focus(); }
		console.log(`FOCUS ${app} ${tabs} tabs lead to ${reached.what}`);
		await snap("7-tab-inbox");
		check(`focus: ${app}: the tab key reaches the inbox in the bar`, reached.bar === W.inbox, reached.what);
		await shell("input keyevent 22");
		await beat(700);
		const right = await told("arrow to the right");
		await snap("8-arrow-work");
		check(`focus: ${app}: the arrow goes on to the work`, right.bar === W.work, right.what);
		await shell("input keyevent 21; input keyevent 66");
		await beat(2000);
		await told("the inbox, opened by the enter key");
		await snap("9-keys-inbox");
		await shell(BACK);
		await beat(2000);
		const back = await told("back from the inbox by key");
		await snap("10-keys-back");
		check(`focus: ${app}: the focus returns to the inbox item for a keyboard`, back.bar === W.inbox, back.what);
		console.log(`FOCUS_DONE ${app}`);
	};
	if (focusWith) {
		for (const [app, file] of [["fixed", apk], ["before", focusWith]] as const) {
			if (app !== "fixed") await enrolled(gateway, file);
			await focusRun(app, app === "fixed").catch(async (error) => {
				check(`focus: ${app} came to its end`, false, said(error));
				await Bun.write(join(out, `${app}-failure.png`), await run("adb", API, "exec-out", "screencap", "-p"));
			});
		}
		const gone = await shell(`logcat -d -b crash; logcat -d | grep -E 'ANR in ${PKG}' || true`);
		check("the app never crashed and never hung", !gone.includes(PKG), gone.slice(0, 800));
		return;
	}
	if (upgradeFrom) {
		await upgraded().catch(async (error) => {
			check("upgrade: it came to its end", false, said(error));
			await Bun.write(join(out, "failure.png"), await run("adb", API, "exec-out", "screencap", "-p"));
			await Bun.write(join(out, "failure.txt"), `${words(await look().catch(() => []))}\n\n${await shell("logcat -d -v time | tail -300")}`);
		});
		const gone = await shell(`logcat -d -b crash; logcat -d | grep -E 'ANR in ${PKG}' || true`);
		check("the app never crashed and never hung", !gone.includes(PKG), gone.slice(0, 800));
		return;
	}
	if (hand === "left") await useHand("left").catch((error) => check("the left hand is set", false, said(error)));
	for (const { scene, theme: wants, still } of takes) {
		const from = Date.now();
		repeated = still ? " (dark)" : "";
		try {
			const needs = scene.startsWith("fold-") || size === "fold" ? OPENED : PHONE;
			if (shownSize !== needs) await setSize(needs);
			if (shownTheme !== wants) await setTheme(wants);
			await toBoard();
			await scenes[scene](still);
		} catch (error) {
			check(`${scene} came to its end`, false, said(error));
			await shoot(scene, "failure").catch((why) => console.log(`no picture of the failure: ${said(why)}`));
			await Bun.write(join(out, `${pictureName(scene, "failure")}.txt`), words(await look().catch(() => [])));
			// The next scene starts in an app that was started anew.
			await shell(`am force-stop ${PKG}`).then(start).then(() => until("the menu after a new start", barItem(W.work), 60)).catch((why) => console.log(`new start: ${said(why)}`));
		}
		const seconds = Math.round((Date.now() - from) / 100) / 10;
		costs.push({ scene, theme: wants, seconds });
		console.log(`SCENE ${scene}${still ? "-dark" : ""} ${seconds}`);
	}
	repeated = "";
	const died = await shell(`logcat -d -b crash; logcat -d | grep -E 'ANR in ${PKG}' || true`);
	check("the app never crashed and never hung", !died.includes(PKG), died.slice(0, 800));
}

const began = Date.now();
let booting: Promise<Gateway> | undefined, closing: Promise<void> | undefined;
/** Ends everything that this run started, also when a signal comes while the gateway still starts. */
const close = () => closing ??= (async () => {
	const errors: unknown[] = [];
	const gateway = await booting?.catch(() => undefined);
	for (const end of [stopEmulator, async () => gateway?.stop()]) await end().catch((error) => { errors.push(error); });
	rmSync(scratch, { recursive: true, force: true });
	if (errors.length > 0) throw new AggregateError(errors, `the end of the run: ${errors.map(said).join("; ")}`);
})();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void close().catch((error) => console.error(said(error))).finally(() => process.exit(signal === "SIGINT" ? 130 : 143)));
try {
	const gateway = await (booting = boot());
	await (mode === "shoot" ? phone(gateway) : mode === "menu" ? menuPresses(gateway) : gatewayCheck(gateway));
} catch (error) {
	check("the run came to its end", false, error instanceof Error ? (error.stack ?? error.message).replaceAll(process.env.HOME!, "~") : String(error));
}
await close().catch((error) => check("everything that was started has ended", false, said(error)));
const passed = checks.filter((entry) => entry.pass).length, failed = checks.length - passed;
if (mode !== "gateway-check") writeFileSync(join(out, "result.json"), `${JSON.stringify({ passed, failed, size, lang, theme, hand, scenes: costs, checks }, null, "\t")}\n`);
console.log(`${mode === "gateway-check" ? "GATEWAY_CHECK_DONE" : "PHONE_DONE"} passed=${passed} failed=${failed} seconds=${Math.round((Date.now() - began) / 1000)}`);
process.exit(failed === 0 ? 0 : 1);
