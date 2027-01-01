import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DockerDeps } from "../../src/housekeeping/collectors/docker-image.ts";
import type { OrphanDeps, OrphanProcess } from "../../src/housekeeping/collectors/orphan-test-process.ts";
import type { ReconcileItem } from "../../src/housekeeping/collectors/reconcile-work.ts";
import type { GcCandidate, GcContext, GcDeps, GcEntry, GcRoots, GcRule } from "../../src/housekeeping/collectors/shared.ts";
import type { WorktreeDeps, WorkWorktreeDeps } from "../../src/housekeeping/collectors/worktree.ts";
import type { WorkBranch } from "../../src/merge/work-branches.ts";
import type { Candidate } from "../../src/housekeeping/types.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the housekeeping collectors (plan housekeeping todos 3, 4, 6, 7 and 11): the shared gc
// collector factory, orphan test processes, Docker images and build cache, worktrees and the reconcile-work listing.
// Modules come in as a parameter so the mutation run can execute these guards against a mutated copy of src/.

export interface Modules {
	readonly shared: typeof import("../../src/housekeeping/collectors/shared.ts");
	readonly orphan: typeof import("../../src/housekeeping/collectors/orphan-test-process.ts");
	readonly docker: typeof import("../../src/housekeeping/collectors/docker-image.ts");
	readonly cache: typeof import("../../src/housekeeping/collectors/docker-build-cache.ts");
	readonly worktree: typeof import("../../src/housekeeping/collectors/worktree.ts");
	readonly reconcile: typeof import("../../src/housekeeping/collectors/reconcile-work.ts");
	readonly fileTrash: typeof import("../../src/housekeeping/collectors/agent-file-trash.ts");
	readonly drafts: typeof import("../../src/housekeeping/collectors/agent-drafts.ts");
	readonly files: typeof import("../../src/agent/files.ts");
	readonly branches: typeof import("../../src/merge/work-branches.ts");
}

const C = "src/housekeeping/collectors";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export async function sized", "export function toCandidate", "export function gcCollector"].map((anchor) => ({ file: `${C}/shared.ts`, anchor })),
	...["export function tempPaths", "function pidOf", "export const orphanTestProcess", "export function parseProcesses", "export function parseLaunchctlPid"]
		.map((anchor) => ({ file: `${C}/orphan-test-process.ts`, anchor })),
	...["export function parseDockerSize", "export function jsonLines", "export async function dockerUsable", "async function images(", "function created(", "export const dockerImage"]
		.map((anchor) => ({ file: `${C}/docker-image.ts`, anchor })),
	{ file: `${C}/docker-build-cache.ts`, anchor: "export const dockerBuildCache" },
	...["function within(", "function parse(", "async function worktrees(", "export function remoteTarget", "async function merged(", "export async function unsaved(", "async function cleanAndUnused(", "async function output(", "export function systemGit(",
		"function unfinishedInside(", "async function judge(", "export const worktree:", "function strings(", "function workDetails(", "async function judgeWork(", "export const workWorktree:"]
		.map((anchor) => ({ file: `${C}/worktree.ts`, anchor })),
	...["export function shortBranch", "export class WorkBranches"].map((anchor) => ({ file: "src/merge/work-branches.ts", anchor })),
	...["export function reconcileWorkId", "export const reconcileWork"].map((anchor) => ({ file: `${C}/reconcile-work.ts`, anchor })),
	{ file: `${C}/agent-file-trash.ts`, anchor: "export function agentFileTrashCandidates" },
	...["export function utcIsoTime", "export function agentTrashTimestamp", "export function agentFileTrashName", "export function parseAgentFileTrashName"]
		.map((anchor) => ({ file: "src/agent/files.ts", anchor })),
	...["function updatedAt(", "export function agentDraftCandidates"].map((anchor) => ({ file: `${C}/agent-drafts.ts`, anchor })),
];

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const TRIGGERS = ["start", "update_end", "web_open", "doctor"];
const ROOTS: GcRoots = { kind: "npm", home: "/h", backups: "/h/data/backups", omo: "/h/omo", update: "/h/update", tmp: "/h/tmp", agents: "/h/agents" };

function gcDeps(over: Partial<GcDeps> = {}) {
	const removed: [string, string][] = [];
	const terminated: number[] = [];
	const sized: string[] = [];
	const deps = {
		now: () => NOW, list: () => null, readlink: () => null, readText: () => null, commands: () => [], openIn: () => new Set(), rpcUnits: () => [],
		size: async (path: string) => { sized.push(path); return 4096; },
		remove: (path: string, kind: string) => { removed.push([path, kind]); },
		terminate: (pid: number) => { terminated.push(pid); },
		gitWork: { registered: async () => [], prune: async () => true },
		...over,
	} as GcDeps;
	return { deps, removed, terminated, sized };
}

const gcCandidate = (kind: GcCandidate["kind"], target: string, extra: Partial<GcCandidate> = {}): GcCandidate =>
	({ id: `${kind}:${target}`, kind, target, reason: "old", ageMs: 9 * DAY, bytes: null, ...extra });

function rule(over: Partial<GcRule> & { found: () => GcCandidate[] }): GcRule & { calls: { only: string | undefined }[] } {
	const calls: { only: string | undefined }[] = [];
	return { kind: "db-backup", npmOnly: false, root: (r) => r.backups, ...over, candidates: (_roots, _deps, only) => { calls.push({ only }); return over.found(); }, calls };
}

function proc(pid: number, args: string, over: Partial<OrphanProcess> = {}): OrphanProcess {
	return { pid, ppid: 1, user: "u", args, ...over };
}

function orphanDeps(processes: readonly OrphanProcess[] | null, over: Partial<OrphanDeps> & { missing?: readonly string[] } = {}) {
	const terminated: number[] = [];
	const deps: OrphanDeps = {
		kind: "npm", tmp: "/tmp/", user: "u", processes: () => processes, protectedPids: () => [42],
		exists: (path) => !(over.missing ?? []).includes(path), terminate: (pid) => { terminated.push(pid); }, ...over,
	};
	return { deps, terminated };
}

type Reply = { code: number; stdout: string; stderr?: string } | null;
function docker(replies: Record<string, Reply>, over: Partial<DockerDeps> = {}) {
	const calls: string[] = [];
	const deps: DockerDeps = {
		installKind: "npm", now: () => NOW,
		run: async (args) => {
			const key = args.join(" ");
			calls.push(key);
			const reply = key in replies ? replies[key]! : { code: 0, stdout: "" };
			return reply === null ? null : { code: reply.code, stdout: reply.stdout, stderr: reply.stderr ?? "" };
		},
		...over,
	};
	return { deps, calls };
}
const IMAGES = "images zigmini-gateway --format {{json .}}";
const image = (Tag: unknown, ID: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ Repository: "zigmini-gateway", Tag, ID, Size: "1.5GB", CreatedAt: "2026-10-04 16:00:00 +0900 KST", ...extra });
const ps = (id: string) => `ps -a --filter ancestor=${id} -q`;

const PORCELAIN = [
	"worktree /r\nHEAD aaa\nbranch refs/heads/dev",
	"worktree /r-wt/a\nHEAD bbb\nbranch refs/heads/feat/a",
	"worktree /r-wt/det\nHEAD ccc\ndetached",
	"worktree /r-wt/bare\nbare",
	"worktree /r-wt/gone\nHEAD ddd\nbranch refs/heads/feat/gone\nprunable gitdir file points to non-existent location",
	"worktree /r-wt/locked\nHEAD eee\nbranch refs/heads/feat/l\nlocked",
	"worktree /r-wt/nohead",
].join("\n\n");

function tree(replies: Record<string, { code: number; stdout?: string }> = {}, over: Partial<WorktreeDeps> = {}) {
	const calls: string[] = [];
	const trashed: [string, string][] = [];
	const deps: WorktreeDeps = {
		now: () => NOW, workRepos: () => ["/r"], unfinishedWorkCwds: () => [],
		git: async (args) => {
			const key = args.join(" ");
			calls.push(key);
			const reply = replies[key] ?? (key.endsWith(" worktree list --porcelain") ? { code: 0, stdout: `${PORCELAIN}\n` } : { code: 0, stdout: "" });
			return { code: reply.code, stdout: reply.stdout ?? "" };
		},
		mtimeMs: () => NOW - 8 * DAY, usedByProcess: async () => false,
		trash: async (path, collector) => { trashed.push([path, collector]); return { ok: true, method: "trash" }; },
		...over,
	};
	return { deps, calls, trashed };
}
const wt = (path: string, branch: string | null, head: string | null): Candidate =>
	({ id: `worktree:${path}`, collector: "worktree", target: path, reason: "x", ageMs: 8 * DAY, bytes: null, details: { repo: "/r", branch, head } });
const keep = (why: string) => ({ kind: "keep", why });
const NO_LONGER = { ok: false, method: "trash", error: "kept:no_longer_a_candidate" };

