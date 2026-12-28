// The shipped Android app on an emulator against an isolated real gateway, bridge and engine (fake model), home Wi-Fi method (work 56d17a48).
//   bun run heavy test --clean-env -- bun .omo/evidence/56d17a48/app/qa.ts <26|33> <new apk> <3.2.0-beta apk> <emulator.sh> <output folder>
// Three scenarios, each with its own gateway home: a new phone, a phone enrolled before, and the app of 3.2.0-beta.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:tls";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { Database } from "bun:sqlite";
import { freePort, isolatedBridgeEnvironment, startHarness, waitForLine } from "../../../../test/contract/harness.ts";
import { removeOwnedTemp } from "../../../../test/fixtures/owned-temp.ts";
import { appIdentity } from "../../../../src/app-tls.ts";
import { hashSecret } from "../../../../src/devices.ts";

const [api, apk, olderApk, emulator, out] = process.argv.slice(2) as [string, string, string, string, string];
if (!out) throw new Error("usage: qa.ts <26|33> <new apk> <3.2.0-beta apk> <emulator.sh> <output folder>");
const ROOT = resolve(import.meta.dir, "../../../.."), PKG = "dev.zigmini.app", PICTURE = [200, 40, 90] as const;
const STRINGS = join(ROOT, "android/core/src/main/kotlin/dev/zigmini/core/strings");
mkdirSync(out, { recursive: true });
const steps: Record<string, unknown>[] = [];
const step = (name: string, detail: Record<string, unknown> = {}) => { steps.push({ name, ...detail }); console.log("STEP", name, JSON.stringify(detail)); };
const check = (ok: boolean, what: string) => { if (!ok) throw new Error(`CHECK FAILED: ${what}`); };

/** Both languages of one text of the app, up to its first placeholder. */
async function label(file: string, key: string): Promise<string[]> {
	const found = new RegExp(`"${key.replaceAll(".", "\\.")}" to \\(\\s*"([^"]+)" to\\s*"([^"]+)"`).exec(await Bun.file(join(STRINGS, `${file}.kt`)).text());
	if (!found) throw new Error(`no text ${key}`);
	return [found[1]!, found[2]!].map((text) => text.split("{")[0]!.trim());
}
const T = {
	enroll: await label("ScreensStrings", "screens.pair.enroll"), send: await label("ScreensStrings", "screens.composer.send"),
	placeholder: await label("ScreensStrings", "screens.composer.placeholder"), reenroll: await label("ScreensStrings", "screens.reenroll"),
	reenrollButton: await label("ScreensStrings", "screens.reenroll.button"), denied: await label("AppStrings", "app.enroll.denied"),
	ended: await label("AppStrings", "app.enroll.request_ended"), used: await label("AppStrings", "app.enroll.token_used"),
	cancel: await label("ScreensStrings", "screens.cancel"),
	unknownQr: await label("AppStrings", "app.notEnrollQr"), other: await label("GatewayFailureStrings", "gateway.failure.OtherComputer"),
	unreachable: await label("GatewayFailureStrings", "gateway.failure.title"),
};

