import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { firewallView } from "../../web/access-firewall.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeEl } from "../fixtures/tour-dom.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for what web/app.js draws of the phone connection in the settings (work 56d17a48): the rows of the device
// list, the lines of the enrollment area, the requests of phones that ask to connect (in the settings and in the row above the
// chat) and the lines of External access. app.js draws the page at import, so the guards take
// its source text and run the named functions over a small document (test/fixtures/tour-dom.ts), the way
// settings-i18n-web.guards.ts does; the mutation run hands them the mutant's copy. The rules behind the views are web/enroll.js
// (enroll-web.guards.ts).

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
}

interface Row { id: string; name: string; model: string; lastSeen: string; status: string; approved: boolean; reenroll: string | null }
interface Ask { id: string; name: string; model: string; code: string; left: string; allowed: boolean; busy: boolean; line: string; error: boolean }
interface View { qr: boolean; countdown: string | null; renew: boolean; error: boolean; message: string; note: string | null; requests: Ask[] }
type Click = () => Promise<unknown>;

const ID = "a".repeat(16);
const row = (patch: Partial<Row> = {}): Row => ({ id: ID, name: "Pixel 9", model: "Pixel 9 Pro", lastSeen: "2 min ago", status: "Approved", approved: true, reenroll: null, ...patch });
const view = (patch: Partial<View> = {}): View => ({ qr: false, countdown: null, renew: true, error: false, message: "press Create", note: null, requests: [], ...patch });
const PHONE = "d".repeat(16);
const TABLET = "f".repeat(16);
const ask = (patch: Partial<Ask> = {}): Ask => ({ id: PHONE, name: "Galaxy S24", model: "S24 Ultra", code: "4821", left: "10:30 left", allowed: false, busy: false, line: "Same number?", error: false, ...patch });
/** The two answers of a request as they are drawn: label, look, off, gone. */
const answers = (root: FakeEl) => root.querySelectorAll("button").map((button) => [button.textContent, button.className, button.disabled, button.hidden]);
const ids = (root: FakeEl) => root.children.map((node) => node.dataset.requestId);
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
	const enrollEls = { requests: el("div"), qr: el("div"), left: el("span"), message: el("p"), note: el("p"), renew: el("button"), copy: el("button"), reenroll: el("p"), devices: el("ul") };
	const deviceBanner = el("div");
	const settings = { title: el("h2") };
	settings.title.tabIndex = -1;
	const els = { input: el("textarea") };
	const revoked: string[] = [];
	const answered: [string, string][] = [];
	const lines: [string, boolean][] = [];
	const parsed: [string, string][] = [];
	/** The number of registered phones each drawing told the first setup. */
	const counted: number[] = [];
	/** `over`: what an answer resolves to (the line of a request that is over, or null). `requests`: what the enrollment holds now. */
	const world = { revokeFails: false, over: null as string | null, requests: [] as Ask[] };
	const fns = appFunctions<{
		deviceRow: (row: Row, armedId: string | null) => FakeEl; renderEnrollment: (view: View, svg: string | null, rows: Row[], armedId: string | null) => void;
		renderDeviceRequests: (requests?: Ask[]) => void;
	}>(
		m.app, ["setText", "requestButton", "drawAnswers", "drawRequests", "requestCard", "updateRequestCard", "requestRow", "updateRequestRow", "renderDeviceRequests", "deviceRow", "renderEnrollment"], {
			document, make, t, enrollEls, deviceBanner, settings, els, REVOKE_LABEL: "Revoke", REVOKE_ARMED_LABEL: "Again to revoke", NO_DEVICES_LINE: "no devices",
			reenrollNotice: (rows: Row[]) => rows.some((item) => item.reenroll !== null) ? "enroll these again" : null,
			enrollment: {
				revoke: async (id: string) => {
					revoked.push(id);
					if (world.revokeFails) throw new Error("http_404");
				},
				answer: async (id: string, action: string) => {
					answered.push([id, action]);
					return world.over;
				},
				view: () => ({ requests: world.requests }),
			},
			setup: { phones: (count: number) => { counted.push(count); } },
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
		message: enrollEls.message.hidden ? null : [enrollEls.message.textContent, enrollEls.message.classList.contains("error")], note: enrollEls.note.hidden ? null : enrollEls.note.textContent,
		renew: !enrollEls.renew.hidden, copy: !enrollEls.copy.hidden, reenroll: enrollEls.reenroll.hidden ? null : enrollEls.reenroll.textContent,
		devices: enrollEls.devices.children.map((node) => node.className),
	});
	/** One request as its card in the settings shows it. */
	const card = (node: FakeEl) => ({
		name: texts(node, ".device-name"), model: texts(node, ".device-sub"), left: texts(node, ".enroll-request-left"), code: texts(node, ".enroll-request-code"),
		line: node.querySelectorAll(".enroll-message").map((line) => [line.textContent, line.classList.contains("error")]), answers: answers(node), row: !node.querySelector(".update-buttons")!.hidden,
	});
	const draw = (patch: Partial<View>, ...requests: Ask[]) => fns.renderEnrollment(view({ renew: false, message: "", ...patch, requests }), null, [], null);
	return { ...fns, document, enrollEls, deviceBanner, settings, els, revoked, answered, lines, parsed, counted, world, shown, card, draw };
}

