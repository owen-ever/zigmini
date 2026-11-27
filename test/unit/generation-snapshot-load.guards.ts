import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as ConsentModule from "../../src/consent/consent.ts";
import type * as GenerationsModule from "../../src/runtime/generations.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

// Bugs 392 and 346: an update runs the slot bridge from a generation snapshot, a copy of the package with only
// SNAPSHOT_ENTRIES (src/runtime/generations.ts). Runtime code that imported a file outside those entries
// (scripts/secret-rules.ts) loaded from the repository checkout, so every test passed, but the snapshot bridge died
// with "Cannot find module" and the 1.1.0-beta.6 update rolled back. These guards make a real snapshot with
// createSnapshot and run the snapshot's own entry files. A temp home without a consent record makes the bridge and the
// gateway stop at the consent gate with exit 0, which they reach only after every static import loaded.
// The mutation run (test/mutation/generation-snapshot-load.test.ts) runs them on mutated copies of the tree.

export interface Modules { readonly snapshots: typeof GenerationsModule; readonly consent: typeof ConsentModule; readonly root: string }

export const load = async (src: string, root: string): Promise<Modules> => ({
	snapshots: await import(join(src, "runtime/generations.ts")),
	consent: await import(join(src, "consent/consent.ts")),
	root,
});

/** Bounds one child run; the verdict is the child's own exit, never a fixed wait. */
const CHILD_LIMIT_MS = 30_000;

interface Snapshot { readonly home: string; readonly dir: string }

/** A temp runtime home (no consent record) with one snapshot of `root` in its generations folder, like an update makes. */
function withSnapshot<T>(m: Modules, run: (snap: Snapshot) => Promise<T>): Promise<T> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-gen-load-")));
	const { dir } = m.snapshots.createSnapshot(m.root, join(home, "generations"), "0.0.0-guard");
	return run({ home, dir }).finally(() => rmSync(home, { recursive: true, force: true }));
}

/** The child environment: the temp home only, no inherited ZGW_* or ZIGMINI_* value. */
function childEnv(home: string): Record<string, string> {
	return { HOME: home, ZIGMINI_HOME: home, PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, TMPDIR: tmpdir(), LANG: "en_US.UTF-8", ...testTrashEnv(join(home, "test-trash")) };
}

async function runEntry(snap: Snapshot, argv: readonly string[]): Promise<{ readonly code: number | null; readonly out: string; readonly err: string }> {
	const proc = Bun.spawn([...argv], { cwd: snap.home, env: childEnv(snap.home), stdin: "ignore", stdout: "pipe", stderr: "pipe",
		timeout: CHILD_LIMIT_MS, killSignal: "SIGKILL" });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	return { code, out, err };
}

/** A service entry run from the snapshot reaches the consent gate: exit 0 and the gate message as its last stderr line. */
async function reachesConsentGate(m: Modules, entry: string): Promise<void> {
	await withSnapshot(m, async (snap) => {
		const file = join(snap.dir, entry);
		ok(existsSync(file), `snapshot misses ${entry}`);
		const run = await runEntry(snap, [process.execPath, file]);
		const expected = m.consent.gateMessage(m.consent.loadNotice().version);
		const last = run.err.trim().split("\n").at(-1) ?? "";
		deepStrictEqual({ code: run.code, gate: last.endsWith(expected) }, { code: 0, gate: true }, `${entry} from the snapshot: ${run.err.slice(-600)}`);
	});
}

/** Bun resolves every import of `entry` from inside the snapshot folder (packages stay external: the package has none). */
async function resolvesInside(snapDir: string, entry: string): Promise<void> {
	const file = join(snapDir, entry);
	ok(existsSync(file), `snapshot misses ${entry}`);
	const result = await Bun.build({ entrypoints: [file], target: "bun", packages: "external", throw: false });
	const outside = result.logs.map((log) => String(log.message ?? log));
	deepStrictEqual({ success: result.success, logs: outside }, { success: true, logs: [] }, `${entry} from the snapshot`);
}

/** The extension files the bridge hands to the engine, read from the snapshot's own bridge.ts. */
function bridgeExtensions(snapDir: string): string[] {
	const text = readFileSync(join(snapDir, "host/omo-bridge/bridge.ts"), "utf8");
	const list = /extensions: \[([^\]]*)\]/.exec(text)?.[1] ?? "";
	return [...list.matchAll(/join\(import\.meta\.dir, "([^"]+)"\)/g)].map((match) => join("host/omo-bridge", match[1]!));
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-bridge-entry-loads-from-a-generation-snapshot", run: (m) => reachesConsentGate(m, "host/omo-bridge/bridge.ts") },
	{ name: "the-gateway-entry-loads-from-a-generation-snapshot", run: (m) => reachesConsentGate(m, "src/main.ts") },
	{ name: "the-bridge-extensions-and-the-git-guard-hook-resolve-inside-a-generation-snapshot", run: async (m) => {
		await withSnapshot(m, async (snap) => {
			const extensions = bridgeExtensions(snap.dir);
			ok(extensions.length > 0, "no extension list in the snapshot bridge.ts");
			for (const entry of [...extensions, "host/git-guard/hook.ts"]) await resolvesInside(snap.dir, entry);
		});
	} },
	// Bug 346: the generation's own launcher, as `<home>/generations/<id>/bin/zigmini scan` ran.
	{ name: "zigmini-scan-loads-from-a-generation-snapshot", run: async (m) => {
		await withSnapshot(m, async (snap) => {
			const run = await runEntry(snap, [join(snap.dir, "bin/zigmini"), "scan", "--help"]);
			strictEqual(run.code, 0, `zigmini scan --help from the snapshot: ${run.err.slice(-600)}`);
			ok(run.out.includes("zigmini scan"), "scan usage missing");
			const version = await runEntry(snap, [join(snap.dir, "bin/zigmini"), "--version"]);
			const expected = (JSON.parse(readFileSync(join(m.root, "package.json"), "utf8")) as { version: string }).version;
			deepStrictEqual({ code: version.code, out: version.out.trim() }, { code: 0, out: expected }, `zigmini --version from the snapshot: ${version.err.slice(-600)}`);
		});
	} },
];

/** Where the mutation run changes code: the snapshot entry list and the security modules the bridge imports. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/runtime/generations.ts", anchor: "export const SNAPSHOT_ENTRIES", lines: 1 },
	{ file: "src/security/repo-scan.ts", anchor: 'from "./secret-rules.ts"', lines: 1 },
	{ file: "src/security/terms.ts", anchor: 'from "./secret-rules.ts"', lines: 1 },
	{ file: "src/security-check.ts", anchor: 'from "./security/secret-rules.ts"', lines: 1 },
];
