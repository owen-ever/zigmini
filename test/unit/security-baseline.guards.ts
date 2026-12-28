import { spyOn } from "bun:test";
import { Database } from "bun:sqlite";
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type { BaselineFile } from "../../src/security/baseline.ts";
import { loadExport } from "./security-baseline-export.guards.ts";
export { EXPORT_GUARDS } from "./security-baseline-export.guards.ts";

export const ROOT = join(import.meta.dir, "../..");
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/security-baseline.ts", anchor: "export function projectBaseline" },
	{ file: "src/security-baseline.ts", anchor: "export function isAutomaticBaselineValue" },
	{ file: "src/store.ts", anchor: "\tsecurityAllowedValues()" },
	{ file: "src/store.ts", anchor: "\taddSecurityBaselineTerm(" },
	{ file: "src/store.ts", anchor: "\tremoveSecurityBaselineTerm(" },
	{ file: "src/store.ts", anchor: "\tsetSecurityAllowScopes(" },
	...[
	"export function parseBaseline", "export function resolveBaselineSource",
	"function privateFile(", "export function readBaseline", "export function writeBaselineAtomic",
	].map((anchor) => ({ file: "src/security/baseline.ts", anchor })),
];

interface Modules {
	readonly baseline: typeof import("../../src/security/baseline.ts");
	readonly paths: typeof import("../../src/runtime/paths.ts");
}

interface StoreModules {
	readonly storage: typeof import("../../src/store.ts");
}

function withStore(m: StoreModules, body: (store: import("../../src/store.ts").Store, dir: string) => void): void {
	withDir((dir) => {
		const store = new m.storage.Store(dir);
		try { body(store, dir); } finally { store.close(); }
	});
}

function legacyValue(dir: string): void {
	const db = new Database(join(dir, "gateway.sqlite"));
	try {
		db.query("INSERT INTO security_allowed_values VALUES (?, ?, ?)").run("fixture-allow", "fixture-value",
			JSON.stringify({ id: "fixture-allow", value: "fixture-value", kind: "fixture", label: "fixture",
				approvedAt: "2026-01-02T03:04:05.000Z", approvedBy: { client: "web", deviceId: null }, heldId: "fixture-hold" }));
	} finally { db.close(); }
}

