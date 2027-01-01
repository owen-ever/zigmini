import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import type * as GcModule from "../../src/gc.ts";
import type { GcDeps, GcEntry, GcRoots, RpcUnit } from "../../src/gc.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type { Trash } from "../../src/housekeeping/trash.ts";
import { AgentFileStore, agentTrashEntry } from "../../src/agent/files.ts";
import { BASE } from "./agent-files.guards.ts";

// Mutation guard tests for improvement 66 (src/gc.ts). They take the module as a parameter so the mutation run can execute
// them against a mutated copy of src/. Ages are literal milliseconds so a mutated constant in the module shows.

export type Modules = typeof GcModule;

const FILE = "src/gc.ts";
const COLLECTORS = "src/housekeeping/collectors";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: `${COLLECTORS}/shared.ts`, anchor: "export const DAY_MS", lines: 5 },
	{ file: "src/agent/files.ts", anchor: "export function agentTrashTimestamp" },
	...["export function inside", "function guarded", "export function linkTarget", "export function asked"].map((anchor) => ({ file: `${COLLECTORS}/shared.ts`, anchor })),
	{ file: `${COLLECTORS}/db-backup.ts`, anchor: "export function backupCandidates" },
	{ file: `${COLLECTORS}/omo-version.ts`, anchor: "export async function omoCandidates" },
	{ file: FILE, anchor: "pinnedOmo:", lines: 1 },
	...["function unescaped", "export function openChildren", "export async function openIn("].map((anchor) => ({ file: FILE, anchor })),
	{ file: `${COLLECTORS}/update-file.ts`, anchor: "export function updateCandidates" },
	{ file: `${COLLECTORS}/update-file.ts`, anchor: "function runningPackages" },
	{ file: "src/update/state.ts", anchor: "export function updateRunning" },
	{ file: `${COLLECTORS}/agent-trash.ts`, anchor: "export function agentTrashCandidates" },
	{ file: `${COLLECTORS}/temp-dir.ts`, anchor: "export async function tempCandidates" },
	{ file: `${COLLECTORS}/rpc-daemon.ts`, anchor: "export async function daemonCandidates" },
	...["export async function findCandidates", "export async function report", "export function parseSelection", "export async function clean"].map((anchor) => ({ file: FILE, anchor })),
	...["export function parseRpcUnits", "export class SilentDaemons {"].map((anchor) => ({ file: `${COLLECTORS}/rpc-daemon.ts`, anchor })),
];

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const HOME = "/qa/home";
export const ROOTS: GcRoots = { kind: "npm", home: HOME, backups: `${HOME}/data/backups`, omo: `${HOME}/omo`, update: `${HOME}/update`, tmp: `${HOME}/tmp`, agents: `${HOME}/agents` };

/** How often each input was read; `list` and `readText` keep the paths. */
export interface Calls { commands: number; openIn: number; rpcUnits: number; readonly list: string[]; readonly readText: string[] }
export interface Fake extends GcDeps { readonly removed: string[]; readonly terminated: number[]; readonly sized: string[]; readonly calls: Calls }

export function fakeDeps(world: {
	dirs?: Record<string, GcEntry[]>; links?: Record<string, string>; texts?: Record<string, string>; commands?: readonly string[] | null;
	/** Names of the folders a process holds open, or null when lsof failed. */
	open?: readonly string[] | null; units?: readonly RpcUnit[] | null; failRemove?: string; pinned?: string;
}): Fake {
	const removed: string[] = [];
	const terminated: number[] = [];
	const sized: string[] = [];
	const calls: Calls = { commands: 0, openIn: 0, rpcUnits: 0, list: [], readText: [] };
	return {
		removed, terminated, sized, calls,
		now: () => NOW,
		pinnedOmo: world.pinned ?? "9.9.9",
		list: (dir) => { calls.list.push(dir); return world.dirs?.[dir] ?? null; },
		size: (path) => { sized.push(path); return 4096; },
		readlink: (path) => world.links?.[path] ?? null,
		readText: (path) => { calls.readText.push(path); return world.texts?.[path] ?? null; },
		commands: () => { calls.commands++; return world.commands === undefined ? [] : world.commands; },
		openIn: () => { calls.openIn++; return world.open === null ? null : new Set(world.open); },
		rpcUnits: () => { calls.rpcUnits++; return world.units === undefined ? [] : world.units; },
		remove: (path) => { if (path === world.failRemove) throw new Error("busy"); removed.push(path); },
		terminate: (pid) => { terminated.push(pid); },
		gitWork: { registered: async () => [], prune: async () => true },
	};
}

/** Stands in for the macOS Trash: moves into `bin` inside the test's temp root, so no test touches the operator's Trash. */
export function fakeTrash(bin: string): Trash {
	let moved = 0;
	return async (path) => {
		mkdirSync(bin, { recursive: true });
		renameSync(path, join(bin, `${moved++}-${basename(path)}`));
		return { ok: true, method: "trash" };
	};
}

const file = (name: string, ageMs: number): GcEntry => ({ name, type: "file", mtimeMs: NOW - ageMs });
const dir = (name: string, ageMs: number): GcEntry => ({ name, type: "dir", mtimeMs: NOW - ageMs });
const targets = (list: readonly { target: string }[]) => list.map((c) => c.target).sort();

function backups(count: number, ageMs: (index: number) => number): GcEntry[] {
	return Array.from({ length: count }, (_, i) => file(`predeploy-${String(i).padStart(2, "0")}.sqlite`, ageMs(i)));
}