const run = async (...args: string[]): Promise<Uint8Array> => {
	const child = Bun.spawn([emulator, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [bytes, errors] = await Promise.all([new Response(child.stdout).bytes(), new Response(child.stderr).text()]);
	if (await child.exited !== 0) throw new Error(`${args.slice(0, 4).join(" ")}: ${errors.slice(0, 400)}`);
	return bytes;
};
const adb = async (...args: string[]) => new TextDecoder().decode(await run("adb", api, ...args)).trim();
const shell = (command: string) => adb("shell", command);
interface Node { readonly text: string; readonly cls: string; readonly enabled: boolean; readonly x: number; readonly y: number }
const plain = (s: string) => s.replaceAll("&quot;", "\"").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&#10;", "\n").replaceAll("&amp;", "&");
async function screen(): Promise<Node[]> {
	const dumped = await shell("uiautomator dump /sdcard/qa.xml >/dev/null 2>&1; cat /sdcard/qa.xml").catch(() => "");
	return [...dumped.matchAll(/<node ([^>]*)>/g)].map((match) => {
		const attr = (name: string) => plain(new RegExp(` ?${name}="([^"]*)"`).exec(match[1]!)?.[1] ?? "");
		const [a, b, c, d] = (attr("bounds").match(/\d+/g) ?? ["0", "0", "0", "0"]).map(Number);
		return { text: attr("text") || attr("content-desc"), cls: attr("class"), enabled: attr("enabled") === "true", x: (a! + c!) / 2, y: (b! + d!) / 2 };
	});
}
/** A device screen has no event that adb can wait for, so this reads it again until the answer or the bounded deadline. */
async function until<T>(what: string, find: (nodes: Node[]) => T | undefined | false, seconds = 60): Promise<T> {
	let nodes: Node[] = [];
	for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
		nodes = await screen();
		const found = find(nodes);
		if (found) return found;
	}
	writeFileSync(join(out, `api${api}-failure-screen.txt`), nodes.map((node) => node.text).filter(Boolean).join("\n"));
	throw new Error(`not on the screen within ${seconds} s: ${what}`);
}
const withText = (texts: string[]) => (nodes: Node[]) => nodes.find((node) => texts.some((text) => node.text.includes(text)));
const exactText = (texts: string[]) => (nodes: Node[]) => nodes.find((node) => texts.includes(node.text));
const enabled = (texts: string[]) => (nodes: Node[]) => nodes.find((node) => texts.includes(node.text) && node.enabled);
const editors = (nodes: Node[]) => nodes.filter((node) => node.cls === "android.widget.EditText");
const tap = (node: Node) => shell(`input tap ${Math.round(node.x)} ${Math.round(node.y)}`);
const shoot = async (name: string) => { const file = join(out, `api${api}-${name}.png`); await Bun.write(file, await run("adb", api, "exec-out", "screencap", "-p")); return file; };
async function type(field: Node, text: string): Promise<void> {
	await tap(field);
	await shell(`input text '${text.replaceAll(" ", "%s")}'`);
	if ((await shell("dumpsys input_method | grep -c mInputShown=true || true")) !== "0") await shell("input keyevent 4");
}
/** How many pixels of a screenshot have the color of the test picture. */
async function colored(file: string): Promise<number> {
	const bmp = `${file}.bmp`;
	const made = Bun.spawn(["/usr/bin/sips", "-s", "format", "bmp", file, "--out", bmp], { stdout: "ignore", stderr: "ignore" });
	check(await made.exited === 0, "sips");
	const bytes = await Bun.file(bmp).bytes(), view = new DataView(bytes.buffer, bytes.byteOffset);
	const start = view.getUint32(10, true), size = view.getUint16(28, true) / 8;
	const near = (at: number, value: number) => Math.abs(bytes[at]! - value) < 12;
	let count = 0;
	for (let i = start; i + 2 < bytes.length; i += size) if (near(i + 2, PICTURE[0]) && near(i + 1, PICTURE[1]) && near(i, PICTURE[2])) count++;
	await Bun.file(bmp).delete();
	return count;
}
function picture(): Buffer {
	const rows = Buffer.concat(Array.from({ length: 64 }, () => Buffer.from([0, ...Array.from({ length: 64 }, () => PICTURE).flat()])));
	const chunk = (name: string, data: Uint8Array) => {
		const body = Buffer.concat([Buffer.from(name), data]), size = Buffer.alloc(4), crc = Buffer.alloc(4);
		size.writeUInt32BE(data.length);
		crc.writeUInt32BE(Bun.hash.crc32(body));
		return Buffer.concat([size, body, crc]);
	};
	const head = Buffer.from([0, 0, 0, 64, 0, 0, 0, 64, 8, 2, 0, 0, 0]);
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-lan-app-qa-")));
const h = await startHarness({ cleanupRoot: async (path) => { removeOwnedTemp(path); } });
const [webPort, lanPort, tlsPort] = [freePort(), freePort(), freePort()], web = `http://127.0.0.1:${webPort}`;
const inherited = Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key)));
const log: string[] = [];
let home = "";
// 10.0.2.2 is this computer as the emulator sees it. An address without a choice is the way before: version 1 QR codes on the plain port.
const BEFORE = { url: `http://10.0.2.2:${lanPort}` }, HOME_WIFI = { choice: "lan", ...BEFORE };
const setAccess = (access: object) => writeFileSync(join(home, "access.json"), JSON.stringify(access));
function newHome(name: string, access: object): void {
	home = join(root, name);
	for (const dir of ["data", "transcripts", "media", "secrets", "user"]) mkdirSync(join(home, dir), { recursive: true });
	setAccess(access);
}
let stopGateway: (() => Promise<void>) | null = null;
/** The gateway stores QR tokens and device credentials as hashes only; these tell a secret in its log from a long name. */
const secretHashes = new Set<string>();
async function gatewayDown(): Promise<void> {
	if (stopGateway === null) return;
	await stopGateway();
	stopGateway = null;
	const db = new Database(join(home, "data", "gateway.sqlite"));
	for (const { hash } of db.query<{ hash: string }, []>("SELECT secret_hash AS hash FROM devices UNION SELECT token_hash FROM enroll_tokens").all()) secretHashes.add(hash);
	db.close();
}
async function gatewayUp(): Promise<void> {
	const child = Bun.spawn(["bun", "src/main.ts"], {
		cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: { ...inherited, HOME: join(home, "user"), ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort),
			ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lanPort), ZGW_LAN_TLS_PORT: String(tlsPort), ZGW_DATA_DIR: join(home, "data"),
			ZGW_TRANSCRIPT_DIR: join(home, "transcripts"), ZGW_MEDIA_DIR: join(home, "media"), ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_URL: h.url,
			ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"), ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir,
			ZGW_OMO_PERMISSION_PRESET: "full-access", ZGW_HEAVY_SLOTS: "off", ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000", ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9" },
	});
	const watched = waitForLine(child, /zigmini-gateway listening on/, "gateway", 120_000, (text) => log.push(text));
	await watched.ready;
	stopGateway = async () => { child.kill("SIGTERM"); await child.exited; await watched.drained; };
}
const restart = async () => { await gatewayDown(); await gatewayUp(); };

