import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeEl } from "../fixtures/tour-dom.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for what web/app.js draws of the phone connection in the settings (work 56d17a48): the rows of the device
// list, the lines of the enrollment area and the lines of External access. app.js draws the page at import, so the guards take
// its source text and run the named functions over a small document (test/fixtures/tour-dom.ts), the way
// settings-i18n-web.guards.ts does; the mutation run hands them the mutant's copy. The rules behind the views are web/enroll.js
// (enroll-web.guards.ts).

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
}

interface Row { id: string; name: string; model: string; lastSeen: string; status: string; approved: boolean; reenroll: string | null }
interface View { qr: boolean; countdown: string | null; renew: boolean; error: boolean; message: string; note: string | null }
type Click = () => Promise<unknown>;

const ID = "a".repeat(16);
const row = (patch: Partial<Row> = {}): Row => ({ id: ID, name: "Pixel 9", model: "Pixel 9 Pro", lastSeen: "2 min ago", status: "Approved", approved: true, reenroll: null, ...patch });
const view = (patch: Partial<View> = {}): View => ({ qr: false, countdown: null, renew: true, error: false, message: "press Create", note: null, ...patch });
/** A dictionary stand-in: the key, and its parameters when it has any. */
const t = (key: string, params?: Record<string, unknown>) => params === undefined ? key : `${key} ${JSON.stringify(params)}`;
const texts = (root: FakeEl, selector: string) => root.querySelectorAll(selector).map((node) => node.textContent);

/** The enrollment area of index.html and the names app.js reads around it. */
function enrollPage(m: Modules) {
	const document = new FakeDocument();
	const make = (tag: string, className?: string, text?: string) => {
		const node = document.createElement(tag);
		if (className) node.className = className;
		if (text !== undefined) node.textContent = text;
		return node;
	};
	const el = (tag: string) => {
		const node = document.createElement(tag);
		document.body.append(node);
		return node;
	};
	const enrollEls = { qr: el("div"), left: el("span"), message: el("p"), note: el("p"), renew: el("button"), copy: el("button"), reenroll: el("p"), devices: el("ul") };
	const revoked: string[] = [];
	const lines: [string, boolean][] = [];
	const parsed: [string, string][] = [];
	const world = { revokeFails: false };
	const fns = appFunctions<{ deviceRow: (row: Row, armedId: string | null) => FakeEl; renderEnrollment: (view: View, svg: string | null, rows: Row[], armedId: string | null) => void }>(
		m.app, ["deviceRow", "renderEnrollment"], {
			document, make, t, enrollEls, REVOKE_LABEL: "Revoke", REVOKE_ARMED_LABEL: "Again to revoke", NO_DEVICES_LINE: "no devices",
			reenrollNotice: (rows: Row[]) => rows.some((item) => item.reenroll !== null) ? "enroll these again" : null,
			enrollment: { revoke: async (id: string) => {
				revoked.push(id);
				if (world.revokeFails) throw new Error("http_404");
			} },
			systemLine: (text: string, error = false) => { lines.push([text, error]); },
			DOMParser: class {
				parseFromString(text: string, type: string) {
					parsed.push([text, type]);
					return { documentElement: document.createElement("svg") };
				}
			},
		});
	/** What the area shows; a hidden line reads as null. */
	const shown = () => ({
		qr: enrollEls.qr.hidden ? null : enrollEls.qr.children.map((node) => node.tag), left: enrollEls.left.textContent,
		message: [enrollEls.message.textContent, enrollEls.message.classList.contains("error")], note: enrollEls.note.hidden ? null : enrollEls.note.textContent,
		renew: !enrollEls.renew.hidden, copy: !enrollEls.copy.hidden, reenroll: enrollEls.reenroll.hidden ? null : enrollEls.reenroll.textContent,
		devices: enrollEls.devices.children.map((node) => node.className),
	});
	return { ...fns, enrollEls, revoked, lines, parsed, world, shown };
}

/** The External access block of index.html and the names app.js reads around it. */
function accessPage(m: Modules) {
	const document = new FakeDocument();
	const accessEls = { body: null as unknown, current: document.createElement("p"), problem: document.createElement("p"), choice: document.createElement("select"), domain: document.createElement("input"), note: document.createElement("p") };
	accessEls.choice.value = "lan";
	const told: [string, string | null | undefined][] = [];
	const area = (name: string) => ({ setAddress: (address: string | null | undefined) => { told.push([name, address]); } });
	const choices = JSON.parse(m.app.match(/^const ACCESS_CHOICES = (\[[^\]]*\]);/m)?.[1] ?? "null") as string[];
	const fns = appFunctions<{ renderAccess: (body: unknown) => void; renderAccessChoice: () => void }>(m.app, ["setPhoneAddress", "renderAccessChoice", "renderAccess"], {
		accessEls, ACCESS_CHOICES: choices, t, enrollment: area("enroll"), appDownload: area("download"),
	});
	/** What the block shows after one answer of GET /api/access. */
	const read = (body: unknown) => {
		told.length = 0;
		fns.renderAccess(body);
		return {
			current: accessEls.current.textContent, told: [...told], choice: accessEls.choice.value, domain: !accessEls.domain.hidden, note: !accessEls.note.hidden,
			problem: accessEls.problem.hidden ? null : accessEls.problem.textContent, kept: accessEls.body === body,
		};
	};
	return { ...fns, accessEls, read };
}