export const STORE_GUARDS: readonly Guard<StoreModules>[] = [
	{ name: "terms-create-persist-and-share-one-revision", run: (m) => withStore(m, (store, dir) => {
		deepStrictEqual(store.securityBaselineTerms(), { revision: 0, terms: [] });
		const first = store.addSecurityBaselineTerm("  ZORBLAX  ");
		const second = store.addSecurityBaselineTerm("plorbin");
		strictEqual(first.revision, 1);
		strictEqual(second.revision, 2);
		strictEqual(first.term.value, "zorblax");
		ok(first.term.id);
		ok(Number.isFinite(Date.parse(first.term.addedAt)));
		deepStrictEqual(store.securityBaselineTerms(), { revision: 2, terms: [first.term, second.term] });
		strictEqual(store.securityAllowedValues().revision, 2);
		const reopened = new m.storage.Store(dir);
		try { deepStrictEqual(reopened.securityBaselineTerms(), store.securityBaselineTerms()); }
		finally { reopened.close(); }
	}) },
	{ name: "terms-reject-case-and-nfc-duplicates-without-revision-change", run: (m) => withStore(m, (store, dir) => {
		const value = ["ZORB", "\u00c9", "LAX"].join("");
		const first = store.addSecurityBaselineTerm(value);
		for (const duplicate of [value, value.toLowerCase(), value.normalize("NFD"), ` ${value} `]) {
			throws(() => store.addSecurityBaselineTerm(duplicate), { code: "term_duplicate" });
		}
		strictEqual(first.term.value, value.normalize("NFC").toLowerCase());
		deepStrictEqual(store.securityBaselineTerms(), { revision: 1, terms: [first.term] });
		const db = new Database(join(dir, "gateway.sqlite"));
		try {
			throws(() => db.query("INSERT INTO security_baseline_terms VALUES (?, ?, ?)").run("other", first.term.value, "{}"));
		} finally { db.close(); }
	}) },
	{ name: "terms-reject-empty-short-and-loopback-with-exact-reasons", run: (m) => withStore(m, (store) => {
		for (const value of ["", " \t\n"]) throws(() => store.addSecurityBaselineTerm(value), { code: "term_invalid", reason: "empty" });
		for (const value of ["x", "xy", " e\u0301 "]) throws(() => store.addSecurityBaselineTerm(value), { code: "term_invalid", reason: "too_short" });
		for (const value of ["localhost", "LOCALHOST", "::1", "[::1]", "http://localhost:1234/", "127.0.0.1", "ws://127.2.3.4:1234/"]) {
			throws(() => store.addSecurityBaselineTerm(value), { code: "term_invalid", reason: "loopback" });
		}
		strictEqual(store.securityBaselineTerms().revision, 0);
		strictEqual(store.addSecurityBaselineTerm("abc").revision, 1);
	}) },
	{ name: "public-account-masking-is-not-misreported-as-loopback", run: (m) => withStore(m, (store) => {
		const account = ["owen", "ever"].join("-");
		for (const value of [account, `${account} fixture`, `fixture ${account}`]) {
			strictEqual(store.addSecurityBaselineTerm(value).term.value, value);
		}
	}) },
	{ name: "term-delete-increments-only-for-existing-row-and-detects-conflict", run: (m) => withStore(m, (store) => {
		const { term } = store.addSecurityBaselineTerm("zorblax");
		throws(() => store.removeSecurityBaselineTerm(term.id, 0), { code: "baseline_conflict", revision: 1 });
		deepStrictEqual(store.removeSecurityBaselineTerm("missing", 1), { revision: 1, removed: 0 });
		deepStrictEqual(store.removeSecurityBaselineTerm(term.id, 1), { revision: 2, removed: 1 });
		deepStrictEqual(store.securityBaselineTerms(), { revision: 2, terms: [] });
		throws(() => store.addSecurityBaselineTerm("plorbin", 1), { code: "baseline_conflict", revision: 2 });
	}) },
	{ name: "legacy-scopes-default-to-transport-without-rewriting-json", run: (m) => withStore(m, (store, dir) => {
		legacyValue(dir);
		deepStrictEqual(store.securityAllowedValues().values[0]?.scopes, ["transport"]);
		strictEqual(store.securityAllowedValues().revision, 0);
		const db = new Database(join(dir, "gateway.sqlite"));
		try {
			strictEqual(db.query<{ scopes: string | null }, []>("SELECT json_extract(data, '$.scopes') AS scopes FROM security_allowed_values").get()?.scopes, null);
		} finally { db.close(); }
	}) },
	{ name: "scope-updates-persist-and-share-term-and-delete-revisions", run: (m) => withStore(m, (store, dir) => {
		legacyValue(dir);
		const original = store.securityAllowedValues().values[0];
		const changed = store.setSecurityAllowScopes("fixture-allow", ["transport", "repo"], 0);
		strictEqual(changed.revision, 1);
		deepStrictEqual(changed.value, { ...original, scopes: ["transport", "repo"] });
		deepStrictEqual(store.securityAllowedValues(), { revision: 1, values: [changed.value] });
		strictEqual(store.addSecurityBaselineTerm("zorblax", 1).revision, 2);
		throws(() => store.setSecurityAllowScopes("fixture-allow", ["transport"], 1), { code: "allowlist_conflict", revision: 2 });
		const reduced = store.setSecurityAllowScopes("fixture-allow", ["transport"], 2);
		strictEqual(reduced.revision, 3);
		deepStrictEqual(reduced.value.scopes, ["transport"]);
		strictEqual(store.setSecurityAllowScopes("fixture-allow", ["transport"], 3).revision, 4);
		deepStrictEqual(store.deleteSecurityAllowedValues(4, "fixture-allow"), { revision: 5, removed: 1 });
		strictEqual(store.securityBaselineTerms().revision, 5);
	}) },
	{ name: "scope-updates-reject-repo-only-empty-unknown-and-duplicates", run: (m) => withStore(m, (store, dir) => {
		legacyValue(dir);
		for (const scopes of [[], ["repo"], ["other"], ["transport", "other"], ["transport", "transport"], ["repo", "transport"], ["transport", "repo", "repo"]]) {
			throws(() => store.setSecurityAllowScopes("fixture-allow", scopes), { code: "scopes_invalid" });
		}
		throws(() => store.setSecurityAllowScopes("missing", ["transport"]), { code: "allowlist_not_found" });
		deepStrictEqual(store.securityAllowedValues().values[0]?.scopes, ["transport"]);
		strictEqual(store.securityAllowedValues().revision, 0);
	}) },
	{ name: "remember-starts-transport-only-and-never-overwrites-repo-consent", run: (m) => withStore(m, (store) => {
		const approver = { client: "web", deviceId: null } as const;
		const remember = (id: string) => {
			store.createSecurityHold({
				key: null, intent: null, dispatchReserved: false, receipt: null,
				state: { id, decisionId: id, revision: 1, conv: "fixture", source: "message",
					createdAt: "2026-01-02T03:04:05.000Z", originalDecisionId: null, status: "pending",
					submissionId: null, remembered: false, allowlistRevision: 0, errorCode: null },
			});
			store.claimSecurityHold(id, { send: true, remember: true, expectedRevision: 1, submissionId: id });
			store.reserveSecurityDispatch(id, [{ value: "fixture-value", kind: "fixture", label: "fixture" }], approver);
		};
		remember("first-hold");
		const first = store.securityAllowedValues().values[0];
		ok(first);
		deepStrictEqual(first.scopes, ["transport"]);
		store.setSecurityAllowScopes(first.id, ["transport", "repo"], 1);
		remember("second-hold");
		deepStrictEqual(store.securityAllowedValues().values, [{ ...first, scopes: ["transport", "repo"] }]);
		strictEqual(store.securityAllowedValues().revision, 2);
	}) },
];