// Improvement 470: a repository /r (git dir /r/.git) whose linked worktrees have branches works announced.
const WORK_PORCELAIN = [
	"worktree /r\nHEAD aaa\nbranch refs/heads/dev",
	"worktree /r-wt/a\nHEAD bbb\nbranch refs/heads/feat/a",
	"worktree /r-wt/b\nHEAD fff\nbranch refs/heads/feat/b",
	"worktree /r-wt/locked\nHEAD eee\nbranch refs/heads/feat/l\nlocked",
	"worktree /r-wt/nohead\nbranch refs/heads/feat/n",
	"worktree /r-wt/gone\nHEAD ddd\nbranch refs/heads/feat/gone\nprunable gitdir file points to non-existent location",
].join("\n\n");
const record = (workId: string, branch: string, target = "dev", repo = "/r/.git"): WorkBranch => ({ workId, repo, target, branch, at: "2026-11-27T00:00:00.000Z" });
function workTree(replies: Record<string, { code: number; stdout?: string }> = {}, over: Partial<WorkWorktreeDeps> = {}) {
	const calls: string[] = [];
	const forgotten: string[][] = [];
	const deps: WorkWorktreeDeps = {
		branches: () => [record("w1", "feat/a")], finished: () => true, unfinishedWorkCwds: () => [],
		forget: (workId, repo, branch) => { forgotten.push([workId, repo, branch]); },
		git: async (args) => {
			const key = args.join(" ");
			calls.push(key);
			const reply = replies[key] ?? (key.endsWith(" worktree list --porcelain") ? { code: 0, stdout: `${WORK_PORCELAIN}\n` } : { code: 0, stdout: "" });
			return { code: reply.code, stdout: reply.stdout ?? "" };
		},
		usedByProcess: async () => false,
		...over,
	};
	return { deps, calls, forgotten };
}
const workCandidate = (path: string, branch: string, workIds: unknown = ["w1"], targets: unknown = ["dev"]): Candidate =>
	({ id: `work-worktree:${path}`, collector: "work-worktree", target: path, reason: "x", ageMs: null, bytes: null, details: { gitDir: "/r/.git", branch, head: "bbb", targets, workIds } });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug1025-gc-collector-prunes-the-repositories-of-a-moved-folder", run: async (m) => {
		const found = gcCandidate("temp-dir", "/h/tmp/zgw-a", { repos: ["/r1", "/r2"] });
		const c = m.shared.gcCollector(rule({ kind: "temp-dir", root: (r) => r.tmp, found: () => [found] }));
		const act = async (fails: string | null) => {
			const pruned: string[] = [];
			const g = gcDeps({ gitWork: { registered: async () => [], prune: async (repo) => { pruned.push(repo); return repo !== fails; } } });
			const result = await c.act(m.shared.toCandidate(found), { roots: ROOTS, deps: g.deps });
			return { result, pruned, removed: g.removed.length };
		};
		deepStrictEqual(await act(null), { result: { ok: true, method: "trash" }, pruned: ["/r1", "/r2"], removed: 1 });
		deepStrictEqual(await act("/r1"), { result: { ok: false, method: "git_prune", error: "git_prune_failed" }, pruned: ["/r1"], removed: 1 });
	} },
	{ name: "bug1025-a-git-run-over-its-time-limit-fails", run: async (m) => {
		const bin = mkdtempSync(join(tmpdir(), "zgw-slow-git-"));
		// A git that never answers; `exec` leaves one process for the limit to kill. The limit is what is tested.
		writeFileSync(join(bin, "git"), "#!/bin/sh\nexec sleep 30\n", { mode: 0o755 });
		const path = process.env.PATH;
		try {
			process.env.PATH = `${bin}:${path}`;
			const git = m.worktree.systemGit(200);
			process.env.PATH = path;
			const run = await git(["status"]);
			ok(run.code !== 0);
			strictEqual(run.stdout, "");
		} finally {
			process.env.PATH = path;
			rmSync(bin, { recursive: true, force: true });
		}
	} },
	{ name: "agent-drafts-age-by-updated-at-first-then-mtime", run: async (m) => {
		// Given drafts whose updatedAt and mtime disagree, unreadable and malformed drafts, and an archived draft.
		const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
		const drafts = "/h/agents/.drafts", archived = "/h/agents/.drafts-trash";
		const lists: Record<string, GcEntry[]> = {
			[drafts]: [
				{ name: "a.json", type: "file", mtimeMs: NOW }, { name: "b.json", type: "file", mtimeMs: NOW - 90 * DAY },
				{ name: "c.json", type: "file", mtimeMs: NOW - 31 * DAY }, { name: "d.json", type: "file", mtimeMs: NOW - 29 * DAY },
				{ name: "e.json", type: "file", mtimeMs: NOW - 40 * DAY }, { name: "f.json", type: "file", mtimeMs: NOW },
				{ name: "h.json", type: "file", mtimeMs: NOW - 29 * DAY },
				{ name: "old.txt", type: "file", mtimeMs: 0 }, { name: "dir.json", type: "dir", mtimeMs: 0 },
			],
			[archived]: [{ name: "2026-01-01T00:00:00.000Z-g.json", type: "file", mtimeMs: NOW }],
		};
		const texts: Record<string, string> = {
			[`${drafts}/a.json`]: JSON.stringify({ updatedAt: ago(31) }), [`${drafts}/b.json`]: JSON.stringify({ updatedAt: ago(29) }),
			[`${drafts}/d.json`]: "{not json", [`${drafts}/e.json`]: JSON.stringify({ updatedAt: "later" }),
			[`${drafts}/f.json`]: JSON.stringify({ updatedAt: ago(30) }), [`${drafts}/h.json`]: JSON.stringify({ id: "h" }), [`${archived}/2026-01-01T00:00:00.000Z-g.json`]: JSON.stringify({ updatedAt: ago(45) }),
		};
		const g = gcDeps({ list: (path) => lists[path] ?? null, readText: (path) => texts[path] ?? null });
		const c = m.drafts.agentDrafts;
		const ctx: GcContext = { roots: ROOTS, deps: g.deps };
		// When the collector lists them, then updatedAt decides when present and valid, mtime otherwise, past 30 days only.
		deepStrictEqual([c.name, c.role, c.confirmation, c.reversibility], ["agent-drafts", "gc", "operator", "trash"]);
		const found = await c.listed(ctx);
		deepStrictEqual(found.map((f) => [f.id, f.kind, f.target, f.ageMs]), [
			[`agent-drafts:${drafts}/a.json`, "agent-drafts", `${drafts}/a.json`, 31 * DAY],
			[`agent-drafts:${drafts}/c.json`, "agent-drafts", `${drafts}/c.json`, 31 * DAY],
			[`agent-drafts:${drafts}/e.json`, "agent-drafts", `${drafts}/e.json`, 40 * DAY],
			[`agent-drafts:${archived}/2026-01-01T00:00:00.000Z-g.json`, "agent-drafts", `${archived}/2026-01-01T00:00:00.000Z-g.json`, 45 * DAY],
		]);
		ok(found.every((f) => /30/.test(f.reason)));
		deepStrictEqual(await c.listed({ roots: { ...ROOTS, kind: "checkout" }, deps: g.deps }), []);
		// And the picked draft moves through deps.remove.
		deepStrictEqual(await c.act(m.shared.toCandidate(found[0]!), ctx), { ok: true, method: "trash" });
		deepStrictEqual(g.removed, [[`${drafts}/a.json`, "agent-drafts"]]);
	} },
	{ name: "bug896-act-of-one-agent-file-reads-only-that-file", run: async (m) => {
		// Given three old drafts and old deleted knowledge files of two agents.
		const drafts = "/h/agents/.drafts", trash = "/h/agents/.file-trash";
		const old = new Date(NOW - 31 * DAY).toISOString();
		const entry = (name: string, type: GcEntry["type"] = "file"): GcEntry => ({ name, type, mtimeMs: NOW });
		const lists: Record<string, GcEntry[]> = { [drafts]: [entry("a.json"), entry("b.json"), entry("c.json")], [trash]: [entry("aaaaaaaa", "dir"), entry("bbbbbbbb", "dir")],
			...Object.fromEntries(["aaaaaaaa", "bbbbbbbb"].map((id) => [`${trash}/${id}`, [entry(`${old}-source%2F1.txt`), entry(`${old}-source%2F2.txt`)]])) };
		const listed: string[] = [], read: string[] = [];
		const g = gcDeps({ list: (path) => { listed.push(path); return lists[path] ?? null; }, readText: (path) => { read.push(path); return JSON.stringify({ updatedAt: old }); } });
		const ctx: GcContext = { roots: ROOTS, deps: g.deps };
		const draft = (await m.drafts.agentDrafts.find(ctx))[1]!;
		deepStrictEqual(read.splice(0), ["a", "b", "c"].map((name) => `${drafts}/${name}.json`));
		// When one draft is acted on, then only that draft is read again.
		deepStrictEqual(await m.drafts.agentDrafts.act(draft, ctx), { ok: true, method: "trash" });
		deepStrictEqual(read, [`${drafts}/b.json`]);
		// When one deleted file is acted on, then the other agent's folder is not listed again.
		const file = (await m.fileTrash.agentFileTrash.find(ctx))[3]!;
		listed.length = 0;
		deepStrictEqual((await m.fileTrash.agentFileTrash.listed(ctx, file.target)).map((c) => c.id), [file.id]);
		deepStrictEqual(listed.splice(0), [trash, `${trash}/bbbbbbbb`]);
		deepStrictEqual(await m.fileTrash.agentFileTrash.act(file, ctx), { ok: true, method: "trash" });
		deepStrictEqual(listed, [trash, `${trash}/bbbbbbbb`]);
		deepStrictEqual(g.removed, [[draft.target, "agent-drafts"], [file.target, "agent-file-trash"]]);
	} },
	{ name: "archive-times-parse-strictly-and-impossible-ones-are-never-candidates", run: async (m) => {
		// Given archive names and a draft whose UTC times Date.parse would roll over (Feb 30, hour 25, minute 60, leap day).
		const impossible = ["2026-02-30T00:00:00.000Z", "2026-01-01T25:00:00.000Z", "2026-01-01T00:60:00.000Z", "2026-01-01T00:00:60.000Z", "2027-02-29T00:00:00.000Z", "2026-13-01T00:00:00.000Z"];
		const valid = "2026-01-01T00:00:00.000Z";
		// Then the strict parser accepts only a time that formats back to the same text.
		strictEqual(m.files.utcIsoTime(valid), Date.parse(valid));
		strictEqual(m.files.utcIsoTime("2028-02-29T23:59:59.999Z"), Date.parse("2028-02-29T23:59:59.999Z"));
		for (const text of [...impossible, "2026-01-01T00:00:00Z", "2026-01-01", "later", ` ${valid}`]) strictEqual(m.files.utcIsoTime(text), null, text);
		for (const text of impossible) {
			strictEqual(m.files.parseAgentFileTrashName(`${text}-source%2Fa.txt`), null, text);
			ok(Number.isNaN(m.files.agentTrashTimestamp(`aaaaaaaa-${text}`)), text);
		}
		strictEqual(m.files.agentTrashTimestamp(`aaaaaaaa-${valid}`), Date.parse(valid));
		strictEqual(m.files.agentTrashTimestamp("aaaaaaaa"), null);
		// And the file-trash collector offers none of them; a draft with an impossible updatedAt ages by its mtime instead.
		const dir = "/h/agents/.file-trash", drafts = "/h/agents/.drafts";
		const lists: Record<string, GcEntry[]> = {
			[dir]: [{ name: "aaaaaaaa", type: "dir", mtimeMs: 0 }],
			[`${dir}/aaaaaaaa`]: [...impossible.map((text) => ({ name: `${text}-source%2Fa.txt`, type: "file" as const, mtimeMs: 0 })), { name: `${valid}-source%2Fok.txt`, type: "file", mtimeMs: NOW }],
			[drafts]: [{ name: "young.json", type: "file", mtimeMs: NOW - DAY }, { name: "old.json", type: "file", mtimeMs: NOW - 31 * DAY }, { name: "null.json", type: "file", mtimeMs: NOW - DAY }, { name: "number.json", type: "file", mtimeMs: NOW - DAY }, { name: "typed.json", type: "file", mtimeMs: NOW - DAY }],
		};
		// A draft whose JSON is null is unreadable too: it ages by mtime and never stops the listing.
		const texts: Record<string, string> = { [`${drafts}/young.json`]: JSON.stringify({ updatedAt: impossible[0] }), [`${drafts}/old.json`]: JSON.stringify({ updatedAt: impossible[1] }), [`${drafts}/null.json`]: "null",
			[`${drafts}/number.json`]: "7", [`${drafts}/typed.json`]: JSON.stringify({ updatedAt: Date.parse("2026-01-01T00:00:00.000Z") }) };
		const g = gcDeps({ list: (path) => lists[path] ?? null, readText: (path) => texts[path] ?? null });
		const ctx: GcContext = { roots: ROOTS, deps: g.deps };
		deepStrictEqual((await m.fileTrash.agentFileTrash.listed(ctx)).map((f) => f.target), [`${dir}/aaaaaaaa/${valid}-source%2Fok.txt`]);
		deepStrictEqual((await m.drafts.agentDrafts.listed(ctx)).map((f) => [f.target, f.ageMs]), [[`${drafts}/old.json`, 31 * DAY]]);
		// And control characters round-trip through the archive name without appearing in it.
		const path = "outputs/a\nb\u0000\u001f\u007f%0A%.md";
		const written = m.files.agentFileTrashName(path, valid);
		strictEqual(written, `${valid}-outputs%2Fa%0Ab%00%1F%7F%250A%25.md`);
		deepStrictEqual(m.files.parseAgentFileTrashName(written), { deletedAt: Date.parse(valid), path });
		// And a name the store never writes (raw control, lowercase or unknown escape) is not an entry.
		for (const tail of ["a\nb", "a%0ab", "a%41b", "a%2", "a%zz"]) strictEqual(m.files.parseAgentFileTrashName(`${valid}-${tail}`), null, JSON.stringify(tail));
		strictEqual(m.files.parseAgentFileTrashName(`${valid}-sep\u2028.md`)?.path, "sep\u2028.md");
	} },
	{ name: "agent-file-trash-ages-by-the-name-timestamp-only", run: async (m) => {
		// Given archived knowledge files whose name time and mtime disagree, a boundary entry and malformed entries.
		const at = (days: number, ms = 0) => new Date(NOW - days * DAY - ms).toISOString();
		const dir = "/h/agents/.file-trash";
		const lists: Record<string, GcEntry[]> = {
			[dir]: [{ name: "aaaaaaaa", type: "dir", mtimeMs: NOW - 90 * DAY }, { name: "stray", type: "file", mtimeMs: 0 }],
			[`${dir}/aaaaaaaa`]: [
				{ name: `${at(31)}-source%2Fold.txt`, type: "file", mtimeMs: NOW },
				{ name: `${at(29)}-source%2Fyoung.txt`, type: "file", mtimeMs: NOW - 90 * DAY },
				{ name: `${at(30)}-source%2Fedge.txt`, type: "file", mtimeMs: 0 },
				{ name: `${at(30, 1)}-outputs%2Fover.md`, type: "file", mtimeMs: 0 },
				{ name: "no-time-source%2Fx.txt", type: "file", mtimeMs: 0 },
				{ name: `${at(40)}-`, type: "file", mtimeMs: 0 },
				{ name: `${at(40)}-source%2Fbad%zz`, type: "file", mtimeMs: 0 },
				{ name: `${at(40)}-source%2Fdir`, type: "dir", mtimeMs: 0 },
				{ name: `${at(40)}-source%2Flink`, type: "link", mtimeMs: 0 },
			],
		};
		// The store writes the name the collector reads: % and / escaped, the path recovered exactly.
		const written = m.files.agentFileTrashName("outputs/50% done/r.md", at(31));
		strictEqual(written, `${at(31)}-outputs%2F50%25 done%2Fr.md`);
		deepStrictEqual(m.files.parseAgentFileTrashName(written), { deletedAt: NOW - 31 * DAY, path: "outputs/50% done/r.md" });
		const g = gcDeps({ list: (path) => lists[path] ?? null });
		const c = m.fileTrash.agentFileTrash;
		const ctx: GcContext = { roots: ROOTS, deps: g.deps };
		// When the collector lists them, then only files older than 30 days by the name time are candidates.
		deepStrictEqual([c.name, c.role, c.confirmation, c.reversibility], ["agent-file-trash", "gc", "operator", "trash"]);
		const found = await c.listed(ctx);
		deepStrictEqual(found.map((f) => [f.id, f.kind, f.target, f.ageMs, f.bytes]), [
			[`agent-file-trash:${dir}/aaaaaaaa/${at(31)}-source%2Fold.txt`, "agent-file-trash", `${dir}/aaaaaaaa/${at(31)}-source%2Fold.txt`, 31 * DAY, null],
			[`agent-file-trash:${dir}/aaaaaaaa/${at(30, 1)}-outputs%2Fover.md`, "agent-file-trash", `${dir}/aaaaaaaa/${at(30, 1)}-outputs%2Fover.md`, 30 * DAY + 1, null],
		]);
		ok(found.every((f) => /30/.test(f.reason)));
		deepStrictEqual(await c.listed({ roots: { ...ROOTS, kind: "checkout" }, deps: g.deps }), []);
		deepStrictEqual(await c.listed({ roots: ROOTS, deps: gcDeps().deps }), []);
		// And the picked candidate moves through deps.remove, the folder stays.
		deepStrictEqual(await c.act(m.shared.toCandidate(found[0]!), ctx), { ok: true, method: "trash" });
		deepStrictEqual(g.removed, [[found[0]!.target, "agent-file-trash"]]);
	} },
	{ name: "gc-collector-lists-sized-candidates-inside-the-root-off-protected-folders", run: async (m) => {
		const inside = gcCandidate("db-backup", "/h/data/backups/a.sqlite");
		const presized = gcCandidate("db-backup", "/h/data/backups/b.sqlite", { bytes: 7 });
		const outside = gcCandidate("db-backup", "/h/data/other.sqlite");
		const protectedOne = gcCandidate("db-backup", "/h/data/backups/x/.omo/evidence/c.sqlite");
		const secret = gcCandidate("db-backup", "/h/data/backups/secrets/d.sqlite");
		const r = rule({ found: () => [inside, presized, outside, protectedOne, secret] });
		const c = m.shared.gcCollector(r);
		deepStrictEqual([c.name, c.role, [...c.triggers], c.confirmation, c.reversibility], ["db-backup", "gc", TRIGGERS, "operator", "trash"]);
		const g = gcDeps();
		const ctx: GcContext = { roots: ROOTS, deps: g.deps };
		deepStrictEqual(await c.find(ctx), [
			{ id: inside.id, collector: "db-backup", target: inside.target, reason: "old", ageMs: 9 * DAY, bytes: 4096 },
			{ id: presized.id, collector: "db-backup", target: presized.target, reason: "old", ageMs: 9 * DAY, bytes: 7 },
		]);
		deepStrictEqual(g.sized, [inside.target]);
		deepStrictEqual(await c.listed(ctx), [inside, presized]);
		// Bug 896: judge repeats what find recorded and reads nothing; act is where the rule is asked again.
		r.calls.length = 0;
		deepStrictEqual(await c.judge(m.shared.toCandidate(inside), ctx), { kind: "act", why: "rule_holds", evidence: { rule: "db-backup", reason: "old", ageMs: 9 * DAY } });
		deepStrictEqual(r.calls, []);
		for (const refused of [outside, protectedOne, secret]) deepStrictEqual(await c.act(m.shared.toCandidate(refused), ctx), NO_LONGER);
		deepStrictEqual(g.removed, []);
		const checkout = m.shared.gcCollector(rule({ found: () => [inside], npmOnly: true }));
		deepStrictEqual(await checkout.find({ roots: { ...ROOTS, kind: "checkout" }, deps: g.deps }), []);
		deepStrictEqual(await checkout.act(m.shared.toCandidate(inside), { roots: { ...ROOTS, kind: "checkout" }, deps: g.deps }), NO_LONGER);
		strictEqual((await checkout.find(ctx)).length, 1);
		strictEqual((await m.shared.gcCollector(rule({ found: () => [inside] })).find({ roots: { ...ROOTS, kind: "checkout" }, deps: g.deps })).length, 1);
	} },
	{ name: "gc-collector-act-moves-paths-through-remove-and-signals-daemons", run: async (m) => {
		const backup = gcCandidate("db-backup", "/h/data/backups/a.sqlite");
		const r = rule({ found: () => [gcCandidate("db-backup", "/h/data/backups/b.sqlite"), backup] });
		const file = m.shared.gcCollector(r);
		const g = gcDeps();
		const ctx: GcContext = { roots: ROOTS, deps: g.deps };
		const target = m.shared.toCandidate(backup);
		deepStrictEqual(await file.act(target, ctx), { ok: true, method: "trash" });
		deepStrictEqual([g.removed, g.terminated], [[["/h/data/backups/a.sqlite", "db-backup"]], []]);
		deepStrictEqual([r.calls, g.sized], [[{ only: backup.target }], []], "the rule is asked once, for the one target, and nothing is measured");
		const deleted = { ok: true, method: "deleted", why: "no_macos_trash" } as const;
		deepStrictEqual(await file.act(target, { roots: ROOTS, deps: gcDeps({ remove: () => deleted }).deps }), deleted);
		const unit = gcCandidate("rpc-daemon", "5.1.10 pid 700", { pids: [700, 701], bytes: 1 });
		const daemon = m.shared.gcCollector({ kind: "rpc-daemon", npmOnly: true, root: null, candidates: () => [unit, gcCandidate("rpc-daemon", "/elsewhere")] });
		deepStrictEqual([daemon.confirmation, daemon.reversibility], ["auto", "process_none"]);
		const d = gcDeps();
		const dctx: GcContext = { roots: ROOTS, deps: d.deps };
		const found = await daemon.find(dctx);
		deepStrictEqual(found.map((c) => [c.target, c.details]), [["5.1.10 pid 700", { pids: [700, 701] }], ["/elsewhere", undefined]]);
		ok(!("details" in found[1]!));
		deepStrictEqual(await daemon.judge(found[0]!, dctx), { kind: "act", why: "rule_holds", evidence: { rule: "rpc-daemon", reason: "old", ageMs: 9 * DAY, pids: [700, 701] } });
		deepStrictEqual(await daemon.act(found[0]!, dctx), { ok: true, method: "sigterm" });
		deepStrictEqual([d.terminated, d.removed], [[700, 701], []]);
	} },
	{ name: "bug896-act-asks-the-rule-again-and-touches-nothing-when-it-no-longer-holds", run: async (m) => {
		// Given a path and a daemon that find listed, whose rules then answer something else.
		const backup = gcCandidate("db-backup", "/h/data/backups/a.sqlite");
		let paths = [backup];
		const file = m.shared.gcCollector(rule({ found: () => paths }));
		const unit = gcCandidate("rpc-daemon", "5.1.10 pid 700,701", { id: "rpc-daemon:5.1.10:700", pids: [700, 701] });
		let units = [unit];
		const daemon = m.shared.gcCollector({ kind: "rpc-daemon", npmOnly: true, root: null, candidates: () => units });
		const g = gcDeps();
		const ctx: GcContext = { roots: ROOTS, deps: g.deps };
		const [path] = await file.find(ctx), [process] = await daemon.find(ctx);
		// When the item is gone, or only another one is left, then act keeps it.
		for (const others of [[], [gcCandidate("db-backup", "/h/data/backups/b.sqlite")]]) {
			paths = others;
			deepStrictEqual(await file.act(path!, ctx), NO_LONGER);
		}
		for (const others of [[], [{ ...unit, id: "rpc-daemon:5.1.10:900", pids: [900] }]]) {
			units = others;
			deepStrictEqual(await daemon.act(process!, ctx), { ...NO_LONGER, method: "sigterm" });
		}
		deepStrictEqual([g.removed, g.terminated], [[], []]);
		// When the daemon still qualifies, then the pids of now get the signal: 701 may already be another process.
		units = [{ ...unit, target: "5.1.10 pid 700,702", pids: [700, 702] }];
		deepStrictEqual(await daemon.act(process!, ctx), { ok: true, method: "sigterm" });
		deepStrictEqual(g.terminated, [700, 702]);
	} },
	{ name: "orphan-temp-paths-cover-private-prefixes-and-word-boundaries", run: ({ orphan: { tempPaths } }) => {
		const t = "/var/folders/ab/T";
		deepStrictEqual(tempPaths(`node ${t}/zgw-a/x.js --dir=/private${t}/zigmini-b '${t}/zgw-q' "${t}/zgw-r"`, t),
			[`${t}/zgw-a`, `${t}/zgw-q`, `${t}/zgw-r`, `/private${t}/zigmini-b`]);
		deepStrictEqual(tempPaths("bun /private/tmp/zgw-x/y.ts /tmp/zigmini-1", "/tmp/"), ["/tmp/zigmini-1", "/private/tmp/zgw-x"]);
		deepStrictEqual(tempPaths("/private/tmp/zgw-only", "/tmp"), ["/private/tmp/zgw-only"]);
		const home = "/opt/qa/tmp";
		deepStrictEqual(tempPaths(`a /private${home}/zgw-a ${home}/zgw-b ${home}/other-c ${home}/zgw- x${home}/zgw-d ${home}/zgw-b/again`, home), [`${home}/zgw-b`]);
		deepStrictEqual(tempPaths(`${home}/zgw-start`, `${home}/`), [`${home}/zgw-start`]);
		deepStrictEqual(tempPaths("no temp here", "/tmp"), []);
	} },
	{ name: "orphan-find-lists-own-processes-naming-temp-folders", run: async (m) => {
		const c = m.orphan.orphanTestProcess;
		deepStrictEqual([c.name, c.role, [...c.triggers], c.confirmation, c.reversibility], ["orphan-test-process", "gc", TRIGGERS, "auto", "process_none"]);
		const long = `bun /tmp/zgw-a/${"x".repeat(300)}`;
		const list = [proc(1, "/tmp/zgw-init"), proc(2, long, { ppid: 5 }), proc(3, "/tmp/zgw-b", { user: "other" }), proc(4, "plain"), proc(0, "/tmp/zgw-z")];
		const found = await c.find(orphanDeps(list).deps);
		strictEqual(found.length, 1);
		const { reason, ...rest } = found[0]!;
		ok(typeof reason === "string" && reason.length > 0);
		deepStrictEqual(rest, { id: "orphan-test-process:2", collector: "orphan-test-process", target: `pid 2: ${long.slice(0, 200)}`, ageMs: null, bytes: null,
			details: { pid: 2, ppid: 5, args: long, paths: ["/tmp/zgw-a"] } });
		deepStrictEqual(await c.find(orphanDeps(null).deps), []);
		deepStrictEqual(await c.find(orphanDeps(list, { kind: "checkout" }).deps), []);
	} },
	{ name: "orphan-judge-acts-only-when-every-rule-holds-and-act-sends-sigterm", run: async (m) => {
		const c = m.orphan.orphanTestProcess;
		const args = "bun /tmp/zgw-a/x.ts /tmp/zigmini-b";
		const candidate = (await c.find(orphanDeps([proc(77, args, { ppid: 9 })]).deps))[0]!;
		const judge = (list: readonly OrphanProcess[] | null, over: Parameters<typeof orphanDeps>[1] = {}) => c.judge(candidate, orphanDeps(list, over).deps);
		const missing = ["/tmp/zgw-a", "/tmp/zigmini-b"];
		deepStrictEqual(await judge([proc(77, args)], { missing }), { kind: "act", why: "orphaned_test_process", evidence: { pid: 77, ppid: 1, user: "u", args, missing } });
		deepStrictEqual(await judge([proc(77, args)], { missing, kind: "checkout" }), keep("not_npm_install"));
		deepStrictEqual(await judge(null, { missing }), keep("ps_unreadable"));
		deepStrictEqual(await judge([proc(78, args)], { missing }), keep("gone"));
		deepStrictEqual(await judge([proc(77, `${args} --other`)], { missing }), keep("pid_reused"));
		deepStrictEqual(await judge([proc(77, args, { user: "other" })], { missing }), keep("other_user"));
		deepStrictEqual(await judge([proc(77, args, { ppid: 2 })], { missing }), keep("has_parent"));
		deepStrictEqual(await judge([proc(77, args)], { missing, protectedPids: () => null }), keep("protected_unreadable"));
		deepStrictEqual(await judge([proc(77, args)], { missing, protectedPids: () => [1, 77] }), keep("protected"));
		deepStrictEqual(await judge([proc(77, args)], { missing: ["/tmp/zgw-a"] }), keep("temp_path_exists"));
		deepStrictEqual(await judge([proc(77, args)], { exists: (path) => path === "/tmp/zgw-a" ? false : null }), keep("stat_failed"));
		const plain: Candidate = { ...candidate, details: { ...candidate.details, args: "plain" } };
		deepStrictEqual(await c.judge(plain, orphanDeps([proc(77, "plain")], { missing }).deps), keep("no_temp_path"));
		const sent = orphanDeps([]);
		deepStrictEqual(await c.act(candidate, sent.deps), { ok: true, method: "sigterm" });
		deepStrictEqual(sent.terminated, [77]);
		deepStrictEqual(await c.act(candidate, orphanDeps([], { terminate: () => { throw new Error("ESRCH"); } }).deps), { ok: false, method: "sigterm", error: "ESRCH" });
		deepStrictEqual(await c.act(candidate, orphanDeps([], { terminate: () => { throw "raw"; } }).deps), { ok: false, method: "sigterm", error: "raw" });
	} },
	{ name: "orphan-ps-and-launchctl-parsing-is-all-or-nothing", run: ({ orphan }) => {
		deepStrictEqual(orphan.parseProcesses("  12   1 u bun /tmp/zgw-a/x.ts\n\n 13 12 root\n   \n"), [
			{ pid: 12, ppid: 1, user: "u", args: "bun /tmp/zgw-a/x.ts" }, { pid: 13, ppid: 12, user: "root", args: "" }]);
		deepStrictEqual(orphan.parseProcesses(""), []);
		strictEqual(orphan.parseProcesses("12 1 u ok\nPID PPID USER ARGS"), null);
		strictEqual(orphan.parseLaunchctlPid('{\n\t"PID" = 4321;\n\t"Label" = "x";\n}'), 4321);
		strictEqual(orphan.parseLaunchctlPid('{\n\t"Label" = "x";\n}'), null);
	} },
	{ name: "docker-sizes-and-json-lines", run: ({ docker: d }) => {
		deepStrictEqual(["1.5GB", "512kB", "10B", " 3 MB ", "2TB", "0.5gb"].map(d.parseDockerSize), [1.5e9, 512e3, 10, 3e6, 2e12, 5e8]);
		deepStrictEqual(["1.2xB", "abc", "", "5PB"].map(d.parseDockerSize), [null, null, null, null]);
		deepStrictEqual(d.jsonLines('{"a":1}\n\nnot json\n3\nnull\n  {"b":2}  \n'), [{ a: 1 }, { b: 2 }]);
	} },
	{ name: "docker-usable-only-on-npm-installs-with-docker-info", run: async ({ docker: d }) => {
		const checkout = docker({}, { installKind: "checkout" });
		strictEqual(await d.dockerUsable(checkout.deps), false);
		deepStrictEqual(checkout.calls, []);
		strictEqual(await d.dockerUsable(docker({ info: null }).deps), false);
		strictEqual(await d.dockerUsable(docker({ info: { code: 1, stdout: "" } }).deps), false);
		strictEqual(await d.dockerUsable(docker({}).deps), true);
	} },
	{ name: "docker-image-find-skips-protected-invalid-and-foreign-images", run: async ({ docker: d }) => {
		const c = d.dockerImage;
		deepStrictEqual([c.name, c.role, [...c.triggers], c.confirmation, c.reversibility], ["docker-image", "gc", ["web_open", "doctor"], "operator", "irreversible"]);
		const max = `a${"b".repeat(127)}`;
		const lines = [image("dev", "i1"), image("previous", "i2"), image("<none>", "i3"), image("v1", "i4"), image("bad tag!", "i5"), image(max, "i6", { Size: 7, CreatedAt: "yesterday" }),
			image(`${max}c`, "i7"), image("7", "i8", { CreatedAt: "2027-01-15 08:00:00 +0000 UTC" }), image("noid", 5), image(5, "i9"),
			JSON.stringify({ Repository: "other", Tag: "v2", ID: "i10" }), image("p", "i11", { CreatedAt: "2026-10-04 16:00:00 +0900" }),
			image("arr", "i12", { CreatedAt: ["2026-10-04 16:00:00 +0900 KST"] }), image("num", "i13", { CreatedAt: 20261004 })];
		const found = await c.find(docker({ [IMAGES]: { code: 0, stdout: lines.join("\n") } }).deps);
		const created = Date.parse("2026-10-04T16:00:00+09:00");
		deepStrictEqual(found, [
			{ id: "docker-image:v1", collector: "docker-image", target: "zigmini-gateway:v1", reason: "old_tag", ageMs: NOW - created, bytes: 1.5e9, details: { tag: "v1", imageId: "i4" } },
			{ id: `docker-image:${max}`, collector: "docker-image", target: `zigmini-gateway:${max}`, reason: "old_tag", ageMs: null, bytes: null, details: { tag: max, imageId: "i6" } },
			{ id: "docker-image:7", collector: "docker-image", target: "zigmini-gateway:7", reason: "old_tag", ageMs: 0, bytes: 1.5e9, details: { tag: "7", imageId: "i8" } },
			{ id: "docker-image:p", collector: "docker-image", target: "zigmini-gateway:p", reason: "old_tag", ageMs: NOW - created, bytes: 1.5e9, details: { tag: "p", imageId: "i11" } },
			{ id: "docker-image:arr", collector: "docker-image", target: "zigmini-gateway:arr", reason: "old_tag", ageMs: null, bytes: 1.5e9, details: { tag: "arr", imageId: "i12" } },
			{ id: "docker-image:num", collector: "docker-image", target: "zigmini-gateway:num", reason: "old_tag", ageMs: null, bytes: 1.5e9, details: { tag: "num", imageId: "i13" } },
		]);
		const odd = await c.find(docker({ [IMAGES]: { code: 0, stdout: image("q", "i", { CreatedAt: "2026-13-45 99:00:00 +0900" }) } }).deps);
		strictEqual(odd[0]?.ageMs, null);
		deepStrictEqual(await c.find(docker({ [IMAGES]: { code: 1, stdout: lines.join("\n") } }).deps), []);
		deepStrictEqual(await c.find(docker({ [IMAGES]: null }).deps), []);
		deepStrictEqual(await c.find(docker({ info: { code: 1, stdout: "" }, [IMAGES]: { code: 0, stdout: lines.join("\n") } }).deps), []);
		deepStrictEqual(await c.find(docker({ [IMAGES]: { code: 0, stdout: lines.join("\n") } }, { installKind: "checkout" }).deps), []);
	} },
	{ name: "docker-image-judge-and-act-never-force-remove", run: async ({ docker: d }) => {
		const c = d.dockerImage;
		const v1: Candidate = { id: "docker-image:v1", collector: "docker-image", target: "zigmini-gateway:v1", reason: "old_tag", ageMs: 1, bytes: 1, details: { tag: "v1", imageId: "i4" } };
		const ok4 = { [IMAGES]: { code: 0, stdout: image("v1", "i4") } };
		const used = docker(ok4);
		deepStrictEqual(await c.judge(v1, used.deps), { kind: "act", why: "unused_old_tag", evidence: { tag: "v1", imageId: "i4", containers: 0 } });
		deepStrictEqual(used.calls, ["info", IMAGES, ps("i4")]);
		for (const details of [undefined, { tag: 1, imageId: "i4" }, { tag: "v1" }, { tag: "bad tag", imageId: "i4" }]) {
			deepStrictEqual(await c.judge({ ...v1, details }, docker(ok4).deps), keep("unreadable_candidate"), JSON.stringify(details));
		}
		deepStrictEqual(await c.judge({ ...v1, details: { tag: "dev", imageId: "i1" } }, docker(ok4).deps), keep("protected_tag"));
		deepStrictEqual(await c.judge(v1, docker({ ...ok4, info: { code: 1, stdout: "" } }).deps), keep("docker_unavailable"));
		deepStrictEqual(await c.judge(v1, docker({ [IMAGES]: { code: 1, stdout: "" } }).deps), keep("docker_images_failed"));
		deepStrictEqual(await c.judge(v1, docker({ [IMAGES]: { code: 0, stdout: image("v1", "other") } }).deps), keep("image_changed"));
		deepStrictEqual(await c.judge(v1, docker({ [IMAGES]: { code: 0, stdout: image("v2", "i4") } }).deps), keep("image_changed"));
		deepStrictEqual(await c.judge(v1, docker({ ...ok4, [ps("i4")]: { code: 1, stdout: "" } }).deps), keep("docker_ps_failed"));
		deepStrictEqual(await c.judge(v1, docker({ ...ok4, [ps("i4")]: null }).deps), keep("docker_ps_failed"));
		deepStrictEqual(await c.judge(v1, docker({ ...ok4, [ps("i4")]: { code: 0, stdout: "c0ffee\n" } }).deps), keep("in_use"));
		const removed = docker({});
		deepStrictEqual(await c.act(v1, removed.deps), { ok: true, method: "docker_rmi" });
		deepStrictEqual(removed.calls, ["image rm zigmini-gateway:v1"]);
		for (const details of [undefined, { tag: "previous" }, { tag: "a b" }]) {
			const none = docker({});
			deepStrictEqual(await c.act({ ...v1, details }, none.deps), { ok: false, method: "docker_rmi", error: "bad_tag" });
			deepStrictEqual(none.calls, []);
		}
		deepStrictEqual(await c.act(v1, docker({ "image rm zigmini-gateway:v1": null }).deps), { ok: false, method: "docker_rmi", error: "docker_missing" });
		deepStrictEqual(await c.act(v1, docker({ "image rm zigmini-gateway:v1": { code: 1, stdout: "", stderr: " conflict \n" } }).deps), { ok: false, method: "docker_rmi", error: "conflict" });
		deepStrictEqual(await c.act(v1, docker({ "image rm zigmini-gateway:v1": { code: 2, stdout: "" } }).deps), { ok: false, method: "docker_rmi", error: "exit_2" });
	} },
	{ name: "docker-build-cache-is-shown-and-never-acted-on", run: async ({ cache }) => {
		const c = cache.dockerBuildCache;
		deepStrictEqual([c.name, c.role, [...c.triggers], c.confirmation, c.reversibility], ["docker-build-cache", "gc", ["web_open", "doctor"], "operator", "irreversible"]);
		const DF = "system df --format {{json .}}";
		const rows = [JSON.stringify({ Type: "Images", Size: "9GB" }), JSON.stringify({ Type: "Build Cache", Size: "2GB" })].join("\n");
		deepStrictEqual(await c.find(docker({ [DF]: { code: 0, stdout: rows } }).deps),
			[{ id: "docker-build-cache", collector: "docker-build-cache", target: "docker build cache", reason: "shared_build_cache", ageMs: null, bytes: 2e9 }]);
		strictEqual((await c.find(docker({ [DF]: { code: 0, stdout: JSON.stringify({ Type: "Build Cache", Size: 3 }) } }).deps))[0]?.bytes, null);
		deepStrictEqual(await c.find(docker({ [DF]: { code: 0, stdout: JSON.stringify({ Type: "Images", Size: "1GB" }) } }).deps), []);
		deepStrictEqual(await c.find(docker({ [DF]: { code: 1, stdout: rows } }).deps), []);
		deepStrictEqual(await c.find(docker({ [DF]: null }).deps), []);
		deepStrictEqual(await c.find(docker({ info: { code: 1, stdout: "" }, [DF]: { code: 0, stdout: rows } }).deps), []);
		const item = (await c.find(docker({ [DF]: { code: 0, stdout: rows } }).deps))[0]!;
		const used = docker({});
		deepStrictEqual(await c.judge(item, used.deps), keep("shared_with_other_projects"));
		deepStrictEqual(await c.act(item, used.deps), { ok: false, method: "docker_rmi", error: "info_only" });
		deepStrictEqual(used.calls, []);
	} },
	{ name: "worktree-find-lists-linked-worktrees-once-per-repo", run: async ({ worktree: w }) => {
		const c = w.worktree;
		deepStrictEqual([c.name, c.role, [...c.triggers], c.confirmation, c.reversibility], ["worktree", "gc", ["web_open", "doctor"], "operator", "trash"]);
		const t = tree({ "-C /bad worktree list --porcelain": { code: 128, stdout: "worktree /bad\n\nworktree /bad-wt/x\nHEAD fff\nbranch refs/heads/x" }, "-C /empty worktree list --porcelain": { code: 0, stdout: "\n" },
			"-C /r-wt/a worktree list --porcelain": { code: 0, stdout: PORCELAIN } }, { workRepos: () => ["/r", "/r-wt/a", "/bad", "/empty"], mtimeMs: (p) => p === "/r-wt/det" ? null : NOW - 8 * DAY });
		const found = await c.find(t.deps);
		deepStrictEqual(found.map((f) => [f.id, f.target, f.ageMs, f.bytes, f.details]), [
			["worktree:/r-wt/a", "/r-wt/a", 8 * DAY, null, { repo: "/r", branch: "refs/heads/feat/a", head: "bbb" }],
			["worktree:/r-wt/det", "/r-wt/det", null, null, { repo: "/r", branch: null, head: "ccc" }],
			["worktree:/r-wt/locked", "/r-wt/locked", 8 * DAY, null, { repo: "/r", branch: "refs/heads/feat/l", head: "eee" }],
			["worktree:/r-wt/nohead", "/r-wt/nohead", 8 * DAY, null, { repo: "/r", branch: null, head: null }],
		]);
		const reasons = ["Merged into dev, no changes, unused, older than 7 days", "dev에 병합됨, 변경 없음, 쓰는 곳 없음, 7일 지남"];
		ok(found.every((f) => f.collector === "worktree" && reasons.includes(f.reason)), String(found[0]?.reason));
	} },
	{ name: "worktree-judge-acts-only-on-merged-clean-unused-old-worktrees", run: async ({ worktree: { worktree: c } }) => {
		const a = wt("/r-wt/a", "refs/heads/feat/a", "bbb");
		const merge = "-C /r merge-base --is-ancestor refs/heads/feat/a refs/remotes/origin/dev";
		const status = "-C /r-wt/a status --porcelain --untracked-files=all";
		const ignored = "-C /r-wt/a status --porcelain --ignored --untracked-files=all -- .omo/evidence secrets";
		const t = tree();
		deepStrictEqual(await c.judge(a, t.deps), { kind: "act", why: "merged_clean_unused_old", evidence: { repo: "/r", branch: "refs/heads/feat/a", head: "bbb", mergedInto: "origin/dev", ageMs: 8 * DAY } });
		deepStrictEqual(t.calls, ["-C /r worktree list --porcelain", merge, status, ignored]);
		const det = tree();
		strictEqual((await c.judge(wt("/r-wt/det", null, "ccc"), det.deps)).kind, "act");
		ok(det.calls.includes("-C /r merge-base --is-ancestor ccc refs/remotes/origin/dev"));
		const cases: [Candidate, Parameters<typeof tree>[0], Parameters<typeof tree>[1], string][] = [
			[{ ...a, details: {} }, {}, {}, "git_failed"],
			[a, { "-C /r worktree list --porcelain": { code: 1 } }, {}, "git_failed"],
			[a, { "-C /r worktree list --porcelain": { code: 0, stdout: "" } }, {}, "git_failed"],
			[wt("/r-wt/zzz", "b", "h"), {}, {}, "not_a_worktree"],
			[wt("/r", "refs/heads/dev", "aaa"), {}, {}, "not_a_worktree"],
			[wt("/r-wt/bare", null, null), {}, {}, "not_a_worktree"],
			[wt("/r-wt/locked", "refs/heads/feat/l", "eee"), {}, {}, "locked"],
			[a, {}, { mtimeMs: () => null }, "stat_failed"],
			[a, {}, { mtimeMs: () => NOW - 7 * DAY }, "younger_than_7_days"],
			[a, {}, { unfinishedWorkCwds: () => ["/elsewhere", "/r-wt/a/sub"] }, "unfinished_work_inside"],
			[a, {}, { unfinishedWorkCwds: () => ["/r-wt/a"] }, "unfinished_work_inside"],
			[wt("/r-wt/nohead", null, null), {}, {}, "git_failed"],
			[a, { [merge]: { code: 1 } }, {}, "not_merged_into_dev"],
			[a, { [merge]: { code: 128 } }, {}, "git_failed"],
			[a, { [status]: { code: 128 } }, {}, "git_failed"],
			[a, { [status]: { code: 0, stdout: "?? new.txt\n" } }, {}, "untracked_files"],
			[a, { [status]: { code: 0, stdout: " M README\n" } }, {}, "uncommitted_changes"],
			[a, { [status]: { code: 0, stdout: "?? new.txt\n M README\n" } }, {}, "uncommitted_changes"],
			[a, { [ignored]: { code: 128 } }, {}, "git_failed"],
			[a, { [ignored]: { code: 0, stdout: "!! .omo/evidence/x/run.log\n" } }, {}, "evidence_or_secrets_present"],
			[a, {}, { usedByProcess: async () => null }, "process_check_failed"],
			[a, {}, { usedByProcess: async () => true }, "in_use_by_process"],
		];
		for (const [candidate, replies, over, why] of cases) deepStrictEqual(await c.judge(candidate, tree(replies, over).deps), keep(why), `${candidate.target} ${why}`);
		for (const cwds of [["/r-wt/ab"], ["/r-wt"], ["/r"]]) strictEqual((await c.judge(a, tree({}, { unfinishedWorkCwds: () => cwds }).deps)).kind, "act", cwds.join());
		strictEqual((await c.judge(a, tree({ [status]: { code: 0, stdout: " \n" } }).deps)).kind, "act");
	} },
	{ name: "worktree-act-re-judges-trashes-then-prunes-and-keeps-branches", run: async ({ worktree: { worktree: c } }) => {
		const a = wt("/r-wt/a", "refs/heads/feat/a", "bbb");
		const done = tree();
		deepStrictEqual(await c.act(a, done.deps), { ok: true, method: "trash" });
		deepStrictEqual(done.trashed, [["/r-wt/a", "worktree"]]);
		strictEqual(done.calls.at(-1), "-C /r worktree prune");
		ok(done.calls.every((call) => !/\bbranch\b|worktree remove/.test(call)));
		const kept = tree({}, { usedByProcess: async () => true });
		deepStrictEqual(await c.act(a, kept.deps), { ok: false, method: "trash", error: "kept:in_use_by_process" });
		deepStrictEqual(kept.trashed, []);
		const failed = tree({}, { trash: async () => ({ ok: false, method: "trash", error: "trash_exit_1" }) });
		deepStrictEqual(await c.act(a, failed.deps), { ok: false, method: "trash", error: "trash_exit_1" });
		ok(!failed.calls.includes("-C /r worktree prune"));
		deepStrictEqual(await c.act(a, tree({}, { trash: async () => ({ ok: false, method: "trash" }) }).deps), { ok: false, method: "trash", error: "trash_failed" });
		deepStrictEqual(await c.act(a, tree({ "-C /r worktree prune": { code: 1 } }).deps), { ok: false, method: "git_prune", error: "git_prune_failed" });
	} },
	{ name: "work-branches-keep-one-short-name-record-per-work-repo-and-branch", run: ({ branches: b }) => {
		strictEqual(b.shortBranch(" refs/heads/feat/a "), "feat/a");
		strictEqual(b.shortBranch("feat/refs/heads/x"), "feat/refs/heads/x");
		let saved: string | null = null;
		const store = new b.WorkBranches({ load: () => saved, save: (value) => { saved = value; }, now: () => "T1" });
		deepStrictEqual(store.list(), []);
		store.remember({ workId: "w1", repo: "/r/.git", target: "dev", branch: "refs/heads/feat/a" });
		store.remember({ workId: "w1", repo: "/r/.git", target: "release", branch: "feat/a" });
		store.remember({ workId: "w2", repo: "/r/.git", target: "dev", branch: "feat/a" });
		store.remember({ workId: "w1", repo: "/s/.git", target: "dev", branch: "feat/a" });
		deepStrictEqual(store.list(), [record("w1", "feat/a"), record("w2", "feat/a"), record("w1", "feat/a", "dev", "/s/.git")].map((r) => ({ ...r, at: "T1" })));
		const before = saved;
		store.forget("w3", "/r/.git", "feat/a");
		strictEqual(saved, before);
		store.forget("w1", "/r/.git", "feat/a");
		deepStrictEqual(store.list().map((r) => [r.workId, r.repo]), [["w2", "/r/.git"], ["w1", "/s/.git"]]);
		saved = "{}";
		deepStrictEqual(store.list(), []);
	} },
	{ name: "work-worktree-find-lists-announced-branch-worktrees-and-forgets-finished-records-without-one", run: async ({ worktree: w }) => {
		const c = w.workWorktree;
		deepStrictEqual([c.name, c.role, [...c.triggers], c.confirmation, c.reversibility, c.auditKeeps], ["work-worktree", "gc", ["start", "work_event", "web_open", "doctor"], "auto", "irreversible", true]);
		const records = [record("w1", "feat/a"), record("w2", "feat/a", "origin/dev"), record("w5", "feat/a", "dev"), record("w3", "feat/none"), record("w4", "feat/none"),
			record("w6", "dev"), record("w7", "feat/gone"), record("w8", "feat/a", "dev", "/bad/.git")];
		const t = workTree({ "-C /bad/.git worktree list --porcelain": { code: 128, stdout: "worktree /bad\n\nworktree /bad-wt/a\nHEAD 111\nbranch refs/heads/feat/a" } },
			{ branches: () => records, finished: (workId) => workId !== "w4" });
		const found = await c.find(t.deps);
		deepStrictEqual(found.map((f) => [f.id, f.collector, f.target, f.ageMs, f.bytes, f.details]), [
			["work-worktree:/r-wt/a", "work-worktree", "/r-wt/a", null, null, { gitDir: "/r/.git", branch: "feat/a", head: "bbb", targets: ["dev", "origin/dev"], workIds: ["w1", "w2", "w5"] }],
		]);
		ok(["Worktree of a work branch, removed when its works finish", "작업 브랜치의 worktree, 작업이 끝나면 지움"].includes(found[0]!.reason), found[0]!.reason);
		// The main checkout (dev), a prunable entry and a branch with no worktree: finished records are forgotten, w4 is not.
		deepStrictEqual(t.forgotten, [["w3", "/r/.git", "feat/none"], ["w6", "/r/.git", "dev"], ["w7", "/r/.git", "feat/gone"]]);
		deepStrictEqual(t.calls.filter((call) => call.endsWith("worktree list --porcelain")), ["-C /r/.git worktree list --porcelain", "-C /r/.git worktree list --porcelain",
			"-C /r/.git worktree list --porcelain", "-C /r/.git worktree list --porcelain", "-C /bad/.git worktree list --porcelain"]);
		deepStrictEqual(await c.find(workTree({}, { branches: () => [] }).deps), []);
	} },
	{ name: "work-worktree-judge-acts-only-when-every-rule-holds", run: async ({ worktree: w }) => {
		const c = w.workWorktree;
		strictEqual(w.remoteTarget("dev"), "refs/remotes/origin/dev");
		strictEqual(w.remoteTarget("origin/dev"), "refs/remotes/origin/dev");
		strictEqual(w.remoteTarget("release/1.0"), "refs/remotes/origin/release/1.0");
		const a = workCandidate("/r-wt/a", "feat/a");
		const merge = "-C /r merge-base --is-ancestor bbb refs/remotes/origin/dev";
		const status = "-C /r-wt/a status --porcelain --untracked-files=all";
		const ignored = "-C /r-wt/a status --porcelain --ignored --untracked-files=all -- .omo/evidence secrets";
		const t = workTree();
		deepStrictEqual(await c.judge(a, t.deps), { kind: "act", why: "merged_clean_finished", evidence: { repo: "/r", branch: "feat/a", head: "bbb", mergedInto: ["origin/dev"], workIds: ["w1"] } });
		deepStrictEqual(t.calls, ["-C /r/.git worktree list --porcelain", merge, status, ignored]);
		const two = workTree({ "-C /r merge-base --is-ancestor bbb refs/remotes/origin/release": { code: 1 } });
		deepStrictEqual(await c.judge(workCandidate("/r-wt/a", "feat/a", ["w1"], ["dev", "release"]), two.deps), keep("not_merged_into_target"));
		deepStrictEqual(two.calls.slice(1), [merge, "-C /r merge-base --is-ancestor bbb refs/remotes/origin/release"]);
		const live = workTree({}, { finished: (workId) => workId === "w1" });
		deepStrictEqual(await c.judge(workCandidate("/r-wt/a", "feat/a", ["w1", "w2"]), live.deps), keep("work_not_finished"));
		deepStrictEqual(live.calls, []);
		const cases: [Candidate, Parameters<typeof workTree>[0], Parameters<typeof workTree>[1], string][] = [
			[{ ...a, details: {} }, {}, {}, "unreadable_candidate"],
			[workCandidate("/r-wt/a", "feat/a", []), {}, {}, "unreadable_candidate"],
			[workCandidate("/r-wt/a", "feat/a", ["w1"], []), {}, {}, "unreadable_candidate"],
			[workCandidate("/r-wt/a", "feat/a", ["w1", 2]), {}, {}, "unreadable_candidate"],
			[workCandidate("/r-wt/a", "feat/a", "w1"), {}, {}, "unreadable_candidate"],
			[{ ...a, details: { ...a.details, gitDir: 1 } }, {}, {}, "unreadable_candidate"],
			[{ ...a, details: { ...a.details, branch: null } }, {}, {}, "unreadable_candidate"],
			[a, { "-C /r/.git worktree list --porcelain": { code: 1 } }, {}, "git_failed"],
			[a, { "-C /r/.git worktree list --porcelain": { code: 0, stdout: "" } }, {}, "git_failed"],
			[workCandidate("/r-wt/zzz", "feat/a"), {}, {}, "not_a_worktree"],
			[workCandidate("/r-wt/b", "feat/a"), {}, {}, "not_a_worktree"],
			[workCandidate("/r", "dev"), {}, {}, "not_a_worktree"],
			[workCandidate("/r-wt/gone", "feat/gone"), {}, {}, "not_a_worktree"],
			[workCandidate("/r-wt/locked", "feat/l"), {}, {}, "locked"],
			[a, {}, { unfinishedWorkCwds: () => ["/elsewhere", "/r-wt/a/sub"] }, "unfinished_work_inside"],
			[a, {}, { unfinishedWorkCwds: () => ["/r-wt/a"] }, "unfinished_work_inside"],
			[workCandidate("/r-wt/nohead", "feat/n"), {}, {}, "git_failed"],
			[a, { [merge]: { code: 1 } }, {}, "not_merged_into_target"],
			[a, { [merge]: { code: 128 } }, {}, "git_failed"],
			[a, { [status]: { code: 128 } }, {}, "git_failed"],
			[a, { [status]: { code: 0, stdout: " M change.txt\n" } }, {}, "uncommitted_changes"],
			[a, { [status]: { code: 0, stdout: "?? shot.txt\n" } }, {}, "untracked_files"],
			[a, { [status]: { code: 0, stdout: "?? shot.txt\nD  gone.txt\n" } }, {}, "uncommitted_changes"],
			[a, { [ignored]: { code: 128 } }, {}, "git_failed"],
			[a, { [ignored]: { code: 0, stdout: "!! .omo/evidence/x/shot.png\n" } }, {}, "evidence_or_secrets_present"],
			[a, {}, { usedByProcess: async () => null }, "process_check_failed"],
			[a, {}, { usedByProcess: async () => true }, "in_use_by_process"],
		];
		for (const [candidate, replies, over, why] of cases) deepStrictEqual(await c.judge(candidate, workTree(replies, over).deps), keep(why), `${candidate.target} ${why}`);
		for (const cwds of [["/r-wt/ab"], ["/r-wt"], ["/r"]]) strictEqual((await c.judge(a, workTree({}, { unfinishedWorkCwds: () => cwds }).deps)).kind, "act", cwds.join());
		strictEqual((await c.judge(a, workTree({ [status]: { code: 0, stdout: " \n" } }).deps)).kind, "act");
	} },
	{ name: "work-worktree-act-re-judges-removes-without-force-prunes-then-forgets-and-keeps-branches", run: async ({ worktree: w }) => {
		const c = w.workWorktree;
		const a = workCandidate("/r-wt/a", "feat/a", ["w1", "w2"]);
		const done = workTree();
		deepStrictEqual(await c.act(a, done.deps), { ok: true, method: "git_worktree_remove" });
		deepStrictEqual(done.calls.slice(-2), ["-C /r worktree remove /r-wt/a", "-C /r worktree prune"]);
		ok(done.calls.every((call) => !/--force|\bbranch\b|\s-D\b/.test(call)), done.calls.join("; "));
		deepStrictEqual(done.forgotten, [["w1", "/r/.git", "feat/a"], ["w2", "/r/.git", "feat/a"]]);
		const kept = workTree({}, { usedByProcess: async () => true });
		deepStrictEqual(await c.act(a, kept.deps), { ok: false, method: "git_worktree_remove", error: "kept:in_use_by_process" });
		ok(!kept.calls.some((call) => call.includes("worktree remove")));
		deepStrictEqual(kept.forgotten, []);
		const refused = workTree({ "-C /r worktree remove /r-wt/a": { code: 128 } });
		deepStrictEqual(await c.act(a, refused.deps), { ok: false, method: "git_worktree_remove", error: "git_worktree_remove_failed" });
		ok(!refused.calls.includes("-C /r worktree prune"));
		deepStrictEqual(refused.forgotten, []);
		const prune = workTree({ "-C /r worktree prune": { code: 1 } });
		deepStrictEqual(await c.act(a, prune.deps), { ok: false, method: "git_prune", error: "git_prune_failed" });
		deepStrictEqual(prune.forgotten, []);
	} },
	{ name: "reconcile-work-lists-router-items-and-confirms-through-main", run: async ({ reconcile: r }) => {
		const c = r.reconcileWork;
		deepStrictEqual([c.name, c.role, [...c.triggers], c.confirmation, c.reversibility], ["reconcile-work", "reconcile", ["work_event", "start", "web_open"], "operator_via_main", "state_reopen"]);
		const item: ReconcileItem = { workId: "w1", title: "T", kind: "confirm", reason: "reconcile_confirm_no_report", status: "unknown", commandId: "c9", commandSeq: 9,
			evidence: { row: "A2" }, at: "2026-11-04T00:00:00.000Z" };
		strictEqual(r.reconcileWorkId(item), "reconcile:reconcile_confirm_no_report:c9");
		const items: ReconcileItem[] = [item];
		const deps = { items: () => items };
		const found = await c.find(deps);
		deepStrictEqual(found, [{ id: "reconcile:reconcile_confirm_no_report:c9", collector: "reconcile-work", target: "w1", reason: "reconcile_confirm_no_report", ageMs: null, bytes: null,
			details: { kind: "confirm", workId: "w1", title: "T", status: "unknown", commandSeq: 9, at: item.at } }]);
		deepStrictEqual(await c.judge(found[0]!, deps), { kind: "act", why: "reconcile_confirm_no_report", evidence: { row: "A2" } });
		items.length = 0;
		deepStrictEqual(await c.judge(found[0]!, deps), keep("no_longer_current"));
		deepStrictEqual(await c.act(found[0]!, deps), { ok: false, method: "state", error: "confirm_through_main" });
	} },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	shared: await import(join(src, "housekeeping/collectors/shared.ts")),
	orphan: await import(join(src, "housekeeping/collectors/orphan-test-process.ts")),
	docker: await import(join(src, "housekeeping/collectors/docker-image.ts")),
	cache: await import(join(src, "housekeeping/collectors/docker-build-cache.ts")),
	worktree: await import(join(src, "housekeeping/collectors/worktree.ts")),
	reconcile: await import(join(src, "housekeeping/collectors/reconcile-work.ts")),
	fileTrash: await import(join(src, "housekeeping/collectors/agent-file-trash.ts")),
	drafts: await import(join(src, "housekeeping/collectors/agent-drafts.ts")),
	files: await import(join(src, "agent/files.ts")),
	branches: await import(join(src, "merge/work-branches.ts")),
});
