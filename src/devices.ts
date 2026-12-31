import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { DeviceRecord, Store } from "./store.ts";

export const DEVICE_COOKIE = "zgw_device";

/** `reenroll`: enrolled on the plain port, which home Wi-Fi closes, so this phone cannot connect until it is enrolled again. The web list marks it. */
export type PublicDevice = Omit<DeviceRecord, "secretHash" | "replaces"> & { readonly reenroll?: true };

export function hashSecret(secret: string): string {
	return createHash("sha256").update(secret).digest("hex");
}

export function newDeviceCredentials(): { id: string; secret: string; code: string } {
	return { id: randomBytes(8).toString("hex"), secret: randomBytes(32).toString("hex"), code: String(randomInt(1000, 10000)) };
}

type Credential = { id: string; secret: string };

/** `<id>.<secret>`: the cookie value, and the credential a QR-enrolled app sends as a Bearer token. */
function parseCredential(value: string): Credential | null {
	const m = /^([0-9a-f]{16})\.([0-9a-f]{64})$/.exec(value);
	return m ? { id: m[1] as string, secret: m[2] as string } : null;
}

export function readDeviceCookie(header: string | null): Credential | null {
	if (!header) return null;
	for (const part of header.split(";")) {
		const [name, value] = part.trim().split("=", 2);
		if (name !== DEVICE_COOKIE || !value) continue;
		const cred = parseCredential(value);
		if (cred) return cred;
	}
	return null;
}

export function readBearer(header: string | null): Credential | null {
	const m = /^Bearer (\S+)$/i.exec(header ?? "");
	return m ? parseCredential(m[1] as string) : null;
}

/** A request's device: the Bearer credential of a QR-enrolled app, else the `zgw_device` cookie of an app paired earlier. */
export function identifyRequestDevice(store: Store, headers: Headers): DeviceRecord | null {
	return verifiedDevice(store, readBearer(headers.get("authorization")) ?? readDeviceCookie(headers.get("cookie")));
}

/** The device of a credential `<id>.<secret>`, if its secret matches (any status). */
export function identifyCredential(store: Pick<Store, "getDevice">, credential: string): DeviceRecord | null {
	return verifiedDevice(store, parseCredential(credential));
}

function verifiedDevice(store: Pick<Store, "getDevice">, cred: Credential | null): DeviceRecord | null {
	if (!cred) return null;
	const device = store.getDevice(cred.id);
	if (!device) return null;
	const a = Buffer.from(hashSecret(cred.secret), "hex");
	const b = Buffer.from(device.secretHash, "hex");
	return a.length === b.length && timingSafeEqual(a, b) ? device : null;
}

export function publicDevice(d: DeviceRecord, homeWifi: boolean): PublicDevice {
	const { secretHash: _secretHash, replaces: _replaces, ...rest } = d;
	return homeWifi && d.status === "approved" && !d.encrypted ? { ...rest, reenroll: true } : rest;
}

/** Name given to devices paired by the Android app; the LAN port (and the public domain) accepts no other device. */
export const APP_DEVICE_NAME = "Android · 지그미니 앱";

/** Page scripts cannot set User-Agent, so a browser can never pass this; the LAN port refuses any request without it. */
export function isAppUserAgent(userAgent: string | null): boolean {
	return /^zigmini-android\//.test(userAgent ?? "");
}