export async function loadStore(srcDir: string): Promise<StoreModules> {
	return { storage: await import(join(srcDir, "store.ts")) };
}

export function fixture(): BaselineFile {
	return {
		schemaVersion: 1, baselineId: "fixture-installation", revision: 0,
		terms: ["zorblax"], home: ["", "Users", "plorbin"].join("/"), user: "plorbin",
		allow: [{ value: "fixture-exact-value", scopes: ["transport", "repo"] }],
		exportedAt: "2026-01-02T03:04:05.000Z", gatewayVersion: "0.0.0-fixture",
	};
}

function withDir(body: (dir: string) => void): void {
	const dir = fs.mkdtempSync(join(tmpdir(), "zgw-security-baseline-"));
	try { body(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function source(path: string) {
	return { kind: "baseline", path, explicit: true } as const;
}

function put(dir: string, value: unknown, mode = 0o600): string {
	const path = join(dir, "baseline.json");
	fs.writeFileSync(path, JSON.stringify(value), { mode });
	return path;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "parse-roundtrip-preserves-the-file-contract", run: ({ baseline }) => {
		const file = fixture();
		deepStrictEqual(baseline.parseBaseline(JSON.stringify(file)), { ok: true, file });
		deepStrictEqual(baseline.parseBaseline(JSON.stringify({ ...file, revision: 7, allow: [] })),
			{ ok: true, file: { ...file, revision: 7, allow: [] } });
	} },
	{ name: "parse-rejects-invalid-json-and-field-types-without-values", run: ({ baseline }) => {
		const file = fixture();
		for (const text of ["", "{", "null", "[]", "1", "{}"]) {
			deepStrictEqual(baseline.parseBaseline(text), { ok: false, error: "invalid" });
		}
		const changes: readonly Record<string, unknown>[] = [
			{ schemaVersion: "1" }, { schemaVersion: 1.5 },
			{ baselineId: "" }, { baselineId: 1 }, { baselineId: " " },
			{ revision: -1 }, { revision: 0.5 }, { revision: Number.MAX_SAFE_INTEGER + 1 },
			{ revision: "0" }, { terms: "zorblax" }, { terms: [1] }, { terms: [""] }, { terms: [" "] },
			{ home: "" }, { home: 1 }, { user: 1 },
			{ allow: {} }, { allow: [null] }, { allow: [{ value: "", scopes: ["transport"] }] },
			{ allow: [{ value: 1, scopes: ["transport"] }] },
			{ exportedAt: "not-a-date" }, { exportedAt: 1 }, { gatewayVersion: "" }, { gatewayVersion: 1 },
		];
		for (const change of changes) {
			deepStrictEqual(baseline.parseBaseline(JSON.stringify({ ...file, ...change })), { ok: false, error: "invalid" });
		}
	} },
	{ name: "parse-rejects-unsupported-schema-and-empty-terms-separately", run: ({ baseline }) => {
		for (const schemaVersion of [0, 2]) {
			deepStrictEqual(baseline.parseBaseline(JSON.stringify({ ...fixture(), schemaVersion })),
				{ ok: false, error: "unsupported" });
		}
		// Bug 268: empty only when neither an added term nor an automatic account term (3+ characters) exists.
		for (const user of ["", "ab"]) {
			deepStrictEqual(baseline.parseBaseline(JSON.stringify({ ...fixture(), terms: [], user })), { ok: false, error: "empty" });
		}
	} },
	{ name: "bug268-parse-accepts-automatic-items-without-added-terms", run: ({ baseline }) => {
		for (const user of ["plorbin", "abc"]) {
			const file = { ...fixture(), terms: [], user };
			deepStrictEqual(baseline.parseBaseline(JSON.stringify(file)), { ok: true, file });
		}
	} },
	{ name: "parse-allows-only-explicit-transport-and-optional-repo-scopes", run: ({ baseline }) => {
		for (const scopes of [[], ["repo"], ["other"], ["transport", "other"], ["transport", "transport"], ["repo", "repo"], "transport"]) {
			deepStrictEqual(baseline.parseBaseline(JSON.stringify({
				...fixture(), allow: [{ value: "fixture-value", scopes }],
			})), { ok: false, error: "invalid" });
		}
		const file = { ...fixture(), allow: [{ value: "fixture-value", scopes: ["transport"] as const }] };
		deepStrictEqual(baseline.parseBaseline(JSON.stringify(file)), { ok: true, file });
	} },
	{ name: "resolve-explicit-sources-never-fall-through-to-existing-defaults", run: ({ baseline, paths }) => withDir((dir) => {
		const env = { ZIGMINI_HOME: dir, HOME: dir, ZGW_SECURITY_BASELINE_FILE: join(dir, "environment.json") };
		const defaults = { ...env, ZGW_SECURITY_BASELINE_FILE: "" };
		const resolved = { ...paths.runtimePaths(defaults), ...paths.securityBaselinePaths(defaults) };
		fs.mkdirSync(resolved.secrets, { mode: 0o700 });
		fs.writeFileSync(resolved.securityBaselineFile, "invalid");
		const flag = join(dir, "flag.json");
		deepStrictEqual(baseline.resolveBaselineSource({ baselineFlag: flag, env, paths: resolved }), source(flag));
		deepStrictEqual(baseline.resolveBaselineSource({ env, paths: resolved }), source(env.ZGW_SECURITY_BASELINE_FILE));
		deepStrictEqual(baseline.readBaseline(source(flag)), { ok: false, error: "missing" });
	}) },
	{ name: "resolve-selects-default-before-legacy-without-validating-content", run: ({ baseline, paths }) => withDir((dir) => {
		const env = { ZIGMINI_HOME: dir, HOME: dir, ZIGMINI_PRIVATE_STRINGS: join(dir, "legacy.txt") };
		const resolved = { ...paths.runtimePaths(env), ...paths.securityBaselinePaths(env) };
		fs.mkdirSync(resolved.secrets, { mode: 0o700 });
		fs.writeFileSync(resolved.securityBaselineFile, "invalid");
		fs.writeFileSync(env.ZIGMINI_PRIVATE_STRINGS, "zorblax\n");
		deepStrictEqual(baseline.resolveBaselineSource({ env, paths: resolved }),
			{ kind: "baseline", path: resolved.securityBaselineFile, explicit: false });
		fs.unlinkSync(resolved.securityBaselineFile);
		deepStrictEqual(baseline.resolveBaselineSource({ env, paths: resolved }), baseline.legacyListSource(env.ZIGMINI_PRIVATE_STRINGS));
		fs.unlinkSync(env.ZIGMINI_PRIVATE_STRINGS);
		deepStrictEqual(baseline.resolveBaselineSource({ env, paths: resolved }), baseline.legacyListSource(env.ZIGMINI_PRIVATE_STRINGS));
	}) },
	{ name: "resolve-supports-isolated-runtime-home-and-legacy-default-without-hash-fallback", run: ({ baseline, paths }) => withDir((dir) => {
		const env = { HOME: dir };
		const resolved = paths.securityBaselinePaths(env);
		deepStrictEqual(baseline.resolveBaselineSource({ env }), { kind: "missing" });
		strictEqual(resolved.securityBaselineFile, join(dir, ".zigmini/secrets/security-baseline.json"));
		fs.mkdirSync(join(dir, ".zigmini-release"), { mode: 0o700 });
		fs.writeFileSync(resolved.legacyPrivateStringsFile, "zorblax\n");
		deepStrictEqual(baseline.resolveBaselineSource({ env }), baseline.legacyListSource(resolved.legacyPrivateStringsFile));
		deepStrictEqual(baseline.hashOnlySource(), { kind: "hash-only" });
		const override = join(dir, "override.json");
		strictEqual(paths.securityBaselinePaths({ ...env, ZGW_SECURITY_BASELINE_FILE: override }).securityBaselineFile, override);
		strictEqual(paths.securityBaselinePaths({ ZGW_HOME: dir }).securityBaselineFile, join(dir, "secrets/security-baseline.json"));
	}) },
	{ name: "resolve-preserves-empty-explicit-environment-without-downgrading", run: ({ baseline }) => withDir((dir) => {
		deepStrictEqual(baseline.resolveBaselineSource({ env: { HOME: dir, ZGW_SECURITY_BASELINE_FILE: "" } }), source(""));
		deepStrictEqual(baseline.readBaseline(source("")), { ok: false, error: "invalid" });
		deepStrictEqual(baseline.resolveBaselineSource({ env: { HOME: dir, ZIGMINI_PRIVATE_STRINGS: "" } }), baseline.legacyListSource(""));
	}) },
	{ name: "resolve-keeps-dangling-baseline-links-for-validation", run: ({ baseline, paths }) => withDir((dir) => {
		const env = { HOME: dir, ZIGMINI_HOME: dir, ZIGMINI_PRIVATE_STRINGS: join(dir, "legacy") };
		const resolved = { ...paths.runtimePaths(env), ...paths.securityBaselinePaths(env) };
		fs.mkdirSync(resolved.secrets, { mode: 0o700 });
		fs.symlinkSync(join(dir, "absent"), resolved.securityBaselineFile);
		deepStrictEqual(baseline.resolveBaselineSource({ env }),
			{ kind: "baseline", path: resolved.securityBaselineFile, explicit: false });
		deepStrictEqual(baseline.readBaseline(source(resolved.securityBaselineFile)), { ok: false, error: "insecure" });
	}) },
	{ name: "read-reports-all-six-errors-without-echoing-input", run: ({ baseline }) => withDir((dir) => {
		const path = join(dir, "baseline.json");
		deepStrictEqual(baseline.readBaseline(source(path)), { ok: false, error: "missing" });
		deepStrictEqual(baseline.readBaseline(source(dir)), { ok: false, error: "unreadable" });
		for (const [file, error] of [
			[{}, "invalid"], [{ ...fixture(), schemaVersion: 2 }, "unsupported"],
			[{ ...fixture(), terms: [], user: "" }, "empty"],
		] as const) {
			put(dir, file);
			deepStrictEqual(baseline.readBaseline(source(path)), { ok: false, error });
		}
		fs.chmodSync(path, 0o644);
		deepStrictEqual(baseline.readBaseline(source(path)), { ok: false, error: "insecure" });
	}) },
	{ name: "read-requires-exact-0600-mode-and-a-regular-owned-file", run: ({ baseline }) => withDir((dir) => {
		const path = put(dir, fixture());
		for (const mode of [0o644, 0o400, 0o000, 0o700, 0o1600, 0o2600, 0o4600]) {
			fs.chmodSync(path, mode);
			deepStrictEqual(baseline.readBaseline(source(path)), { ok: false, error: "insecure" });
		}
		fs.chmodSync(path, 0o600);
		const link = join(dir, "link");
		fs.symlinkSync(path, link);
		deepStrictEqual(baseline.readBaseline(source(link)), { ok: false, error: "insecure" });
		const differentOwner = fs.statSync(path);
		differentOwner.uid += 1;
		const probe = spyOn(fs, "fstatSync").mockReturnValue(differentOwner);
		try { deepStrictEqual(baseline.readBaseline(source(path)), { ok: false, error: "insecure" }); }
		finally { probe.mockRestore(); }
	}) },
	{ name: "read-classifies-os-read-failures-without-leaking-paths", run: ({ baseline }) => withDir((dir) => {
		const path = put(dir, fixture());
		const probe = spyOn(fs, "readFileSync").mockImplementation(() => {
			throw Object.assign(new Error("fixture-private-read-error"), { code: "EIO" });
		});
		try { deepStrictEqual(baseline.readBaseline(source(path)), { ok: false, error: "unreadable" }); }
		finally { probe.mockRestore(); }
	}) },
	{ name: "read-does-not-disguise-unexpected-programming-errors-as-io-errors", run: ({ baseline }) => withDir((dir) => {
		const path = put(dir, fixture());
		const failure = new TypeError("fixture-programming-error");
		const probe = spyOn(fs, "readFileSync").mockImplementation(() => { throw failure; });
		try { throws(() => baseline.readBaseline(source(path)), (error) => error === failure); }
		finally { probe.mockRestore(); }
	}) },
	{ name: "read-rejects-a-nonregular-opened-descriptor", run: ({ baseline }) => withDir((dir) => {
		const path = put(dir, fixture());
		// Model readable nonregular input at the descriptor metadata boundary, after a regular lstat.
		const nonregular = fs.statSync(dir);
		nonregular.mode = (nonregular.mode & ~0o7777) | 0o600;
		const probe = spyOn(fs, "fstatSync").mockReturnValue(nonregular);
		try { deepStrictEqual(baseline.readBaseline(source(path)), { ok: false, error: "unreadable" }); }
		finally { probe.mockRestore(); }
	}) },
	{ name: "read-rejects-a-symlink-created-between-lstat-and-open", run: ({ baseline }) => withDir((dir) => {
		const path = put(dir, fixture());
		const target = join(dir, "target.json");
		fs.writeFileSync(target, JSON.stringify(fixture()), { mode: 0o600 });
		const original = fs.openSync;
		let replaced = false;
		const probe = spyOn(fs, "openSync").mockImplementation((...args) => {
			if (args[0] === path && !replaced) {
				replaced = true;
				fs.unlinkSync(path);
				fs.symlinkSync(target, path);
			}
			return original(...args);
		});
		try { deepStrictEqual(baseline.readBaseline(source(path)), { ok: false, error: "insecure" }); }
		finally { probe.mockRestore(); }
		ok(replaced);
	}) },
	{ name: "atomic-write-roundtrips-replaces-and-leaves-no-temp-files", run: ({ baseline }) => withDir((dir) => {
		const folder = join(dir, "nested/secrets");
		const path = join(folder, "baseline.json");
		const file = fixture();
		deepStrictEqual(baseline.writeBaselineAtomic(path, file), { ok: true });
		strictEqual(fs.statSync(path).mode & 0o777, 0o600);
		strictEqual(fs.statSync(folder).mode & 0o777, 0o700);
		strictEqual(fs.statSync(join(dir, "nested")).mode & 0o777, 0o700);
		deepStrictEqual(baseline.readBaseline(source(path)), { ok: true, file });
		const next = { ...file, revision: 1 };
		fs.chmodSync(folder, 0o755);
		fs.chmodSync(path, 0o644);
		deepStrictEqual(baseline.writeBaselineAtomic(path, next), { ok: true });
		deepStrictEqual(baseline.readBaseline(source(path)), { ok: true, file: next });
		strictEqual(fs.statSync(folder).mode & 0o777, 0o700);
		deepStrictEqual(fs.readdirSync(folder), ["baseline.json"]);
	}) },
	{ name: "temporary-file-is-private-at-open-before-later-chmod", run: ({ baseline }) => withDir((dir) => {
		const original = fs.openSync;
		const observed: { readonly requested: unknown; readonly actual: number }[] = [];
		const probe = spyOn(fs, "openSync").mockImplementation((...args) => {
			const fd = original(...args);
			observed.push({ requested: args[2], actual: fs.fstatSync(fd).mode & 0o777 });
			return fd;
		});
		try { deepStrictEqual(baseline.writeBaselineAtomic(join(dir, "baseline.json"), fixture()), { ok: true }); }
		finally { probe.mockRestore(); }
		deepStrictEqual(observed, [{ requested: 0o600, actual: 0o600 }]);
	}) },
	{ name: "interrupted-fsync-preserves-old-file-and-cleans-only-owned-temp", run: ({ baseline }) => withDir((dir) => {
		const path = put(dir, fixture());
		const old = fs.readFileSync(path, "utf8");
		const unrelated = join(dir, "unrelated.tmp");
		fs.writeFileSync(unrelated, "fixture-unrelated");
		let observed: { readonly mode: number; readonly revision: unknown; readonly old: string } | undefined;
		const probe = spyOn(fs, "fsyncSync").mockImplementation((fd) => {
			const temp = fs.readdirSync(dir).find((name) => name !== "baseline.json" && name !== "unrelated.tmp");
			ok(temp);
			observed = {
				mode: fs.fstatSync(fd).mode & 0o777,
				revision: JSON.parse(fs.readFileSync(join(dir, temp), "utf8")).revision,
				old: fs.readFileSync(path, "utf8"),
			};
			throw Object.assign(new Error("fixture-interrupted-write"), { code: "EIO" });
		});
		try { deepStrictEqual(baseline.writeBaselineAtomic(path, { ...fixture(), revision: 1 }), { ok: false, error: "write_failed" }); }
		finally { probe.mockRestore(); }
		deepStrictEqual(observed, { mode: 0o600, revision: 1, old });
		strictEqual(fs.readFileSync(path, "utf8"), old);
		deepStrictEqual(fs.readdirSync(dir).sort(), ["baseline.json", "unrelated.tmp"]);
	}) },
	{ name: "failed-rename-preserves-old-file-and-cleans-temp", run: ({ baseline }) => withDir((dir) => {
		const path = put(dir, fixture());
		const old = fs.readFileSync(path, "utf8");
		const probe = spyOn(fs, "renameSync").mockImplementation(() => {
			throw Object.assign(new Error("fixture-rename-failure"), { code: "EACCES" });
		});
		try { deepStrictEqual(baseline.writeBaselineAtomic(path, { ...fixture(), revision: 1 }), { ok: false, error: "write_failed" }); }
		finally { probe.mockRestore(); }
		strictEqual(fs.readFileSync(path, "utf8"), old);
		deepStrictEqual(fs.readdirSync(dir), ["baseline.json"]);
	}) },
];

export async function load(srcDir: string) {
	return {
		paths: await import(join(srcDir, "runtime/paths.ts")),
		...await loadExport(srcDir),
	};
}
