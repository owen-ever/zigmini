import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import type { Guard } from "../fixtures/mutation.ts";
import type { MergeNotice, QueueDeps } from "../../src/merge/queue.ts";

// Mutation guards for the merge turn (work 3680071a, src/merge/queue.ts and src/merge/notice.ts). Each guard builds a
// queue on in-memory storage with fake git answers, so the run is pure and also works against a mutated copy.

export interface Modules {
	readonly queue: typeof import("../../src/merge/queue.ts");
	readonly notice: typeof import("../../src/merge/notice.ts");
}

export const MUTATION_REGIONS = [
	{ file: "src/merge/notice.ts", anchor: "export function isMergeNotice" },
	...["export function outranks", "export function claimDecision", "export function mergeOrder", "function fileList", "export function noticeText",
		"export function noticePayload", "private prune", "private wake", "private others", "private async group", "announce(workId", "claim(workId",
		"release(workId", "withdraw(workId", "workEnded()", "status()"].map((anchor) => ({ file: "src/merge/queue.ts", anchor })),
];

const CODE = ["src/work.ts", "test/unit/work.test.ts"];
const DOCS = ["docs/operator.md", "CHANGELOG.md"];

interface Rig {
	readonly q: InstanceType<Modules["queue"]["MergeQueue"]>;
	readonly files: Map<string, string[]>;
	readonly active: Set<string>;
	readonly stored: { value: string | null };
}

/** A queue whose clock moves one second per call; repo paths under /r/ are worktrees of one repository. */
function rig(m: Modules, branches: Record<string, string[]> = {}): Rig {
	const files = new Map(Object.entries(branches));
	const active = new Set(["A", "B", "C"]);
	const stored = { value: null as string | null };
	let tick = 0;
	const deps: QueueDeps = {
		load: () => stored.value,
		save: (value) => { stored.value = value; },
		now: () => new Date(Date.UTC(2026, 10, 19, 0, 0, tick++)).toISOString(),
		repoOf: async (path) => path.startsWith("/r/") ? "/r/.git" : `${path}/.git`,
		// The fake classification: Markdown files are documentation, everything else is code.
		branchChanges: async (_repo, _target, branch) => {
			const changed = files.get(branch) ?? [];
			return { files: changed, code: changed.filter((file) => !file.endsWith(".md")) };
		},
		active: (workId) => active.has(workId),
		title: (workId) => `work ${workId}`,
	};
	return { q: new m.queue.MergeQueue(deps), files, active, stored };
}