/** The External access block of index.html and the names app.js reads around it. */
function accessPage(m: Modules) {
	const document = new FakeDocument();
	const accessEls = { body: null as unknown, current: document.createElement("p"), problem: document.createElement("p"), choice: document.createElement("select"), domain: document.createElement("input"), note: document.createElement("p"), message: document.createElement("p"), ask: document.createElement("button") };
	accessEls.choice.value = "lan";
	const told: [string, string | null | undefined][] = [];
	const section = document.createElement("section");
	const area = (name: string) => ({ setAddress: (address: string | null | undefined) => { told.push([name, address]); } });
	const choices = JSON.parse(m.app.match(/^const ACCESS_CHOICES = (\[[^\]]*\]);/m)?.[1] ?? "null") as string[];
	const fns = appFunctions<{ showAccessMessage: (text: string, error: boolean) => void; renderAccess: (body: unknown) => void; renderAccessChoice: () => void }>(m.app, ["showAccessMessage", "setPhoneAddress", "markAccess", "renderAccessChoice", "renderAccess"], {
		$: () => section, accessEls, firewallView, publicNetwork: { render: () => {} }, unusedPorts: { render: () => {} }, ACCESS_CHOICES: choices, t, enrollment: area("enroll"), appDownload: area("download"),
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
	return { state: () => section.dataset["access"], ...fns, accessEls, read };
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
		deepStrictEqual([page.enrollEls.qr.children.length, page.enrollEls.note.textContent, page.enrollEls.reenroll.textContent, page.counted], [0, "", "", [0, 2, 1]]);
		// A drawing without a QR view and a QR view without a drawing draw nothing.
		page.renderEnrollment(view(), "<svg/>", [], null);
		page.renderEnrollment(view({ qr: true, renew: false }), null, [], null);
		deepStrictEqual([page.shown().qr, page.parsed.length], [[], 1]);
		// The armed row is passed on to its button.
		page.renderEnrollment(view(), null, [row()], ID);
		strictEqual(page.enrollEls.devices.querySelector("button")?.textContent, "Again to revoke");
	} },
	{ name: "a phone that asks to connect is one card in the place of the QR code, and stays the same node while it is drawn again: its texts follow, its buttons go off while an answer is on its way and go when the phone is allowed", run: (m) => {
		const page = enrollPage(m);
		page.draw({}, ask());
		const first = page.enrollEls.requests.children[0]!;
		const on = [["device.allow", "btn ok", false, false], ["common.deny", "btn danger", false, false]];
		deepStrictEqual(page.card(first), { name: ["Galaxy S24"], model: ["S24 Ultra"], left: ["10:30 left"], code: ["4821"], line: [["Same number?", false]], answers: on, row: true });
		deepStrictEqual([first.className, first.getAttribute("role"), first.tabIndex, ids(page.enrollEls.requests), page.shown().message, page.shown().renew], ["enroll-request", "listitem", -1, [PHONE], null, false]);
		page.draw({}, ask({ left: "10:29 left", busy: true }));
		deepStrictEqual([page.enrollEls.requests.children.length, page.enrollEls.requests.children[0] === first, page.card(first).left, page.card(first).answers.map((button) => button[2])], [1, true, ["10:29 left"], [true, true]]);
		page.draw({}, ask({ line: "Only on the computer itself", error: true }));
		deepStrictEqual([page.card(first).line, page.card(first).answers], [[["Only on the computer itself", true]], on]);
		// A second phone gets its own card after the first, which keeps its place and its node.
		page.draw({}, ask(), ask({ id: TABLET, name: "Tab S9", code: "0073" }));
		deepStrictEqual([ids(page.enrollEls.requests), page.enrollEls.requests.children[0] === first, page.card(page.enrollEls.requests.children[1]!).code, page.card(first).line], [[PHONE, TABLET], true, ["0073"], [["Same number?", false]]]);
		page.draw({}, ask({ allowed: true, line: "Allowed. Waiting" }), ask({ id: TABLET }));
		deepStrictEqual([page.card(first).row, page.card(first).answers.map((button) => button[3]), page.card(first).line], [false, [true, true], [["Allowed. Waiting", false]]]);
		const second = page.enrollEls.requests.children[1]!;
		page.draw({}, ask({ id: TABLET }));
		deepStrictEqual([ids(page.enrollEls.requests), page.enrollEls.requests.children[0] === second], [[TABLET], true]);
		// Without a request the line of the QR slot is back.
		page.draw({ renew: true, message: "The phone was denied" });
		deepStrictEqual([page.enrollEls.requests.children.length, page.shown().message, page.shown().renew], [0, ["The phone was denied", false], true]);
	} },
	{ name: "the row above the chat names the phone, its number and the question with the ten minutes, and after Allow only says that it waits; drawn without a list it shows what the enrollment holds", run: (m) => {
		const page = enrollPage(m);
		page.renderDeviceRequests([ask()]);
		const row = page.deviceBanner.children[0]!;
		const parts = () => [texts(row, ".device-request-lead"), texts(row, "b"), texts(row, ".device-request-line")];
		deepStrictEqual([row.className, row.tabIndex, ids(page.deviceBanner), parts(), answers(row)],
			["device-request", -1, [PHONE], [['device.request {"name":"Galaxy S24","model":"S24 Ultra"}'], ["4821"], [" · Same number? device.requestEnds"]], [["device.allow", "btn ok", false, false], ["common.deny", "btn danger", false, false]]]);
		page.renderDeviceRequests([ask({ busy: true })]);
		deepStrictEqual([page.deviceBanner.children[0] === row, answers(row).map((button) => button[2])], [true, [true, true]]);
		page.renderDeviceRequests([ask({ allowed: true, line: "Allowed. Waiting" })]);
		deepStrictEqual([page.deviceBanner.children[0] === row, parts()[2], answers(row).map((button) => button[3])], [true, [" · Allowed. Waiting"], [true, true]]);
		page.world.requests = [ask({ id: TABLET })];
		page.renderDeviceRequests();
		deepStrictEqual(ids(page.deviceBanner), [TABLET]);
		page.renderDeviceRequests([]);
		strictEqual(page.deviceBanner.children.length, 0);
	} },
	{ name: "Allow and Deny send the answer of their own request, in the settings and above the chat; above the chat a request that is over is also said in the chat", run: async (m) => {
		const page = enrollPage(m);
		page.draw({}, ask(), ask({ id: TABLET }));
		const [allow, deny, , denyTablet] = page.enrollEls.requests.querySelectorAll("button");
		allow!.click();
		deny!.click();
		denyTablet!.click();
		deepStrictEqual([page.answered.splice(0), page.lines], [[[PHONE, "approve"], [PHONE, "deny"], [TABLET, "deny"]], []]);
		page.renderDeviceRequests([ask()]);
		const [rowAllow, rowDeny] = page.deviceBanner.querySelectorAll("button");
		await (rowAllow!.onclick as unknown as Click)();
		deepStrictEqual([page.answered.splice(0), page.lines], [[[PHONE, "approve"]], []]);
		page.world.over = "The request is over";
		await (rowDeny!.onclick as unknown as Click)();
		deepStrictEqual([page.answered, page.lines], [[[PHONE, "deny"]], [["The request is over", true]]]);
	} },
	{ name: "the keyboard focus stays with a request whose button goes off, moves on when that request goes, and is never taken from a user who is somewhere else", run: (m) => {
		const page = enrollPage(m);
		const focus = () => page.document.activeElement;
		// The user types a message while a phone asks, is answered elsewhere and goes.
		page.els.input.focus();
		page.draw({}, ask());
		page.renderDeviceRequests([ask()]);
		page.draw({}, ask({ busy: true }));
		strictEqual(focus(), page.els.input);
		page.renderDeviceRequests([ask({ allowed: true })]);
		strictEqual(focus(), page.els.input);
		page.draw({ renew: true, message: "enrolled" });
		page.renderDeviceRequests([]);
		strictEqual(focus(), page.els.input);
		// In the settings: the pressed button goes off and the focus is on its card; the card goes and the Create button has it.
		page.draw({}, ask());
		const card = page.enrollEls.requests.children[0]!;
		card.querySelector("button")!.focus();
		page.draw({}, ask());
		strictEqual(focus(), card.querySelector("button"));
		page.draw({}, ask({ busy: true }));
		strictEqual(focus(), card);
		page.draw({}, ask({ allowed: true }));
		strictEqual(focus(), card);
		page.draw({ renew: true, message: "enrolled" });
		strictEqual(focus(), page.enrollEls.renew);
		// With another request still open there is no Create button: the title of the settings takes the focus.
		page.draw({}, ask(), ask({ id: TABLET }));
		page.enrollEls.requests.children[0]!.querySelectorAll("button")[1]!.focus();
		page.draw({}, ask({ id: TABLET }));
		strictEqual(focus(), page.settings.title);
		// Above the chat: the focus stays on the row while it waits, and goes to the message field when the row goes.
		page.renderDeviceRequests([ask()]);
		const row = page.deviceBanner.children[0]!;
		row.querySelector("button")!.focus();
		page.renderDeviceRequests([ask({ allowed: true })]);
		strictEqual(focus(), row);
		page.renderDeviceRequests([]);
		strictEqual(focus(), page.els.input);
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
		const state = (access: unknown, patch: Record<string, unknown> = {}) => { page.read(body(access, patch)); return page.state(); };
		deepStrictEqual([state(null), state(null, { invalid: true }), state({ choice: "lan", url: lan }, { appPort: 0 }), state({ choice: "lan", url: lan }, { appPort: 1 })], ["unset", "problem", "unset", "set"]);
		for (const appPort of [0, undefined]) deepStrictEqual([page.read(body({ choice: "lan", url: lan }, { appPort })).current, page.read(body({ choice: "lan", url: lan }, { appPort })).told], ["settings.access.portOff", both(null)], String(appPort));
		strictEqual(page.read(body({ choice: "lan", url: lan }, { appPort: 1 })).current, now("settings.access.homeWifi", lan));
		// The box for a domain takes the domain in use while it is empty: never what the user typed there, never the address of another method.
		const { domain } = page.accessEls;
		const boxes = [["", "lan", lan], ["", "domain", "https://phone.example.com"], ["https://typed.example.com", "domain", "https://phone.example.com"]] as const;
		deepStrictEqual(boxes.map(([typed, choice, url]) => { domain.value = typed; page.read(body({ choice, url })); return domain.value; }), ["", "https://phone.example.com", "https://typed.example.com"]);
	} },
	{ name: "a problem of the encrypted connection shows as its own line in the gateway's own words, and goes when the next answer has none", run: (m) => {
		const page = accessPage(m);
		const body = (problem?: string | null) => ({ access: { choice: "lan", url: "https://192.0.2.10:18302" }, invalid: false, appPort: 18301, ...(problem === undefined ? {} : { problem }) });
		const busy = "Cannot open port 18302 for the encrypted phone connection: address already in use. Close the program that uses the port, then try again.";
		const broken = "Cannot use secrets/app-tls.json, which phones know this computer by: it is not JSON.";
		deepStrictEqual([page.read(body(busy)).problem, page.state()], [busy, "problem"]);
		deepStrictEqual([page.read(body(null)).problem, page.state()], [null, "set"]);
		strictEqual(page.accessEls.problem.textContent, "");
		strictEqual(page.read(body(broken)).problem, broken);
		// An answer without the key (an older gateway) has no problem either.
		deepStrictEqual([page.read(body()).problem, page.accessEls.problem.textContent], [null, ""]);
	} },
	{ name: "while the Windows firewall keeps the phone out, External access shows the gateway's sentence and gives no address for a port that waits; the sentence goes with the reason, another message stays", run: (m) => {
		const page = accessPage(m);
		const url = "https://192.0.2.10:18302";
		const after = (firewall?: { state: string; held: boolean; text: string }) => {
			const { current, told } = page.read({ access: { choice: "lan", url }, invalid: false, appPort: 18301, problem: null, ...(firewall === undefined ? {} : { firewall }) });
			const { message, ask } = page.accessEls;
			return { current, told, message: [message.textContent, message.classList.contains("error")], ask: !ask.hidden, state: page.state() };
		};
		const method = JSON.stringify({ choice: "settings.access.homeWifi", url });
		const held = { current: `settings.access.held ${method}`, told: both(null) };
		const open = { current: `settings.access.current ${method}`, told: both(url) };
		deepStrictEqual(after({ state: "needed", held: true, text: "an administrator has to allow it" }), { ...held, message: ["an administrator has to allow it", true], ask: true, state: "denied" });
		deepStrictEqual(after({ state: "asking", held: true, text: "Windows asks" }), { ...held, message: ["Windows asks", false], ask: false, state: "approval" });
		deepStrictEqual(after({ state: "public", held: false, text: "a public network" }), { ...open, message: ["a public network", true], ask: false, state: "set" });
		deepStrictEqual(after(), { ...open, message: ["", false], ask: false, state: "set" });
		page.showAccessMessage("not saved", true);
		deepStrictEqual(after().message, ["not saved", true]);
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
	{ file: "web/app.js", anchor: "function setText(" },
	{ file: "web/app.js", anchor: "function requestButton(" },
	{ file: "web/app.js", anchor: "function drawAnswers(" },
	{ file: "web/app.js", anchor: "function drawRequests(" },
	{ file: "web/app.js", anchor: "function requestCard(" },
	{ file: "web/app.js", anchor: "function updateRequestCard(" },
	{ file: "web/app.js", anchor: "function requestRow(" },
	{ file: "web/app.js", anchor: "function updateRequestRow(" },
	{ file: "web/app.js", anchor: "function renderDeviceRequests(" },
	{ file: "web/app.js", anchor: "function deviceRow(" },
	{ file: "web/app.js", anchor: "function renderEnrollment(" },
	{ file: "web/app.js", anchor: "function setPhoneAddress(" },
	{ file: "web/app.js", anchor: "function renderAccessChoice(" },
	{ file: "web/app.js", anchor: "function renderAccess(" },
];

/** The app.js text of a mutant tree (runMutant copies web/app.js). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ app: readFileSync(join(root, "web/app.js"), "utf8") });
