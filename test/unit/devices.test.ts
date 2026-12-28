import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	hashSecret,
	identifyRequestDevice,
	isAppUserAgent,
	newDeviceCredentials,
	publicDevice,
	readDeviceCookie,
} from "../../src/devices.ts";
import { Store } from "../../src/store.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function register(store: Store) {
	const cred = newDeviceCredentials();
	store.addDevice({ id: cred.id, name: "iPhone · Safari", model: null, secretHash: hashSecret(cred.secret), code: cred.code, encrypted: false, replaces: null, now: Date.now() });
	return { cred, cookie: new Headers({ cookie: `zgw_device=${cred.id}.${cred.secret}` }) };
}

function freshStore(): Store {
	const dir = mkdtempSync(join(tmpdir(), "zgw-dev-"));
	dirs.push(dir);
	return new Store(dir);
}

test("the credential an older app sends as a cookie is read among other cookies", () => {
	const cred = newDeviceCredentials();
	expect(readDeviceCookie(`other=1; zgw_device=${cred.id}.${cred.secret}`)).toEqual({ id: cred.id, secret: cred.secret });
	expect(cred.code).toMatch(/^\d{4}$/);
});

test("a device is identified only with the right secret, and the secret hash never leaves the store", () => {
	const store = freshStore();
	const { cred, cookie } = register(store);
	expect(identifyRequestDevice(store, new Headers({ cookie: `zgw_device=${cred.id}.${"0".repeat(64)}` }))).toBeNull();
	expect(identifyRequestDevice(store, new Headers())).toBeNull();
	const device = identifyRequestDevice(store, cookie);
	expect(device?.status).toBe("approved");
	expect(Object.keys(publicDevice(device!, false))).not.toContain("secretHash");
	store.deleteDevice(cred.id);
	expect(identifyRequestDevice(store, cookie)).toBeNull();
});

test("only the Android app's user agent counts as the app", () => {
	expect(isAppUserAgent("zigmini-android/0.1.0 (Android 15; Pixel 8)")).toBe(true);
	expect(isAppUserAgent("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36 zigmini-android/0.1.0")).toBe(false);
	expect(isAppUserAgent("curl/8.7.1")).toBe(false);
	expect(isAppUserAgent(null)).toBe(false);
});
