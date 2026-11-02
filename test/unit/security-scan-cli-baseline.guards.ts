import { spyOn } from "bun:test";
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import type { BaselineFile } from "../../src/security/baseline.ts";
import type { Env } from "../../src/runtime/paths.ts";
import { harness, options } from "./security-scan-cli.guards.ts";

interface Modules { readonly scan: typeof import("../../src/cli/scan.ts") }
const MACHINE = { home: ["", "Users", "plorbin"].join("/"), user: "PlOrBiN" };
function fixture(revision = 7): BaselineFile {
	return { schemaVersion: 1, baselineId: "fixture-installation", revision, terms: ["zorblax"],
		home: MACHINE.home, user: MACHINE.user, allow: [], exportedAt: "2026-01-02T03:04:05.000Z",
		gatewayVersion: "0.0.0-fixture" };
}
async function withFiles(body: (dir: string, env: Env) => Promise<void>): Promise<void> {
	const dir = fs.mkdtempSync(join(tmpdir(), "zgw-scan-baseline-"));
	try { await body(dir, { HOME: dir, ZIGMINI_HOME: dir, ZGW_PORT: "18659" }); }
	finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
function put(path: string, value: unknown = fixture(), mode = 0o600): void {
	fs.writeFileSync(path, JSON.stringify(value), { mode });
}
function run(scan: Modules["scan"], env: Env, argv: readonly string[] = []) {
	const h = harness(scan);
	const input = options(scan, argv);
	return { ...h, input, deps: { ...h.deps, baseline: () => scan.resolveScanBaseline(input, {
		env, machine: MACHINE, err: h.deps.err, lang: "en",
	}) } };
}

const SELECTIONS = [
	{ name: "flag", flag: true, environment: true, runtime: true, source: "baseline", revision: 11 },
	{ name: "environment", flag: false, environment: true, runtime: true, source: "baseline", revision: 12 },
	{ name: "runtime", flag: false, environment: false, runtime: true, source: "baseline", revision: 13 },
	{ name: "legacy", flag: false, environment: false, runtime: false, source: "legacy-list", revision: null },
] as const;
const INVALID_FILES = [
	{ name: "unreadable", error: "unreadable" },
	{ name: "nonregular", error: "unreadable" },
	{ name: "symlink", error: "insecure" },
	{ name: "permissions", error: "insecure" },
	{ name: "owner", error: "insecure" },
	{ name: "json", error: "invalid" },
	{ name: "schema", error: "unsupported" },
	{ name: "terms", error: "invalid" },
] as const;

export const BASELINE_GUARDS: readonly Guard<Modules>[] = [
	...SELECTIONS.map((entry): Guard<Modules> => ({
		name: `baseline-selection-${entry.name}`,
		run: ({ scan }) => withFiles(async (dir, base) => {
			// Given: each candidate differs, so a fallback cannot impersonate the selected source.
			const flag = join(dir, "flag.json"), environment = join(dir, "environment.json");
			const legacy = join(dir, "legacy"), runtime = join(dir, "secrets/security-baseline.json");
			fs.mkdirSync(join(dir, "secrets"));
			put(flag, fixture(11)); put(environment, fixture(12));
			if (entry.runtime) put(runtime, fixture(13));
			fs.writeFileSync(legacy, " # comment\n\nZoRbLaX\n");
			const env = { ...base, ZIGMINI_PRIVATE_STRINGS: legacy,
				...(entry.environment ? { ZGW_SECURITY_BASELINE_FILE: environment } : {}) };
			const h = run(scan, env, entry.flag ? ["--baseline", flag] : []);
			let reached = false;
			// When: the real selection and validation adapter runs inside the CLI boundary.
			const code = await scan.runScan(h.input, { ...h.deps, scan: async (_input, _target, baseline) => {
				reached = true;
				deepStrictEqual(baseline.terms, ["zorblax", "plorbin"]);
				strictEqual(baseline.home, MACHINE.home);
				strictEqual(baseline.file?.revision ?? null, entry.revision);
				return { counts: { total: 0 } };
			} });
			// Then: the selected source and revision reach execution without a second read.
			strictEqual(code, 0); strictEqual(reached, true);
			strictEqual(h.reports[0]?.source, entry.source);
			strictEqual(h.reports[0]?.revision, entry.revision);
			strictEqual(h.errors.length, entry.source === "legacy-list" ? 1 : 0);
		}),
	})),
	...INVALID_FILES.map((entry): Guard<Modules> => ({
		name: `baseline-validation-${entry.name}-is-two`,
		run: ({ scan }) => withFiles(async (dir, env) => {
			// Given: a selected invalid file and a valid lower-priority legacy list.
			const path = join(dir, "baseline.json"), legacy = join(dir, "legacy");
			put(path);
			fs.writeFileSync(legacy, "zorblax\n");
			let restore = () => {};
			switch (entry.name) {
				case "unreadable": {
					const probe = spyOn(fs, "readFileSync").mockImplementation(() => {
						throw Object.assign(new Error("fixture-read-error"), { code: "EIO" });
					});
					restore = () => probe.mockRestore(); break;
				}
				case "nonregular": fs.unlinkSync(path); fs.mkdirSync(path); break;
				case "symlink": fs.unlinkSync(path); fs.symlinkSync(legacy, path); break;
				case "permissions": fs.chmodSync(path, 0o644); break;
				case "owner": {
					const stat = fs.statSync(path); stat.uid += 1;
					const probe = spyOn(fs, "fstatSync").mockReturnValue(stat);
					restore = () => probe.mockRestore(); break;
				}
				case "json": fs.writeFileSync(path, "{"); break;
				case "schema": put(path, { ...fixture(), schemaVersion: 2 }); break;
				case "terms": put(path, { ...fixture(), terms: [42] }); break;
			}
			const h = run(scan, { ...env, ZIGMINI_PRIVATE_STRINGS: legacy }, ["--baseline", path]);
			try {
				// When: the CLI boundary handles the real reader's result.
				strictEqual(await scan.runScan(h.input, h.deps), 2);
				// Then: validation fails before revision or execution, with only a safe error code.
				strictEqual(h.errors.length, 1);
				ok(h.errors[0]?.includes(`baseline_${entry.error}`));
				ok(!h.errors.join("").includes(path));
				ok(!h.errors.join("").includes("zorblax"));
				deepStrictEqual(h.events, ["prepare", "report"]);
			} finally { restore(); }
		}),
	})),
	{ name: "baseline-missing-and-empty-never-downgrade", run: ({ scan }) => withFiles(async (dir, base) => {
		const runtime = join(dir, "secrets/security-baseline.json"), legacy = join(dir, "legacy");
		fs.mkdirSync(join(dir, "secrets")); put(runtime); fs.writeFileSync(legacy, "zorblax\n");
		for (const selection of ["flag", "environment", "runtime", "legacy"] as const) {
			for (const empty of [false, true]) {
				put(runtime); fs.writeFileSync(legacy, "zorblax\n");
				const path = join(dir, `${selection}-${empty}.json`);
				if (empty) {
					if (selection === "legacy") fs.writeFileSync(path, "# no terms\n\n");
					else put(path, { ...fixture(), terms: [], user: "" });
				}
				const env: Env = { ...base, ZIGMINI_PRIVATE_STRINGS: selection === "legacy" ? path : legacy,
					...(selection === "environment" ? { ZGW_SECURITY_BASELINE_FILE: path } : {}) };
				if (selection === "legacy") {
					fs.rmSync(runtime, { force: true });
				}
				if (selection === "runtime") {
					fs.rmSync(runtime, { force: true });
					if (empty) put(runtime, { ...fixture(), terms: [], user: "" });
					else fs.unlinkSync(legacy);
				}
				const h = run(scan, env, selection === "flag" ? ["--baseline", path] : []);
				strictEqual(await scan.runScan(h.input, h.deps), 3, `${selection}:${empty}`);
				ok(h.errors.length > 0);
				ok(h.errors.some((error) => error.includes(empty ? "baseline_empty" : "baseline_missing")));
				deepStrictEqual(h.events, ["prepare", "report"]);
			}
		}
	}) },
	{ name: "baseline-absence-and-invalid-runtime-do-not-use-another-source", run: ({ scan }) => withFiles(async (dir, env) => {
		const missing = run(scan, env);
		strictEqual(await scan.runScan(missing.input, missing.deps), 3);
		fs.mkdirSync(join(dir, "secrets"));
		fs.writeFileSync(join(dir, "secrets/security-baseline.json"), "{", { mode: 0o600 });
		fs.mkdirSync(join(dir, ".zigmini-release"));
		fs.writeFileSync(join(dir, ".zigmini-release/private-strings"), "zorblax\n");
		const invalid = run(scan, env);
		strictEqual(await scan.runScan(invalid.input, invalid.deps), 2);
		deepStrictEqual(invalid.events, ["prepare", "report"]);
		strictEqual(invalid.errors.length, 1);
	}) },
	{ name: "baseline-legacy-read-errors-are-two-not-missing", run: ({ scan }) => withFiles(async (dir, base) => {
		const h = run(scan, { ...base, ZIGMINI_PRIVATE_STRINGS: dir });
		strictEqual(await scan.runScan(h.input, h.deps), 2);
		strictEqual(h.errors.length, 2); deepStrictEqual(h.events, ["prepare", "report"]);
		ok(h.errors.some((error) => error.includes("baseline_unreadable")));
	}) },
	{ name: "baseline-legacy-reader-preserves-unexpected-errors", run: ({ scan }) => withFiles(async (dir, env) => {
		// Given: only the OS reader fails, without a recognized Error/code shape.
		for (const failure of [new Error("fixture-reader"), "fixture-reader", { code: "ENOENT" }]) {
			const h = run(scan, { ...env, ZIGMINI_PRIVATE_STRINGS: dir });
			const reader = spyOn(fs, "readFileSync").mockImplementation(() => { throw failure; });
			try {
				// When/Then: the boundary must preserve that error, not turn it into a missing baseline.
				throws(() => scan.resolveScanBaseline(h.input, {
					env: { ...env, ZIGMINI_PRIVATE_STRINGS: dir }, err: h.deps.err,
				}), (error) => error === failure);
			} finally { reader.mockRestore(); }
		}
	}) },
	{ name: "baseline-empty-environment-is-configuration-error", run: ({ scan }) => withFiles(async (dir, base) => {
		fs.mkdirSync(join(dir, "secrets")); put(join(dir, "secrets/security-baseline.json"));
		for (const key of ["ZGW_SECURITY_BASELINE_FILE", "ZIGMINI_PRIVATE_STRINGS"]) for (const value of ["", "  "]) {
			const h = run(scan, { ...base, [key]: value });
			strictEqual(await scan.runScan(h.input, h.deps), 2);
			ok(h.errors.length > 0); deepStrictEqual(h.events, ["prepare", "report"]);
		}
	}) },
	{ name: "baseline-readonly-and-replaced-opened-inodes-are-rejected", run: ({ scan }) => withFiles(async (dir, env) => {
		const path = join(dir, "baseline.json"); put(path);
		fs.chmodSync(path, 0o400);
		const readonly = run(scan, env, ["--baseline", path]);
		strictEqual(await scan.runScan(readonly.input, readonly.deps), 2);
		fs.chmodSync(path, 0o600);
		const original = fs.openSync;
		const probe = spyOn(fs, "openSync").mockImplementation((...args) => {
			if (args[0] === path) {
				fs.unlinkSync(path); put(path, fixture(), 0o644);
			}
			return original(...args);
		});
		try {
			const h = run(scan, env, ["--baseline", path]);
			strictEqual(await scan.runScan(h.input, h.deps), 2);
			deepStrictEqual(h.events, ["prepare", "report"]);
		} finally { probe.mockRestore(); }
	}) },
	{ name: "baseline-reads-the-validated-descriptor-once-after-path-replacement", run: ({ scan }) => withFiles(async (dir, env) => {
		const path = join(dir, "baseline.json"); put(path);
		const original = fs.openSync;
		let opened = 0;
		const probe = spyOn(fs, "openSync").mockImplementation((...args) => {
			const fd = original(...args);
			opened++;
			fs.renameSync(path, join(dir, "old.json"));
			put(path, fixture(99));
			return fd;
		});
		try {
			const h = run(scan, env, ["--baseline", path]);
			strictEqual(await scan.runScan(h.input, h.deps), 0);
			strictEqual(opened, 1);
			strictEqual(h.reports[0]?.revision, 7);
		} finally { probe.mockRestore(); }
	}) },
	{ name: "baseline-legacy-default-keeps-warning-and-legacy-permissions-in-quiet-mode", run: ({ scan }) => withFiles(async (dir, env) => {
		fs.mkdirSync(join(dir, ".zigmini-release"));
		const target = join(dir, "target"), path = join(dir, ".zigmini-release/private-strings");
		fs.writeFileSync(target, "zorblax\nplorbin\n", { mode: 0o644 }); fs.symlinkSync(target, path);
		const h = run(scan, env, ["--quiet"]);
		strictEqual(await scan.runScan(h.input, { ...h.deps, scan: async (_input, _target, baseline) => {
			deepStrictEqual(baseline.terms, ["zorblax", "plorbin"]);
			strictEqual(baseline.file, null);
			return { counts: { total: 0 } };
		} }), 0);
		strictEqual(h.errors.length, 1); strictEqual(h.errors.join("").trim().split("\n").length, 1);
		ok(!h.errors.join("").includes(path)); ok(!h.errors.join("").includes("zorblax"));
	}) },
	{ name: "baseline-protected-paths-include-every-source-without-reading-files", run: ({ scan }) => withFiles(async (dir, env) => {
		const flag = join(dir, "flag"), environment = join(dir, "env"), legacy = join(dir, "legacy");
		const input = options(scan, ["--baseline", flag]);
		const paths = scan.scanBaselinePaths(input, { ...env, ZGW_SECURITY_BASELINE_FILE: environment, ZIGMINI_PRIVATE_STRINGS: legacy });
		for (const path of [flag, environment, legacy, join(dir, "secrets/security-baseline.json"),
			join(dir, ".zigmini-release/private-strings")]) ok(paths.includes(path));
		const defaults = [join(dir, "secrets/security-baseline.json"), join(dir, ".zigmini-release/private-strings")];
		deepStrictEqual(scan.scanBaselinePaths(options(scan), env), defaults);
		deepStrictEqual(scan.scanBaselinePaths(options(scan), { ...env, ZGW_SECURITY_BASELINE_FILE: "", ZIGMINI_PRIVATE_STRINGS: " " }), defaults);
	}) },
];