const both = (address: string | null) => [["enroll", address], ["download", address]];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a device row shows name, model and last contact, the status only when it is not approved, and a second line only for a phone that has to enroll again", run: (m) => {
		const { deviceRow } = enrollPage(m);
		const plain = deviceRow(row(), null);
		deepStrictEqual([plain.className, texts(plain, ".device-name"), texts(plain, ".device-sub")], ["device-row", ["Pixel 9"], ["Pixel 9 Pro · 2 min ago"]]);
		deepStrictEqual(texts(deviceRow(row({ approved: false, status: "Denied" }), null), ".device-sub"), ["Pixel 9 Pro · 2 min ago · Denied"]);
		const old = deviceRow(row({ reenroll: "Enroll again: why" }), null);
		deepStrictEqual([old.className, texts(old, ".device-sub"), texts(old, ".device-reenroll")], ["device-row reenroll", ["Pixel 9 Pro · 2 min ago", "Enroll again: why"], ["Enroll again: why"]]);
	} },
	{ name: "the revoke button of a row names its device, shows the armed word for the armed row alone, and a refused revoke becomes an error line in the chat", run: async (m) => {
		const page = enrollPage(m);
		const button = page.deviceRow(row(), null).querySelector("button")!;
		deepStrictEqual([button.textContent, button.className, button.type, button.getAttribute("aria-label")], ["Revoke", "text-btn device-revoke", "button", "Pixel 9 Revoke"]);
		const armed = page.deviceRow(row(), ID).querySelector("button")!;
		deepStrictEqual([armed.textContent, armed.className], ["Again to revoke", "text-btn device-revoke armed"]);
		strictEqual(page.deviceRow(row(), "b".repeat(16)).querySelector("button")!.className, "text-btn device-revoke");
		await (button.onclick as unknown as Click)();
		deepStrictEqual([page.revoked, page.lines], [[ID], []]);
		page.world.revokeFails = true;
		await (button.onclick as unknown as Click)();
		deepStrictEqual([page.revoked, page.lines], [[ID, ID], [['settings.devices.revokeFailed {"error":"http_404"}', true]]]);
	} },
	{ name: "the enrollment area draws its view: the QR drawing only with a QR view, the note under a version 2 QR code, and the line above the list while a phone has to enroll again", run: (m) => {
		const page = enrollPage(m);
		page.renderEnrollment(view(), null, [], null);
		deepStrictEqual(page.shown(), { qr: null, left: "", message: ["press Create", false], note: null, renew: true, copy: false, reenroll: null, devices: ["device-empty"] });
		strictEqual(page.enrollEls.devices.textContent, "no devices");
		page.renderEnrollment(view({ qr: true, countdown: "9:59 left", renew: false, message: "scan it", note: "an older app says" }), "<svg/>", [row(), row({ id: "b".repeat(16), reenroll: "Enroll again: why" })], null);
		deepStrictEqual(page.shown(), { qr: ["svg"], left: "9:59 left", message: ["scan it", false], note: "an older app says", renew: false, copy: true, reenroll: "enroll these again", devices: ["device-row", "device-row reenroll"] });
		deepStrictEqual(page.parsed, [["<svg/>", "image/svg+xml"]]);
		// The next view takes the drawing, the note and the line above the list away again.
		page.renderEnrollment(view({ error: true, message: "failed" }), null, [row()], null);
		deepStrictEqual(page.shown(), { qr: null, left: "", message: ["failed", true], note: null, renew: true, copy: false, reenroll: null, devices: ["device-row"] });
		deepStrictEqual([page.enrollEls.qr.children.length, page.enrollEls.note.textContent, page.enrollEls.reenroll.textContent], [0, "", ""]);
		// A drawing without a QR view and a QR view without a drawing draw nothing.
		page.renderEnrollment(view(), "<svg/>", [], null);
		page.renderEnrollment(view({ qr: true, renew: false }), null, [], null);
		deepStrictEqual([page.shown().qr, page.parsed.length], [[], 1]);
		// The armed row is passed on to its button.
		page.renderEnrollment(view(), null, [row()], ID);
		strictEqual(page.enrollEls.devices.querySelector("button")?.textContent, "Again to revoke");
	} },
	{ name: "External access shows the address of the answer with the name of the method, tells both phone QR codes that address, and says when no phone can connect yet", run: (m) => {
		const page = accessPage(m);
		const lan = "https://192.0.2.10:18302";
		const now = (choice: string, url: string) => `settings.access.current ${JSON.stringify({ choice, url })}`;
		const body = (access: unknown, patch: Record<string, unknown> = {}) => ({ access, invalid: false, appPort: 18301, problem: null, ...patch });
		deepStrictEqual(page.read(body({ choice: "lan", url: lan })),
			{ current: now("settings.access.homeWifi", lan), told: both(lan), choice: "lan", domain: false, note: true, problem: null, kept: true });
		deepStrictEqual(page.read(body({ choice: "tailscale", url: "http://phone.example.net:18301" })),
			{ current: now("settings.access.tailscale", "http://phone.example.net:18301"), told: both("http://phone.example.net:18301"), choice: "tailscale", domain: false, note: false, problem: null, kept: true });
		deepStrictEqual(page.read(body({ choice: "domain", url: "https://phone.example.com" })),
			{ current: now("settings.access.domain", "https://phone.example.com"), told: both("https://phone.example.com"), choice: "domain", domain: true, note: false, problem: null, kept: true });
		// A method this page does not know keeps the name the gateway gave it.
		strictEqual(page.read(body({ choice: "vpn", url: "http://192.0.2.20:18301" })).current, now("vpn", "http://192.0.2.20:18301"));
		// Nothing chosen: the method in the field stays, and the gateway puts the computer's own address into the QR code.
		page.accessEls.choice.value = "lan";
		deepStrictEqual(page.read(body(null)), { current: "settings.access.unset", told: both(""), choice: "lan", domain: false, note: true, problem: null, kept: true });
		deepStrictEqual(page.read(body(null, { invalid: true })), { current: "settings.access.invalid", told: both(null), choice: "lan", domain: false, note: true, problem: null, kept: true });
		// The app port is off: no phone connects, whatever is saved. A port number of 1 is a port that is on.
		for (const appPort of [0, undefined]) deepStrictEqual([page.read(body({ choice: "lan", url: lan }, { appPort })).current, page.read(body({ choice: "lan", url: lan }, { appPort })).told], ["settings.access.portOff", both(null)], String(appPort));
		strictEqual(page.read(body({ choice: "lan", url: lan }, { appPort: 1 })).current, now("settings.access.homeWifi", lan));
	} },
	{ name: "a problem of the encrypted connection shows as its own line in the gateway's own words, and goes when the next answer has none", run: (m) => {
		const page = accessPage(m);
		const body = (problem?: string | null) => ({ access: { choice: "lan", url: "https://192.0.2.10:18302" }, invalid: false, appPort: 18301, ...(problem === undefined ? {} : { problem }) });
		const busy = "Cannot open port 18302 for the encrypted phone connection: address already in use. Close the program that uses the port, then try again.";
		const broken = "Cannot use secrets/app-tls.json, which phones know this computer by: it is not JSON.";
		strictEqual(page.read(body(busy)).problem, busy);
		strictEqual(page.read(body(null)).problem, null);
		strictEqual(page.accessEls.problem.textContent, "");
		strictEqual(page.read(body(broken)).problem, broken);
		// An answer without the key (an older gateway) has no problem either.
		deepStrictEqual([page.read(body()).problem, page.accessEls.problem.textContent], [null, ""]);
	} },
	{ name: "the method in the field alone decides the domain box and the line under Home Wi-Fi only", run: (m) => {
		const page = accessPage(m);
		const after = (choice: string) => {
			page.accessEls.choice.value = choice;
			page.renderAccessChoice();
			return [!page.accessEls.domain.hidden, !page.accessEls.note.hidden];
		};
		deepStrictEqual(["lan", "tailscale", "domain", "", "lan"].map(after), [[false, true], [false, false], [true, false], [false, false], [false, true]]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "function deviceRow(" },
	{ file: "web/app.js", anchor: "function renderEnrollment(" },
	{ file: "web/app.js", anchor: "function setPhoneAddress(" },
	{ file: "web/app.js", anchor: "function renderAccessChoice(" },
	{ file: "web/app.js", anchor: "function renderAccess(" },
];

/** The app.js text of a mutant tree (runMutant copies web/app.js). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ app: readFileSync(join(root, "web/app.js"), "utf8") });
