import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type * as DoctorModule from "../../src/cli/doctor.ts";
import type * as TextModule from "../../src/server-text.ts";
import type * as CheckModule from "../../src/update/check.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { koreanGuards } from "./update-text.guards.ts";
import { join } from "node:path";

// Mutation guard tests for plan Todo 22 (src/update/check.ts and the doctor item for it). They take the modules as
// parameters so the mutation run can execute them against a mutated copy of src/. node:assert keeps a killed mutant from
// failing the test. The registry is a fake fetch, the clock and the timers are injected; times and sizes are literals.

export interface Modules { readonly check: typeof CheckModule; readonly doctor: typeof DoctorModule; readonly text: typeof TextModule }
type Status = CheckModule.UpdateStatus;
type Published = CheckModule.VersionAvailable;

const NOW = Date.parse("2026-10-15T12:00:00.000Z");
const PUBLIC_URL = "https://registry.npmjs.org/zigmini";
const TEST_URL = "http://127.0.0.1:18445/zigmini";

function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function latestBody(latest: unknown): Response {
	return json(200, { name: "zigmini", "dist-tags": { latest }, versions: {} });
}

export function fakeRegistry(answers: (Response | Error | (() => Promise<Response>))[]) {
	const calls: { url: string; init: RequestInit | undefined }[] = [];
	const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
		calls.push({ url: String(url), init });
		const next = answers.shift();
		if (next === undefined) throw new Error("unexpected registry call");
		if (next instanceof Error) throw next;
		return typeof next === "function" ? await next() : next;
	}) as unknown as typeof fetch;
	return { fetcher, calls };
}

function named(name: string, message = name): Error {
	const error = new Error(message);
	error.name = name;
	return error;
}

function checker(m: Modules, options: { answers: (Response | Error | (() => Promise<Response>))[]; kind?: "npm" | "checkout"; current?: string; url?: string; timeoutMs?: number }) {
	const registry = fakeRegistry(options.answers);
	const published: Published[] = [];
	const timers: { fn: () => void; ms: number; handle: object }[] = [];
	const cleared: unknown[] = [];
	const retries: { fn: () => void; ms: number; handle: object }[] = [];
	const clearedRetries: unknown[] = [];
	const instance = new m.check.UpdateChecker({
		current: options.current ?? "0.7.0-beta.14",
		kind: options.kind ?? "npm",
		url: options.url ?? PUBLIC_URL,
		publish: (data) => published.push(data),
		fetch: registry.fetcher,
		now: () => NOW,
		...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
		setInterval: (fn, ms) => {
			const handle = { id: timers.length };
			timers.push({ fn, ms, handle });
			return handle;
		},
		clearInterval: (handle) => cleared.push(handle),
		setTimeout: (fn, ms) => {
			const handle = { retry: retries.length };
			retries.push({ fn, ms, handle });
			return handle;
		},
		clearTimeout: (handle) => clearedRetries.push(handle),
	});
	return { instance, registry, published, timers, cleared, retries, clearedRetries };
}

const ORDER: readonly [string, string, number][] = [
	["0.7.0-beta.15", "0.7.0-beta.14", 1],
	["0.7.0-beta.14", "0.7.0-beta.15", -1],
	["0.7.0-beta.15", "0.7.0-beta.15", 0],
	["0.7.0", "0.7.0-beta.15", 1],
	["0.7.0-beta.15", "0.7.0", -1],
	["0.7.0-beta.2", "0.7.0-beta.10", -1],
	["1.0.0-alpha", "1.0.0-alpha.1", -1],
	["1.0.0-alpha.1", "1.0.0-alpha", 1],
	["1.0.0-alpha.1", "1.0.0-alpha.beta", -1],
	["1.0.0-alpha.beta", "1.0.0-alpha.1", 1],
	["1.0.0-1", "1.0.0--rc", -1],
	["1.0.0--rc", "1.0.0-1", 1],
	["1.0.0-alpha.beta", "1.0.0-beta", -1],
	["1.0.0-beta", "1.0.0-alpha.beta", 1],
	["1.0.0-alpha.1", "1.0.0-beta.1", -1],
	["1.0.0-beta.2", "1.0.0-beta.1", 1],
	["1.0.0-a.b", "1.0.0-a.c", -1],
	["1.0.0-a.c", "1.0.0-a.b", 1],
	["1.0.0-x.y", "1.0.0-x.y", 0],
	["1.0.0-x.y", "1.0.0-x.y.1", -1],
	["1.2.3", "1.2.3", 0],
	["1.2.3", "1.2.4", -1],
	["1.3.0", "1.2.9", 1],
	["2.0.0", "1.99.99", 1],
	["0.8.0", "0.7.9", 1],
	["0.7.0", "0.8.0", -1],
	["v1.0.0", "1.0.0", 0],
	["1.0.0+build.5", "1.0.0", 0],
];

