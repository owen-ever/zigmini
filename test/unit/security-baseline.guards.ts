import { spyOn } from "bun:test";
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type { BaselineFile } from "../../src/security/baseline.ts";

export const ROOT = join(import.meta.dir, "../..");
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function parseBaseline", "export function resolveBaselineSource",
	"export function readBaseline", "export function writeBaselineAtomic",
].map((anchor) => ({ file: "src/security/baseline.ts", anchor }));

interface Modules {
	readonly baseline: typeof import("../../src/security/baseline.ts");
	readonly paths: typeof import("../../src/runtime/paths.ts");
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
		deepStrictEqual(baseline.parseBaseline(JSON.stringify({ ...fixture(), terms: [] })), { ok: false, error: "empty" });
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
			[{ ...fixture(), terms: [] }, "empty"],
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

export async function load(srcDir: string): Promise<Modules> {
	return {
		baseline: await import(join(srcDir, "security/baseline.ts")),
		paths: await import(join(srcDir, "runtime/paths.ts")),
	};
}
