import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	APP_DEVICE_NAME,
	deviceCookie,
	deviceName,
	hashSecret,
	identifyDevice,
	isAppUserAgent,
	newDeviceCredentials,
	PAIRING_TIMEOUT_MS,
	pairingGate,
	pairingMsLeft,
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
	store.createDevice({ id: cred.id, name: "iPhone · Safari", secretHash: hashSecret(cred.secret), code: cred.code });
	const cookie = deviceCookie(cred.id, cred.secret).split(";")[0] as string;
	return { cred, cookie };
}

function freshStore(): Store {
	const dir = mkdtempSync(join(tmpdir(), "zgw-dev-"));
	dirs.push(dir);
	return new Store(dir);
}

test("the device cookie is HttpOnly, SameSite=Strict and round-trips", () => {
	const cred = newDeviceCredentials();
	const header = deviceCookie(cred.id, cred.secret);
	expect(header).toContain("HttpOnly");
	expect(header).toContain("SameSite=Strict");
	expect(readDeviceCookie(`other=1; ${header.split(";")[0]}`)).toEqual({ id: cred.id, secret: cred.secret });
	expect(cred.code).toMatch(/^\d{4}$/);
});

test("a device is identified only with the right secret, and the secret hash never leaves the store", () => {
	const store = freshStore();
	const { cred, cookie } = register(store);
	expect(identifyDevice(store, cookie)?.status).toBe("pending");
	expect(identifyDevice(store, `zgw_device=${cred.id}.${"0".repeat(64)}`)).toBeNull();
	expect(identifyDevice(store, null)).toBeNull();
	store.setDeviceStatus(cred.id, "approved");
	const device = identifyDevice(store, cookie);
	expect(device?.status).toBe("approved");
	expect(Object.keys(publicDevice(device!, false))).not.toContain("secretHash");
	store.deleteDevice(cred.id);
	expect(identifyDevice(store, cookie)).toBeNull();
});

test("three failed or waiting pairing attempts close the gate until the Mac unlocks it", () => {
	expect(pairingGate(0, 0)).toBe("open");
	expect(pairingGate(2, 0)).toBe("open");
	expect(pairingGate(1, 2)).toBe("busy");
	expect(pairingGate(3, 0)).toBe("locked");

	const dir = mkdtempSync(join(tmpdir(), "zgw-dev-"));
	dirs.push(dir);
	const store = new Store(dir);
	for (let i = 0; i < 3; i++) store.addPairingFailure();
	expect(new Store(dir).getPairingFailures()).toBe(3);
	store.resetPairingFailures();
	expect(store.getPairingFailures()).toBe(0);
});

test("a pairing request runs out after the timeout", () => {
	const store = freshStore();
	const { cred } = register(store);
	const device = store.getDevice(cred.id)!;
	const created = Date.parse(device.createdAt);
	expect(pairingMsLeft(device, created + 1_000)).toBe(PAIRING_TIMEOUT_MS - 1_000);
	expect(pairingMsLeft(device, created + PAIRING_TIMEOUT_MS)).toBe(0);
});

test("device names come from the user agent", () => {
	expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1")).toBe("iPhone · Safari");
	expect(deviceName("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36")).toBe("Android · Chrome");
	expect(deviceName("zigmini-android/0.1.0 (Android 15; Pixel 8)")).toBe(APP_DEVICE_NAME);
});

test("only the Android app's user agent counts as the app", () => {
	expect(isAppUserAgent("zigmini-android/0.1.0 (Android 15; Pixel 8)")).toBe(true);
	expect(isAppUserAgent("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36 zigmini-android/0.1.0")).toBe(false);
	expect(isAppUserAgent("curl/8.7.1")).toBe(false);
	expect(isAppUserAgent(null)).toBe(false);
});
