import { expect } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 514 todo 5 (src/heavy-switch.ts, the 헤비슬롯 switch). They take the module as a
// parameter so the mutation run can execute them against a mutated copy of src/. Every folder is a fresh temp dir and
// every request is a Request object handed to the route function; no server is started.

export interface Modules { readonly sw: typeof import("../../src/heavy-switch.ts") }

const FILE = "src/heavy-switch.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "export const HEAVY_SLOTS_PATH", lines: 1 },
	...["export function heavySwitchFile", "export function heavySlotsEnabled", "export function createSwitchedOff", "export async function handleHeavySlotsSetting"]
		.map((anchor) => ({ file: FILE, anchor })),
];

const request = (m: Modules, method: string, body?: BodyInit) => new Request(`http://127.0.0.1${m.sw.HEAVY_SLOTS_PATH}`, {
	method, ...(body === undefined ? {} : { body, headers: { "content-type": "application/json" } }),
});
const put = (m: Modules, enabled: unknown) => request(m, "PUT", JSON.stringify({ enabled }));

/** A temp home with a slot folder path that does not exist yet, plus the events the route published. */
function withHome(run: (slotsDir: string, published: boolean[]) => void | Promise<void>): () => Promise<void> {
	return async () => {
		const home = mkdtempSync(join(tmpdir(), "zgw-heavy-switch-"));
		try {
			await run(join(home, "heavy-slots"), []);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	};
}

const call = (m: Modules, req: Request, trusted: boolean, slotsDir: string, published: boolean[]) =>
	m.sw.handleHeavySlotsSetting(req, trusted, slotsDir, (enabled) => published.push(enabled));
const enabledOf = async (response: Response | null) => (await response!.json()) as unknown;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the route path and the switch file name are fixed", run: ({ sw }) => {
		expect(sw.HEAVY_SLOTS_PATH).toBe("/api/settings/heavy-slots");
		expect(sw.heavySwitchFile("/x/heavy-slots")).toBe("/x/heavy-slots/.switch");
	} },
	{ name: "an absent slot folder is off", run: (m) => withHome((slotsDir) => {
		expect(m.sw.heavySlotsEnabled(slotsDir)).toBe(false);
	})() },
	{ name: "a slot folder without a switch file is on", run: (m) => withHome((slotsDir) => {
		mkdirSync(slotsDir);
		expect(m.sw.heavySlotsEnabled(slotsDir)).toBe(true);
	})() },
	{ name: "the switch file value decides: off is off, on and other content are on", run: (m) => withHome((slotsDir) => {
		mkdirSync(slotsDir);
		const file = m.sw.heavySwitchFile(slotsDir);
		const states = ["off\n", "off", "on\n", "", "garbage\n", "OFF\n"].map((text) => {
			writeFileSync(file, text);
			return m.sw.heavySlotsEnabled(slotsDir);
		});
		expect(states).toEqual([false, false, true, true, true, true]);
	})() },
	{ name: "GET answers the folder-based state on the trusted and the untrusted port", run: (m) => withHome(async (slotsDir, published) => {
		for (const trusted of [true, false]) {
			expect(await enabledOf(await call(m, request(m, "GET"), trusted, slotsDir, published))).toEqual({ enabled: false });
		}
		mkdirSync(slotsDir);
		for (const trusted of [true, false]) {
			expect(await enabledOf(await call(m, request(m, "GET"), trusted, slotsDir, published))).toEqual({ enabled: true });
		}
		writeFileSync(m.sw.heavySwitchFile(slotsDir), "off\n");
		expect(await enabledOf(await call(m, request(m, "GET"), false, slotsDir, published))).toEqual({ enabled: false });
		expect(published).toEqual([]);
	})() },
	{ name: "PUT from the untrusted port is 403 and changes nothing", run: (m) => withHome(async (slotsDir, published) => {
		for (const body of [put(m, true), put(m, "yes"), request(m, "PUT", "not json")]) {
			const response = await call(m, body, false, slotsDir, published);
			expect([response!.status, await response!.json()]).toEqual([403, { error: "forbidden" }]);
		}
		expect(existsSync(slotsDir)).toBe(false);
		expect(published).toEqual([]);
	})() },
	{ name: "PUT with a missing or non-boolean enabled is 400 enabled_required and changes nothing", run: (m) => withHome(async (slotsDir, published) => {
		const bodies = [put(m, "yes"), put(m, 1), put(m, null), request(m, "PUT", "{}"), request(m, "PUT", "[]"), request(m, "PUT", "null"),
			request(m, "PUT", "not json"), request(m, "PUT", "")];
		for (const body of bodies) {
			const response = await call(m, body, true, slotsDir, published);
			expect([response!.status, await response!.json()]).toEqual([400, { error: "enabled_required" }]);
		}
		expect(existsSync(slotsDir)).toBe(false);
		expect(published).toEqual([]);
	})() },
	{ name: "PUT true creates the folder and the switch file, GET then reads on, and the event is published", run: (m) => withHome(async (slotsDir, published) => {
		const response = await call(m, put(m, true), true, slotsDir, published);
		expect([response!.status, await response!.json()]).toEqual([200, { enabled: true }]);
		expect(readFileSync(join(slotsDir, ".switch"), "utf8")).toBe("on\n");
		expect(readdirSync(slotsDir)).toEqual([".switch"]);
		expect(await enabledOf(await call(m, request(m, "GET"), false, slotsDir, published))).toEqual({ enabled: true });
		expect(published).toEqual([true]);
	})() },
	{ name: "PUT false writes off and keeps the folder, also when the folder did not exist", run: (m) => withHome(async (slotsDir, published) => {
		await call(m, put(m, true), true, slotsDir, published);
		writeFileSync(join(slotsDir, "total-1"), "keep");
		const response = await call(m, put(m, false), true, slotsDir, published);
		expect([response!.status, await response!.json()]).toEqual([200, { enabled: false }]);
		expect(readFileSync(join(slotsDir, ".switch"), "utf8")).toBe("off\n");
		expect(readFileSync(join(slotsDir, "total-1"), "utf8")).toBe("keep");
		expect(await enabledOf(await call(m, request(m, "GET"), true, slotsDir, published))).toEqual({ enabled: false });
		rmSync(slotsDir, { recursive: true, force: true });
		await call(m, put(m, false), true, slotsDir, published);
		expect(existsSync(slotsDir)).toBe(true);
		expect(m.sw.heavySlotsEnabled(slotsDir)).toBe(false);
		expect(published).toEqual([true, false, false]);
	})() },
	{ name: "a value left by an earlier PUT is replaced by the next one, and removing the file falls back to on", run: (m) => withHome(async (slotsDir, published) => {
		await call(m, put(m, false), true, slotsDir, published);
		await call(m, put(m, true), true, slotsDir, published);
		expect(readFileSync(join(slotsDir, ".switch"), "utf8")).toBe("on\n");
		expect(m.sw.heavySlotsEnabled(slotsDir)).toBe(true);
		await call(m, put(m, false), true, slotsDir, published);
		rmSync(join(slotsDir, ".switch"));
		expect(m.sw.heavySlotsEnabled(slotsDir)).toBe(true);
		expect(readdirSync(slotsDir)).toEqual([]);
	})() },
	{ name: "improvement 741: a folder made for the history is switched off from the start, and an existing one stays as it is", run: (m) => withHome((slotsDir) => {
		m.sw.createSwitchedOff(slotsDir);
		expect([m.sw.heavySlotsEnabled(slotsDir), readdirSync(slotsDir), readdirSync(join(slotsDir, ".."))]).toEqual([false, [".switch"], ["heavy-slots"]]);
		writeFileSync(m.sw.heavySwitchFile(slotsDir), "on\n");
		m.sw.createSwitchedOff(slotsDir);
		expect([m.sw.heavySlotsEnabled(slotsDir), readdirSync(join(slotsDir, ".."))]).toEqual([true, ["heavy-slots"]]);
	})() },
	{ name: "a switched-off folder that cannot take its place is an error and leaves nothing behind", run: (m) => withHome((slotsDir) => {
		// A link to nowhere: no folder is there, and a folder cannot be renamed onto it.
		symlinkSync(join(slotsDir, "..", "nowhere"), slotsDir);
		expect(() => m.sw.createSwitchedOff(slotsDir)).toThrow();
		expect(readdirSync(join(slotsDir, ".."))).toEqual(["heavy-slots"]);
	})() },
	{ name: "other methods are not handled, trusted or not", run: (m) => withHome(async (slotsDir, published) => {
		for (const method of ["POST", "DELETE", "PATCH"]) {
			for (const trusted of [true, false]) expect(await call(m, request(m, method), trusted, slotsDir, published)).toBeNull();
		}
		expect(existsSync(slotsDir)).toBe(false);
	})() },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ sw: await import(`${src}/heavy-switch.ts`) });
