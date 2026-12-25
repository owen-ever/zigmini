import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Subprocess } from "bun";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as dl from "../../src/app-download.ts";
import * as pair from "../../src/cli/pair.ts";
import * as devices from "../../src/devices.ts";
import * as store from "../../src/store.ts";
import { APK_BYTES, APK_SHA, GUARDS } from "./app-download.guards.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`todo 20 guard: ${guard.name}`, () => guard.run({ dl, pair }));

// The gateway reads the APK from its own package folder, so this runs a copy of the package with a test APK in
// assets/android: the same layout `bun add -g zigmini` installs, and no test switch in the shipped code.
const ROOT = join(import.meta.dir, "../..");
const APP_UA = "zigmini-android/0.9.0 (Android 16; Download test)";
const BROWSER_UA = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36";

function freePort(): number {
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = server.port!;
	server.stop(true);
	return port;
}

let root = "";
let gateway: Subprocess<"ignore", "pipe", "pipe"> | null = null;
let web = "";
let app = "";
let output = "";
let credential = "";

async function read(stream: ReadableStream<Uint8Array>, ready: (text: string) => void): Promise<void> {
	const decoder = new TextDecoder();
	for await (const chunk of stream) {
		output += decoder.decode(chunk, { stream: true });
		ready(output);
	}
}

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-apk-gateway-")));
	const pkg = join(root, "pkg");
	for (const part of ["src", "web", "assets", "package.json", "src/security/secret-rules.ts", "src/security/secret-scan.rules.json", "src/security/secret-scan.allow.json"]) cpSync(join(ROOT, part), join(pkg, part), { recursive: true });
	symlinkSync(join(ROOT, "node_modules"), join(pkg, "node_modules"));
	mkdirSync(join(pkg, "assets/android"), { recursive: true });
	writeFileSync(join(pkg, "assets/android/zigmini.apk"), APK_BYTES);
	writeFileSync(join(pkg, "assets/android/zigmini.apk.json"), JSON.stringify({ versionCode: 7, versionName: "0.7.0-beta.15", sha256: APK_SHA }));
	const home = join(root, "home");
	const data = join(home, "data");
	mkdirSync(join(home, "secrets"), { recursive: true });
	writeFileSync(join(home, "secrets", "omo-ws-token"), "download-test-token\n");
	const db = new store.Store(data);
	const cred = devices.newDeviceCredentials();
	db.addDevice({ id: cred.id, name: devices.APP_DEVICE_NAME, model: null, secretHash: devices.hashSecret(cred.secret), code: cred.code, encrypted: false, replaces: null, now: Date.now() });
	credential = `${cred.id}.${cred.secret}`;
	db.close();
	const port = freePort();
	const lanPort = freePort();
	web = `http://127.0.0.1:${port}`;
	app = `http://127.0.0.1:${lanPort}`;
	writeFileSync(join(home, "access.json"), JSON.stringify({ url: app }));
	gateway = Bun.spawn(["bun", join(pkg, "src/main.ts")], {
		cwd: root,
		stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: {
			PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: root, ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_DATA_DIR: data,
			ZGW_PORT: String(port), ZGW_LAN_PORT: String(lanPort), ZGW_LAN_HOST: "127.0.0.1", ZGW_WEB_DIR: join(pkg, "web"),
			ZGW_OMO_URL: `ws://127.0.0.1:${freePort()}`, ZGW_HEAVY_SLOTS: "off", ZGW_REMINDER_TICK_MS: "3600000",
			...testTrashEnv(join(root, "test-trash")),
		},
	});
	const { promise, resolve, reject } = Promise.withResolvers<void>();
	const check = (text: string) => { if (text.includes("zigmini-gateway listening")) resolve(); };
	void read(gateway.stdout, check);
	void read(gateway.stderr, check);
	void gateway.exited.then((code) => reject(new Error(`gateway exited ${code}: ${output}`)));
	const timer = setTimeout(() => reject(new Error(`gateway did not start: ${output}`)), 15_000);
	await promise.finally(() => clearTimeout(timer));
}, 30_000);

