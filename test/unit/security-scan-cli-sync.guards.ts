import { deepStrictEqual, notStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ResolvedScanBaseline, ScanTarget } from "../../src/cli/scan.ts";
import { hashTerm, HASH_SALT } from "../../src/security/terms.ts";
import type { Guard } from "../fixtures/mutation.ts";
import { withAllowRepo } from "./security-scan-cli-allow.guards.ts";
import { harness, options } from "./security-scan-cli.guards.ts";

interface Modules { readonly scan: typeof import("../../src/cli/scan.ts") }
const ELIGIBLE = ["quux", "baffle", "42"].join("");
const MACHINE = { home: ["", "home", "fixture-account"].join("/"), user: "fixture-account" };
function baseline(terms: readonly string[]): ResolvedScanBaseline {
	return { source: "legacy-list", revision: null, file: null, terms, ...MACHINE };
}
function target(repo: string): ScanTarget {
	return { root: repo, gitDir: join(repo, ".git"), commonGitDir: join(repo, ".git"),
		head: null, bare: false, exceptions: new Set() };
}
const EXCLUSIONS = [
	["tooShort", "q7".repeat(3)],
	["asciiShort", "q".repeat(9)],
	["automatic", MACHINE.home],
	["automatic", MACHINE.user.toUpperCase()],
	["loopback", ["https://", "127", ".0.0.1:18659/"].join("")],
	["loopback", ["ws://", "[::1]", ":18659"].join("")],
	["loopback", "LOCALHOST"],
	["publicGithub", ["owen", "ever"].join("-")],
	["publicGithub", ["215776236+", ["owen", "ever"].join("-"), "@users.noreply.github.com"].join("")],
	["publicGithub", ["https://github.com/", ["owen", "ever"].join("-"), "/fixture"].join("")],
] as const;