interface Listed { readonly id: string; readonly status: string; readonly code?: string; readonly encrypted?: boolean; readonly reenroll?: boolean }
const devices = async (status?: string) => (await (await fetch(`${web}/api/devices`)).json() as Listed[]).filter((device) => status === undefined || device.status === status);
const answer = async (id: string, word: "approve" | "deny") => { const res = await fetch(`${web}/api/devices/${id}/${word}`, { method: "POST" }); check(res.status === 200, `${word}: ${res.status}`); };
async function mint(version: "1" | "2"): Promise<{ readonly payload: string; readonly pin: string | null }> {
	const res = await fetch(`${web}/api/enroll/tokens`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ createdBy: "web" }) });
	check(res.status === 200, `token: ${res.status}`);
	const { payload } = await res.json() as { payload: string };
	const fields = new URL(payload).searchParams;
	check(fields.get("v") === version && fields.get("u") === (version === "2" ? `https://10.0.2.2:${tlsPort}` : BEFORE.url), `QR code of version ${fields.get("v")} for ${fields.get("u")}`);
	check(version === "1" || /^[A-Za-z0-9_-]{43}$/.test(fields.get("f") ?? ""), "a version 2 QR code has a fingerprint");
	return { payload, pin: fields.get("f") };
}

async function install(file: string): Promise<void> {
	if ((await shell(`pm list packages ${PKG}`)) !== "") await adb("uninstall", PKG);
	await adb("install", file);
	await shell(`dumpsys deviceidle whitelist +${PKG}`);
}
async function freshApp(): Promise<void> {
	await shell(`pm clear ${PKG}`);
	if (Number(api) >= 33) await shell(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
	await shell(`am start -W -n ${PKG}/.MainActivity`);
}
async function paste(payload: string): Promise<void> {
	const fields = await until("the two fields of the enrollment screen", (nodes) => editors(nodes).length >= 2 && editors(nodes));
	await type(fields[1]!, payload);
	await tap(await until("the enroll button", enabled(T.enroll)));
}
/** The number on the phone is the number of the one open request on the computer, and nothing is registered for it yet. */
async function waiting(name: string, registered = 0): Promise<Listed> {
	const shown = await until("the number", (nodes) => nodes.find((node) => /^\d{4}$/.test(node.text)));
	const open = await devices("pending");
	check(open.length === 1 && open[0]!.code === shown.text, `the phone shows ${shown.text}, the computer ${open.map((device) => device.code)}`);
	check((await devices("approved")).length === registered, "no new registration before the approval");
	await shoot(name);
	return open[0]!;
}
/** Cancel on the phone; the request leaves the computer without waiting for its 10 minutes. */
async function cancel(): Promise<void> {
	await tap(await until("Cancel", enabled(T.cancel)));
	for (const end = Date.now() + 20_000; (await devices("pending")).length > 0;) check(Date.now() < end, "the request is still on the computer after Cancel");
}
const chat = (seconds = 90) => until("the chat", withText(T.placeholder), seconds);
async function send(text: string): Promise<void> {
	await type(await until("the message field", (nodes) => editors(nodes).at(-1)), text);
	await tap(await until("the send button", enabled(T.send)));
}
async function ping(word: string): Promise<void> {
	await send(`ZGW_TEST_MAIN_PING ${word}`);
	await until(`the answer ${word}`, exactText([word]), 90);
}
/** The pixels of the test picture once the app has drawn it, 0 when it does not within 90 s. */
async function pictureShown(name: string): Promise<number> {
	for (const end = Date.now() + 90_000; Date.now() < end;) {
		const pixels = await colored(await shoot(name));
		if (pixels > 0) return pixels;
	}
	return 0;
}

let other: Server | null = null;
/** Another computer takes the address: it has a key of its own and counts what it receives. */
async function otherComputer(): Promise<{ readonly connections: number; readonly handshakes: number; readonly bytes: number }> {
	const seen = { connections: 0, handshakes: 0, bytes: 0 }, enough = Promise.withResolvers<void>();
	const { key, cert } = appIdentity(join(root, "other-computer"));
	other = createServer({ key, cert }, (socket) => {
		seen.handshakes++;
		socket.on("data", (data) => { seen.bytes += data.length; });
		socket.on("error", () => undefined);
	});
	other.on("connection", () => { if (++seen.connections >= 4) enough.resolve(); });
	other.on("tlsClientError", () => undefined);
	await new Promise<void>((done) => other!.listen(tlsPort, "127.0.0.1", done));
	const limit = setTimeout(() => enough.reject(new Error("the app did not try four times")), 120_000);
	await enough.promise.finally(() => clearTimeout(limit));
	await until("the text about another computer", withText(T.other));
	await shoot("new-8-other-computer");
	await new Promise<void>((done) => other!.close(() => done()));
	other = null;
	return seen;
}

async function newPhone(): Promise<void> {
	newHome("new", HOME_WIFI);
	await gatewayUp();
	await install(apk);

	await freshApp();
	const first = await mint("2");
	await paste(first.payload);
	await answer((await waiting("new-1-waiting")).id, "deny");
	await until("the refusal", withText(T.denied));
	await shoot("new-2-denied");
	check((await devices()).length === 0, "a refusal leaves nothing");
	step("new phone: denied");

	await freshApp();
	await paste(first.payload);
	await until("the QR code was used already", withText(T.used));
	await shoot("new-3-used");
	step("new phone: used QR code");

	await freshApp();
	await paste((await mint("2")).payload);
	await waiting("new-3-waiting-before-cancel");
	await cancel();
	await until("the enrollment screen from before the scan", (nodes) => editors(nodes).length >= 2);
	await shoot("new-3-cancelled");
	step("new phone: cancelled on the phone");

	await freshApp();
	await paste((await mint("2")).payload);
	await waiting("new-4-waiting-before-restart");
	await restart();
	await until("the request ended", withText(T.ended));
	await shoot("new-5-ended");
	check((await devices()).length === 0, "a restart leaves nothing");
	step("new phone: gateway restarted while waiting");

	await freshApp();
	const good = await mint("2");
	await paste(good.payload);
	await answer((await waiting("new-6-waiting")).id, "approve");
	await chat();
	const registered = await devices();
	check(registered.length === 1 && registered[0]!.status === "approved" && registered[0]!.encrypted === true, `registered ${JSON.stringify(registered)}`);
	await ping("HELLO56");
	step("new phone: allowed, chat");

	writeFileSync(join(home, "media", "qa56.png"), picture());
	const before = await colored(await shoot("new-7-before-image"));
	await send(`ZGW_TEST_MAIN_PING ![qa56](${web}/api/media/qa56.png)`);
	const pixels = await pictureShown("new-7-image");
	check(before === 0 && pixels > 2_000, `picture pixels before ${before}, after ${pixels}`);
	step("new phone: image", { pixels });

	await gatewayDown();
	await until("the phone notices the stop", withText(T.unreachable), 90);
	await gatewayUp();
	await chat();
	check((await mint("2")).pin === good.pin, "the same fingerprint after the restarts");
	await ping("BACK56");
	step("new phone: connected again");

	await gatewayDown();
	const seen = await otherComputer();
	check(seen.connections >= 4 && seen.bytes === 0, `another computer received ${seen.bytes} bytes of requests`);
	await gatewayUp();
	await chat(120);
	await ping("RIGHT56");
	step("new phone: another computer on the address, then the right one", seen);
	await gatewayDown();
}

/** Enrolls [file] the way before, then the computer changes to the encrypted home Wi-Fi connection. */
async function enrolledBefore(name: string, file: string): Promise<void> {
	newHome(name, BEFORE);
	await gatewayUp();
	await install(file);
	await freshApp();
	await paste((await mint("1")).payload);
	await chat();
	await ping("OLD56");
	setAccess(HOME_WIFI);
	await restart();
	await chat(120);
	await ping("STILL56");
	const listed = await devices("approved");
	check(listed.length === 1 && listed[0]!.reenroll === true && listed[0]!.encrypted === false, `listed ${JSON.stringify(listed)}`);
}

async function phoneBefore(): Promise<void> {
	await enrolledBefore("before", apk);
	await shell(`am force-stop ${PKG}`);
	await shell(`am start -W -n ${PKG}/.MainActivity`);
	await until("the notice to enroll again", withText(T.reenroll), 90);
	await shoot("before-1-notice");
	const [old] = await devices("approved");
	await tap(await until("the button of the notice", withText(T.reenrollButton)));
	await paste((await mint("2")).payload);
	await waiting("before-2-waiting-before-cancel", 1);
	await cancel();
	await until("the enrollment screen from before the scan", (nodes) => editors(nodes).length >= 2);
	await shell("input keyevent 4");
	await chat();
	await ping("KEPT56");
	check((await devices("approved")).map((device) => device.id).join() === old!.id, "after a cancel the phone keeps its registration");
	step("phone enrolled before: cancel keeps the connection");
	await tap(await until("the button of the notice", withText(T.reenrollButton)));
	await paste((await mint("2")).payload);
	await answer((await waiting("before-2-waiting", 1)).id, "approve");
	await until("the chat without the notice", (nodes) => withText(T.placeholder)(nodes) !== undefined && withText(T.reenroll)(nodes) === undefined, 90);
	const now = await devices();
	check(now.length === 1 && now[0]!.id !== old!.id && now[0]!.encrypted === true, `after enrolling again ${JSON.stringify(now)}`);
	await ping("AGAIN56");
	await shoot("before-3-enrolled-again");
	step("phone enrolled before: works, is told to enroll again, the old registration goes");
	await gatewayDown();
}

async function olderApp(): Promise<void> {
	if (Number(api) < 33) {
		// Bug 824: on these phones the released app reads no enrollment text at all, so it cannot enroll the way before either.
		newHome("older", BEFORE);
		await gatewayUp();
		await install(olderApk);
		await freshApp();
		await paste((await mint("1")).payload);
		await until("the older app's sentence", withText(T.unknownQr));
		await shoot("older-0-version-1-qr");
		check((await devices()).length === 0, "the older app sent nothing");
		step("3.2.0-beta app: reads no enrollment text on this Android (bug 824)");
		await gatewayDown();
		return;
	}
	await enrolledBefore("older", olderApk);
	step("3.2.0-beta app: enrolled before, still works");
	await freshApp();
	await paste((await mint("2")).payload);
	await until("the older app's sentence", withText(T.unknownQr));
	await shoot("older-1-new-qr");
	check((await devices("pending")).length === 0, "the older app sends nothing for a version 2 QR code");
	step("3.2.0-beta app: version 2 QR code");
	await gatewayDown();
}

let phone: ReturnType<typeof Bun.spawn> | null = null;
let failure: string | null = null;
try {
	await run("start-adb");
	phone = Bun.spawn([emulator, "run", api], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	await run("wait", api);
	step("emulator", { android: await shell("getprop ro.build.version.release") });
	await newPhone();
	await phoneBefore();
	await olderApp();
} catch (error) {
	failure = error instanceof Error ? error.message : String(error);
	if (phone) await shoot("failure").catch((shot) => console.error("no picture of the failure:", String(shot)));
} finally {
	(other as Server | null)?.close();
	if (phone) {
		await run("stop", api).catch((error) => { failure ??= String(error); });
		await phone.exited;
	}
	await run("stop-adb").catch((error) => { failure ??= String(error); });
	await gatewayDown();
	await h.stop();
	removeOwnedTemp(root);
}
const LONG = /[A-Za-z0-9_-]{43,}/g, longNames = log.join("").match(LONG) ?? [];
const leaked = longNames.filter((text) => secretHashes.has(hashSecret(text))).length;
// The lines without what stands in the long names: they say what those names are.
const longLines = [...new Set(log.join("").split("\n").filter((line) => line.match(LONG)).map((line) => line.replace(LONG, (text) => `<${text.length}>`).replace(/[0-9a-f-]{8,}/g, "<id>").replace(/\d+/g, "N").slice(0, 140)))];
console.log("LOG", JSON.stringify({ knownSecrets: secretHashes.size, longNames: longNames.length, leaked, longLines }));
if (secretHashes.size === 0 || leaked > 0) failure ??= `${leaked} of ${secretHashes.size} known secrets are in the gateway log`;
writeFileSync(join(out, `api${api}-result.json`), `${JSON.stringify({ api, steps, failure }, null, 1)}\n`);
console.log(failure === null ? `APP_QA_PASSED api=${api} steps=${steps.length}` : `APP_QA_FAILED ${failure}`);
process.exit(failure === null ? 0 : 1);
