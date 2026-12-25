import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as doctor from "../../src/cli/doctor.ts";
import * as launchd from "../../src/cli/launchd.ts";
import { Store } from "../../src/store.ts";
import { context, fakeSystem } from "./cli-launchd.guards.ts";
import { doctorSystem, GUARDS } from "./cli-doctor.guards.ts";
import { MAC_PRELOAD, macToolsDir } from "./mac-platform.ts";
import { storeDeviceStatus } from "../fixtures/device-status.ts";

const modules = { doctor, launchd };
const dirs: string[] = [];
const servers: { stop(close?: boolean): void }[] = [];
afterEach(() => {
	for (const server of servers.splice(0)) server.stop(true);
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-cli-doctor-"));
	dirs.push(dir);
	return dir;
}

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules));

test("the real doctor deps read the heavy slot folder of the runtime home and create nothing", () => {
	const home = tempDir();
	const deps = doctor.systemDoctorDeps(fakeSystem().deps, { ...context(), env: { ...process.env, ZIGMINI_HOME: home } }, "checkout");
	expect(deps.heavySlots?.()).toBeNull();
	expect(existsSync(join(home, "heavy-slots"))).toBe(false);
	mkdirSync(join(home, "heavy-slots"));
	writeFileSync(join(home, "heavy-slots", ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total: 3, reason: "normal", at: new Date().toISOString() }));
	expect(deps.heavySlots?.()).toEqual({ id: "heavy-slots", label: "헤비슬롯", status: "ok", detail: "0/3 (정상)" });
});

test("the store counts only approved devices and stored user turns", () => {
	const store = new Store(tempDir());
	const add = (id: string, status: "pending" | "approved" | "denied") => {
		store.addDevice({ id, name: id, model: null, secretHash: "h", code: "1234", encrypted: false, replaces: null, now: Date.now() });
		storeDeviceStatus(store, id, status);
	};
	expect(store.doctorCounts()).toEqual({ approved: 0, turns: 0 });
	add("a", "approved");
	add("b", "approved");
	add("c", "pending");
	add("d", "denied");
	store.appendEvent("main", "message.user", { text: "one" });
	store.appendEvent("main", "message.user", { text: "two" });
	store.appendEvent("main", "message.final", { text: "answer" });
	expect(store.doctorCounts()).toEqual({ approved: 2, turns: 2 });
});

test("the real doctor endpoint reader accepts only whole-number counts and nothing else", async () => {
	const answer = (body: unknown) => {
		const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.json(body) });
		servers.push(server);
		return `http://127.0.0.1:${server.port}/api/doctor`;
	};
	const deps = doctor.systemDoctorDeps(launchd.systemDeps(), context(), "checkout");
	expect(await deps.doctorApi(answer({ devices: { approved: 1 }, conversations: { turns: 5 }, providers: 0 }))).toEqual({ devices: { approved: 1 }, conversations: { turns: 5 }, providers: 0 });
	expect(await deps.doctorApi(answer({ devices: { approved: "1" }, conversations: { turns: 5 }, providers: 0 }))).toBeNull();
	const closed = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("x") });
	const url = `http://127.0.0.1:${closed.port}/api/doctor`;
	closed.stop(true);
	expect(await deps.doctorApi(url)).toBeNull();
});

test("doctor reads per-role housekeeping counts from one GET /api/housekeeping?trigger=doctor", async () => {
	const requests: string[] = [];
	let body: unknown = { kind: "npm", roles: { reconcile: { total: 2 }, gc: { total: 5 } } };
	const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
		const url = new URL(req.url);
		requests.push(url.pathname + url.search);
		return Response.json(body);
	} });
	servers.push(server);
	const ctx = context({ ...process.env, ZGW_PORT: String(server.port) });
	const deps = doctor.systemDoctorDeps(launchd.systemDeps(), ctx, "checkout");
	expect([await deps.gcCandidates!(), await deps.reconcileCandidates!()]).toEqual([5, 2]);
	expect(requests).toEqual(["/api/housekeeping?trigger=doctor"]);
	body = { roles: { gc: { total: 5 } } };
	const broken = doctor.systemDoctorDeps(launchd.systemDeps(), ctx, "checkout");
	expect([await broken.gcCandidates!(), await broken.reconcileCandidates!()]).toEqual([null, null]);
	expect(doctor.housekeepingCounts({ roles: { reconcile: { total: 0 }, gc: { total: 3 } } })).toEqual({ reconcile: 0, gc: 3 });
	for (const bad of [null, {}, { roles: {} }, { roles: { reconcile: { total: -1 }, gc: { total: 1 } } }, { roles: { reconcile: { total: 1 }, gc: { total: "1" } } }]) expect(doctor.housekeepingCounts(bad)).toBeNull();
});