const KO_GUARDS: readonly Guard<Modules>[] = [
	{ name: "versions-compare-by-semver-precedence-including-prerelease-identifiers", run: (m) => {
		for (const [a, b, expected] of ORDER) strictEqual(m.check.compareVersions(a, b), expected, `${a} vs ${b}`);
		for (const [a, b] of [["1.0", "1.0.0"], ["x", "1.0.0"], ["1.0.0", ""], ["1.0.0-", "1.0.0"], ["1.0.0", "1.0.0-beta..1"]]) {
			strictEqual(m.check.compareVersions(a!, b!), null, `${a} vs ${b}`);
		}
	} },
	{ name: "isNewerVersion-is-true-only-for-a-strictly-newer-valid-version", run: (m) => {
		strictEqual(m.check.isNewerVersion("0.7.0-beta.15", "0.7.0-beta.14"), true);
		strictEqual(m.check.isNewerVersion("0.7.0-beta.14", "0.7.0-beta.14"), false);
		strictEqual(m.check.isNewerVersion("0.7.0-beta.13", "0.7.0-beta.14"), false);
		strictEqual(m.check.isNewerVersion("garbage", "0.7.0-beta.14"), false);
	} },
	{ name: "parseVersion-reads-core-and-prerelease-and-accepts-semver-2-identifiers", run: (m) => {
		deepStrictEqual(m.check.parseVersion("0.7.0-beta.15"), { core: [0, 7, 0], pre: ["beta", "15"] });
		deepStrictEqual(m.check.parseVersion(" 1.2.3 "), { core: [1, 2, 3], pre: [] });
		deepStrictEqual(m.check.parseVersion("1.0.0-0.3.7"), { core: [1, 0, 0], pre: ["0", "3", "7"] });
		deepStrictEqual(m.check.parseVersion("1.0.0-x7.0"), { core: [1, 0, 0], pre: ["x7", "0"] });
		deepStrictEqual(m.check.parseVersion("1.0.0-beta+exp.sha.5114f85"), { core: [1, 0, 0], pre: ["beta"] });
		deepStrictEqual(m.check.parseVersion("1.0.0+20130313144700"), { core: [1, 0, 0], pre: [] });
		for (const bad of ["1.2", "", "latest", "1.2.3-", "1.2.3+"]) strictEqual(m.check.parseVersion(bad), null, bad);
	} },
	{ name: "the-registry-url-is-the-public-npm-zigmini-document-unless-ZIGMINI_REGISTRY_URL-is-set", run: (m) => {
		strictEqual(m.check.registryUrl({}), PUBLIC_URL);
		strictEqual(m.check.registryUrl({ ZIGMINI_REGISTRY_URL: "" }), PUBLIC_URL);
		strictEqual(m.check.registryUrl({ ZIGMINI_REGISTRY_URL: "http://127.0.0.1:18445" }), TEST_URL);
		strictEqual(m.check.registryUrl({ ZIGMINI_REGISTRY_URL: "http://127.0.0.1:18445//" }), TEST_URL);
		strictEqual(m.check.changelogUrl(PUBLIC_URL, "0.7.0-beta.15"), "https://www.npmjs.com/package/zigmini/v/0.7.0-beta.15");
		strictEqual(m.check.changelogUrl(TEST_URL, "0.7.0-beta.15"), null);
		strictEqual(m.check.CHECK_INTERVAL_MS, 21_600_000);
		strictEqual(m.check.LOOKUP_TIMEOUT_MS, 15_000);
		strictEqual(m.check.RETRY_MS, 300_000);
		strictEqual(m.check.UPDATE_STATUS_PATH, "/api/update/status");
		strictEqual(m.check.UPDATE_CHECK_PATH, "/api/update/check");
	} },
	{ name: "lookupLatest-reads-dist-tags-latest-and-turns-every-failure-into-an-error-result", run: async (m) => {
		const registry = fakeRegistry([
			latestBody("0.7.0-beta.15"), json(500, { error: "boom" }), json(200, { name: "zigmini" }), latestBody(5), latestBody("garbage"), json(200, null),
			named("TimeoutError"), named("AbortError"), new Error("connect ECONNREFUSED"), () => Promise.reject("plain"),
			new Response("not json", { status: 200 }),
		]);
		const look = () => m.check.lookupLatest(TEST_URL, registry.fetcher, 2000);
		deepStrictEqual(await look(), { ok: true, latest: "0.7.0-beta.15" });
		strictEqual(registry.calls[0]!.url, TEST_URL);
		ok(String(new Headers(registry.calls[0]!.init?.headers).get("accept")).includes("application/json"));
		ok(registry.calls[0]!.init?.signal instanceof AbortSignal);
		deepStrictEqual(await look(), { ok: false, error: "레지스트리 HTTP 500" });
		const missing = { ok: false, error: "레지스트리 응답에 dist-tags.latest 버전이 없음" };
		for (let i = 0; i < 4; i++) deepStrictEqual(await look(), missing);
		deepStrictEqual(await look(), { ok: false, error: "시간 초과 (2초)" });
		deepStrictEqual(await look(), { ok: false, error: "시간 초과 (2초)" });
		deepStrictEqual(await look(), { ok: false, error: "connect ECONNREFUSED" });
		deepStrictEqual(await look(), { ok: false, error: "plain" });
		const notJson = await look();
		strictEqual(notJson.ok, false);
	} },
	{ name: "a-newer-latest-is-published-once-per-version-with-updatable-only-for-npm", run: async (m) => {
		const npm = checker(m, { answers: [latestBody("0.7.0-beta.15"), latestBody("0.7.0-beta.15"), latestBody("0.7.0-beta.16")] });
		await npm.instance.check();
		deepStrictEqual(npm.published, [{ current: "0.7.0-beta.14", latest: "0.7.0-beta.15", updatable: true, changelogUrl: "https://www.npmjs.com/package/zigmini/v/0.7.0-beta.15" }]);
		deepStrictEqual(npm.instance.status(), {
			current: "0.7.0-beta.14", kind: "npm", updatable: true, latest: "0.7.0-beta.15", available: true,
			changelogUrl: "https://www.npmjs.com/package/zigmini/v/0.7.0-beta.15", checkedAt: "2026-10-15T12:00:00.000Z", error: null,
		});
		await npm.instance.check();
		strictEqual(npm.published.length, 1);
		await npm.instance.check();
		deepStrictEqual(npm.published.map((p) => p.latest), ["0.7.0-beta.15", "0.7.0-beta.16"]);
		const checkout = checker(m, { kind: "checkout", url: TEST_URL, answers: [latestBody("0.7.0-beta.15")] });
		await checkout.instance.check();
		deepStrictEqual(checkout.published, [{ current: "0.7.0-beta.14", latest: "0.7.0-beta.15", updatable: false }]);
		const status = checkout.instance.status();
		strictEqual(status.kind, "checkout");
		strictEqual(status.updatable, false);
		strictEqual(status.available, true);
		strictEqual(status.changelogUrl, null);
	} },
	{ name: "the-same-or-an-older-latest-publishes-nothing-and-is-not-available", run: async (m) => {
		const fresh = checker(m, { answers: [] });
		deepStrictEqual(fresh.instance.status(), { current: "0.7.0-beta.14", kind: "npm", updatable: true, latest: null, available: false, changelogUrl: null, checkedAt: null, error: null });
		const same = checker(m, { answers: [latestBody("0.7.0-beta.14"), latestBody("0.7.0-beta.9")] });
		await same.instance.check();
		deepStrictEqual(same.published, []);
		deepStrictEqual(same.instance.status(), { current: "0.7.0-beta.14", kind: "npm", updatable: true, latest: "0.7.0-beta.14", available: false, changelogUrl: null, checkedAt: "2026-10-15T12:00:00.000Z", error: null });
		await same.instance.check();
		deepStrictEqual(same.published, []);
		strictEqual(same.instance.status().available, false);
	} },
	{ name: "a-failed-lookup-is-quiet-keeps-the-last-latest-and-clears-on-the-next-success", run: async (m) => {
		const run = checker(m, { answers: [json(500, {}), latestBody("0.7.0-beta.15"), json(503, {}), latestBody("0.7.0-beta.15"), named("TimeoutError")] });
		await run.instance.check();
		deepStrictEqual(run.published, []);
		deepStrictEqual(run.instance.status(), { current: "0.7.0-beta.14", kind: "npm", updatable: true, latest: null, available: false, changelogUrl: null, checkedAt: "2026-10-15T12:00:00.000Z", error: "레지스트리 HTTP 500" });
		await run.instance.check();
		strictEqual(run.instance.status().error, null);
		strictEqual(run.published.length, 1);
		await run.instance.check();
		const failed = run.instance.status();
		strictEqual(failed.error, "레지스트리 HTTP 503");
		strictEqual(failed.latest, "0.7.0-beta.15");
		strictEqual(failed.available, true);
		await run.instance.check();
		strictEqual(run.instance.status().error, null);
		strictEqual(run.published.length, 1);
		await run.instance.check();
		strictEqual(run.instance.status().error, "시간 초과 (15초)");
		strictEqual(run.retries.length, 0, "a check without start() schedules no retry");
	} },
	{ name: "a-failed-lookup-after-start-retries-once-in-5-minutes-and-a-success-ends-the-retry", run: async (m) => {
		const run = checker(m, { answers: [named("TimeoutError"), json(500, {}), latestBody("0.7.0-beta.15"), json(502, {})] });
		run.instance.start();
		await run.instance.check();
		strictEqual(run.registry.calls.length, 1);
		strictEqual(run.instance.status().error, "시간 초과 (15초)");
		deepStrictEqual(run.retries.map((r) => r.ms), [300_000]);
		await run.instance.check();
		strictEqual(run.instance.status().error, "레지스트리 HTTP 500");
		strictEqual(run.retries.length, 1, "a second failure keeps the one pending retry");
		run.retries[0]!.fn();
		await run.instance.check();
		strictEqual(run.registry.calls.length, 3);
		strictEqual(run.instance.status().error, null);
		strictEqual(run.published.length, 1);
		strictEqual(run.retries.length, 1);
		deepStrictEqual(run.clearedRetries, [], "the fired retry is not cleared again");
		await run.instance.check();
		deepStrictEqual(run.retries.map((r) => r.ms), [300_000, 300_000], "a failure after the retry fired schedules a new one");
		run.instance.stop();
		deepStrictEqual(run.clearedRetries, [run.retries[1]!.handle]);
		deepStrictEqual(run.cleared, [run.timers[0]!.handle]);
		const manual = checker(m, { answers: [json(500, {}), latestBody("0.7.0-beta.14")] });
		manual.instance.start();
		await manual.instance.check();
		strictEqual(manual.retries.length, 1);
		await manual.instance.check();
		deepStrictEqual(manual.clearedRetries, [manual.retries[0]!.handle], "a manual success cancels the pending retry");
		manual.instance.stop();
		deepStrictEqual(manual.clearedRetries, [manual.retries[0]!.handle]);
	} },
	{ name: "start-checks-now-and-every-6-hours-once-and-stop-clears-that-timer-once", run: async (m) => {
		let release: (res: Response) => void = () => {};
		const run = checker(m, { answers: [() => new Promise<Response>((done) => { release = done; }), latestBody("0.7.0-beta.15"), latestBody("0.7.0-beta.15")] });
		run.instance.start();
		run.instance.start();
		strictEqual(run.timers.length, 1);
		strictEqual(run.timers[0]!.ms, 21_600_000);
		strictEqual(run.registry.calls.length, 1);
		const joined = run.instance.check();
		strictEqual(run.registry.calls.length, 1);
		release(latestBody("0.7.0-beta.14"));
		await joined;
		strictEqual(run.instance.status().latest, "0.7.0-beta.14");
		run.timers[0]!.fn();
		await run.instance.check();
		strictEqual(run.registry.calls.length, 2);
		strictEqual(run.published.length, 1);
		run.instance.stop();
		run.instance.stop();
		deepStrictEqual(run.cleared, [run.timers[0]!.handle]);
		run.instance.start();
		strictEqual(run.timers.length, 2);
		await run.instance.check();
		strictEqual(run.registry.calls.length, 3);
	} },
	{ name: "the-version-available-envelope-goes-to-every-client", run: (m) => {
		const data = { current: "0.7.0-beta.14", latest: "0.7.0-beta.15", updatable: true };
		const envelope = m.check.versionAvailableEnvelope(data, new Date(NOW));
		deepStrictEqual({ ...envelope, v: 0 }, { v: 0, id: `u${NOW.toString(36)}`, ts: "2026-10-15T12:00:00.000Z", conv: "*", type: "version.available", data });
		strictEqual(m.check.VERSION_AVAILABLE, "version.available");
	} },
	{ name: "parseUpdateStatus-accepts-only-the-status-shape", run: (m) => {
		const body: Status = { current: "0.7.0-beta.14", kind: "npm", updatable: true, latest: "0.7.0-beta.15", available: true, changelogUrl: "https://x", checkedAt: "2026-10-15T12:00:00.000Z", error: null };
		deepStrictEqual(m.check.parseUpdateStatus(body), body);
		deepStrictEqual(m.check.parseUpdateStatus({ ...body, kind: "checkout", error: "e" }), { ...body, kind: "checkout", error: "e" });
		deepStrictEqual(m.check.parseUpdateStatus({ ...body, latest: 5, changelogUrl: 1, checkedAt: false, error: 7 }), { ...body, latest: null, changelogUrl: null, checkedAt: null, error: null });
		for (const bad of [null, "x", 5, {}, { ...body, current: 1 }, { ...body, kind: "docker" }, { ...body, available: "yes" }, { ...body, updatable: undefined }]) {
			strictEqual(m.check.parseUpdateStatus(bad), null, JSON.stringify(bad));
		}
	} },
	{ name: "doctor-shows-the-lookup-failure-as-a-warning-and-the-rest-as-ok-or-info", run: (m) => {
		const base: Status = { current: "0.7.0-beta.14", kind: "npm", updatable: true, latest: null, available: false, changelogUrl: null, checkedAt: null, error: null };
		const item = (status: Status | null) => m.doctor.updateItem(status);
		deepStrictEqual(item(null), { id: "update", label: "새 버전 확인", status: "warn", detail: "/api/update/status 응답 없음" });
		deepStrictEqual(item({ ...base, checkedAt: "t", error: "레지스트리 HTTP 500" }),
			{ id: "update", label: "새 버전 확인", status: "warn", detail: "레지스트리 조회 실패 (레지스트리 HTTP 500). 다음 주기에 다시 확인합니다" });
		deepStrictEqual(item({ ...base, checkedAt: "t", latest: "0.7.0-beta.15", available: true, error: "시간 초과 (5초)" }),
			{ id: "update", label: "새 버전 확인", status: "warn", detail: "레지스트리 조회 실패 (시간 초과 (5초)), 마지막으로 확인한 최신 0.7.0-beta.15. 다음 주기에 다시 확인합니다" });
		deepStrictEqual(item(base), { id: "update", label: "새 버전 확인", status: "info", detail: "지금 0.7.0-beta.14, 아직 확인하지 않음" });
		deepStrictEqual(item({ ...base, checkedAt: "t", latest: "0.7.0-beta.15", available: true }), { id: "update", label: "새 버전 확인", status: "info", detail: "새 버전 0.7.0-beta.15 (지금 0.7.0-beta.14)" });
		deepStrictEqual(item({ ...base, checkedAt: "t", latest: "0.7.0-beta.14" }), { id: "update", label: "새 버전 확인", status: "ok", detail: "최신 버전 사용 중 (0.7.0-beta.14)" });
	} },
];

