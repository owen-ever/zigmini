import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as access from "../../src/cli/access.ts";
import * as doctor from "../../src/cli/doctor.ts";
import * as launchd from "../../src/cli/launchd.ts";
import * as setup from "../../src/cli/setup.ts";
import { firewallView } from "../../web/access-firewall.js";
import { APP_UA, phoneGateway } from "../fixtures/phone-gateway.ts";
import { GUARDS } from "./cli-access.guards.ts";
import { doctorSystem } from "./cli-doctor.guards.ts";
import { context } from "./cli-launchd.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run({ access, setup }));

test("zigmini setup with an http domain exits 2 through the real CLI entry and names https", () => {
	const out = Bun.spawnSync([process.execPath, join(ROOT, "src/cli/main.ts"), "setup", "--lang", "ko", "--access", "domain", "--domain", "http://example.com"], { stdout: "pipe", stderr: "pipe" });
	expect(out.exitCode).toBe(2);
	expect(out.stderr.toString()).toContain("https:// 주소만");
});

test("zigmini doctor lists the 외부 접속 item, a failed check makes the report not ok, and --fix has nothing to restart for it", async () => {
	const failed = doctorSystem(launchd, { deps: { access: () => access.accessItem({ choice: "domain", url: "https://gw.example.com" }, async () => ({ ok: false, detail: "HTTP 502" })) } });
	const report = await doctor.collect(failed.deps, context());
	expect(report.items.find((item) => item.id === "access")).toEqual({ id: "access", label: "외부 접속", status: "bad", detail: "domain https://gw.example.com 확인 실패: HTTP 502" });
	expect(report.ok).toBe(false);
	expect(doctor.fixTargets(report)).toEqual([]);
	const off = doctorSystem(launchd, { deps: { access: () => access.accessItem(null, async () => ({ ok: true })) } });
	const offReport = await doctor.collect(off.deps, context());
	expect(offReport.items.find((item) => item.id === "access")?.status).toBe("off");
	expect(offReport.ok).toBe(true);
});

test("the 설정 panel has the 외부 접속 form and app.js loads it on open and posts the choice to /api/access", () => {
	const html = read("web/index.html");
	for (const id of ["access-title", "access-current", "access-form", "access-choice", "access-domain", "access-save", "access-message"]) expect(html).toContain(`id="${id}"`);
	for (const choice of access.ACCESS_CHOICES) expect(html).toMatch(new RegExp(`<option value="${choice}" data-i18n="settings\\.access\\.[a-zA-Z]+">`));
	const app = read("web/app.js");
	const open = app.slice(app.indexOf("function openSettings("), app.indexOf("function closeSettings("));
	expect(open).toContain("void loadAccess();");
	expect(app).toContain('fetch("/api/access", { method: "POST"');
});

