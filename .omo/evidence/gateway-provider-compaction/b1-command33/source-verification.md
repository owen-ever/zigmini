# B1 command33 correction phase - source and docs handoff verification

Verdict: **CONFIRMED (phase scope only)** with three recorded limits below.
This is a phase evidence check. It is not final candidate approval, not whole-feature approval and not the independent gate review. The next phase must still build and execute the actual `5.1.35-zgw.7`.

Baseline: `745e1205878fe3a4e8476b34aa5e9af40b7b1381`. No test, build, mutation, live, Android or browser run was repeated here.
Paths below use `~` for the home folder. Evidence directory: `.omo/evidence/gateway-provider-compaction/b1-command33/` (preservation tree, and the same name in the sibling `-notices` tree).

## 1. Inputs consumed (all present)

| File | Present | Note |
| --- | --- | --- |
| `engine-DoneClaim.md` | yes | preservation tree |
| `red-revision6.json` | yes | sha256 `ca3839a9...3466` |
| `source-result.json` | yes | sha256 `a266fb33...6c4d` |
| `docs-DoneClaim.md` | yes | notices tree |
| parent `.omo/ulw-execute/b1-command33.md`, `final-review-01.md` (B1 REJECT) | yes | read |

The task text named a `preservation/b1-command33/` subfolder. The files actually live directly in `b1-command33/`. Treated as a path wording difference, not a missing file.

## 2. B1 original defect vs. correction (confirmed)

Review B1: `armIdleApply` -> `applyGeneratedCompaction` hard-codes `reason:"extension"`, start frame has no `blocking:false`, so `src/hub.ts` classifies it as blocking and stores/sends "wait" notices.
The new `omo-5.1.35-compaction-idle.patch` changes exactly that chain:
- `compaction/index.js` hunk at line 138 (idle caller) passes `undefined, false`.
- `speculative.js` adds `blocking = true` default parameter and forwards `blocking` in `applyCompaction` options. Other callers (index.js lines 399/447/503 in the old source) keep the default, so they stay blocking.
- `agent-session.js` forwards `blocking` into `compaction_start`, the rejection frame, and all `compaction_end` frames (five emit sites).
- Three `.d.ts` declarations add an optional `blocking`.
No gateway code changed, so the existing classifier, store and transmission run unchanged.

## 3. Red evidence (confirmed)

`red-revision6.json` and `red/idle-observations.json`:
- Source: preserved actual `.6` dist (`/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6`), no idle patch at run time (`implementationPatchExistedAtRun:false`).
- Exit code 1, 0 pass / 1 fail, failure text `idle producer must not transmit waiting notices`.
- Producer path recorded: `armIdleApply -> applyGeneratedCompaction -> AgentSession.applyCompaction -> _executeCompaction`; real Hub + Store, fake RPC only.
- Emitted frames: `compaction_start` and `compaction_end` with `reason:"extension"`, requestId `public-request-0`, and **no `blocking` field** on either frame. This matches the review's `"gatewayBlocking": true` observation.
- Counts: stored 4, transmitted 4, one stored wait notice (`compaction-started`, Korean wait message) and one completion notice.
- Independent hash check: the six actual `.6` files now on disk have the exact "before" sha256 values recorded in `green/idle-source-identity.json` (index.js `5e574d51...`, speculative.js `52c8b1ca...`, agent-session.js `facd274b...`, types.d.ts `5de4fa4f...`, agent-session.d.ts `7e8e254b...`, speculative.d.ts `b06418c8...`). So the red ran against the unmodified `.6` source.

## 4. Corrected projected source (confirmed)