export const GUARDS = koreanGuards(KO_GUARDS);

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/update/check.ts", anchor: "export const CHECK_INTERVAL_MS", lines: 3 },
	{ file: "src/update/check.ts", anchor: "export function registryUrl(" },
	{ file: "src/update/check.ts", anchor: "export function changelogUrl(" },
	{ file: "src/update/check.ts", anchor: "export function parseVersion(" },
	{ file: "src/update/check.ts", anchor: "function compareIdentifier(" },
	{ file: "src/update/check.ts", anchor: "export function compareVersions(" },
	{ file: "src/update/check.ts", anchor: "export function isNewerVersion(" },
	{ file: "src/update/check.ts", anchor: "export async function lookupLatest(" },
	{ file: "src/update/check.ts", anchor: "export function versionAvailableEnvelope(" },
	{ file: "src/update/check.ts", anchor: "export class UpdateChecker" },
	{ file: "src/update/check.ts", anchor: "export function parseUpdateStatus(" },
	{ file: "src/cli/doctor.ts", anchor: "export function updateItem(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	check: await import(join(src, "update/check.ts")) as Modules["check"],
	doctor: await import(join(src, "cli/doctor.ts")) as Modules["doctor"],
	text: await import(join(src, "server-text.ts")) as Modules["text"],
});
