import { spyOn } from "bun:test";
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import type { BaselineFile } from "../../src/security/baseline.ts";
import type { Store } from "../../src/store.ts";

interface Modules {
	readonly projection: typeof import("../../src/security-baseline.ts");
	readonly storage: typeof import("../../src/store.ts");
	readonly baseline: typeof import("../../src/security/baseline.ts");
}

const HOME = ["", "Users", "plorbin"].join("/");
const USER = "Plorbin";
const AT = "2026-01-02T03:04:05.000Z";
const VERSION = "0.0.0-fixture";

function withStore(m: Modules, run: (store: Store, secrets: string) => void): void {
	const dir = fs.mkdtempSync(join(tmpdir(), "zgw-baseline-export-"));
	const store = new m.storage.Store(join(dir, "data"));
	try { run(store, join(dir, "secrets")); }
	finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

function read(m: Modules, secrets: string): BaselineFile {
	const file: BaselineFile = JSON.parse(fs.readFileSync(join(secrets, "security-baseline.json"), "utf8"));
	const result = m.baseline.readBaseline({ kind: "baseline", path: join(secrets, "security-baseline.json"), explicit: true });
	// Bug 268: the automatic account term keeps an export without added terms usable.
	ok(result.ok); deepStrictEqual(result.file, file);
	return file;
}

function remember(store: Store, value: string): string {
	const id = crypto.randomUUID();
	store.createSecurityHold({
		key: null, intent: null, dispatchReserved: false, receipt: null,
		state: { id, decisionId: id, revision: 1, conv: "fixture", source: "message", createdAt: AT,
			originalDecisionId: null, status: "pending", submissionId: null, remembered: false,
			allowlistRevision: 0, errorCode: null },
	});
	store.claimSecurityHold(id, { send: true, remember: true, expectedRevision: 1, submissionId: id });
	store.reserveSecurityDispatch(id, [{ value, kind: "fixture", label: "fixture" }], { client: "web", deviceId: null });
	const entry = store.securityAllowedValues().values.find((entry) => entry.value === value);
	ok(entry);
	return entry.id;
}

const deps = { home: HOME, user: USER, now: () => new Date(AT) };

export const EXPORT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug268-export-without-added-terms-scans-automatic-items", run: async (m) => {
		const dir = fs.mkdtempSync(join(tmpdir(), "zgw-baseline-roundtrip-"));
		const store = new m.storage.Store(join(dir, "data"));
		try {
			const scan = await import("../../src/cli/scan.ts");
			const ps = await import("../../src/security/repo-scan.ts");
			const { harness, options } = await import("./security-scan-cli.guards.ts");
			const secrets = join(dir, "secrets"), path = join(secrets, "security-baseline.json");
			const service = new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION }, deps);
			const legacy = join(dir, "legacy"); fs.writeFileSync(legacy, "legacy-fixture-term\n");
			const input = options(scan);
			const env = { HOME: dir, ZIGMINI_HOME: dir, ZGW_PORT: "18659", ZIGMINI_PRIVATE_STRINGS: legacy };
			const run = () => {
				const h = harness(scan);
				return scan.runScan(input, { ...h.deps,
					baseline: () => scan.resolveScanBaseline(input, { env, machine: deps, err() {} }),
					scan: async (_input, _target, baseline) => {
						const hits = ps.scanBytes("fixture.txt", new TextEncoder().encode(USER), { terms: baseline.terms, hashes: new Set() });
						deepStrictEqual(hits.map(({ rule }) => rule), ["private-list"]);
						const home = ps.scanBytes("home.txt", new TextEncoder().encode(`${HOME}/notes`), { terms: baseline.terms, hashes: new Set() });
						ok(home.some(({ rule }) => rule === "user-home-path"));
						return { counts: { total: hits.length } };
					},
				});
			};
			// An existing selected export must not fall back to the populated legacy list.
			strictEqual(m.baseline.readBaseline({ kind: "baseline", path, explicit: false }).ok, true);
			strictEqual(await run(), 1); // Bug 268: no added terms, yet the automatic account term and home path are found.
			const added = service.addTerm("zorblax", 0);
			strictEqual(m.baseline.readBaseline({ kind: "baseline", path, explicit: false }).ok, true);
			strictEqual(await run(), 1); // Scanning proceeds and the automatic machine term remains protected.
			service.removeTerm(added.term.id, 1);
			strictEqual(m.baseline.readBaseline({ kind: "baseline", path, explicit: false }).ok, true);
			strictEqual(await run(), 1);
		} finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
	} },
	{ name: "startup-exports-only-into-selected-home-with-private-modes", run: (m) => withStore(m, (store, secrets) => {
		const service = new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION }, deps);
		const file = read(m, secrets);
		deepStrictEqual(file, { schemaVersion: 1, baselineId: service.baselineId, revision: 0,
			terms: [], home: HOME, user: USER, allow: [], exportedAt: AT, gatewayVersion: VERSION });
		strictEqual(fs.statSync(join(secrets, "security-baseline.json")).mode & 0o777, 0o600);
		strictEqual(fs.statSync(secrets).mode & 0o777, 0o700);
		deepStrictEqual(fs.readdirSync(secrets), ["security-baseline.json"]);
		deepStrictEqual(store.securityBaselineTerms().terms, []);
		deepStrictEqual(service.status(), { baselineRevision: 0, baselineId: file.baselineId, exportError: null });
		strictEqual(service.exportedAt, AT);
	}) },
	{ name: "add-and-remove-export-committed-terms-and-exact-db-revisions", run: (m) => withStore(m, (store, secrets) => {
		const service = new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION }, deps);
		const added = service.addTerm("ZORBLAX", 0);
		strictEqual(added.revision, 1);
		deepStrictEqual(read(m, secrets).terms, ["zorblax"]);
		strictEqual(read(m, secrets).revision, store.securityBaselineTerms().revision);
		deepStrictEqual(service.removeTerm(added.term.id, 1), { revision: 2, removed: 1 });
		deepStrictEqual(read(m, secrets).terms, []);
		strictEqual(read(m, secrets).revision, 2);
		strictEqual(service.status().baselineRevision, 2);
	}) },
	{ name: "baseline-id-survives-repeat-export-and-service-restart", run: (m) => withStore(m, (store, secrets) => {
		const first = new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION }, deps);
		ok(/^[0-9a-f-]{36}$/.test(first.baselineId));
		strictEqual(store.getSetting("security.baselineId"), first.baselineId);
		first.export();
		const second = new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION }, deps);
		strictEqual(second.baselineId, first.baselineId);
		strictEqual(read(m, secrets).baselineId, first.baselineId);
	}) },
	{ name: "projection-strips-only-auto-repo-grants-without-changing-db", run: (m) => withStore(m, (store, secrets) => {
		const values = [HOME, USER, HOME.toUpperCase(), USER.toLowerCase(), "fixture-public-value", `${USER}-suffix`];
		for (const value of values) store.setSecurityAllowScopes(remember(store, value), ["transport", "repo"]);
		const before = store.securityAllowedValues();
		new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION }, deps);
		const file = read(m, secrets);
		deepStrictEqual(new Map(file.allow.map((entry) => [entry.value, entry.scopes])),
			new Map(values.map((value, index) => [value, index < 4 ? ["transport"] : ["transport", "repo"]])));
		deepStrictEqual(store.securityAllowedValues(), before);
		strictEqual(file.revision, before.revision);
	}) },
	{ name: "short-user-is-protected-but-never-added-as-a-term", run: (m) => withStore(m, (store, secrets) => {
		store.addSecurityBaselineTerm("zorblax");
		store.setSecurityAllowScopes(remember(store, "xy"), ["transport", "repo"]);
		const service = new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION }, { ...deps, user: "xy" });
		const file = read(m, secrets);
		strictEqual(file.user, "xy");
		deepStrictEqual(file.terms, ["zorblax"]);
		deepStrictEqual(file.allow, [{ value: "xy", scopes: ["transport"] }]);
		ok(service.isAutomaticValue("XY"));
		ok(service.isAutomaticValue(HOME));
		strictEqual(service.isAutomaticValue("fixture-public-value"), false);
	}) },
	{ name: "projection-deduplicates-account-terms-and-normalizes-auto-comparisons", run: (m) => withStore(m, (store, secrets) => {
		store.addSecurityBaselineTerm(USER);
		const service = new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION }, deps);
		deepStrictEqual(read(m, secrets).terms, ["plorbin"]);
		const user = ["ZORB", "\u00c9", "LAX"].join("");
		ok(m.projection.isAutomaticBaselineValue(user.normalize("NFD").toLowerCase(), { home: HOME, user }));
		strictEqual(service.isAutomaticValue(`${HOME}/suffix`), false);
	}) },
	{ name: "scopes-export-synchronously-and-preserve-explicit-public-consent", run: (m) => withStore(m, (store, secrets) => {
		const id = remember(store, "fixture-public-value");
		const service = new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION }, deps);
		const result = service.setAllowScopes(id, ["transport", "repo"], 1);
		strictEqual(result.revision, 2);
		deepStrictEqual(read(m, secrets).allow, [{ value: "fixture-public-value", scopes: ["transport", "repo"] }]);
		strictEqual(read(m, secrets).revision, 2);
	}) },
	{ name: "failed-export-keeps-db-response-old-file-and-clears-on-success", run: (m) => withStore(m, (store, secrets) => {
		const logs: unknown[] = [];
		const service = new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION },
			{ ...deps, log: (code) => logs.push(code) });
		const old = fs.readFileSync(join(secrets, "security-baseline.json"), "utf8");
		const denied = spyOn(fs, "openSync").mockImplementation(() => {
			throw Object.assign(new Error(`fixture-private-value:${HOME}`), { code: "EACCES" });
		});
		try {
			const added = service.addTerm("zorblax", 0);
			strictEqual(added.revision, 1);
			strictEqual(added.term.value, "zorblax");
		} finally { denied.mockRestore(); }
		strictEqual(service.status().exportError, "write_failed");
		strictEqual(service.status().baselineRevision, 1);
		strictEqual(service.exportedAt, AT);
		deepStrictEqual(logs, ["write_failed"]);
		strictEqual(fs.readFileSync(join(secrets, "security-baseline.json"), "utf8"), old);
		service.export();
		strictEqual(service.status().exportError, null);
		strictEqual(read(m, secrets).revision, 1);
		deepStrictEqual(fs.readdirSync(secrets), ["security-baseline.json"]);
	}) },
	{ name: "startup-export-failure-does-not-prevent-service-start", run: (m) => withStore(m, (store, secrets) => {
		fs.writeFileSync(secrets, "fixture-blocks-directory");
		const logs: unknown[] = [];
		const service = new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION },
			{ ...deps, log: (code) => logs.push(code) });
		strictEqual(service.status().exportError, "write_failed");
		strictEqual(service.exportedAt, null);
		ok(service.baselineId);
		deepStrictEqual(logs, ["write_failed"]);
	}) },
	{ name: "rejected-writes-preserve-export-and-original-store-errors", run: (m) => withStore(m, (store, secrets) => {
		const service = new m.projection.SecurityBaseline(store, { secrets, gatewayVersion: VERSION }, deps);
		const first = service.addTerm("zorblax", 0);
		const old = fs.readFileSync(join(secrets, "security-baseline.json"), "utf8");
		throws(() => service.addTerm("zorblax", 1), { code: "term_duplicate" });
		throws(() => service.removeTerm(first.term.id, 0), { code: "baseline_conflict" });
		throws(() => service.setAllowScopes("missing", ["repo"]), { code: "scopes_invalid" });
		strictEqual(fs.readFileSync(join(secrets, "security-baseline.json"), "utf8"), old);
	}) },
];

export async function loadExport(srcDir: string): Promise<Modules> {
	return {
		projection: await import(join(srcDir, "security-baseline.ts")),
		storage: await import(join(srcDir, "store.ts")),
		baseline: await import(join(srcDir, "security/baseline.ts")),
	};
}
