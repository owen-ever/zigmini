import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as IconModule from "../../src/profile-icon.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 60 (the agent's profile icon). They take the icon module as a parameter so the
// mutation run can execute them against a mutated copy of src/. node:assert is used so a killed mutant does not fail the test.

export type Modules = typeof IconModule;

export const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
export const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 9, 9]);
export const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 7]);
const GIF = new TextEncoder().encode("GIF89a....");
const RIFF_WAVE = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]);

export function pngOf(size: number): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(size);
	bytes.set(PNG.subarray(0, 8));
	return bytes;
}

function withDir(run: (m: Modules, dir: string) => void | Promise<void>) {
	return async (m: Modules) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-icon-"));
		try {
			await run(m, dir);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	};
}

const URL_ICON = "http://gw/api/profile/icon";
const PROFILE = { nickname: "redacted", agentName: "지그" };

function api(m: Modules, dir: string) {
	const icon = new m.ProfileIcon(dir);
	const events: { type: string; conv: string; data: unknown }[] = [];
	const call = async (method: string, init: { body?: BodyInit; headers?: Record<string, string>; trusted?: boolean; path?: string } = {}) => {
		const req = new Request(init.path ?? URL_ICON, { method, body: init.body, headers: init.headers });
		const res = await m.handleProfileIcon(req, new URL(req.url), init.trusted ?? true, { icon, profile: () => PROFILE, publish: (e) => void events.push(e) });
		return res;
	};
	return { icon, events, call };
}