export const SYNC_GUARDS: readonly Guard<Modules>[] = [
	...EXCLUSIONS.map(([reason, value], index): Guard<Modules> => ({
		name: `sync-excludes-${reason}-${index}`,
		run: ({ scan }) => {
			// Given: a normalized synthetic input in one D8 exclusion class.
			// When: the shared exclusion predicate classifies that value.
			// Then: one reason, never a hash or a value, is returned.
			strictEqual(scan.hashSyncExclusion(value, baseline([])), reason);
		},
	})),
	{ name: "sync-keeps-length-boundaries-and-normalizes-before-classification", run: ({ scan }) => {
		// Given: values on each length boundary, including decomposed Unicode.
		const values = ["q".repeat(10), "q7".repeat(4), "é".repeat(8), "😀".repeat(8), ELIGIBLE];
		// When / Then: only values below the normalized code-point boundary are excluded.
		for (const value of values) strictEqual(scan.hashSyncExclusion(value, baseline([])), null);
		strictEqual(scan.hashSyncExclusion("😀".repeat(7), baseline([])), "tooShort");
		strictEqual(scan.hashSyncExclusion("e\u0301".repeat(7), baseline([])), "tooShort");
		strictEqual(scan.hashSyncExclusion("q".repeat(8), baseline([])), "asciiShort");
		strictEqual(scan.hashSyncExclusion("q7".repeat(3) + "q", baseline([])), "tooShort");
	} },
	{ name: "sync-append-preserves-existing-hashes-and-prune-alone-removes-them", run: ({ scan }) => withAllowRepo(async ({ repo }) => {
		// Given: a synthetic repository and one registered hash no longer in the baseline.
		const scripts = join(repo, "scripts"), file = join(scripts, "private-strings.hashes.json");
		mkdirSync(scripts);
		const oldHash = hashTerm(["old", "fixture", "91"].join(""));
		writeFileSync(file, JSON.stringify({ salt: HASH_SALT, hashes: [oldHash, oldHash] }));
		const input = options(scan, [repo, "--sync-hashes"]), selected = target(repo);
		const beforeIndex = existsSync(join(repo, ".git/index"));
		// When: ordinary synchronization runs, then explicit pruning runs.
		const appended = await scan.syncHashes(input, selected, baseline([ELIGIBLE, ELIGIBLE.toUpperCase(), "q7"]));
		deepStrictEqual(JSON.parse(readFileSync(file, "utf8")), { salt: HASH_SALT, hashes: [oldHash, hashTerm(ELIGIBLE)].sort() });
		deepStrictEqual(appended.sync, { inputTerms: 3, uniqueTerms: 2, duplicates: 1,
			excluded: { tooShort: 1, asciiShort: 0, automatic: 0, loopback: 0, publicGithub: 0 }, exportedHashes: 2, changed: true });
		const pruned = await scan.syncHashes({ ...input, prune: true }, selected, baseline([ELIGIBLE]));
		// Then: pruning alone drops old entries; no staging or commit was performed.
		deepStrictEqual(JSON.parse(readFileSync(file, "utf8")), { salt: HASH_SALT, hashes: [hashTerm(ELIGIBLE)] });
		strictEqual(pruned.sync.exportedHashes, 1);
		strictEqual(existsSync(join(repo, ".git/index")), beforeIndex);
	} ) },
	{ name: "sync-bytes-are-deterministic-and-contain-only-salt-and-hashes", run: ({ scan }) => withAllowRepo(async ({ repo }) => {
		// Given: no scripts directory and equivalent Unicode/case/ordering inputs.
		const input = options(scan, [repo, "--sync-hashes"]), selected = target(repo);
		const firstTerms = [ELIGIBLE, "e\u0301".repeat(8), ELIGIBLE.toUpperCase()];
		// When: the same normalized set is synchronized in a different order.
		await scan.syncHashes(input, selected, baseline(firstTerms));
		const file = join(repo, "scripts/private-strings.hashes.json"), bytes = readFileSync(file, "utf8"), inode = statSync(file).ino;
		const result = await scan.syncHashes(input, selected, baseline(["É".repeat(8), ELIGIBLE]));
		// Then: bytes and inode stay unchanged; no term or metadata is published.
		strictEqual(readFileSync(file, "utf8"), bytes);
		strictEqual(statSync(file).ino, inode);
		strictEqual(result.sync.changed, false);
		deepStrictEqual(JSON.parse(bytes), { salt: HASH_SALT, hashes: [hashTerm(ELIGIBLE), hashTerm("é".repeat(8))].sort() });
		for (const value of firstTerms) ok(!bytes.includes(value));
		ok(bytes.endsWith("\n"));
	} ) },
	{ name: "sync-replaces-atomically-with-private-mode-and-no-temporary-files", run: ({ scan }) => withAllowRepo(async ({ repo }) => {
		// Given: an open descriptor to the old complete hash file.
		const scripts = join(repo, "scripts"), file = join(scripts, "private-strings.hashes.json");
		mkdirSync(scripts);
		const oldBytes = JSON.stringify({ salt: HASH_SALT, hashes: [] });
		writeFileSync(file, oldBytes);
		const fd = openSync(file, "r");
		try {
			const input = options(scan, [repo, "--sync-hashes"]);
			// When: synchronization publishes a new file.
			await scan.syncHashes(input, target(repo), baseline([ELIGIBLE]));
			// Then: old readers retain complete old bytes and new readers get a different inode.
			strictEqual(readFileSync(fd, "utf8"), oldBytes);
			notStrictEqual(statSync(file).ino, fstatSync(fd).ino);
			strictEqual(statSync(file).mode & 0o777, 0o600);
			deepStrictEqual(readdirSync(scripts), ["private-strings.hashes.json"]);
		} finally { closeSync(fd); }
	} ) },
	{ name: "sync-rejects-symlink-files-and-symlink-parent-directories", run: ({ scan }) => withAllowRepo(async ({ dir, repo }) => {
		// Given: a scripts symlink leading outside the repository.
		const outside = join(dir, "outside"), scripts = join(repo, "scripts");
		mkdirSync(outside);
		const file = join(outside, "private-strings.hashes.json"), bytes = JSON.stringify({ salt: HASH_SALT, hashes: [] });
		writeFileSync(file, bytes);
		symlinkSync(outside, scripts);
		const input = options(scan, [repo, "--sync-hashes"]);
		// When / Then: the adapter refuses the link and preserves its destination.
		await scan.syncHashes(input, target(repo), baseline([ELIGIBLE])).then(
			() => { throw new Error("expected_symlink_rejection"); },
			(error: unknown) => { ok(error instanceof scan.ScanError); strictEqual(error.code, "hash_sync_scripts_invalid"); });
		strictEqual(readFileSync(file, "utf8"), bytes);
	} ) },
	{ name: "a prepared hash file refuses a directory destination without consuming the prepared bytes", run: ({ scan }) => withAllowRepo(async ({ dir }) => {
		const prepared = join(dir, "prepared"), destination = join(dir, "destination");
		writeFileSync(prepared, "fixture");
		mkdirSync(destination);
		throws(() => scan.replacePreparedHashFile(prepared, destination),
			(error: unknown) => error instanceof scan.ScanError && error.code === "hash_sync_file_invalid");
		strictEqual(readFileSync(prepared, "utf8"), "fixture");
		deepStrictEqual(readdirSync(destination), []);
	}) },
	{ name: "a hash sync whose replacement fails leaves no temporary file", run: ({ scan }) => withAllowRepo(async ({ repo }) => {
		// Another process puts a directory at the destination after the sync has looked at it; reading the terms is that moment.
		const scripts = join(repo, "scripts"), file = join(scripts, "private-strings.hashes.json");
		const raced: ResolvedScanBaseline = { ...baseline([]), get terms() { mkdirSync(file, { recursive: true }); return [ELIGIBLE]; } };
		await scan.syncHashes(options(scan, [repo, "--sync-hashes"]), target(repo), raced).then(
			() => { throw new Error("expected_replacement_failure"); },
			(error: unknown) => { ok(error instanceof scan.ScanError); strictEqual(error.code, "hash_sync_file_invalid"); });
		deepStrictEqual(readdirSync(scripts), ["private-strings.hashes.json"]);
	}) },
	{ name: "sync-rejects-invalid-and-linked-existing-hash-files-without-overwrite", run: ({ scan }) => withAllowRepo(async ({ dir, repo }) => {
		// Given: malformed existing hash files, then a symlink at the destination.
		const scripts = join(repo, "scripts"), file = join(scripts, "private-strings.hashes.json");
		mkdirSync(scripts);
		const input = options(scan, [repo, "--sync-hashes"]), selected = target(repo);
		for (const bytes of ["{", JSON.stringify({ salt: "wrong", hashes: [] }), JSON.stringify({ salt: HASH_SALT, hashes: ["not-a-hash"] })]) {
			writeFileSync(file, bytes);
			// When / Then: append and prune both fail closed and leave original bytes.
			for (const prune of [false, true]) {
				let failed = false;
				try { await scan.syncHashes({ ...input, prune }, selected, baseline([ELIGIBLE])); }
				catch { failed = true; }
				strictEqual(failed, true);
				strictEqual(readFileSync(file, "utf8"), bytes);
			}
		}
		const outside = join(dir, "outside");
		writeFileSync(outside, "untouched");
		// Use a second repository-shaped root so no existing file needs deletion.
		const root = join(dir, "other"); mkdirSync(root); mkdirSync(join(root, "scripts"));
		symlinkSync(outside, join(root, "scripts/private-strings.hashes.json"));
		let rejected = false;
		try { await scan.syncHashes(input, target(root), baseline([ELIGIBLE])); }
		catch (error) { ok(error instanceof scan.ScanError); strictEqual(error.code, "hash_sync_file_invalid"); rejected = true; }
		strictEqual(rejected, true); strictEqual(readFileSync(outside, "utf8"), "untouched");
		deepStrictEqual(readdirSync(join(root, "scripts")), ["private-strings.hashes.json"]);
	} ) },
	{ name: "sync-all-excluded-succeeds-with-zero-hashes-and-no-scan-claim", run: ({ scan }) => withAllowRepo(async ({ dir, repo }) => {
		// Given: only excluded values and both report formats; no scanner may run.
		for (const json of [false, true]) {
			const input = { ...options(scan, [repo, "--sync-hashes", "--prune"]), json };
			const h = harness(scan), printed: string[] = [];
			const code = await scan.runScan(input, { ...h.deps,
				prepare: (selected) => scan.prepareScan(selected, []),
				baseline: () => baseline(EXCLUSIONS.map(([, value]) => value)),
				scan: async () => { throw new Error("unexpected_scan"); }, syncHashes: scan.syncHashes,
				report: (report, selected, result) => scan.reportScan(report, selected, result, (text) => { printed.push(text); }),
			});
			// Then: exit zero means synchronization only; the summary contains counts and no values.
			strictEqual(code, 0); deepStrictEqual(h.errors, []);
			const text = printed.join("");
			for (const [, value] of EXCLUSIONS) ok(!text.toLowerCase().includes(value.toLowerCase()));
			const row = text.trimEnd().split("\n").at(-1) ?? "";
			const summary = JSON.parse(json ? row : row.slice("SECURITY_SCAN_SUMMARY ".length));
			strictEqual(summary.didScan, false); strictEqual(summary.sync.exportedHashes, 0);
			strictEqual(summary.sync.excluded.automatic, 2); strictEqual(summary.sync.excluded.loopback, 3);
			strictEqual(summary.sync.excluded.publicGithub, 3);
			deepStrictEqual(JSON.parse(readFileSync(join(repo, "scripts/private-strings.hashes.json"), "utf8")).hashes, []);
		}
		// --out is the report, never the hash file, and still uses exclusive creation.
		const out = join(dir, "report.json"), input = options(scan, [repo, "--sync-hashes", "--json", "--out", out]);
		const result = await scan.syncHashes(input, scan.prepareScan(input, []), baseline([ELIGIBLE]));
		const report = { status: "complete", didScan: false, source: "legacy-list", revision: null,
			freshness: "unchecked_offline", counts: result.counts, error: null, probe: null } as const;
		scan.reportScan(report, input, result);
		strictEqual(JSON.parse(readFileSync(out, "utf8")).sync.exportedHashes, 1);
		throws(() => scan.reportScan(report, input, result));
	} ) },
];
