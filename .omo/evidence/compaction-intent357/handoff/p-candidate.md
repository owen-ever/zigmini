# p-candidate handoff (357 plan todo 6 + R-8, R-16, R-17, R-18: manifest revision 8, candidate 5.1.51-zgw.8)

Status: DONE. Worktree ~/Developer/zigmini-gateway-wt/compaction-intent357-d554746c, branch fix/compaction-intent357-d554746c,
HEAD 84b1afbc (checked before editing). Nothing committed, merged, pushed, stashed, reset or cleaned. ~/.zigmini was only read
(cp -c source); its omo listing is identical before and after. No model, network, paid API or production process was used.
All six required handoffs (e3-cleanup, e1a-core, e1b-summary, e1c-gaps, e2-payload, verify-b) were present and read.

## Manifest revision 8 (host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json)
- revision 8, candidate "<zigmini home>/omo/5.1.51-zgw.8" (5.1.51-zgw.8 unused in all refs; only 5.1.35-zgw.8 exists).
- patches: the 11 revision-7 patches + omo-5.1.51-compaction-original.patch + omo-5.1.51-compaction-original-payload.patch.
- files: 91 = the 77 revision-7 entries (same order, originalSha256 unchanged, 19 patchedSha256 updated) + 14 appended new
  entries (convention of bug 369: new entries at the end): compaction/{deterministic-fallback.d.ts, log.d.ts, log.js,
  resume-slice.d.ts, resume-slice.js, task-intent.d.ts}, core/{lifecycle-delivery.js, session-manager.d.ts, session-manager.js},
  modes/rpc/{client-admission-record.js, client-admissions.js}, anthropic-subscription/session-stream.{d.ts,js},
  compaction/openai-remote-convert.d.ts. Hashes: src/engine/apply-patch.ts applyPatch over the real stock tree in manifest order;
  then verified independently by src/engine/install.ts buildPatched (both hash sides) in the isolated build below.
- manifest sha256 c636fa0e7e1992214048c6fa7e9a270225deeb793afa6bb2a405a644e1f6f527. Revision 7 bytes stay reproducible: the
  11 old patch files are byte-equal to HEAD, and the package guard replays them from stock to the pinned revision-7 file list
  (sha256 of JSON of its 77 entries b911c602...1dff). No patch content was changed by this node.
- Finding: the two 357 patches touch disjoint files, so swapping only those two gives identical bytes (the installer accepts it,
  correctly). The package guard asserts the disjointness; the refused order cases move a 357 patch before thinking-scope.

## compat.json
- Bug 369 (1b2688d0) changed only `verifiedAt` in src/engine/compat.json with its revision. Same done here: "2026-11-19" ->
  "2026-11-20" (today KST). No test reads verifiedAt; omo/senpi pins unchanged.

## R-18 isolated build and candidate
- QA = mktemp -d under $TMPDIR; cp -c -R ~/.zigmini/omo/5.1.51 -> $QA/gateway/omo/5.1.51; a bun script called
  buildPatched("5.1.51", "$QA/gateway/omo", "<repo>/host/omo-check/patches") through
  `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy omo-check -- bun <script> ...` (clean env). Result: BUILT 5.1.51-zgw.8.
- `ls -la ~/.zigmini/omo` before/after: identical (cmp). Built tree cloned (cp -c -R) to
  .omo/artifacts/compaction-intent357/candidate (gitignored by `.omo/*`). $QA was moved to the trash.
- Evidence .omo/evidence/compaction-intent357/candidate.json: manifest sha256, 13 patch sha256s, 91 manifest files all match the
  built tree, built tree 29692 files + 13 symlinks (digest 7acf0fcc...1f67), listing hash before == after.

## Contract test engine and lab loader
- test/fixtures/contract-engine.ts needed no change: its cache key is the manifest hash, so a new folder
  ($TMPDIR/zgw-contract-engine/5.1.51-c636fa0e7e199221) holds stock + zgw.8. I seeded its stock with cp -c of the existing
  revision-7 cache stock (no npm download); buildContractEngine then built and hash-checked zgw.8. The rev-7 cache is untouched.
- test/fixtures/engine/compaction-original/lab.ts: new listedOrderError; once any requested patch is listed, the requested
  patches must be the manifest entries right after the chain, in order (the chain up to and including them), else it throws
  compaction_original_lab_order. Unlisted (scratch roots with an older manifest) keeps the old behavior.