test("doctor prints one info line per housekeeping role", async () => {
	const report = await doctor.collect(doctorSystem(launchd, { deps: { gcCandidates: () => 4, reconcileCandidates: () => 1 } }).deps, context());
	const item = (id: string) => report.items.find((i) => i.id === id);
	expect(item("gc")).toEqual({ id: "gc", label: "정리 후보 (회수)", status: "info", detail: "4개" });
	expect(item("reconcile")).toEqual({ id: "reconcile", label: "정리 후보 (상태 정리)", status: "info", detail: "1개" });
	expect([report.gcCandidates, report.reconcileCandidates]).toEqual([4, 1]);
	const unread = await doctor.collect(doctorSystem(launchd, { deps: { gcCandidates: () => null, reconcileCandidates: () => null } }).deps, context());
	expect(unread.items.some((i) => i.id === "gc" || i.id === "reconcile")).toBe(false);
	expect(unread.reconcileCandidates).toBeNull();
});

test("the real port and health probes tell a listening server from a closed port", async () => {
	const deps = doctor.systemDoctorDeps(launchd.systemDeps(), context(), "checkout");
	const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => new URL(req.url).pathname === "/health" ? new Response("ok") : new Response("no", { status: 500 }) });
	servers.push(server);
	expect(await deps.portOpen(server.port!)).toBe(true);
	expect(await deps.probe(`http://127.0.0.1:${server.port}/health`)).toBe(true);
	expect(await deps.probe(`http://127.0.0.1:${server.port}/other`)).toBe(false);
	server.stop(true);
	expect(await deps.portOpen(server.port!)).toBe(false);
	expect(await deps.probe(`http://127.0.0.1:${server.port}/health`)).toBe(false);
});

test("the real engine, disk and consent readers follow the files on disk", () => {
	const home = tempDir();
	mkdirSync(join(home, "omo", "5.1.30-zgw"), { recursive: true });
	const ctx = context({ HOME: home, ZIGMINI_HOME: home, ZGW_OMO_AGENT_DIR: join(home, "agent") });
	const deps = doctor.systemDoctorDeps(launchd.systemDeps(), ctx, "checkout");
	expect(deps.pinnedEngine()).toBeNull();
	symlinkSync("5.1.30-zgw", join(home, "omo", "current"));
	expect(deps.pinnedEngine()).toBe("5.1.30-zgw");
	expect(deps.diskFree(home)).toBeGreaterThan(0);
	expect(deps.diskFree(join(home, "missing"))).toBeNull();
	expect(deps.consent()).toEqual({ state: "skipped", version: null, noticeVersion: null });
	expect(deps.schema().state).toBe("missing");
	const npm = doctor.systemDoctorDeps(launchd.systemDeps(), ctx, "npm");
	expect(npm.consent()).toEqual({ state: "missing", version: null, noticeVersion: 1 });
});

test("the real RPC daemon listing runs the list-only mode and never signals a process", () => {
	const deps = doctor.systemDoctorDeps(fakeSystem().deps, { ...context(), packageRoot: join(import.meta.dir, "../.."), bunPath: process.execPath, env: { ...process.env, ZIGMINI_HOME: tempDir() } }, "checkout");
	expect(Array.isArray(deps.rpcDaemons())).toBe(true);
});

// The real CLI runs on the controlled Apple Silicon platform (mac-platform.ts) on macOS and on the Linux CI runner.
function cli(args: string[], home: string) {
	const macTools = macToolsDir();
	dirs.push(macTools);
	const env = { ...process.env, PATH: `${macTools}:${process.env.PATH}`, HOME: home, ZIGMINI_HOME: join(home, "z"), ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-11", ZGW_PORT: "18220", ZGW_OMO_PORT: "18222", ZGW_STT_PORT: "18223", ZGW_TTS_PORT: "18224", ZGW_OMO_AGENT_DIR: join(home, "agent") };
	return Bun.spawnSync(["bun", "--preload", MAC_PRELOAD, join(import.meta.dir, "../../src/cli/main.ts"), ...args], { env });
}

test("the CLI binary rejects an unknown doctor argument with exit code 2", () => {
	const out = cli(["doctor", "--force"], tempDir());
	expect(out.exitCode).toBe(2);
	expect(out.stderr.toString()).toContain("잘못된 인자: --force");
});

test("on an isolated empty home the CLI prints a parseable report and exits 1 without touching launchd", () => {
	const out = cli(["doctor", "--json"], tempDir());
	expect(out.exitCode).toBe(1);
	const report = JSON.parse(out.stdout.toString()) as doctor.DoctorReport;
	expect(report.ok).toBe(false);
	expect(report.items.find((item) => item.id === "launchd.gateway")?.detail).toBe("등록 안 됨");
	expect(report.consent.state).toBe("skipped");
});
