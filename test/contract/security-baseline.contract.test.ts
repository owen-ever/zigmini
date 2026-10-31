import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { Store, type SecurityBaselineTerm } from "../../src/store.ts";
import type { AllowedValue } from "../../src/security-allow.ts";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { startHarness, waitForLine, within } from "./harness.ts";

const baselinePath = "/api/settings/security-check/baseline";
const allowedPath = "/api/settings/security-check/allowed-values";
const ROOT = join(import.meta.dir, "../..");
const requestBody = (method: string, body: unknown): RequestInit => ({
	method, body: JSON.stringify(body), headers: { "content-type": "application/json" },
});

interface BaselineView {
	readonly revision: number;
	readonly baselineId: string;
	readonly terms: readonly SecurityBaselineTerm[];
	readonly auto: { readonly home: string; readonly user: string };
	readonly exportedAt: string | null;
	readonly exportError: string | null;
}

function isolatedPort(exclude?: number): number {
	for (let port = 18640; port <= 18660; port++) {
		if (port === exclude) continue;
		try {
			const probe = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response() });
			probe.stop(true);
			return port;
		} catch (error) {
			if (!(error instanceof Error) || !("code" in error) || error.code !== "EADDRINUSE") throw error;
		}
	}
	throw new Error("security_contract_ports_unavailable");
}