test("bug 761: each read of the external access tells both phone QR codes the address in use, null until one is chosen, and nothing makes a QR code by itself", async () => {
	const app = read("web/app.js");
	const told: [string, string | null | undefined][] = [];
	const area = (name: string) => ({ setAddress: (address: string | null | undefined) => { told.push([name, address]); }, renew: () => { throw new Error(`${name}: only the Create button makes a QR code`); } });
	let answer: () => unknown = () => ({});
	const accessEls = { body: null, current: { textContent: "" }, problem: { textContent: "", hidden: true }, choice: { value: "lan" }, domain: { hidden: true }, note: { hidden: true }, ask: { hidden: true } };
	const { loadAccess } = appFunctions<{ loadAccess: () => Promise<void> }>(app, ["setPhoneAddress", "markAccess", "renderAccessChoice", "renderAccess", "loadAccess"], {
		$: () => ({ dataset: {} }), accessEls, firewallView, publicNetwork: { render: () => {} }, unusedPorts: { render: () => {} }, ACCESS_CHOICES: access.ACCESS_CHOICES, t: (key: string) => key, enrollment: area("enroll"), appDownload: area("download"), fetch: async () => ({ json: async () => answer() }),
	});
	const after = async (body: () => unknown) => {
		answer = body;
		told.length = 0;
		await loadAccess();
		return told;
	};
	expect(await after(() => ({ access: { choice: "domain", url: "https://a.example.com" }, invalid: false, appPort: 18541 }))).toEqual([["enroll", "https://a.example.com"], ["download", "https://a.example.com"]]);
	// An install from before access.json: the gateway puts the Mac's own address into the QR code.
	expect(await after(() => ({ access: null, invalid: false, appPort: 18541 }))).toEqual([["enroll", ""], ["download", ""]]);
	// A new installation, an app port that is off, and a file nobody can read: the phone has no way in yet.
	for (const body of [{ access: null, invalid: false, appPort: 0 }, { access: { choice: "lan", url: "http://192.0.2.10:18541" }, invalid: false, appPort: 0 }, { access: null, invalid: true, appPort: 18541 }]) {
		expect(await after(() => body)).toEqual([["enroll", null], ["download", null]]);
	}
	expect(await after(() => { throw new Error("offline"); })).toEqual([["enroll", undefined], ["download", undefined]]);
});

test("a cross-site form post to /api/access is refused before the body is read", async () => {
	const home = (await import("node:fs")).mkdtempSync(join((await import("node:os")).tmpdir(), "zgw-cli-access-origin-"));
	try {
		let resolved = 0;
		const req = new Request("http://127.0.0.1:18540/api/access", { method: "POST", headers: { origin: "https://evil.example", "content-type": "text/plain" }, body: '{"choice":"lan"}' });
		const res = await access.handleAccessApi(req, { home, webPort: 18540, appPort: 18541, defaultAppPort: 18541, tlsPort: (port) => port + 1, openPorts: () => null, restart: async () => null, network: { defaultInterface: () => { resolved++; return null; }, interfaces: () => ({}) }, tailscale: () => null, ping: async () => ({ ok: true }) });
		expect(res.status).toBe(403);
		expect(req.bodyUsed).toBe(false);
		expect(resolved).toBe(0);
	} finally {
		(await import("node:fs")).rmSync(home, { recursive: true, force: true });
	}
});

test("improvement 820: a phone cannot turn the switch for public networks, because its port has no /api/access and the web port takes a change only from this computer", async () => {
	const gateway = phoneGateway({ choice: "domain", url: "https://gw.example.com" });
	const turn = (base: string, headers: Record<string, string>) => fetch(`${base}/api/access`, {
		method: "POST", headers: { "content-type": "application/json", ...headers }, body: '{"publicNetwork":true}', signal: AbortSignal.timeout(10_000),
	});
	try {
		await gateway.start();
		const app = `http://127.0.0.1:${gateway.plainPort}`, phone = { "user-agent": APP_UA, authorization: `Bearer ${gateway.oldPhone}` };
		expect((await fetch(`${app}/api/device/status`, { headers: phone, signal: AbortSignal.timeout(10_000) })).status).toBe(200);
		expect((await turn(app, phone)).status).toBe(404);
		const proxied = await turn(gateway.web, { "x-forwarded-for": "192.0.2.7" });
		expect([proxied.status, (await proxied.json() as { error: string }).error]).toEqual([403, "mac_only"]);
	} finally {
		await gateway.remove();
	}
}, 30_000);

test("the gateway serves /api/access only on the trusted web port", () => {
	const main = read("src/main.ts");
	const trusted = main.slice(main.indexOf("\tif (trusted) {"), main.indexOf("\t} else {\n\t\t// The app port serves only the Android app"));
	expect(trusted).toContain("if (url.pathname === ACCESS_PATH) {");
	expect(trusted).toContain("webPort: config.port,");
	expect(main.split("ACCESS_PATH").length).toBe(3);
});
