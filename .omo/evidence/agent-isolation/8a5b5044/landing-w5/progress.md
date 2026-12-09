# Wave-5 landing (work 8a5b5044): progress

## Preflight (2026-12-07)

- INT `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int`, branch `feat/agent-isolation-8a5b5044`, HEAD d0103dc2, clean.
- T30 lane `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t30`, branch `feat/agent-isolation-8a5b5044-w5-t30`, HEAD d8d23d79, clean.
- `git merge-base --is-ancestor <c> d8d23d79` exit 0 for d0103dc2, 474dcca5, d9c36fbc, 4b0d0c0e, d2daa32a, 9a446aed, 3f2e3c80.

## Merge 1: T30 lane

- `git merge --no-ff feat/agent-isolation-8a5b5044-w5-t30` on d0103dc2: no conflict, merge commit f89f25cd
  ("land wave 5 (todos 25-30) on integration branch"), author and committer owen-ever.

## Merge 2: origin/dev (in progress, not committed)

- `git fetch origin`: origin/dev 66dcf0fa (2.3.0-beta release, bugs 562/565/567/568 notes and evidence).
- `git merge --no-ff --no-commit 66dcf0fa`: conflicts in docs/patch-notes-next.md, host/omo-check/patches/README.md,
  the deploy manifest, test/unit/engine-compaction-original-package.guards.ts, test/unit/update-handoff-health.guards.ts.
  Auto-merged: CHANGELOG.md, package.json, test/mutation/private-strings.test.ts, test/unit/reconcile-stall.guards.ts.
- Resolved so far:
  - patch notes: kept every dev item; kept our 522-554 and 551-553 unchanged; dropped only rows and sections that dev
    shipped in 2.3.0-beta and removed from the notes (518, 519, 557, 558; each is in dev's `## 2.3.0-beta` CHANGELOG section).
  - CHANGELOG: git placed our agent isolation entry inside dev's `## 2.3.0-beta` section; moved it to `## Unreleased`.
    `git diff 66dcf0fa -- CHANGELOG.md` removes no dev line.
  - update-handoff-health guards: kept dev's bug-561 guard
    `bug-512-an-open-session-answer-without-a-session-id-fails-and-closes-nothing` (stricter: exact message and exact
    command list); our duplicate `an-open-session-answer-without-a-session-id-fails-the-check-and-closes-nothing` removed.

## Revision number check

- All 936 local and origin refs: highest committed deploy manifest revision is 12 (origin/dev). No ref uses 13 or zgw.13.
- Worktree `~/Developer/zgw-wt/fix-git-master-attribution-569-b79e7679` (bug 569, work b79e7679) uses revision 13 /
  `5.1.79-zgw.13`: dev's 22 patches + `omo-5.1.79-git-master-original.patch` (commit c5fc8550 on its branch, not on dev).
- Decision (orchestrator notice): our revision is the next free one after bug 569's; we do not commit our manifest until
  bug 569 lands on origin/dev, then merge origin/dev again and derive once on that tree.

## Derivation checks before bug 569 lands (no commit)

- Derivation script: replays the manifest's patch list with the repo's own `src/engine/apply-patch.ts` on a clone of stock
  5.1.79 and writes every `originalSha256` (stock) and `patchedSha256` (after the full chain).
- Chain dev rev 12 (22) + our 16, revision 14: 38 patches, 170 files, 0 stock mismatches, every patched target listed, every
  listed file touched. Identical file entries to the verifier's simulation (`task-30/verify-attempt-1/manifest-rev13-simulated.json`);
  only the two reopen files differ from our rev 11, and they equal dev's rev 12 values. Kept as
  `manifest-provisional-pre569-derived.json` (not the final manifest).
- Chain dev rev 12 (22) + bug 569's patch (sha256 b0d572f3...) + our 16: 39 patches, 170 files, 0 stock mismatches,
  applies cleanly although 7 of our patches (t10, t11, t14, t15, t16, t18, t19) also change omo.js or omo-task.js.
- Candidate fixture derivation (original = base chain, patched = base chain + fixture patches) reproduces HEAD's
  `agent-isolation-candidate.manifest.json` (83 entries) and `agent-isolation-candidate-pre-t14.manifest.json` (62 entries)
  exactly. Both list omo.js (and the full one omo-task.js), so their hashes change once bug 569 is in the base.

## Bug 569 follow-up seen while waiting

- Bug 569's branch gained 66f0fd4b (still not pushed, not on origin/dev 66dcf0fa): `test/fixtures/engine-5179-memory-receipts-pristine.json`
  pins the manifest's final `omo.js` patchedSha256. The rule holds on both sides today (ours f89f25cd: eda9fe59..., dev 66dcf0fa:
  f70f05ca...). After the final merge this fixture takes the derived manifest's final `omo.js` hash (no hand edit); the apply
  step (`landing-w5-root/scripts/build_rev.py`, `memory_fixture`) does it.