Read `test/unit/engine-compaction-preservation-idle.guards.ts` (new, 6 guards):
- Same behavioral assertion text as red: `deepStrictEqual(transmitted, [], "idle producer must not transmit waiting notices")`, plus a matching `stored` assertion and `blocking === [false,false]` on both frames.
- Frames come from `engine.run(scenario)`, the actual producer bodies. They are replayed twice into a real Hub to test dedupe. No ideal idle frame is injected.
- Controls kept: idle success, idle stale (`failure.kind` stale), idle abort, idle exception, manual success, and "blocking consumes warm speculative summary". The manual and blocking cases assert the exact four-event order `session.compaction, notice, session.compaction, notice`, 4 stored, and no `blocking:false` frame.
- `green/idle-observations.json`: idle success has both frames `blocking:false`, stored 0, transmitted 0, compactions 1, dispatches 1.
- `source-result.json` records: scoped tests exit 0 (266 pass / 0 fail / 568 expects), `bun run typecheck` exit 0, `git diff --check` exit 0, wrapper exit 0, with the exact wrapper string.
- Removed lines in tracked test diffs (reviewed all): only source-reader refactor (reuse of the existing four-patch reader) and signature/export changes. No assertion line was removed or weakened. `compaction-notices.guards.ts` has a one-line export change.
- Patch applied to the actual `.6` full-file bytes: `git apply --check --unidiff-zero -p1` on a throw-away copy of the six `.6` files exits 0 (copy deleted; the `.6` tree was not touched).

## 5. Hashes, patch bytes, whitespace (confirmed)

- The 9 changed-source sha256 values recomputed here equal the table in `engine-DoneClaim.md` (all 9 match, including the idle patch `26ffafea...a1afa8` and `sources.json` `cfe3daf2...0e80`).
- Original four compaction patches (model, refusal, preservation, intent) and every other tracked patch/manifest: `git status` shows no modification and `git diff --stat 745e120 -- host/omo-check/patches` is empty. Only the idle patch is new (untracked).
- `git --no-pager diff --check`: preservation tree exit 0, notices tree exit 0. Trailing whitespace scan of the new untracked files and evidence: no hits.
- Home-path scan (`/Users/`, `/home/`) of the evidence directories and changed/new source files: none. In the notices tree the only matches are three pre-existing lines (`CHANGELOG.md:333`, `docs/operator.md:161`, `docs/operator.ko.md:178`), none of them in this diff. The fixed repository security check is still the parent's job before commit.

## 6. Documentation handoff (confirmed)

`docs-DoneClaim.md` matches the actual diff: 6 files, 6 insertions, 4 deletions (`manual.md`, `manual.ko.md`, `operator.md`, `operator.ko.md`, `patch-notes-next.md`, `CHANGELOG.md`). EN and KO each add one sentence group with the same three claims (idle apply gives no wait notice; manual keeps start/terminal notices; operator: nonblocking origin kept through start/end events and per-request dedupe kept for manual/actual blocking).
`patch-notes-next.md` and `CHANGELOG.md` say that `.7` build, runtime, live and full checks have **no passing record yet**, that `.6` evidence is reusable only within source-equivalence and is not relabeled as `.7`, and that dev integration has not happened. No premature `.7`/live/deployment claim found. No source, test, manifest or version file changed in the notices tree.

## 7. Limits and missing proof (not blockers for this phase)

1. Exit codes and counts for the scoped tests and typecheck come from `source-result.json` / `red-revision6.json` as written by the producer. No raw wrapper log (the `B1_TEST_EXIT` / `B1_TYPECHECK_EXIT` marker lines) is stored in the evidence directory, so these are receipts, not re-run proof. I did not re-run them, as instructed.
2. GNU `patch -p1 --dry-run` (and plain `git apply --check`) reject the idle patch's one-line hunks. The existing patches use the same zero-context hunk form (intent 31, preservation 80, model 13 such hunks), and `git apply --unidiff-zero` accepts it. This looks like a property of the repo's patch format, not a new defect. The real standard-flag installer check is the package phase's job (README requires standard context for the real `buildPatched`). The package owner must prove `buildPatched` accepts the idle patch on actual `.6`/pristine input.
3. In `docs/operator.ko.md` and `docs/operator.md` the tail of the added sentence was cut off in my view (long-line clamp). Parity there rests on the matching 1-line/1-line diff stat and the DoneClaim text, not on a full read of both tails.

## 8. Still required (parent / later phases)

Actual `.7` packaging with full-file hashes and `.7` explicit runtime proof; full `test:all`; fresh complete mutation run (the 6 new guards are in the existing `GUARDS` array, candidate enumeration only so far); the fixed security check; the same independent reviewer's follow-up. Nothing here substitutes for them.