test("baseline API shares revisions, enforces both port boundaries and exposes only the specified fields", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-security-")));
	const dataDir = join(root, "data");
	const webPort = isolatedPort();
	const appPort = isolatedPort(webPort);
	const webUrl = `http://127.0.0.1:${webPort}`;
	const appUrl = `http://127.0.0.1:${appPort}`;
	const value = ["zor", "blax"].join("");
	const allowId = crypto.randomUUID();
	const automaticId = crypto.randomUUID();
	let gateway: Subprocess<"ignore", "pipe", "pipe"> | undefined;
	let drained: Promise<void> | undefined;
	let harness: Awaited<ReturnType<typeof startHarness>> | undefined;
	const web = (path: string, init: RequestInit = {}) => fetch(`${webUrl}${path}`, {
		...init, signal: AbortSignal.timeout(10_000),
	});
	const read = async (): Promise<BaselineView> => {
		const response = await web(baselinePath);
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		return response.json();
	};
	const check = async (response: Response, status: number, body: unknown) => {
		expect(response.status).toBe(status);
		expect(await response.json()).toEqual(body);
	};
	try {
		// Given: an isolated real gateway, a transport-only legacy row and its automatic home value.
		const store = new Store(dataDir);
		store.close();
		const db = new Database(join(dataDir, "gateway.sqlite"));
		try {
			for (const [id, entry] of [[allowId, value], [automaticId, root]] as const) {
				db.query("INSERT INTO security_allowed_values VALUES (?, ?, ?)").run(id, entry, JSON.stringify({
					id, value: entry, kind: "fixture", label: "fixture", approvedAt: "2026-01-02T03:04:05.000Z",
					approvedBy: { client: "web", deviceId: null }, heldId: "fixture-hold",
				}));
			}
		} finally { db.close(); }
		harness = await startHarness();
		gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
			cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: {
				...process.env, HOME: root, ZIGMINI_HOME: harness.home, ZGW_HOME: harness.home,
				ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(appPort),
				ZGW_DATA_DIR: dataDir, ZGW_OMO_URL: harness.url,
				ZGW_OMO_TOKEN_FILE: join(harness.home, "secrets", "omo-ws-token"),
				ZGW_OMO_CWD: harness.workDir, ZGW_OMO_SESSION_DIR: harness.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
				ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "",
				ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "", ZGW_NOTION_TOKEN_FILE: join(root, "no-notion-token"),
				ZGW_SCHEDULE_FILE: join(root, "schedule.json"),
			},
		});
		const monitor = waitForLine(gateway, /zigmini-gateway listening/, "security baseline gateway", 30_000, () => {});
		drained = monitor.drained;
		await monitor.ready;
		const { credential } = await enrollDevice(webUrl, appUrl, harness.home, "zigmini-android/security-contract");
		const app = (path: string, init: RequestInit = {}, authenticated = true) => fetch(`${appUrl}${path}`, {
			...init, headers: {
				"user-agent": "zigmini-android/security-contract",
				...(authenticated ? { authorization: `Bearer ${credential}` } : {}),
				...Object.fromEntries(new Headers(init.headers)),
			}, signal: AbortSignal.timeout(10_000),
		});

		// When: both ports read the baseline and the revision-only endpoint.
		const initial = await read();
		expect(Object.keys(initial).sort()).toEqual(["auto", "baselineId", "exportError", "exportedAt", "revision", "terms"]);
		expect(initial).toMatchObject({ revision: 0, terms: [], auto: { home: root }, exportError: null });
		expect(initial.baselineId).toMatch(/^[0-9a-f-]{36}$/);
		expect(typeof initial.auto.user).toBe("string");
		expect(Number.isFinite(Date.parse(initial.exportedAt ?? ""))).toBe(true);
		await check(await app(baselinePath), 200, initial);
		const revision = { revision: initial.revision, baselineId: initial.baselineId };
		await check(await web(`${baselinePath}/revision`), 200, revision);
		await check(await app(`${baselinePath}/revision`), 200, revision);
		for (const path of [baselinePath, `${baselinePath}/revision`]) {
			expect((await app(path, {}, false)).status).toBe(401);
		}

		// Then: app writes cannot add terms or grant repository consent, including authenticated requests.
		for (const authenticated of [true, false]) {
			const deniedPost = await app(baselinePath, requestBody("POST", { value, expectedRevision: 0 }), authenticated);
			const deniedPatch = await app(`${allowedPath}/${allowId}`,
				requestBody("PATCH", { expectedRevision: 0, scopes: ["transport", "repo"] }), authenticated);
			if (authenticated) {
				await check(deniedPost, 403, { error: "forbidden" });
				await check(deniedPatch, 403, { error: "forbidden" });
			} else {
				expect(deniedPost.status).toBe(401);
				expect(deniedPatch.status).toBe(401);
			}
		}
		expect((await read()).revision).toBe(0);

		// When: trusted clients submit malformed or rejected terms, no revision changes.
		for (const [invalid, reason] of [["", "empty"], ["xy", "too_short"], ["localhost", "loopback"]]) {
			await check(await web(baselinePath, requestBody("POST", { value: invalid, expectedRevision: 0 })),
				400, { error: "term_invalid", reason });
		}
		for (const expectedRevision of [undefined, -1, 0.5, "0"]) {
			expect((await web(baselinePath, requestBody("POST", { value, expectedRevision }))).status).toBe(400);
		}
		const addedResponse = await web(baselinePath, requestBody("POST", { value: ` ${value.toUpperCase()} `, expectedRevision: 0 }));
		expect(addedResponse.status).toBe(200);
		const added: { revision: number; term: SecurityBaselineTerm } = await addedResponse.json();
		expect(Object.keys(added).sort()).toEqual(["revision", "term"]);
		expect(Object.keys(added.term).sort()).toEqual(["addedAt", "id", "value"]);
		expect(added.revision).toBe(1);
		expect(added.term.value).toBe(value);
		expect(added.term.id).toMatch(/^[0-9a-f-]{36}$/);
		expect(Number.isFinite(Date.parse(added.term.addedAt))).toBe(true);
		await check(await web(baselinePath, requestBody("POST", { value, expectedRevision: 1 })), 400, { error: "term_duplicate" });
		await check(await web(baselinePath, requestBody("POST", { value: `${value}next`, expectedRevision: 0 })),
			409, { error: "baseline_conflict", revision: 1 });
		const listed = await read();
		expect(listed.terms).toEqual([added.term]);
		await check(await app(baselinePath), 200, listed);
		const revisionResponse = await web(`${baselinePath}/revision`);
		const revisionOnly = await revisionResponse.json();
		expect(revisionOnly).toEqual({ revision: 1, baselineId: initial.baselineId });
		expect(JSON.stringify(revisionOnly)).not.toContain(value);
		const health = await web("/api/health");
		const healthBody = await health.json();
		expect(healthBody.security).toEqual({ baselineRevision: 1, baselineId: initial.baselineId, exportError: null });
		expect(healthBody.ok).toBe(true);

		// When: one shared revision protects scope changes and term deletion.
		for (const scopes of [[], ["repo"], ["transport", "unknown"], ["transport", "repo", "repo"], "repo", null]) {
			await check(await web(`${allowedPath}/${allowId}`, requestBody("PATCH", { expectedRevision: 1, scopes })),
				400, { error: "scopes_invalid" });
		}
		await check(await web(`${allowedPath}/${automaticId}`, requestBody("PATCH", { expectedRevision: 1, scopes: ["transport", "repo"] })),
			400, { error: "scopes_invalid" });
		await check(await web(`${allowedPath}/${allowId}`, requestBody("PATCH", { expectedRevision: 0, scopes: ["transport", "repo"] })),
			409, { error: "allowlist_conflict", revision: 1 });
		const patched = await web(`${allowedPath}/${allowId}`, requestBody("PATCH", { expectedRevision: 1, scopes: ["transport", "repo"] }));
		expect(patched.status).toBe(200);
		const patchedBody: { revision: number; value: AllowedValue } = await patched.json();
		expect(Object.keys(patchedBody).sort()).toEqual(["revision", "value"]);
		expect(patchedBody).toMatchObject({ revision: 2, value: { id: allowId, value, scopes: ["transport", "repo"] } });
		await check(await web(`${allowedPath}/${allowId}`, requestBody("PATCH", { expectedRevision: 1, scopes: ["transport"] })),
			409, { error: "allowlist_conflict", revision: 2 });
		const allowed: { revision: number; values: AllowedValue[] } = await (await app(allowedPath)).json();
		expect(allowed.revision).toBe(2);
		expect(allowed.values.find((entry) => entry.id === allowId)).toEqual(patchedBody.value);
		await check(await web(`${baselinePath}/${added.term.id}`, requestBody("DELETE", { expectedRevision: 1 })),
			409, { error: "baseline_conflict", revision: 2 });
		expect((await app(`${baselinePath}/${added.term.id}`, requestBody("DELETE", { expectedRevision: 2 }), false)).status).toBe(401);
		expect((await read()).terms).toEqual([added.term]);
		await check(await app(`${baselinePath}/${added.term.id}`, requestBody("DELETE", { expectedRevision: 2 })),
			200, { revision: 3, removed: 1 });
		await check(await web(`${baselinePath}/${added.term.id}`, requestBody("DELETE", { expectedRevision: 3 })),
			404, { error: "term_not_found" });
		const another: { revision: number; term: SecurityBaselineTerm } = await (await web(baselinePath,
			requestBody("POST", { value: `${value}next`, expectedRevision: 3 }))).json();
		await check(await web(`${baselinePath}/${another.term.id}`, requestBody("DELETE", { expectedRevision: another.revision })),
			200, { revision: 5, removed: 1 });
		const revoked = await web(`${allowedPath}/${allowId}`, requestBody("PATCH", { expectedRevision: 5, scopes: ["transport"] }));
		expect(revoked.status).toBe(200);
		expect(await revoked.json()).toMatchObject({ revision: 6, value: { id: allowId, scopes: ["transport"] } });
		await check(await web(`${baselinePath}/revision`), 200, { revision: 6, baselineId: initial.baselineId });
		expect((await read()).terms).toEqual([]);
		expect((await (await web("/api/health")).json()).security)
			.toEqual({ baselineRevision: 6, baselineId: initial.baselineId, exportError: null });
		expect(harness.fakeModelRequests()).toEqual([]);
	} finally {
		// All cleanup phases run, even if an assertion or a process exit fails.
		const errors: unknown[] = [];
		if (gateway) {
			try {
				if (gateway.exitCode === null) gateway.kill("SIGTERM");
				await within(gateway.exited, "security gateway exit", 30_000);
			} catch (error) {
				errors.push(error);
				gateway.kill("SIGKILL");
				await within(gateway.exited, "security gateway forced exit", 10_000);
			}
			try { if (drained) await within(drained, "security gateway pipes", 10_000); }
			catch (error) { errors.push(error); }
		}
		try { await harness?.stop(); } catch (error) { errors.push(error); }
		const cleanup = Bun.spawn(["python3", join(ROOT, "test/fixtures/owned-processes.py"), root, "--stop"], {
			cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		});
		await new Response(cleanup.stdout).text();
		const cleanupError = await new Response(cleanup.stderr).text();
		if (await cleanup.exited !== 0) errors.push(new Error(`security_owned_cleanup_failed:${cleanupError}`));
		if (errors.length === 0) rmSync(root, { recursive: true, force: true });
		if (errors.length) throw new AggregateError(errors, "security contract cleanup failed");
		expect(existsSync(root)).toBe(false);
	}
}, 180_000);