async function json(res: Response | null): Promise<[number, unknown]> {
	ok(res, "a response");
	return [res.status, await res.json()];
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "png-jpeg-and-webp-are-told-apart-by-their-first-bytes", run: (m) => {
		strictEqual(m.sniffIconType(PNG), "image/png");
		strictEqual(m.sniffIconType(JPEG), "image/jpeg");
		strictEqual(m.sniffIconType(WEBP), "image/webp");
		strictEqual(m.sniffIconType(GIF), null);
		strictEqual(m.sniffIconType(RIFF_WAVE), null);
		strictEqual(m.sniffIconType(PNG.subarray(1)), null);
		strictEqual(m.sniffIconType(JPEG.subarray(0, 2)), null);
	} },
	{ name: "one-mebibyte-fits-one-more-byte-does-not-and-empty-is-refused", run: (m) => {
		strictEqual(m.ICON_MAX_BYTES, 1048576);
		deepStrictEqual(m.validateIcon(pngOf(m.ICON_MAX_BYTES)), { type: "image/png" });
		deepStrictEqual(m.validateIcon(pngOf(m.ICON_MAX_BYTES + 1)), { error: "icon_too_large" });
		deepStrictEqual(m.validateIcon(new Uint8Array(0)), { error: "icon_empty" });
		deepStrictEqual(m.validateIcon(Uint8Array.of(0x89)), { error: "icon_type" });
		deepStrictEqual(m.validateIcon(GIF), { error: "icon_type" });
		deepStrictEqual(m.validateIcon(WEBP), { type: "image/webp" });
	} },
	{ name: "a-saved-icon-is-read-back-after-a-restart-and-cached-in-memory", run: withDir((m, dir) => {
		const icon = new m.ProfileIcon(dir);
		strictEqual(icon.current(), null);
		strictEqual(icon.version(), null);
		const saved = icon.save(new Uint8Array(JPEG));
		ok("version" in saved && typeof saved.version === "string" && saved.version.length > 0);
		deepStrictEqual({ ...icon.current(), bytes: [...icon.current()!.bytes] }, { bytes: [...JPEG], type: "image/jpeg", version: saved.version });
		deepStrictEqual([...readFileSync(join(dir, m.ICON_FILE))], [...JPEG]);
		const reopened = new m.ProfileIcon(dir);
		strictEqual(reopened.version(), saved.version);
		strictEqual(reopened.current()?.type, "image/jpeg");
		writeFileSync(join(dir, m.ICON_FILE), PNG);
		strictEqual(reopened.current()?.type, "image/jpeg", "read once, then served from memory");
		strictEqual(new m.ProfileIcon(dir).current()?.type, "image/png");
		writeFileSync(join(dir, m.ICON_FILE), GIF);
		strictEqual(new m.ProfileIcon(dir).current(), null, "a file that is not an icon reads as the default");
	}) },
	{ name: "the-version-follows-the-content", run: withDir((m, dir) => {
		const icon = new m.ProfileIcon(dir);
		const a = icon.save(new Uint8Array(PNG));
		const b = icon.save(new Uint8Array(JPEG));
		const again = icon.save(new Uint8Array(PNG));
		ok("version" in a && "version" in b && "version" in again);
		ok(a.version !== b.version);
		strictEqual(again.version, a.version);
	}) },
	{ name: "an-invalid-image-writes-nothing-and-keeps-the-old-icon", run: withDir((m, dir) => {
		const icon = new m.ProfileIcon(dir);
		strictEqual(icon.current(), null);
		deepStrictEqual(icon.save(new Uint8Array(GIF)), { error: "icon_type" });
		strictEqual(icon.current(), null);
		strictEqual(existsSync(join(dir, m.ICON_FILE)), false);
		const kept = icon.save(new Uint8Array(PNG));
		deepStrictEqual(icon.save(pngOf(m.ICON_MAX_BYTES + 1)), { error: "icon_too_large" });
		ok("version" in kept);
		strictEqual(icon.version(), kept.version);
		strictEqual(new m.ProfileIcon(dir).version(), kept.version);
	}) },
	{ name: "reset-removes-the-custom-icon-and-reports-whether-there-was-one", run: withDir((m, dir) => {
		const icon = new m.ProfileIcon(dir);
		icon.save(new Uint8Array(WEBP));
		strictEqual(icon.current()?.type, "image/webp");
		strictEqual(icon.reset(), true);
		strictEqual(icon.current(), null);
		strictEqual(icon.version(), null);
		strictEqual(existsSync(join(dir, m.ICON_FILE)), false);
		strictEqual(icon.reset(), false);
		strictEqual(new m.ProfileIcon(dir).current(), null);
	}) },
	{ name: "put-serves-the-image-get-returns-it-and-delete-restores-the-default-with-events", run: withDir(async (m, dir) => {
		const { events, call } = api(m, dir);
		deepStrictEqual(await json(await call("GET")), [404, { error: "no_custom_icon" }]);
		const [status, body] = await json(await call("PUT", { body: pngOf(m.ICON_MAX_BYTES), headers: { "content-type": "image/png", "content-length": String(m.ICON_MAX_BYTES) } }));
		strictEqual(status, 200);
		const version = (body as { agentIcon: string }).agentIcon;
		ok(typeof version === "string" && version.length > 0);
		deepStrictEqual(body, { ...PROFILE, agentIcon: version });
		strictEqual(events.length, 1);
		deepStrictEqual([events[0]!.type, events[0]!.conv, events[0]!.data], ["profile.updated", "*", { ...PROFILE, agentIcon: version }]);
		const got = await call("GET", { trusted: false });
		strictEqual(got?.status, 200);
		strictEqual(got?.headers.get("content-type"), "image/png");
		strictEqual(got?.headers.get("cache-control"), "private, max-age=31536000, immutable");
		strictEqual((await got!.arrayBuffer()).byteLength, m.ICON_MAX_BYTES);
		deepStrictEqual(await json(await call("DELETE")), [200, { ...PROFILE, agentIcon: null }]);
		strictEqual(events.length, 2);
		deepStrictEqual(events[1]!.data, { ...PROFILE, agentIcon: null });
		deepStrictEqual(await json(await call("GET")), [404, { error: "no_custom_icon" }]);
	}) },
	{ name: "the-api-refuses-wrong-images-other-methods-and-the-app-port-without-an-event", run: withDir(async (m, dir) => {
		const { icon, events, call } = api(m, dir);
		deepStrictEqual(await json(await call("PUT", { body: pngOf(m.ICON_MAX_BYTES + 1) })), [413, { error: "icon_too_large" }]);
		deepStrictEqual(await json(await call("PUT", { body: GIF, headers: { "content-type": "image/png" } })), [415, { error: "icon_type" }]);
		deepStrictEqual(await json(await call("PUT", { body: new Uint8Array(0) })), [415, { error: "icon_empty" }]);
		deepStrictEqual(await json(await call("PUT", { body: PNG, trusted: false })), [403, { error: "forbidden" }]);
		deepStrictEqual(await json(await call("DELETE", { trusted: false })), [403, { error: "forbidden" }]);
		deepStrictEqual(await json(await call("POST", { body: PNG })), [405, { error: "method_not_allowed" }]);
		strictEqual(await call("GET", { path: "http://gw/api/profile" }), null);
		strictEqual(await call("PUT", { path: "http://gw/api/profile/icons", body: PNG }), null);
		strictEqual(icon.current(), null);
		strictEqual(events.length, 0);
	}) },
	{ name: "a-declared-oversize-body-is-refused-before-it-is-read", run: withDir(async (m, dir) => {
		const icon = new m.ProfileIcon(dir);
		const body = new ReadableStream({ pull() { throw new Error("body_was_read"); } });
		const req = new Request(URL_ICON, { method: "PUT", body, headers: { "content-length": String(m.ICON_MAX_BYTES + 1) }, duplex: "half" } as RequestInit);
		const res = await m.handleProfileIcon(req, new URL(URL_ICON), true, { icon, profile: () => PROFILE, publish: () => { throw new Error("no_event"); } });
		deepStrictEqual(await json(res), [413, { error: "icon_too_large" }]);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/profile-icon.ts", anchor: "export const ICON_MAX_BYTES", lines: 1 },
	{ file: "src/profile-icon.ts", anchor: "export function sniffIconType" },
	{ file: "src/profile-icon.ts", anchor: "export function validateIcon" },
	{ file: "src/profile-icon.ts", anchor: "export class ProfileIcon" },
	{ file: "src/profile-icon.ts", anchor: "function iconVersion" },
	{ file: "src/profile-icon.ts", anchor: "export function profileUpdated" },
	{ file: "src/profile-icon.ts", anchor: "export async function handleProfileIcon" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "profile-icon.ts")) as Modules;