async function omoWorld(m: Modules, extra: Parameters<typeof fakeDeps>[0] = {}) {
	const deps = fakeDeps({
		dirs: { [ROOTS.omo]: [{ name: "current", type: "link", mtimeMs: NOW }, dir("5.1.30-zgw", 1 * DAY), dir("5.1.19-zgw", 3 * DAY),
			dir("5.1.10-zgw", 9 * DAY), dir("5.1.10", 20 * DAY), dir("5.0.1", 30 * DAY), dir(".prior-beta10", 40 * DAY), file("notes.txt", 40 * DAY)] },
		links: { [`${ROOTS.omo}/current`]: "5.1.30-zgw" },
		...extra,
	});
	return { deps, found: await m.omoCandidates(ROOTS, deps) };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug1025-a-temp-candidate-names-the-repositories-to-prune", run: async (m) => {
		const found: Record<string, readonly string[] | null> = { "zgw-kept": null, "zgw-plain": [], "zgw-worktree": ["/r"] };
		const fake = fakeDeps({ dirs: { [ROOTS.tmp]: Object.keys(found).map((name) => dir(name, 8 * DAY)) } });
		const listed = await m.tempCandidates(ROOTS, { ...fake, gitWork: { ...fake.gitWork, registered: async (path) => found[basename(path)]! } });
		deepStrictEqual(listed.map((c) => [basename(c.target), c.repos]), [["zgw-plain", undefined], ["zgw-worktree", ["/r"]]]);
		deepStrictEqual("repos" in listed[0]!, false);
	} },
	...[0, 30 * DAY, 30 * DAY + 60_000].map((elapsed) => ({
		name: `agent-trash-writer-round-trip-age-${elapsed}`,
		run(m: Modules) {
			// Given an old agent folder whose mtime survives the real trash rename.
			const home = mkdtempSync(join(tmpdir(), "zgw-gc-trash-"));
			try {
				const store = new AgentFileStore({ ZIGMINI_HOME: home });
				const id = store.create(BASE);
				const old = (Date.now() - 40 * DAY) / 1000;
				utimesSync(join(store.root, id), old, old);
				const entry = store.trash(id);
				const deletedAt = Date.parse(entry.slice(id.length + 1));
				ok(Number.isFinite(deletedAt));
				const real = m.systemGcDeps(join(import.meta.dir, "../.."), {}, fakeTrash(join(home, "Trash")));
				// When GC observes the real writer's name at each retention boundary.
				const found = m.agentTrashCandidates({ ...ROOTS, agents: store.root }, {
					...real, now: () => deletedAt + elapsed,
				});
				// Then deletion time wins over the old folder mtime.
				deepStrictEqual(targets(found), elapsed > 30 * DAY ? [join(store.root, ".trash", entry)] : []);
				if (elapsed > 30 * DAY) strictEqual(found[0]?.ageMs, elapsed);
			} finally {
				rmSync(home, { recursive: true, force: true });
			}
		},
	})),
	{ name: "agent-trash-name-timestamp-boundary-and-mtime-fallback", run: (m) => {
		const trash = `${ROOTS.agents}/.trash`;
		const now = NOW;
		const namedRecent = agentTrashEntry("aaaaaaaa", new Date(now - (29 * DAY + 23 * 60 * 60 * 1000)).toISOString());
		const namedOld = agentTrashEntry("bbbbbbbb", new Date(now - (30 * DAY + 60_000)).toISOString());
		const found = m.agentTrashCandidates(ROOTS, fakeDeps({ dirs: { [trash]: [dir(namedRecent, 90 * DAY), dir(namedOld, DAY), dir("legacy-entry", 30 * DAY + 60_000), file("not-a-folder", 90 * DAY)] } }));
		deepStrictEqual(targets(found), [`${trash}/${namedOld}`, `${trash}/legacy-entry`].sort());
		strictEqual(found.find((candidate) => candidate.target.endsWith(namedOld))!.ageMs, 30 * DAY + 60_000);
		deepStrictEqual(m.agentTrashCandidates(ROOTS, fakeDeps({})), []);
	} },
	{ name: "agent-trash-is-npm-only-and-pick-cleaned", run: async (m) => {
		const trash = `${ROOTS.agents}/.trash`;
		const old = dir(agentTrashEntry("cccccccc", "2026-09-01T00:00:00.000Z"), DAY);
		const world = { dirs: { [trash]: [old] } };
		const checkout = fakeDeps(world);
		deepStrictEqual((await m.report({ ...ROOTS, kind: "checkout" }, checkout)).counts["agent-trash"], 0);
		deepStrictEqual(checkout.removed, []);
		const npm = fakeDeps(world);
		const listed = await m.report(ROOTS, npm);
		strictEqual(listed.counts["agent-trash"], 1);
		const selection = m.parseSelection({ kinds: ["agent-trash"] });
		ok(selection);
		const cleaned = await m.clean(ROOTS, npm, selection);
		deepStrictEqual(cleaned.cleaned.map((candidate) => candidate.kind), ["agent-trash"]);
		deepStrictEqual(npm.removed, [`${trash}/${old.name}`]);
	} },
	{ name: "backups-keep-the-newest-ten-and-thirty-days", run: (m) => {
		const old = fakeDeps({ dirs: { [ROOTS.backups]: [...backups(15, (i) => (40 + i) * DAY), file("notes.txt", 90 * DAY), dir("old.sqlite", 90 * DAY)] } });
		deepStrictEqual(targets(m.backupCandidates(ROOTS, old)), [10, 11, 12, 13, 14].map((i) => `${ROOTS.backups}/predeploy-${i}.sqlite`));
		const eleven = fakeDeps({ dirs: { [ROOTS.backups]: backups(11, (i) => (40 + i) * DAY) } });
		deepStrictEqual(targets(m.backupCandidates(ROOTS, eleven)), [`${ROOTS.backups}/predeploy-10.sqlite`]);
		const recent = fakeDeps({ dirs: { [ROOTS.backups]: backups(15, (i) => i * DAY) } });
		deepStrictEqual(m.backupCandidates(ROOTS, recent), []);
		const edge = fakeDeps({ dirs: { [ROOTS.backups]: [...backups(10, () => DAY), file("edge.sqlite", 30 * DAY), file("past.sqlite", 30 * DAY + 1)] } });
		const found = m.backupCandidates(ROOTS, edge);
		deepStrictEqual(targets(found), [`${ROOTS.backups}/past.sqlite`]);
		strictEqual(found[0]!.ageMs, 30 * DAY + 1);
		strictEqual(found[0]!.id, `db-backup:${ROOTS.backups}/past.sqlite`);
		deepStrictEqual(m.backupCandidates(ROOTS, fakeDeps({})), []);
	} },
	{ name: "omo-folders-spare-current-previous-and-running", run: async (m) => {
		const recorded = await omoWorld(m, { texts: { [`${ROOTS.update}/prev-engine`]: "5.1.10-zgw\n" }, commands: [`bun ${ROOTS.omo}/5.0.1/node_modules/x/cli.js`] });
		deepStrictEqual(targets(recorded.found), [`${ROOTS.omo}/5.1.10`, `${ROOTS.omo}/5.1.19-zgw`]);
		strictEqual(recorded.found.find((c) => c.target.endsWith("5.1.10"))!.ageMs, 20 * DAY);
		const newestOther = await omoWorld(m);
		deepStrictEqual(targets(newestOther.found), [`${ROOTS.omo}/5.0.1`, `${ROOTS.omo}/5.1.10`, `${ROOTS.omo}/5.1.10-zgw`]);
		const prefix = await omoWorld(m, { commands: [`bun ${ROOTS.omo}/5.1.10-zgwx/cli.js`] });
		strictEqual(prefix.found.length, 3);
		deepStrictEqual((await omoWorld(m, { commands: null })).found, []);
		deepStrictEqual((await omoWorld(m, { links: {} })).found, []);
		deepStrictEqual((await omoWorld(m, { dirs: {} })).found, [], "a readable current link is not enough if the engine directory cannot be listed");
	} },
	{ name: "omo-keeps-the-running-and-the-previous-engine-whatever-kind-of-name-they-have", run: async (m) => {
		// 0.0.1-beta is newer than 5.1.188-zgw although it sorts lower: only the link and the record count.
		const names = ["0.0.1-beta", "5.1.188-zgw", "5.1.79-zgw.24"];
		for (const [current, previous, listed] of [["0.0.1-beta", "5.1.188-zgw", "5.1.79-zgw.24"], ["0.0.1-beta", "5.1.79-zgw.24", "5.1.188-zgw"], ["5.1.188-zgw", "0.0.1-beta", "5.1.79-zgw.24"]] as const) {
			const { found } = await omoWorld(m, { pinned: "5.1.188", dirs: { [ROOTS.omo]: names.map((name) => dir(name, DAY)) },
				links: { [`${ROOTS.omo}/current`]: current }, texts: { [`${ROOTS.update}/prev-engine`]: `${previous}\n` } });
			deepStrictEqual(targets(found), [`${ROOTS.omo}/${listed}`]);
		}
	} },
	{ name: "omo-never-lists-the-pinned-stock-folder", run: async (m) => {
		// Bug 722: the next engine build starts from the stock folder of the pinned version.
		const { found } = await omoWorld(m, { pinned: "5.1.10", texts: { [`${ROOTS.update}/prev-engine`]: "5.1.19-zgw\n" } });
		deepStrictEqual(targets(found), [`${ROOTS.omo}/5.0.1`, `${ROOTS.omo}/5.1.10-zgw`]);
	} },
	{ name: "omo-pinned-stock-folder-does-not-stand-in-for-the-previous-engine", run: async (m) => {
		// Bug 722: without a record, the newest other folder is the previous engine, even when the stock folder is newer.
		const { found } = await omoWorld(m, { pinned: "5.1.30",
			dirs: { [ROOTS.omo]: [dir("5.1.30-zgw", 1 * DAY), dir("5.1.30", DAY / 2), dir("5.1.19-zgw", 3 * DAY), dir("5.0.1", 30 * DAY)] } });
		deepStrictEqual(targets(found), [`${ROOTS.omo}/5.0.1`]);
	} },
	{ name: "omo-pin-comes-from-the-package-compat-file", run: (m) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-gc-pin-"));
		try {
			mkdirSync(join(root, "src/engine"), { recursive: true });
			writeFileSync(join(root, "src/engine/compat.json"), JSON.stringify({ omo: "9.8.7" }));
			strictEqual(m.systemGcDeps(root, {}, fakeTrash(join(root, "Trash"))).pinnedOmo, "9.8.7");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
	{ name: "current-link-must-name-a-direct-child", run: (m) => {
		const link = `${ROOTS.omo}/current`;
		const read = (target: string) => m.linkTarget(ROOTS.omo, link, { readlink: () => target });
		strictEqual(read("5.1.30-zgw"), "5.1.30-zgw");
		strictEqual(read(`${ROOTS.omo}/5.1.30-zgw`), "5.1.30-zgw");
		strictEqual(read("../elsewhere"), null);
		strictEqual(read("a/b"), null);
		strictEqual(read("."), null);
		strictEqual(read("/other/omo/5.1.30-zgw"), null);
		strictEqual(m.linkTarget(ROOTS.omo, link, { readlink: () => null }), null);
	} },
	{ name: "update-files-only-old-logs-and-requests", run: (m) => {
		const deps = fakeDeps({ dirs: { [ROOTS.update]: [file("update-1.log", 8 * DAY), file("request.json", 8 * DAY), file("request-2.json", 8 * DAY),
			file("edge.log", 7 * DAY), file("past.log", 7 * DAY + 1), file("prev-0.7.0.tgz", 90 * DAY), file("prev-engine", 90 * DAY), dir("old.log", 90 * DAY)] } });
		const found = m.updateCandidates(ROOTS, deps);
		deepStrictEqual(targets(found), ["past.log", "request-2.json", "request.json", "update-1.log"].map((n) => `${ROOTS.update}/${n}`));
		strictEqual(found.find((c) => c.target.endsWith("past.log"))!.ageMs, 7 * DAY + 1);
		deepStrictEqual(m.updateCandidates(ROOTS, fakeDeps({})), []);
	} },
	{ name: "update-packages-target-and-all-but-the-newest-prev", run: (m) => {
		// Given packages of finished updates: target packages of any age and three prev packages, the newest not listed first.
		const u = (name: string) => `${ROOTS.update}/${name}`;
		const deps = fakeDeps({
			dirs: { [ROOTS.update]: [file("prev-2.6.0-beta.tgz", 30 * DAY), file("prev-2.6.1-beta.tgz", 2 * DAY), file("prev-2.5.0-beta.tgz", 60 * DAY),
				file("target-2.6.1-beta.tgz", 30 * DAY), file("target-2.6.2-beta.tgz", 60_000), dir("prev-9.9.9.tgz", 0), file("prev-engine", 0), file("update-1.log", DAY)] },
			texts: { [u("state.json")]: JSON.stringify({ id: "u1", from: "2.6.1-beta", to: "2.6.2-beta", phase: "done", at: new Date(NOW - 60_000).toISOString(),
				result: { ok: true, rolledBack: false, from: "2.6.1-beta", to: "2.6.2-beta", logPath: "", message: "", omo: "ready", finishedAt: new Date(NOW - 60_000).toISOString() } }) },
		});
		// When the update folder is listed.
		const found = m.updateCandidates(ROOTS, deps);
		// Then every target package and every prev package but the newest file is a candidate.
		deepStrictEqual(targets(found), ["prev-2.5.0-beta.tgz", "prev-2.6.0-beta.tgz", "target-2.6.1-beta.tgz", "target-2.6.2-beta.tgz"].map(u));
		strictEqual(found.find((c) => c.target === u("target-2.6.2-beta.tgz"))!.ageMs, 60_000);
		const reason = (name: string) => found.find((c) => c.target === u(name))!.reason;
		ok(reason("prev-2.5.0-beta.tgz") !== "" && reason("target-2.6.1-beta.tgz") !== "" && reason("prev-2.5.0-beta.tgz") !== reason("target-2.6.1-beta.tgz"));
		const log = m.updateCandidates(ROOTS, fakeDeps({ dirs: { [ROOTS.update]: [file("old.log", 8 * DAY)] } }))[0]!.reason;
		ok(log !== reason("prev-2.5.0-beta.tgz") && log !== reason("target-2.6.1-beta.tgz"));
		// And a lone prev package is the newest, so it stays.
		deepStrictEqual(m.updateCandidates(ROOTS, fakeDeps({ dirs: { [ROOTS.update]: [file("prev-2.6.1-beta.tgz", 90 * DAY)] } })), []);
	} },
	{ name: "update-packages-of-a-running-update-are-kept", run: (m) => {
		const u = (name: string) => `${ROOTS.update}/${name}`;
		const entries = [file("prev-2.6.1-beta.tgz", DAY), file("prev-2.6.2-beta.tgz", 5 * DAY), file("prev-2.5.0-beta.tgz", 9 * DAY),
			file("target-2.7.0-beta.tgz", 60_000), file("target-2.6.2-beta.tgz", 9 * DAY)];
		const state = (atAgoMs: number, result: unknown) => JSON.stringify({ id: "u2", from: "2.6.2-beta", to: "2.7.0-beta", phase: result === null ? "install" : "done",
			at: new Date(NOW - atAgoMs).toISOString(), result });
		const names = (text: string | undefined) => targets(m.updateCandidates(ROOTS, fakeDeps({ dirs: { [ROOTS.update]: entries }, texts: text === undefined ? {} : { [u("state.json")]: text } })));
		const finished = { ok: true, rolledBack: false, from: "2.6.2-beta", to: "2.7.0-beta", logPath: "", message: "", omo: "ready", finishedAt: new Date(NOW).toISOString() };
		// Given an update from 2.6.2-beta to 2.7.0-beta whose state moved within the stale limit (20 minutes):
		// its prev-2.6.2-beta.tgz (not the newest prev) and target-2.7.0-beta.tgz stay; older ones are candidates.
		const running = ["prev-2.5.0-beta.tgz", "target-2.6.2-beta.tgz"].map(u);
		deepStrictEqual(names(state(0, null)), running);
		deepStrictEqual(names(state(20 * 60_000 - 1, null)), running);
		// When the update is stale, finished, unreadable or never recorded, only the newest prev stays.
		const idle = ["prev-2.5.0-beta.tgz", "prev-2.6.2-beta.tgz", "target-2.6.2-beta.tgz", "target-2.7.0-beta.tgz"].map(u);
		deepStrictEqual(names(state(20 * 60_000, null)), idle);
		deepStrictEqual(names(state(0, finished)), idle);
		deepStrictEqual(names("{"), idle);
		deepStrictEqual(names(undefined), idle);
	} },
	{ name: "temp-dirs-old-unused-and-named-by-no-process", run: async (m) => {
		const t = (name: string) => `${ROOTS.tmp}/${name}`;
		const deps = fakeDeps({
			dirs: { [ROOTS.tmp]: [dir("zgw-a", 8 * DAY), dir("zigmini-b", 8 * DAY), dir("zgw-open", 8 * DAY),
				dir("zgw-named", 8 * DAY), dir("zgw-edge", 7 * DAY), dir("zgw-past", 7 * DAY + 1), dir("other-c", 90 * DAY), file("zgw-file", 90 * DAY)] },
			open: ["zgw-open"],
			commands: [`bun ${t("zgw-named")}/server.ts`],
		});
		const found = await m.tempCandidates(ROOTS, deps);
		deepStrictEqual(targets(found), [t("zgw-a"), t("zgw-past"), t("zigmini-b")]);
		strictEqual(found.find((c) => c.target === t("zgw-a"))!.ageMs, 8 * DAY);
		strictEqual(deps.calls.openIn, 1, "one lsof run for every folder");
		deepStrictEqual(await m.tempCandidates(ROOTS, fakeDeps({ dirs: { [ROOTS.tmp]: [dir("zgw-a", 8 * DAY)] }, commands: null })), []);
		deepStrictEqual(await m.tempCandidates(ROOTS, fakeDeps({ dirs: { [ROOTS.tmp]: [dir("zgw-a", 8 * DAY)] }, open: null })), [], "a failed lsof never reads as not used");
		const fresh = fakeDeps({ dirs: { [ROOTS.tmp]: [dir("zgw-new", DAY)] } });
		deepStrictEqual(await m.tempCandidates(ROOTS, fresh), []);
		deepStrictEqual([fresh.calls.commands, fresh.calls.openIn], [0, 0], "no ps and no lsof when no folder is old enough");
	} },
	{ name: "bug896-each-rule-weighs-only-the-asked-target-and-keeps-its-ranking", run: async (m) => {
		const t = (root: string, name: string) => `${root}/${name}`;
		const trash = `${ROOTS.agents}/.trash`;
		const deps = fakeDeps({ dirs: { [ROOTS.backups]: backups(13, (i) => (40 + i) * DAY), [ROOTS.update]: [file("a.log", 9 * DAY), file("b.log", 9 * DAY), file("prev-1.tgz", 9 * DAY), file("prev-2.tgz", 8 * DAY)],
			[ROOTS.tmp]: [dir("zgw-a", 9 * DAY), dir("zgw-b", 9 * DAY)], [trash]: [dir("one", 40 * DAY), dir("two", 40 * DAY)] } });
		deepStrictEqual(targets(m.backupCandidates(ROOTS, deps, t(ROOTS.backups, "predeploy-11.sqlite"))), [t(ROOTS.backups, "predeploy-11.sqlite")]);
		deepStrictEqual(m.backupCandidates(ROOTS, deps, t(ROOTS.backups, "predeploy-09.sqlite")), [], "still one of the newest ten");
		deepStrictEqual(targets(m.updateCandidates(ROOTS, deps, t(ROOTS.update, "b.log"))), [t(ROOTS.update, "b.log")]);
		deepStrictEqual(m.updateCandidates(ROOTS, deps, t(ROOTS.update, "prev-2.tgz")), [], "still the newest saved package");
		deepStrictEqual(targets(m.agentTrashCandidates(ROOTS, deps, t(trash, "two"))), [t(trash, "two")]);
		deepStrictEqual(targets(await m.tempCandidates(ROOTS, deps, t(ROOTS.tmp, "zgw-b"))), [t(ROOTS.tmp, "zgw-b")]);
		strictEqual(deps.calls.openIn, 1);
		deepStrictEqual(await m.tempCandidates(ROOTS, deps, t(ROOTS.tmp, "zgw-gone")), []);
		strictEqual(deps.calls.openIn, 1, "a folder that is gone needs no lsof");
		const omo = (await omoWorld(m)).deps;
		deepStrictEqual(targets(await m.omoCandidates(ROOTS, omo, undefined, t(ROOTS.omo, "5.0.1"))), [t(ROOTS.omo, "5.0.1")]);
		deepStrictEqual(await m.omoCandidates(ROOTS, omo, undefined, t(ROOTS.omo, "5.1.19-zgw")), [], "still the previous engine");
	} },
	{ name: "bug896-lsof-names-become-the-direct-children-in-use", run: (m) => {
		const names = (lines: readonly string[], dirs: readonly string[] = ["/var/T", "/private/var/T"]) => [...m.openChildren(lines.join("\n"), dirs)].sort();
		// The child itself (a working directory) and anything below it count, under the given folder and under its real path.
		deepStrictEqual(names(["p10", "fcwd", "n/private/var/T/zgw-a", "f3", "n/var/T/zgw-b/deep/held"]), ["zgw-a", "zgw-b"]);
		deepStrictEqual(names(["n/private/var/T/zgw-ab/x"]), ["zgw-ab"], "a longer name says nothing about zgw-a");
		deepStrictEqual(names(["n/var/T2/zgw-a/x", "n/x/var/T/zgw-a/x", "n/var/T", "nlocalhost:/var/T/zgw-a", "c/var/T/zgw-a", "/var/T/zgw-a", "n->0x1", ""]), []);
		// lsof escapes the bytes it cannot print in its locale, control characters, and a backslash in every locale.
		deepStrictEqual(names(["n/var/T/zgw-\\xed\\x95\\x9c\\xea\\xb8\\x80 a/held"]), ["zgw-한글 a"]);
		deepStrictEqual(names(["n/var/T/zgw-한글/held"]), ["zgw-한글"]);
		deepStrictEqual(names(["n/var/T/zgw-back\\\\x41\\tb/held"]), ["zgw-back\\x41\tb"], "an escaped backslash does not start another escape");
		deepStrictEqual(names(["n/\\xed\\x95\\x9c/zgw-a/held"], ["/한"]), ["zgw-a"]);
	} },
	{ name: "bug896-one-lsof-run-answers-for-the-folder-and-a-failed-one-answers-nothing", run: async (m) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-gc-lsof-"));
		try {
			const real = join(root, "real"), link = join(root, "link");
			mkdirSync(real);
			symlinkSync(real, link);
			// Given an lsof that prints one name under the folder's real path and one under the path the caller gives.
			let runs = 0;
			const lsof = (code: number) => async () => { runs++; return { code, out: `p1\nn${realpathSync(real)}/zgw-a/x\nn${link}/zgw-b\n` }; };
			deepStrictEqual([...(await m.openIn(`${link}/`, lsof(0)))!].sort(), ["zgw-a", "zgw-b"], "$TMPDIR ends in a slash");
			strictEqual(runs, 1);
			strictEqual(await m.openIn(join(root, "gone"), lsof(0)), null, "a folder without a real path");
			// When lsof fails, what it printed until then is no answer.
			strictEqual(await m.openIn(link, lsof(1)), null);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
	{ name: "daemons-only-stop-verdicts-with-pids", run: async (m) => {
		const deps = fakeDeps({ units: [
			{ version: "5.1.10-zgw", verdict: "stop", pids: [700, 701], ageMs: 6 * DAY, rssKb: 3000 },
			{ version: "5.1.19-zgw", verdict: "live-client", pids: [800], ageMs: DAY, rssKb: 10 },
			{ version: "5.1.30-zgw", verdict: "current-version", pids: [900], ageMs: DAY, rssKb: 10 },
			{ version: "5.0.1", verdict: "stop", pids: [], ageMs: DAY, rssKb: 10 },
			{ version: "5.1.48-zgw", verdict: "stuck", pids: [950], ageMs: DAY, rssKb: 10 },
			{ version: "5.1.51-zgw", verdict: "work-unknown", pids: [960], ageMs: DAY, rssKb: 10 },
		] });
		const found = await m.daemonCandidates(deps);
		deepStrictEqual(found.map(({ id }) => id), ["rpc-daemon:5.1.10-zgw:700", "rpc-daemon:5.1.48-zgw:950"]);
		const { reason, ...rest } = found[0]!;
		deepStrictEqual([reason, found[1]!.reason].map((text) => /hangs|멈춘/.test(text)), [false, true], "the operator learns which daemon hung");
		ok(reason.length > 0);
		deepStrictEqual(rest, { id: "rpc-daemon:5.1.10-zgw:700", kind: "rpc-daemon", target: "5.1.10-zgw pid 700,701", ageMs: 6 * DAY, bytes: 3000 * 1024, pids: [700, 701] });
		deepStrictEqual(await m.daemonCandidates(fakeDeps({ units: null })), []);
	} },
	{ name: "bugs62-704-a-silent-daemon-is-stuck-only-when-its-engine-hung-at-every-look", run: (m) => {
		const MINUTE = 60_000;
		const unit = (over: Partial<RpcUnit>): RpcUnit => ({ version: "old", verdict: "work-unknown", pids: [700, 701], ageMs: 0, rssKb: 1, ...over });
		/** A look every five minutes: the CPU time of the silent engine, or what the list says instead. */
		const verdicts = (...looks: readonly (number | Partial<RpcUnit> | null)[]) => {
			let now = 5;
			const daemons = new m.SilentDaemons(() => now, 15 * MINUTE);
			return looks.map((seen, i) => {
				now = 5 + i * 5 * MINUTE;
				const units = daemons.look(seen === null ? null : [unit({ ageMs: i * 5 * MINUTE, ...(typeof seen === "number" ? { engineCpuMs: seen } : seen) })]);
				return units === null ? "unread" : units[0]!.verdict === "work-unknown" ? "kept" : units[0]!.verdict;
			}).join(" ");
		};
		strictEqual(verdicts(900, 900, 900, 950, 950), "kept kept kept stuck stuck", "frozen");
		strictEqual(verdicts(900, 900, 900, 951, 951, 951, 951), "kept kept kept kept kept kept stuck", "it worked first, and froze later");
		strictEqual(verdicts(0, 5 * MINUTE, 10 * MINUTE, 13.5 * MINUTE), "kept kept kept stuck", "an endless loop");
		strictEqual(verdicts(0, 5 * MINUTE, 10 * MINUTE, 13.5 * MINUTE - 1), "kept kept kept kept", "it may work");
		strictEqual(verdicts(900, { verdict: "working" }, 900, 900, 900, 900), "kept working kept kept kept stuck", "it answered once");
		strictEqual(verdicts(900, 900, { engineCpuMs: 900, ageMs: 3 }, 900, 900, 900), "kept kept kept kept kept stuck", "another process with the same number");
		strictEqual(verdicts(900, 800, 800, 800, 800), "kept kept kept kept stuck", "another one again: a CPU time never falls");
		strictEqual(verdicts(900, null, null, 900), "kept unread unread stuck", "a list that cannot be read says nothing");
		strictEqual(verdicts({}, {}, {}, {}, {}), "kept kept kept kept kept", "nothing is known about its engine");
		strictEqual(verdicts(...Array.from({ length: 5 }, () => ({ engineCpuMs: 900, pids: [] }))), "kept kept kept kept kept");
		let now = 0;
		const daemons = new m.SilentDaemons(() => now, 10);
		const two = [unit({ engineCpuMs: 900, ageMs: 8 }), unit({ pids: [800], engineCpuMs: 0, ageMs: 8 })];
		deepStrictEqual(daemons.look(two), two);
		now = 100;
		const later = [two[0]!, unit({ pids: [800], engineCpuMs: 60, ageMs: 8 })];
		// The housekeeping engine reads the list twice in one scan, before it stops a daemon.
		for (let i = 0; i < 2; i++) deepStrictEqual(daemons.look(later), [{ ...two[0]!, verdict: "stuck" }, later[1]]);
	} },
	{ name: "checkout-lists-backups-only-and-report-adds-up", run: async (m) => {
		const world = { dirs: { [ROOTS.backups]: backups(12, () => 40 * DAY), [ROOTS.tmp]: [dir("zgw-a", 9 * DAY)], [ROOTS.update]: [file("a.log", 9 * DAY)] },
			units: [{ version: "5.1.10-zgw", verdict: "stop", pids: [700], ageMs: DAY, rssKb: 1 }] };
		const checkout = fakeDeps(world);
		const listed = await m.report({ ...ROOTS, kind: "checkout" }, checkout);
		deepStrictEqual(listed.counts, { "db-backup": 2, "omo-version": 0, "update-file": 0, "temp-dir": 0, "rpc-daemon": 0, "agent-trash": 0, "agent-file-trash": 0, "agent-drafts": 0 });
		strictEqual(checkout.calls.commands, 0);
		const npm = fakeDeps(world);
		const all = await m.report(ROOTS, npm);
		deepStrictEqual(all.counts, { "db-backup": 2, "omo-version": 0, "update-file": 1, "temp-dir": 1, "rpc-daemon": 1, "agent-trash": 0, "agent-file-trash": 0, "agent-drafts": 0 });
		strictEqual(all.total, 5);
		strictEqual(all.kind, "npm");
		strictEqual(all.bytes, 4 * 4096 + 1024);
		deepStrictEqual(npm.sized.sort(), [`${ROOTS.backups}/predeploy-10.sqlite`, `${ROOTS.backups}/predeploy-11.sqlite`, `${ROOTS.tmp}/zgw-a`, `${ROOTS.update}/a.log`]);
		deepStrictEqual([npm.removed, npm.terminated], [[], []], "listing never cleans");
		const unsized = await m.report({ ...ROOTS, kind: "checkout" }, { ...fakeDeps(world), size: () => null });
		deepStrictEqual([unsized.total, unsized.bytes], [2, 0], "an unreadable size counts as nothing");
	} },
	{ name: "paths-stay-inside-their-root-and-off-protected-folders", run: async (m) => {
		strictEqual(m.inside("/a/b", "/a/b/c"), true);
		strictEqual(m.inside("/a/b", "/a/b"), false);
		strictEqual(m.inside("/a/b", "/a/bc"), false);
		strictEqual(m.inside("/a/b", "/a/b/../c"), false);
		const escape = fakeDeps({ dirs: { [ROOTS.backups]: [...backups(10, () => DAY), file("../../../outside.sqlite", 90 * DAY), file("in.sqlite", 90 * DAY)] } });
		deepStrictEqual(targets(await m.findCandidates(ROOTS, escape)), [`${ROOTS.backups}/in.sqlite`]);
		for (const backupsDir of [`${HOME}/.omo/evidence/backups`, `${HOME}/secrets/backups`]) {
			const roots = { ...ROOTS, backups: backupsDir };
			const deps = fakeDeps({ dirs: { [backupsDir]: [...backups(10, () => DAY), file("x.sqlite", 90 * DAY)] } });
			deepStrictEqual(await m.findCandidates(roots, deps), [], backupsDir);
		}
	} },
	{ name: "clean-acts-only-on-picked-current-candidates", run: async (m) => {
		const world = { dirs: { [ROOTS.backups]: backups(12, () => 40 * DAY), [ROOTS.update]: [file("a.log", 9 * DAY), file("b.log", 9 * DAY)] },
			units: [{ version: "5.1.10-zgw", verdict: "stop", pids: [700, 701], ageMs: DAY, rssKb: 1 }], failRemove: `${ROOTS.update}/b.log` };
		const one = fakeDeps(world);
		const byId = await m.clean(ROOTS, one, { ids: [`db-backup:${ROOTS.backups}/predeploy-11.sqlite`, "db-backup:/etc/passwd"], kinds: [] });
		deepStrictEqual(one.removed, [`${ROOTS.backups}/predeploy-11.sqlite`]);
		deepStrictEqual(byId.missing, ["db-backup:/etc/passwd"]);
		deepStrictEqual([byId.cleaned.length, byId.failed, one.terminated], [1, [], []]);
		const kinds = fakeDeps(world);
		const byKind = await m.clean(ROOTS, kinds, { ids: [], kinds: ["update-file", "rpc-daemon"] });
		deepStrictEqual(kinds.removed, [`${ROOTS.update}/a.log`]);
		deepStrictEqual(kinds.terminated, [700, 701]);
		deepStrictEqual(byKind.failed, [{ id: `update-file:${ROOTS.update}/b.log`, error: "busy" }]);
		deepStrictEqual(byKind.cleaned.map((c) => c.kind).sort(), ["rpc-daemon", "update-file"]);
		deepStrictEqual(byKind.missing, []);
	} },
	{ name: "agent-trash-selection-fails-closed-on-invalid-name-timestamp", run: async (m) => {
		const trash = `${ROOTS.agents}/.trash`;
		const malformed = fakeDeps({ dirs: { [trash]: [dir("agent-invalid-2026-99-99T99:99:99.000Z", 40 * DAY)] } });
		const found = m.agentTrashCandidates(ROOTS, malformed);
		deepStrictEqual(found, []);
		const selected = await m.clean(ROOTS, malformed, { ids: [], kinds: ["agent-trash"] });
		deepStrictEqual(malformed.removed, []);
		deepStrictEqual(selected.failed, []);
	} },
	{ name: "selection-needs-known-kinds-or-string-ids", run: (m) => {
		for (const body of [null, "db-backup", 3, {}, { ids: [] }, { ids: [], kinds: [] }, { ids: "x" }, { kinds: "db-backup" }, { ids: [1] }, { kinds: ["bogus"] }, { ids: ["a"], kinds: ["bogus"] }]) {
			strictEqual(m.parseSelection(body), null, JSON.stringify(body));
		}
		deepStrictEqual(m.parseSelection({ ids: ["a"] }), { ids: ["a"], kinds: [] });
		deepStrictEqual(m.parseSelection({ kinds: ["temp-dir", "rpc-daemon", "agent-trash"] }), { ids: [], kinds: ["temp-dir", "rpc-daemon", "agent-trash"] });
	} },
	{ name: "rpc-listing-is-all-or-nothing", run: (m) => {
		const unit = { version: "5.1.10-zgw", verdict: "stop", pids: [2, 701], ageMs: 5, rssKb: 7, clients: [] };
		deepStrictEqual(m.parseRpcUnits(JSON.stringify([unit])), [{ version: "5.1.10-zgw", verdict: "stop", pids: [2, 701], ageMs: 5, rssKb: 7 }]);
		deepStrictEqual(m.parseRpcUnits("[]"), []);
		deepStrictEqual([5, null].map((engineCpuMs) => m.parseRpcUnits(JSON.stringify([{ ...unit, engineCpuMs }]))![0]!.engineCpuMs), [5, undefined]);
		for (const text of ["not json", "{}", "[null]", JSON.stringify([{ ...unit, pids: [1] }]), JSON.stringify([{ ...unit, pids: [1.5] }]),
			JSON.stringify([{ ...unit, pids: "700" }]), JSON.stringify([{ ...unit, version: 5 }]), JSON.stringify([{ ...unit, verdict: null }]),
			JSON.stringify([{ ...unit, ageMs: "5" }]), JSON.stringify([{ ...unit, rssKb: null }]), JSON.stringify([unit, { ...unit, pids: [0] }])]) {
			strictEqual(m.parseRpcUnits(text), null, text);
		}
	} },
	{ name: "real-files-outside-the-home-are-never-listed-or-removed", run: async (m) => {
		const parent = mkdtempSync(join(tmpdir(), "zgw-gc-guard-"));
		try {
			const home = join(parent, "home");
			const roots: GcRoots = { kind: "npm", home, backups: join(home, "data/backups"), omo: join(home, "omo"), update: join(home, "update"), tmp: join(home, "tmp"), agents: join(home, "agents") };
			const old = (path: string, days: number) => utimesSync(path, (Date.now() - days * DAY) / 1000, (Date.now() - days * DAY) / 1000);
			for (const folder of [roots.backups, roots.omo, roots.update, roots.tmp, join(roots.omo, "5.1.30-zgw"), join(roots.omo, "5.1.19-zgw"), join(roots.omo, "5.0.1"),
				join(roots.tmp, "zgw-old"), join(parent, "zgw-outside")]) mkdirSync(folder, { recursive: true });
			for (let i = 0; i < 12; i++) { writeFileSync(join(roots.backups, `b${i}.sqlite`), "x"); old(join(roots.backups, `b${i}.sqlite`), 40 + i); }
			writeFileSync(join(parent, "outside.sqlite"), "x");
			old(join(parent, "outside.sqlite"), 90);
			symlinkSync("5.1.30-zgw", join(roots.omo, "current"));
			symlinkSync(parent, join(roots.tmp, "zgw-link"));
			writeFileSync(join(roots.update, "prev-engine"), "5.1.19-zgw\n");
			for (const [name, days] of [["prev-1.0.0.tgz", 40], ["prev-1.1.0.tgz", 30], ["target-1.1.0.tgz", 30]] as const) { writeFileSync(join(roots.update, name), "x"); old(join(roots.update, name), days); }
			for (const path of [join(roots.omo, "5.0.1"), join(roots.omo, "5.1.19-zgw"), join(roots.tmp, "zgw-old"), join(parent, "zgw-outside")]) old(path, 30);
			const real = m.systemGcDeps(join(import.meta.dir, "../.."), {}, fakeTrash(join(parent, "Trash")));
			const touched: string[] = [];
			const watch = <A extends unknown[], R>(fn: (path: string, ...rest: A) => R) => (path: string, ...rest: A): R => { touched.push(path); return fn(path, ...rest); };
			const deps: GcDeps = { ...real, list: watch(real.list), size: watch(real.size), readlink: watch(real.readlink), readText: watch(real.readText),
				remove: watch(real.remove), commands: () => [], openIn: watch(() => new Set<string>()), rpcUnits: () => [], terminate: () => { throw new Error("no daemon here"); } };
			const result = await m.clean(roots, deps, { ids: [], kinds: ["db-backup", "omo-version", "temp-dir", "update-file"] });
			deepStrictEqual(result.cleaned.map((c) => relative(home, c.target)).sort(), ["data/backups/b10.sqlite", "data/backups/b11.sqlite", "omo/5.0.1", "tmp/zgw-old",
				"update/prev-1.0.0.tgz", "update/target-1.1.0.tgz"]);
			const outside = touched.filter((path) => !m.inside(home, path));
			deepStrictEqual(outside, [], "every listed, sized, read or removed path is inside the home");
			ok(existsSync(join(parent, "zgw-outside")) && existsSync(join(parent, "outside.sqlite")) && existsSync(join(roots.omo, "5.1.30-zgw")) && existsSync(join(roots.omo, "5.1.19-zgw")));
			strictEqual(readdirSync(roots.backups).length, 10);
			deepStrictEqual(readdirSync(roots.update).sort(), ["prev-1.1.0.tgz", "prev-engine"]);
		} finally {
			rmSync(parent, { recursive: true, force: true });
		}
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "gc.ts")) as Modules;