- Existing engine guards that pinned revision 7 (needed so they find the right engine; not in the brief's file list):
  engine-5151-thinking-scope.guards.ts (chain = patches before its own, no longer "must be last"), engine-5151-terra.guards.ts
  and engine-5151-memory-receipts.guards.ts (revision 8, zgw.8, position from the end, 91 files),
  engine-5151-failover.guards.ts (replays the 357 sections for files its pristine fixture holds, so 19 whole-file hashes still
  bind; the 14 files outside the fixture are bound by the new package guard; exact counts kept).

## New tests (15 new; 6 mutation tests = 40%)
- test/unit/engine-compaction-original-package.{test,guards}.ts (8): "current candidate and runtime share exact patch bindings"
  (manifest shape, revision-7 reproducibility, chain replay == every manifest hash, every 357 target listed and present in stock,
  no /dev/null diffs, built contract candidate and stock verifyHashes, lab chain bytes == manifest, buildPatched on a sparse copy
  of the real stock gives zgw.8) and 7 "wrong manifest order bytes or launcher is rejected before runtime" cases (original patch
  before thinking scope, payload before thinking scope, wrong patched hash of session-manager.js, wrong pristine hash of
  rejected-recovery.js, session-stream.js unlisted -> engine_patch_unlisted, lifecycle-delivery.js missing in stock, payload patch
  missing): each throws, no candidate or partial folder exists, so nothing can launch. ZGW_COMPACTION_ORIGINAL_PACKAGE_EVIDENCE
  writes p-candidate/task-6-failure.json.
- test/contract/compaction-original.contract.test.ts (C1): the real Hub + Store over the G1 capture fixture produce the prompt
  (trimmed body, receipt). Then the contract harness (bridge + built zgw.8 engine, temp session file, local scripted fake model,
  keepRecentTokens 64) runs it: the session user entry carries the receipt byte for byte; manual `compact` is accepted; the single
  checkpoint has details.protectedOriginal (revision 1, the receipt) and a summary starting with the region (once); the next
  provider request holds the region once and whole.
- test/mutation/engine-compaction-original{,-summary,-fallback,-gaps,-payload,-claude}.test.ts with the shared runner
  test/fixtures/engine/compaction-original/mutation.ts (format of the thinking-scope runner: seed, control, per-mutant child,
  budget, evidence JSON, EQUIVALENT). Guards used: GUARDS (payload: GUARDS + BEHAVIOR_GUARDS, same loader). Copy:
  src/engine/apply-patch.ts, manifest, patch folder. Sample size ZGW_MUTATION_COUNT (default 40).

## Before / after
- Package guards on the revision-7 manifest (scratch root): 3 pass / 5 fail (the happy guard fails on revision; the new-file
  scenarios cannot find their entries) -> p-candidate/before-package-revision7.txt. After: 8/8 pass.
- C1 on the revision-7 engine (ZGW_OMO_BIN = cached zgw.7): fails at get_state (no originalInputProtectionVersion)
  -> p-candidate/before-c1-revision7.txt. On zgw.8: pass (after-c1.txt).

## Mutation (survivors killed by stronger guards; 2 equivalents)
- The first run (sample 10, seed 18432680 for gaps) had 1 survivor; a sweep of all 212 candidates found 9. Killed by stronger guards:
  - gaps: the later checkpoint whose kept range starts at the earlier valid checkpoint stays valid (`&&`->`||` on the path filter);
    a custom entry of another type naming c2 and a non-compaction entry with a forged record change nothing (2 marker-condition
    mutants + `type !== "compaction" &&`).
  - fallback (resume slice): a protected slice carries no escaped copy of the earlier region; an unprotected slice carries the
    earlier checkpoint whole, region included (both mutants of `protection && latest !== undefined`).
  - original: append_session_entry with only `originalInputs` is refused; a malformed held-delivery list gives
    original_input_invalid (boolean-flip of that return).
- EQUIVALENT (with reasons in the runners): original `actual.digest !== expected.digest ||` -> `&&` (both values pass
  protectedOriginalError first, so the digest covers every compared field; equal digests <=> equal records short of a SHA-256
  collision); gaps second `||` -> `&&` on `type !== "compaction" || inactive.has || protectedOriginal === undefined` (only an
  already-inactive or record-less compaction is judged again; neither can change the set).
- After strengthening, full sweeps: 210/210 killed. Then the required command
  `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 ZGW_MUTATION_EVIDENCE_DIR=<WT>/.omo/evidence/compaction-intent357/mutation bun run test:mutation engine-compaction-original`
  (fresh random seeds): exit 0, files 6/6, survivors 0. Seeds: claude 1844645390 (15/15), fallback 1137445503 (34/34), gaps
  1233426951 (37/37), payload 503231393 (28/28), summary 1555874906 (13/13), original 776344540 (40/40). Evidence JSONs in
  .omo/evidence/compaction-intent357/mutation/ (the earlier sample-10 run's JSONs, incl. the gaps survivor, are kept there too);
  log p-candidate/mutation-final.txt, pre-strengthening sweep p-candidate/mutation-full-sweep-before-strengthening.txt.

## Verification (clean env, heavy slot, foreground)
- `bun test` of all 7 test/unit/engine-compaction-original*.test.ts + engine-5151-thinking-scope + engine-compaction-package +
  engine-5151-{terra,memory-receipts,failover} + agent-tool-packaging + package-shape + contract-engine: 148 pass / 0 fail
  (p-candidate/after-unit.txt).
- `bun test test/contract/compaction-original.contract.test.ts`: 1 pass.
- `bun run typecheck`: exit 0 (p-candidate/typecheck.txt).
- Private-pattern check of every changed/new file (home path, /Users/, user name, /var/folders): 0 hits. .log files are
  gitignored repo-wide, so evidence logs are stored as .txt.

## Files written by this node
host/omo-check/patches/{omo-5.1.51-gateway-port.manifest.json, README.md (new revision 8 section)}, src/engine/compat.json,
test/fixtures/engine/compaction-original/{lab.ts, mutation.ts (new)}, test/unit/engine-compaction-original-package.{test,guards}.ts,
test/contract/compaction-original.contract.test.ts, test/mutation/engine-compaction-original*.test.ts (6),
test/unit/engine-5151-{thinking-scope,terra,memory-receipts,failover}.guards.ts,
test/unit/engine-compaction-original{,-fallback,-gaps}.guards.ts (added assertions only), evidence above.
Not mine: patch/claude.ts/payload+fallback guards modifications from e3 and the orchestrator (already in the tree).

## Open items for next nodes
- D: CHANGELOG.md / docs/patch-notes-next.md not touched (out of scope).
- Cleanup: my scratch folder and $QA are in the trash. A $TMPDIR/zgw357-allmut.test.ts (dated before this node) is not mine.
- The contract engine cache 5.1.51-c636fa0e7e199221 must be rebuilt if the manifest changes again (key = manifest hash).