const at = (repo: string, target = "dev") => ({ repo, target });
const to = (notices: readonly MergeNotice[]) => notices.map((notice) => `${notice.kind}>${notice.to}`);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "today's case: a preparing code merge waits while another work runs its final test", run: async (m) => {
		const { q } = rig(m, { a: CODE, b: ["src/store.ts"] });
		await q.announce("A", { ...at("/r/wt-a"), branch: "a", phase: "final_test", testedSha: "aaa" });
		await q.announce("B", { ...at("/r/wt-b"), branch: "b", phase: "preparing" });
		const refused = await q.claim("B", at("/r/wt-b"));
		strictEqual(refused.granted, false);
		strictEqual(refused.reason, "ahead");
		deepStrictEqual(refused.ahead.map((entry) => entry.workId), ["A"]);
		strictEqual(refused.position, 2);
		const granted = await q.claim("A", at("/r/wt-a"));
		strictEqual(granted.granted, true);
		strictEqual(granted.reason, "granted");
		strictEqual(granted.entry.phase, "merging");
		strictEqual(granted.position, 1);
		const busy = await q.claim("B", at("/r/main"));
		strictEqual(busy.reason, "holder_busy");
		strictEqual(busy.holder?.workId, "A");
	} },
	{ name: "entering the final test sends the upcoming notice with the changed files to the other works of the group only", run: async (m) => {
		const { q } = rig(m, { a: CODE, b: CODE, c: CODE });
		await q.announce("B", { ...at("/r/wt-b"), branch: "b", phase: "preparing" });
		await q.announce("C", { ...at("/elsewhere"), branch: "c", phase: "preparing" });
		const first = await q.announce("A", { ...at("/r/wt-a"), branch: "a", phase: "preparing" });
		deepStrictEqual(first.notices, []);
		const { notices, entry } = await q.announce("A", { ...at("/r/wt-a"), branch: "a", phase: "final_test", testedSha: "aaa" });
		deepStrictEqual(to(notices), ["upcoming>B"]);
		deepStrictEqual(notices[0]?.files, CODE);
		strictEqual(notices[0]?.docsOnly, false);
		deepStrictEqual(notices[0]?.from, { workId: "A", title: "work A", branch: "a" });
		strictEqual(entry.testedSha, "aaa");
		strictEqual(entry.noticeSent, true);
		const again = await q.announce("A", { ...at("/r/wt-a"), branch: "a", phase: "final_test" });
		deepStrictEqual(again.notices, []);
		strictEqual(again.entry.phaseAt, entry.phaseAt);
		strictEqual(again.entry.testedSha, "aaa");
		const ready = await q.announce("A", { ...at("/r/wt-a"), branch: "a", phase: "ready" });
		deepStrictEqual(to(ready.notices), ["upcoming>B"]);
		ok(ready.entry.phaseAt > entry.phaseAt);
	} },
	{ name: "a documentation-only merge goes ahead of a running final test, but still one turn at a time", run: async (m) => {
		const { q } = rig(m, { a: CODE, b: DOCS, c: ["docs/x.md"] });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "final_test" });
		await q.announce("B", { ...at("/r/b"), branch: "b", phase: "preparing" });
		await q.announce("C", { ...at("/r/c"), branch: "c", phase: "preparing" });
		const docs = await q.claim("B", at("/r/b"));
		strictEqual(docs.granted, true);
		strictEqual(docs.reason, "docs_only");
		strictEqual(docs.entry.docsOnly, true);
		const second = await q.claim("C", at("/r/c"));
		strictEqual(second.granted, false);
		strictEqual(second.reason, "holder_busy");
		strictEqual((await q.claim("A", at("/r/a"))).reason, "holder_busy");
	} },
	{ name: "a documentation-only entry ahead does not block a code merge", run: async (m) => {
		const { q } = rig(m, { a: DOCS, b: CODE });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "ready" });
		await q.announce("B", { ...at("/r/b"), branch: "b", phase: "preparing" });
		strictEqual((await q.claim("B", at("/r/b"))).reason, "granted");
	} },
	{ name: "ready goes before final_test, and of two final tests the earlier one goes first", run: async (m) => {
		const { q } = rig(m, { a: CODE, b: CODE, c: CODE });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "final_test" });
		await q.announce("B", { ...at("/r/b"), branch: "b", phase: "final_test" });
		const later = await q.claim("B", at("/r/b"));
		strictEqual(later.reason, "ahead");
		deepStrictEqual(later.ahead.map((entry) => entry.workId), ["A"]);
		await q.announce("C", { ...at("/r/c"), branch: "c", phase: "ready" });
		const a = await q.claim("A", at("/r/a"));
		strictEqual(a.reason, "ahead");
		deepStrictEqual(a.ahead.map((entry) => entry.workId), ["C"]);
		const b = await q.claim("B", at("/r/b"));
		deepStrictEqual(b.ahead.map((entry) => entry.workId), ["C", "A"]);
		strictEqual((await q.claim("C", at("/r/c"))).reason, "granted");
	} },
	{ name: "two preparing works: the first claimer gets the turn", run: async (m) => {
		const { q } = rig(m, { a: CODE, b: CODE });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "preparing" });
		await q.announce("B", { ...at("/r/b"), branch: "b", phase: "preparing" });
		strictEqual((await q.claim("B", at("/r/b"))).reason, "granted");
		const again = await q.claim("B", at("/r/b"));
		strictEqual(again.reason, "already_holding");
		strictEqual(again.granted, true);
	} },
	{ name: "a merged release removes the holder, tells the others the merge with its commit, and wakes the waiting work", run: async (m) => {
		const { q, stored } = rig(m, { a: CODE, b: CODE, c: CODE });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "final_test" });
		await q.announce("B", { ...at("/r/b"), branch: "b", phase: "preparing" });
		await q.announce("C", { ...at("/r/c"), branch: "c", phase: "preparing" });
		await q.claim("A", at("/r/a"));
		strictEqual((await q.claim("B", at("/r/b"))).entry.waiting, true);
		const { notices } = await q.release("A", { ...at("/r/a"), outcome: "merged", mergedSha: "m1" });
		deepStrictEqual(to(notices).sort(), ["merged>B", "merged>C", "turn_free>B"]);
		strictEqual(notices.find((notice) => notice.kind === "merged")?.mergedSha, "m1");
		const left = JSON.parse(stored.value ?? "[]") as { workId: string; waiting: boolean }[];
		deepStrictEqual(left.map((entry) => entry.workId).sort(), ["B", "C"]);
		strictEqual(left.find((entry) => entry.workId === "B")?.waiting, false);
		strictEqual((await q.claim("C", at("/r/c"))).entry.waiting, false);
		await q.release("C", { ...at("/r/c"), outcome: "aborted" });
		const granted = await q.claim("B", at("/r/b"));
		strictEqual(granted.reason, "granted");
		strictEqual(granted.entry.waiting, false);
	} },
	{ name: "an aborted release returns the work to its phase before the merge and keeps the entry", run: async (m) => {
		const { q } = rig(m, { a: CODE });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "ready" });
		await q.claim("A", at("/r/a"));
		const { notices } = await q.release("A", { ...at("/r/a"), outcome: "aborted" });
		deepStrictEqual(notices, []);
		const { groups } = await q.status();
		strictEqual(groups[0]?.holder, null);
		strictEqual(groups[0]?.order[0]?.phase, "ready");
	} },
	{ name: "refusals: claim before announce, release without the turn, announce while holding, bad phase and branch", run: async (m) => {
		const { q } = rig(m, { a: CODE });
		await rejects(q.claim("A", at("/r/a")), { code: "merge_not_announced" });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "preparing" });
		await rejects(q.release("A", { ...at("/r/a"), outcome: "merged" }), { code: "merge_turn_not_held" });
		await q.claim("A", at("/r/a"));
		await rejects(q.announce("A", { ...at("/r/a"), branch: "a", phase: "ready" }), { code: "merge_turn_held" });
		await rejects(q.announce("B", { ...at("/r/b"), branch: "b", phase: "merging" as "ready" }), { code: "invalid_merge_phase" });
		await rejects(q.announce("B", { ...at("/r/b"), branch: " ", phase: "ready" }), { code: "invalid_merge_branch" });
		await rejects(q.claim("A", { repo: "/r/a", target: " " }), { code: "invalid_merge_target" });
	} },
	{ name: "a work that ended leaves the queue, frees its turn and wakes the waiting work", run: async (m) => {
		const { q, active } = rig(m, { a: CODE, b: CODE });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "ready" });
		await q.announce("B", { ...at("/r/b"), branch: "b", phase: "preparing" });
		await q.claim("A", at("/r/a"));
		await q.claim("B", at("/r/b"));
		active.delete("A");
		deepStrictEqual(to(await q.workEnded()), ["turn_free>B"]);
		deepStrictEqual(await q.workEnded(), []);
		const { groups } = await q.status();
		deepStrictEqual(groups.map((group) => group.order.map((entry) => entry.workId)), [["B"]]);
		strictEqual((await q.claim("B", at("/r/b"))).reason, "granted");
	} },
	{ name: "status prunes ended works and lists each group in merge order with its holder", run: async (m) => {
		const { q, active, stored } = rig(m, { a: CODE, b: CODE, c: CODE, d: CODE });
		await q.announce("C", { ...at("/r/c"), branch: "c", phase: "preparing" });
		await q.announce("B", { ...at("/r/b"), branch: "b", phase: "final_test" });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "ready" });
		await q.claim("A", at("/r/a"));
		active.add("D");
		await q.announce("D", { ...at("/other"), branch: "d", phase: "preparing" });
		const { groups } = await q.status();
		deepStrictEqual(groups.map((group) => [group.repo, group.target, group.holder, group.order.map((entry) => entry.workId)]),
			[["/r/.git", "dev", "A", ["A", "B", "C"]], ["/other/.git", "dev", null, ["D"]]]);
		active.delete("D");
		strictEqual((await q.status()).groups.length, 1);
		deepStrictEqual((JSON.parse(stored.value ?? "[]") as { workId: string }[]).map((entry) => entry.workId).sort(), ["A", "B", "C"]);
	} },
	{ name: "merge order: holder, ready, final tests by phase time, then preparing by announce time", run: async (m) => {
		const base = { title: "", repo: "/r/.git", target: "dev", branch: "x", before: "preparing" as const, testedSha: null, files: [], docsOnly: false,
			noticeSent: false, waiting: false };
		const e = (workId: string, phase: "preparing" | "final_test" | "ready" | "merging", phaseAt: string, announcedAt: string) =>
			({ ...base, workId, phase, phaseAt, announcedAt });
		const order = m.queue.mergeOrder([e("p2", "preparing", "1", "5"), e("f2", "final_test", "4", "0"), e("p1", "preparing", "9", "2"),
			e("r", "ready", "8", "0"), e("f1", "final_test", "3", "9"), e("h", "merging", "7", "0")]);
		deepStrictEqual(order.map((entry) => entry.workId), ["h", "r", "f1", "f2", "p1", "p2"]);
		ok(!m.queue.outranks(e("p1", "preparing", "1", "1"), e("p2", "preparing", "2", "2")));
		ok(m.queue.outranks(e("f1", "final_test", "1", "1"), e("f2", "final_test", "2", "2")));
		ok(!m.queue.outranks(e("f2", "final_test", "2", "2"), e("f1", "final_test", "1", "1")));
		ok(!m.queue.outranks(e("f2", "final_test", "1", "1"), e("f1", "final_test", "1", "1")));
		ok(m.queue.outranks(e("r", "ready", "9", "9"), e("f", "final_test", "1", "1")));
	} },
	{ name: "worktrees of one repository share one group; another target is another group", run: async (m) => {
		const { q } = rig(m, { a: CODE, b: CODE });
		await q.announce("A", { ...at("/r/wt-a"), branch: "a", phase: "ready" });
		await q.announce("B", { ...at("/r/main", "main"), branch: "b", phase: "preparing" });
		strictEqual((await q.claim("B", at("/r/main", "main"))).reason, "granted");
		strictEqual((await q.claim("A", at("/r/other-wt"))).reason, "granted");
	} },
	{ name: "a turn that frees in one target wakes no waiting work of another target", run: async (m) => {
		const { q } = rig(m, { a: CODE, b: CODE, c: CODE });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "ready" });
		await q.announce("B", { ...at("/r/b", "main"), branch: "b", phase: "ready" });
		await q.announce("C", { ...at("/r/c", "main"), branch: "c", phase: "preparing" });
		await q.claim("A", at("/r/a"));
		await q.claim("B", at("/r/b", "main"));
		strictEqual((await q.claim("C", at("/r/c", "main"))).entry.waiting, true);
		deepStrictEqual((await q.release("A", { ...at("/r/a"), outcome: "merged" })).notices, []);
		deepStrictEqual(to((await q.release("B", { ...at("/r/b", "main"), outcome: "merged" })).notices).sort(), ["merged>C", "turn_free>C"]);
	} },
	{ name: "a claim recomputes the branch files, so a branch reduced to documents merges as documentation only", run: async (m) => {
		const { q, files } = rig(m, { a: CODE, b: CODE });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "final_test" });
		await q.announce("B", { ...at("/r/b"), branch: "b", phase: "preparing" });
		strictEqual((await q.claim("B", at("/r/b"))).reason, "ahead");
		files.set("b", DOCS);
		const claim = await q.claim("B", at("/r/b"));
		strictEqual(claim.reason, "docs_only");
		deepStrictEqual(claim.entry.files, DOCS);
	} },
	{ name: "a claim sends the upcoming notice only when the work did not announce its final test", run: async (m) => {
		const { q } = rig(m, { a: CODE, b: CODE });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "preparing" });
		await q.announce("B", { ...at("/r/b"), branch: "b", phase: "preparing" });
		deepStrictEqual(to((await q.claim("A", at("/r/a"))).notices), ["upcoming>B"]);
		await q.release("A", { ...at("/r/a"), outcome: "aborted" });
		deepStrictEqual((await q.claim("A", at("/r/a"))).notices, []);
	} },
	{ name: "withdraw removes the entry and frees a held turn for waiting works", run: async (m) => {
		const { q } = rig(m, { a: CODE, b: CODE });
		await q.announce("A", { ...at("/r/a"), branch: "a", phase: "ready" });
		await q.announce("B", { ...at("/r/b"), branch: "b", phase: "preparing" });
		await q.claim("A", at("/r/a"));
		await q.claim("B", at("/r/b"));
		const out = await q.withdraw("A", at("/r/a"));
		strictEqual(out.removed, true);
		deepStrictEqual(to(out.notices), ["turn_free>B"]);
		strictEqual((await q.withdraw("A", at("/r/a"))).removed, false);
	} },
	{ name: "a notice is an informational merge command that asks for no report", run: (m) => {
		const files = Array.from({ length: m.queue.NOTICE_FILES_MAX + 2 }, (_, i) => `src/f${i}.ts`);
		const notice: MergeNotice = { to: "B", kind: "upcoming", from: { workId: "A1234567890", title: "T", branch: "feat/a" }, repo: "/r/.git",
			target: "dev", files, docsOnly: false, mergedSha: null, key: "k" };
		const payload = m.queue.noticePayload(notice, (path) => path.replace("/r", "~"));
		strictEqual(payload.notice, "merge");
		ok(m.notice.isMergeNotice(payload));
		ok(!m.notice.isMergeNotice({ instructions: "x" }));
		ok(!m.notice.isMergeNotice(null));
		ok(!m.notice.isMergeNotice(["merge"]));
		const text = String(payload.instructions);
		ok(text.startsWith("Gateway merge notice (informational, no report needed)."));
		ok(text.includes("(A1234567)") && text.includes("~/.git") && text.includes("feat/a"));
		ok(text.includes(`Changed files (${files.length}): src/f0.ts`));
		ok(text.includes(`… (+2)`) && !text.includes(`src/f${m.queue.NOTICE_FILES_MAX}.ts`));
		ok(text.includes("Documentation or version values only: no.") && text.includes("merge feat/a into your branch first"));
		deepStrictEqual(payload.merge_notice, { kind: "upcoming", from_work_id: "A1234567890", from_title: "T", branch: "feat/a", repo: "~/.git",
			target: "dev", files, docs_only: false, merged_sha: null });
		const merged = String(m.queue.noticeText({ ...notice, kind: "merged", files: ["docs/a.md"], docsOnly: true, mergedSha: "abc" }));
		ok(merged.includes("merged into dev at abc") && merged.includes("Documentation or version values only: yes.") && merged.includes("zigmini merge-check --tested <the commit you tested> --target origin/dev: exit 0 means no new test run is needed (the security check rule still applies)."));
		const remote = String(m.queue.noticeText({ ...notice, kind: "merged", target: "origin/dev" }));
		ok(remote.includes("--target origin/dev:") && !remote.includes("origin/origin/"));
		const free = String(m.queue.noticeText({ ...notice, kind: "turn_free" }));
		ok(free.includes("call zgw_merge action claim again"));
		ok(String(m.queue.noticeText({ ...notice, files: [] })).includes("Changed files (0): none."));
		const exact = String(m.queue.noticeText({ ...notice, files: files.slice(0, m.queue.NOTICE_FILES_MAX) }));
		ok(exact.includes(`src/f${m.queue.NOTICE_FILES_MAX - 1}.ts. Documentation or version values only`) && !exact.includes("(+"));
	} },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	queue: await import(`${src}/merge/queue.ts`),
	notice: await import(`${src}/merge/notice.ts`),
});
