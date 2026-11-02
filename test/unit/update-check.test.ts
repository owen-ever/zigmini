import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as doctor from "../../src/cli/doctor.ts";
import * as text from "../../src/server-text.ts";
import * as launchd from "../../src/cli/launchd.ts";
import { installKind } from "../../src/runtime/install-kind.ts";
import * as check from "../../src/update/check.ts";
import { doctorSystem } from "./cli-doctor.guards.ts";
import { context } from "./cli-launchd.guards.ts";
import { GUARDS } from "./update-check.guards.ts";

// Plan Todo 22: the new version check. The decisions run through the guards; these tests add a real HTTP registry
// (a local fake, the package is not on npm yet), the install kind decision and the doctor wiring.

for (const guard of GUARDS) test(`update-check guard: ${guard.name}`, () => guard.run({ check, doctor, text }));

let answer: { status: number; body: unknown } = { status: 200, body: {} };
const requests: string[] = [];
const registry = Bun.serve({
	port: 0,
	hostname: "127.0.0.1",
	fetch(req) {
		requests.push(new URL(req.url).pathname);
		return Response.json(answer.body, { status: answer.status });
	},
});
let temp = "";

beforeAll(() => {
	temp = mkdtempSync(join(tmpdir(), "zgw-update-check-"));
});

afterAll(() => {
	registry.stop(true);
	rmSync(temp, { recursive: true, force: true });
});

test("a local fake registry at ZIGMINI_REGISTRY_URL answers the checker over HTTP: newer version, then 500", async () => {
	const url = check.registryUrl({ ZIGMINI_REGISTRY_URL: `http://127.0.0.1:${registry.port}` });
	const published: check.VersionAvailable[] = [];
	const checker = new check.UpdateChecker({ current: "0.7.0-beta.14", kind: "npm", url, publish: (data) => published.push(data) });
	answer = { status: 200, body: { name: "zigmini", "dist-tags": { latest: "0.7.0-beta.15", next: "0.8.0-beta.1" } } };
	await checker.check();
	expect(requests.at(-1)).toBe("/zigmini");
	expect(published).toEqual([{ current: "0.7.0-beta.14", latest: "0.7.0-beta.15", updatable: true }]);
	answer = { status: 500, body: { error: "down" } };
	await checker.check();
	expect(published).toHaveLength(1);
	expect(checker.status()).toMatchObject({ latest: "0.7.0-beta.15", available: true, error: "Registry HTTP 500" });
});

test("the install kind decides the update button: npm under Bun's global folder, checkout elsewhere", async () => {
	const bunHome = join(temp, "bun");
	const npmDir = join(bunHome, "install", "global", "node_modules", "zigmini", "src", "update");
	const checkoutDir = join(temp, "checkout", "src", "update");
	mkdirSync(npmDir, { recursive: true });
	mkdirSync(checkoutDir, { recursive: true });
	answer = { status: 200, body: { "dist-tags": { latest: "0.7.0-beta.15" } } };
	const url = `http://127.0.0.1:${registry.port}/zigmini`;
	for (const [dir, kind, updatable] of [[npmDir, "npm", true], [checkoutDir, "checkout", false]] as const) {
		const detected = installKind(dir, { BUN_INSTALL: bunHome });
		expect(detected).toBe(kind);
		const published: check.VersionAvailable[] = [];
		const checker = new check.UpdateChecker({ current: "0.7.0-beta.14", kind: detected, url, publish: (data) => published.push(data) });
		await checker.check();
		expect(published.map((p) => p.updatable)).toEqual([updatable]);
		expect(checker.status().updatable).toBe(updatable);
	}
});

test("doctor reads GET /api/update/status on the web port and shows the failure only when the gateway answers health", async () => {
	const urls: string[] = [];
	const failing: check.UpdateStatus = { current: "0.7.0-beta.14", kind: "npm", updatable: true, latest: null, available: false, changelogUrl: null, checkedAt: "2026-10-15T12:00:00.000Z", error: "레지스트리 HTTP 500" };
	const withStatus = doctorSystem(launchd, { deps: { updateStatus: async (url) => { urls.push(url); return failing; } } });
	const report = await doctor.collect(withStatus.deps, context());
	expect(urls).toEqual([`http://127.0.0.1:${context().paths.ports.web}/api/update/status`]);
	expect(report.items.find((item) => item.id === "update")).toEqual(doctor.updateItem(failing));
	expect(report.ok).toBe(true);
	const down = doctorSystem(launchd, { health: () => null, deps: { updateStatus: async (url) => { urls.push(url); return failing; } } });
	const downReport = await doctor.collect(down.deps, context());
	expect(downReport.items.some((item) => item.id === "update")).toBe(false);
	expect(urls).toHaveLength(1);
	const none = await doctor.collect(doctorSystem(launchd).deps, context());
	expect(none.items.some((item) => item.id === "update")).toBe(false);
});