- Local `dev` is e073a189 (unpushed bug 558 docs merge, no bug 569); the landing merges origin/dev only.

## Rehearsal of the final merge (scratch worktree, nothing pushed)

- Detached scratch worktree in the landing root: 66dcf0fa + bug 569's 66f0fd4b merged locally (5b972c85, scratch only), then
  `git merge --no-ff --no-commit` of it into a detached f89f25cd (the same direction as on INT).
- Conflicts: patch notes (3 hunks), patches README (1), deploy manifest, memory-receipts fixture (1), compaction guard (2),
  update-handoff guard (1). 569's patch-note row and section auto-merge.
- One scripted resolution (`landing-w5-root/scripts/land.py`) applied: revision 14 = dev's 23 patches + our 16 (39 patches, 170
  files, 0 stock mismatches, every target listed); candidate fixtures change only omo.js (both) and omo-task.js (full);
  memory-receipts fixture takes the derived omo.js hash; guard pin revision 14 with dev's list then ours; README section
  revision 14 above dev's 13 and 12; CHANGELOG entry under Unreleased; revision-11 texts and the contract-engine path examples
  name revision 14. Result: no conflict marker, all JSON parses, the diff against dev+569 removes no dev CHANGELOG line; the
  only patch-notes line differing from dev is our todo-29 status of the agents-design doc item (our side's own change).

## Final merge (after the orchestrator's RESUME: bug 569 merged at 33080490)

- `git fetch origin`: origin/dev 33080490 (contains c5fc8550, 66f0fd4b, 1164914b, 68eeaf11). Commits that came in on top of
  f89f25cd: 32 (list: `landing-w5/incoming.txt`).
- Revision check before fixing the number: 937 local/origin refs, highest committed revision 13 (origin/dev), no ref names
  revision 14 or zgw.14; of 44 worktrees only this INT tree (uncommitted) and my rehearsal tree carry 14.
- The open 66dcf0fa merge was aborted (`git add CHANGELOG.md` first: my unstaged CHANGELOG edit blocked the reset), tracked
  tree back at f89f25cd, untracked landing evidence kept. Then `git merge --no-ff --no-commit 33080490`.
- Conflicts: patch notes, patches README, deploy manifest, memory-receipts fixture, engine-5179-failover guards, compaction
  guard, update-handoff guard. All but the failover guard resolved by `landing-w5-root/scripts/land.py` exactly as rehearsed;
  the manifest, the three isolation fixtures and the memory-receipts fixture equal the rehearsal's derived files.
- engine-5179-failover guards (new versus the rehearsal, dev 1164914b): dev added `PLUGIN_PATCHES`/`withoutBundle` so its replay
  skips the plugin patches and strips omo.js sections, because the fixture lacks omo.js. Our todo-30 change already loads every
  patch target outside the fixture from the pinned stock tree and replays every manifest patch in full, which covers
  git-master-original's omo.js and omo-task.js sections too. One copy kept (ours, the full replay); dev's helper and its call in
  the replay loop removed. Checked by the targeted unit run (engine-5179-failover) and the mutation spec.
- Manifest revision 14 (`5.1.79-zgw.14`): dev's 23 patches + our 16 = 39, 170 files, 0 stock mismatches, every patched target
  listed, every listed file touched. Baseline fixture = dev's revision-13 manifest; candidate fixtures change only omo.js (both)
  and omo-task.js (full); memory-receipts fixture patchedSha256 = derived final omo.js hash (d14f012c...).
- Patch notes: highest used number 569 (re-checked over all refs and worktrees); 570-572 placed after 569.
- CHANGELOG Unreleased: our agent isolation entry (moved out of dev's 2.3.0-beta section), a revision-14 landing line and the
  570-572 line. No dev line removed.
- `bun install --frozen-lockfile --prefer-offline`: added the lane's two devDependencies (@ast-grep/cli, typescript-tsserver)
  to node_modules from the local cache; bun.lock unchanged.

## Engine build and heavy runs

- Contract-engine cache `landing-w5-root/zgw-contract-engine` seeded through the repo's own path (`ensureContractEngine` ->
  `buildContractTree` -> `buildPatched`, hashes verified) from the verified stock clone (`landing-w5-root/scripts/seed-engine.ts`).
  Attempt 1 failed (cache folder missing; the repo's `buildContractEngine` makes it, my script did not). Attempt 2 failed with
  `engine_candidate_executable_escape`: Node `cpSync` rewrote the stock tree's relative symlinks to absolute ones into the source
  clone, so `relocateSymlinks` (which only re-targets links into the generation's own stock) left `.bin/omo` pointing outside.
  Fixed with `verbatimSymlinks: true`. Attempt 3 exit 0: deploy `5.1.79-zgw.14` and isolation base `5.1.79-zgw.13`.
- Installer smoke attempt 1: smoke homes lacked `omo/` (setup makes it), both SMOKE_FAIL on mkdtemp; attempt 2 queued behind
  another project's exclusive heavy mutation run and was stopped by me (SIGTERM to its process group) while queued: it left
  `.wait-49919.json` in the slot folder, a direct reproduction of bug 571. The targeted checks then run as one sequential
  test-slot run (`landing-w5-root/scripts/targeted.sh`, log `runs/targeted.log`).

## Patch notes

- Next free numbers checked over origin/dev, all local and origin branches and every worktree: highest used 569.
  Recorded 570 (init-deep contracts leave processes), 571 (heavy-slot wait record left), 572 (preload afterAll over 5 s).
  Re-check before commit.

## Targeted run 1 on revision 14 (VOID, bug 569 follow-up takes revision 14)

- Run: `landing-w5-root/scripts/targeted.sh` through the test slot, started at 22:2x, ran 22:27:56-22:31:31 (not stopped: by the
  time the orchestrator's notice about work 43e30c37 arrived (2026-12-07 23:45) it had already finished; no process of mine was running).
  Tree: HEAD f89f25cd + uncommitted merge of origin/dev 33080490 with the revision-14 resolution. Log `runs/targeted.log`.
- Results (recorded, not counted as final evidence): smoke zgw.14 SMOKE_OK (both capabilities); smoke zgw.13 base
  SMOKE_FAIL `engine_capability_missing:agent_tool_authority_binding` (expected refusal); tsc exit 0; 33 unit files 548 pass /
  0 fail; reopened-rotation 2/0; agent-isolation-chain 1/0; git-master-attribution 2/0; F3 live driver exit 0
  (`f3-live-rev14/`).
- Why void: work 43e30c37 (branch fix/git-master-prefix-569-43e30c37, local only, worktree
  `~/Developer/zgw-wt/fix-git-master-prefix-43e30c37`) commits manifest revision 14 / `5.1.79-zgw.14` (23 patches, last
  `omo-5.1.79-git-master-original.patch`, which it changes). Read only; not modified. Our revision 14 collides and the engine
  bytes change, so these runs must be repeated once on the final tree after it lands (expected revision 15).
- Bug 571 wait record `.wait-49919.json` (my stopped queued smoke run): gone from the slot folder (reaped by a later acquire);
  I removed nothing. Slot folder now holds only another work's `test-1`/`total-1`.
- Nothing committed; the revision-14 manifest stays uncommitted in INT's open merge.

## Final landing on origin/dev 6d14d9cb (bug 569 follow-up merged): revision 15

- `git fetch origin`: origin/dev 6d14d9cb (adds 932f6f90, 7f89ac42, 228e4e02 and the merge on top of 33080490); 36 commits came in
  on top of f89f25cd (`incoming.txt`). Dev's manifest: revision 14, `5.1.79-zgw.14`, 23 patches. Revision 15: none of 939 refs
  and none of 44 worktrees uses it.
- Stale 33080490 merge aborted (`git add -u` first), tree back at f89f25cd; `git merge --no-ff --no-commit 6d14d9cb`. Same 7
  conflicts; resolved by `land.py` (README text adjusted for a revision-14 base) and the failover-guard rule (one copy: our full
  replay). Manifest revision 15 = dev's 23 + our 16 = 39 patches, 170 files, 0 stock mismatches, every target listed. Candidate
  fixtures change only omo.js (both) and omo-task.js (full); memory-receipts fixture = derived final omo.js hash.
- Bug numbers re-checked over all refs and worktrees: highest used 569; 570-572 kept, placed after 569.

| Run | Command | HEAD | Tree | Uncommitted diff | Exit | Disk / fseventsd before/after | Log |
|---|---|---|---|---|---|---|---|
| build-engine-rev15 | `~/.bun/bin/bun ~/Developer/zigmini-gateway-wt/landing-w5-root/scripts/seed-engine.ts ~/Developer/zigmini-gatew` | f89f25cdf2b5 | 1c53e542e346 | 5b3e1e45c2d3 | 0 | 81.4/80.8 GiB, fseventsd 5.4/8.5 MB | `runs/build-engine-rev15.log` |
| targeted-rev15 | `sh ~/Developer/zigmini-gateway-wt/landing-w5-root/scripts/targeted15.sh` | f89f25cdf2b5 | 1c53e542e346 | 5b3e1e45c2d3 | 0 | 80.8/80.5 GiB, fseventsd 8.7/11.0 MB | `runs/targeted-rev15.log` |
| mutation-A | `~/.bun/bin/bun scripts/mutation-run.ts update-handoff-health engine-5179-failover contract-engine engine-5179-` | f89f25cdf2b5 | 1c53e542e346 | 5b3e1e45c2d3 | 0 | 80.5/80.1 GiB, fseventsd 11.1/10.7 MB | `runs/mutation-A.log` |
| mutation-B | `~/.bun/bin/bun scripts/mutation-run.ts agent-isolation-t02 agent-isolation-t05 agent-isolation-t06 agent-isola` | f89f25cdf2b5 | 1c53e542e346 | 5b3e1e45c2d3 | 0 | 80.1/80.0 GiB, fseventsd 10.7/10.4 MB | `runs/mutation-B.log` |

- targeted-rev15 steps: smoke zgw.15 SMOKE_OK; smoke zgw.14 base refused `engine_capability_missing:agent_tool_authority_binding`
  (expected, step exit 1); tsc 0; unit 33 files 548/0; reopened-rotation 2/0; agent-isolation-chain 1/0; git-master-attribution
  2/0; F3 live driver exit 0 (`f3-live-rev15/`).
- Mutation A (9 files: agent-tool-packaging, contract-engine, engine-5179-failover/-git-master-original/-memory-receipts/
  -session-held-reopen, private-strings, reconcile-stall, update-handoff-health): 9/9 passed, every sampled mutant killed.
  Mutation B (agent-isolation t02, t05-t09, t11-t14, which copy the re-derived candidate fixtures): 10/10 passed. Seeds and
  mutants: `runs/mutation-A.log`, `runs/mutation-B.log`, `mutation-runs/*.json`.
- Deviation: `--clean-env` dropped `ZGW_CONTRACT_ENGINE_CACHE`, so the mutation runner built its contract engine in the default
  per-user cache (`$DARWIN_USER_CACHE_DIR/zgw-contract-engine/5.1.79-e4dc7aef8e73e767`, builder = my runner pid 72239) through
  `installStock`, which runs `bun add omo-ai@5.1.79` against the npm registry (estimated network access; the targeted run used
  my own cache). That link and generation were removed after mutation B; the other four caches there are other works'.
- Void earlier evidence kept for the record: `runs/targeted.log`, `f3-live-rev14/` (revision-14 bytes, superseded).