afterAll(async () => {
	gateway?.kill("SIGTERM");
	await gateway?.exited;
	rmSync(root, { recursive: true, force: true });
});

const at = (base: string, path: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(10_000) });

test("the web port mints a link on the setup address; a phone browser downloads the APK from the app port with no credential", async () => {
	const res = await at(web, "/api/app/download-link", { method: "POST" });
	expect(res.status).toBe(200);
	const link = await res.json() as { url: string; path: string; versionCode: number; sha256: string };
	expect(link.url).toBe(`${app}${link.path}`);
	expect([link.versionCode, link.sha256]).toEqual([7, APK_SHA]);
	for (let i = 0; i < 2; i++) {
		const apk = await fetch(link.url, { headers: { "user-agent": BROWSER_UA }, signal: AbortSignal.timeout(10_000) });
		expect(apk.status).toBe(200);
		expect(apk.headers.get("content-type")).toBe("application/vnd.android.package-archive");
		expect(apk.headers.get("content-disposition")).toBe("attachment; filename=\"zigmini-0.7.0-beta.15.apk\"");
		expect(createHash("sha256").update(new Uint8Array(await apk.arrayBuffer())).digest("hex")).toBe(APK_SHA);
	}
});

test("without a token the APK is 403, and the browser rule still holds for every other app-port path", async () => {
	for (const path of ["/app/zigmini.apk", "/app/zigmini.apk?t=", "/app/zigmini.apk?t=forged"]) {
		expect((await at(app, path, { headers: { "user-agent": BROWSER_UA } })).status).toBe(403);
	}
	const bearer = { authorization: `Bearer ${credential}` };
	expect((await at(app, "/api/gateway", { headers: { ...bearer, "user-agent": APP_UA } })).status).toBe(200);
	expect((await at(app, "/api/gateway", { headers: { ...bearer, "user-agent": APP_UA, origin: "http://evil.example" } })).status).toBe(403);
	expect((await at(app, "/api/gateway", { headers: { ...bearer, "user-agent": BROWSER_UA } })).status).toBe(403);
	expect((await at(app, "/", { headers: { ...bearer, "user-agent": APP_UA } })).status).toBe(404);
	expect((await at(web, "/app/zigmini.apk")).status).toBe(404);
});

test("the app asks for the served version and its own link with its credential; without one it gets 401", async () => {
	const headers = { authorization: `Bearer ${credential}`, "user-agent": APP_UA };
	expect((await at(app, "/api/app/version", { headers: { "user-agent": APP_UA } })).status).toBe(401);
	expect((await at(app, "/api/app/download-link", { method: "POST", headers: { "user-agent": APP_UA } })).status).toBe(401);
	const version = await at(app, "/api/app/version", { headers });
	expect([version.status, await version.json()]).toEqual([200, { available: true, versionCode: 7, versionName: "0.7.0-beta.15", sha256: APK_SHA, size: 16 }]);
	const link = await at(app, "/api/app/download-link", { method: "POST", headers });
	const body = await link.json() as { path: string; url: string };
	expect(link.status).toBe(200);
	expect(body.path).toMatch(/^\/app\/zigmini\.apk\?t=[A-Za-z0-9_-]{43}$/);
	expect((await at(app, body.path, { headers: { "user-agent": BROWSER_UA } })).status).toBe(200);
	expect((await (await at(web, "/api/app/version")).json() as { versionCode: number }).versionCode).toBe(7);
});

test("the shipped package keeps assets/ in its files and no APK is committed: without one the feature reports itself off", async () => {
	const pkg = await Bun.file(join(ROOT, "package.json")).json() as { files: string[] };
	expect(pkg.files).toContain("assets/");
	const off = new dl.ApkSource(join(ROOT, "assets/android")).info();
	expect(off).toEqual({ off: "missing" });
	expect(dl.APK_DIR).toBe(join(ROOT, "assets/android"));
});
