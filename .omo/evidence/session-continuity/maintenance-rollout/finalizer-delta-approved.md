# Narrow finalizer delta gate: 9631b87

recommendation: APPROVE
confidence: HIGH for the scoped local B1 correction
blockers: []

Reviewed commit: `9631b872dc0ced4cb87657482d11e3ef28d5aadc`, against `3d931f4`. This approves the local session-header/RPC-entry correction, not deployment, live readiness, or completed finalization. No finalizer execution occurred in this review.

## originalIntent

Finish the already-authorized gateway/native rollout without another restart. Preserve the same parent, paused Goal, todo, history and protected controls; complete only the two reviewed service configurations and one marker-first public Goal resume after the existing idle/readiness proofs. Keep the simple independent monitor, not a human terminal/SSH prerequisite.

## desiredOutcome

The finalizer must recognize the actual preserved saved baseline: raw JSONL contains a session header, but captured RPC entries do not. Correct that boundary without dropping raw bytes, filtering later records, weakening preservation, or changing the previously reviewed safety/runtime/no-repeat guards.

## userOutcomeReview

The correction satisfies this narrow outcome. Independently reconstructed saved state now passes the unchanged `assertPreserved` against the original captured RPC snapshot. Every one of the 869 entries matches, not merely the count. All state, handle, todo, parsed Goal, serialized Goal bytes and raw history bytes match. The former header-included shape still fails with `history_prefix_changed`, proving the acceptance was not obtained by disabling the preservation check.

No concrete delta blocker remains. Operational completion remains a separate action: this review did not contact the live runtime or execute the finalizer.

## Scope and criterion mapping

Path aliases:

- `R` = `/Users/janos/Developer/zigmini-gateway-wt/continuity-finalization-delta-20261001`
- `M` = `/Users/janos/Developer/zigmini-gateway-wt/session-continuity-maintenance`
- `A` = `.omo/evidence/session-continuity/maintenance-rollout`
- `D` = `M/A/cutover-run-20261001-d`

Criterion IDs are inherited from `M/A/finalizer-initial-review.md`, not newly invented requirements:

- **CF-01:** finish the authorized held rollout without another gateway/native restart. The B1 false preservation rejection is removed locally.
- **CF-04:** correctly verify exact Goal/todo/history/model/explicit HIGH/compaction preservation. Real captured-input comparison passes with the entire raw buffer retained.
- **CF-02/03/05/06/07:** admission/no-repeat, readiness, runtime/source/config, two-service-only and marker-first one-resume guards must not change. The finalizer outside `savedSnapshot` is byte-identical to the preceding commit; `cutover.ts` is unchanged. These guards were not broadly re-reviewed or exercised live.
- **CF-08:** no native/vendor/product changes or prohibited reviewer operations. The four-file diff contains only the finalizer correction, its regression, its receipt, and the independent monitor prefix option. No jobs, Goal, runtime, health, live RPC or SQLite were accessed or mutated by this review.

## B1 resolution

**Status: RESOLVED.**

Evidence pointers:

- `R/A/finalize-bootstrap.ts:243-281`: optional saved-input directory defaults to the unchanged `PRIOR`; the first JSONL record is separated, required to be `type: "session"` with `TARGET.uuid`, and excluded from `entries`. The original `sessionBytes` Buffer is returned without trimming or rewriting it.
- `R/A/finalize-bootstrap.test.ts:14-31`: the regression checks the complete expected entry sequence and full raw history including its header/newline through the real filesystem reader.
- `R/A/cutover.ts:264-272`: unchanged parsed Goal/raw Goal/todo/protected-state/entry-prefix/raw-byte-prefix checks.
- `D/protected-before.json`, `D/parent-before.jsonl`, `D/goal-before.json`: actual captured independent inputs, fully parsed/read by the reproduction below.
- `M/A/finalizer-initial-review.md`, section B1: original rejected artifact and required correction; its direct programming/slop coverage was also consulted.

### Independent actual-input reproduction

Imported the frozen finalizer and cutover helper without calling `main` or `execute`. Parsed the complete original `protected-before.json`, verified both serialized byte fields had `{type:"Buffer", data:[...]}`, and reconstructed `sessionBytes` and `goalBytes` with `Buffer.from(data)`. Compared that independently captured object against `savedSnapshot(D)`.

Actual assertions, not receipt booleans, established:

1. Matching entry lengths, `canonical(restored.entries[i]) === canonical(original.entries[i])` for every index, and independent `assert.deepStrictEqual` of the complete arrays.
2. Deep equality of the entire state object, todo and parsed Goal, plus exact handle equality.
3. Restored Buffers equal both original serialized Buffers and the separate raw saved files.
4. `assertPreserved(original, original)`, `assertPreserved(restored, original)` and `assertPreserved(original, restored)` all pass.
5. Reintroducing the first header into the restored entry sequence fails specifically with `Hold.code === "history_prefix_changed"`.
6. SHA-256 of all three saved inputs is identical before and after the reproduction.

Observed output:

```json
{
  "rawRecords": 870,
  "originalEntries": 869,
  "restoredEntries": 869,
  "originalFirstType": "model_change",
  "restoredFirstType": "model_change",
  "everyEntryCanonicalEqual": true,
  "everyEntryDeepEqual": true,
  "allStateEqual": true,
  "protectedFieldsEqual": {
    "model": true,
    "thinkingLevel": true,
    "thinkingSelection": true,
    "autoCompactionEnabled": true,
    "sessionFile": true
  },
  "handleEqual": true,
  "todoEqual": true,
  "goalEqual": true,
  "historyBytes": 8110985,
  "goalBytes": 2069,
  "entireRawHistoryEqual": true,
  "entireRawGoalEqual": true,
  "originalToOriginal": "PASS",
  "restoredToOriginal": "PASS",
  "originalToRestored": "PASS",
  "oldHeaderIncludedShapeRejected": "history_prefix_changed",
  "inputsUnchanged": true
}
```

The preserved controls are `thinkingLevel: high`, `thinkingSelection: {level: high, source: explicit}`, `autoCompactionEnabled: true`, model `gpt-6-astra`.

Input SHA-256 anchors:

| Saved input | SHA-256 |
| --- | --- |
| `D/protected-before.json` | `bdc8566e81977a736cabed0ac1644e1ac73b71ad834295fff5937400dbe774a0` |
| `D/parent-before.jsonl` | `77a607d378af9c5f082ab6dd141a047b60c397f244ce17493b27136cbfbf66d2` |
| `D/goal-before.json` | `e5b5e7121beaa070a8b7470abb8e2a96b359e70b7a774619de997dccc0f37d7c` |

### Scoped manual QA matrix

| Case | Fresh result |
| --- | --- |
| Actual restored snapshot versus original captured RPC snapshot | PASS, all entries and protected fields equal; unchanged validator accepts. |
| Old header-included entry shape | Rejected with `history_prefix_changed`. |
| Wrong first-header UUID | Rejected with `saved_session_header`. |
| Wrong first-header type | Rejected with `saved_session_header`. |
| Nonrecord first header (`null`) | Rejected with `saved_session_header`. |
| Later session-shaped record in an owned fixture | Retained: only the first record is excluded, not all records of that type. |
| Raw fixture with two trailing newlines | Entire raw Buffer retained byte-for-byte. |
| Default `savedSnapshot()` versus explicit `savedSnapshot(D)` | Deep-equal complete snapshots, 869 entries; unchanged default intentionally reads MAIN saved inputs. |
| Monitor prefix scope | AST parse passes; real `--help` exposes only `cutover-run` and `finalize-run`, with the former retained as default in source. Event loop unchanged. No observer was started. |

Probe transparency: the first supplemental boundary fixture omitted the required todo record and exited 1 with `Hold: HOLD: todo_shape` at `cutover.ts:193`. Reading `latestTodo` confirmed the fixture error. Only the disposable probe input was corrected to include a valid `senpi.todo-state` v2 record; all listed boundary checks then passed. This was not a production or shipped-test failure, and no source/test was edited. Both probe roots were removed in `finally`.

## Fresh verification and receipt audit

Executed once from `R`:

```text
/opt/homebrew/bin/bun test ./.omo/evidence/session-continuity/maintenance-rollout/finalize-bootstrap.test.ts
./node_modules/.bin/tsc -p .omo/evidence/session-continuity/maintenance-rollout/finalize-bootstrap.tsconfig.json
/opt/homebrew/bin/bun build ./.omo/evidence/session-continuity/maintenance-rollout/finalize-bootstrap.ts --target=bun --outfile=<owned-temporary-root>/finalize-bootstrap.build.js
```

- Bun 1.4.2: **9 pass, 0 fail, 14 expect() calls**, single suite execution.
- Strict project compile: **exit 0**. Read the full config inheritance: strict/indexed-access/verbatim-module checks; controller override has `skipLibCheck:false`, `noEmit:true`.
- Build: **45,421 bytes**, SHA-256 **`3ead1e0804aad5664da0faba8e5bfed1780ee93b101551ef0ac9111215f85831`**. Exact bytes/hash match `R/A/finalizer-snapshot-correction.json`.
- Source SHA-256 matches that receipt:
  - `finalize-bootstrap.ts`: `82efedec19c0d80c97be9df035ff410b1d50445884faf8cd7152e3f31d52c2dd`
  - `finalize-bootstrap.test.ts`: `c32b48c6ebda55618a123382eea215a090cafe261c61cdc213551c852b1a5b44`
- `R/A/finalizer-verification.json` is the old eight-test receipt, not current preservation evidence. Its old `beforeEntries:870` is specifically superseded by the complete real-input comparison, not interpreted as success.
- Complete `git diff 3d931f4..9631b87` inspected: 4 files, 54 insertions, 8 deletions. Programmatic comparison proves finalizer text before/after the `savedSnapshot` function is unchanged; `git diff --exit-code` confirms `cutover.ts` is unchanged.
- Python AST parsing and `python3 -B .../temporary-monitor.py --help` passed without bytecode writes or observation of any production directory.
- LSP diagnostics attempted on all four changed files. The tool could not locate typescript-language-server, basedpyright-langserver or biome. No installation attempted; no LSP pass claimed. Direct TypeScript compilation and Python syntax/CLI checks are the available static evidence. No configured lint/security script appears in the inspected `package.json`; no such pass claimed.

## Direct programming / remove-ai-slops review

Consulted installed skills and TypeScript/Python reference READMEs under `/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/omo-ai/plugin/skills/`. Applied their criteria directly to this diff, the changed reader and tests, unchanged preservation/todo helpers, and monitor source. Did not invoke their editing/delegation/refactoring workflows.

| Perspective | Direct finding |
| --- | --- |
| Excessive/useless tests | One focused two-assertion regression exercises the demonstrated raw-record/RPC boundary and raw-byte preservation. It is not a count-only test or excessive test expansion. |
| Deletion-only / requested-removal tests | None. The test observes returned data and retained bytes, not removed source text, names, or calls. |
| Tautological tests | Expected entries/raw bytes originate in fixture inputs, not output from the reader. Fresh actual-input QA independently compares against the original captured RPC array. |
| Implementation-mirroring / overfit | No mock of the parser, filesystem or preservation validator. The expected entry sequence is an external contract, not a copy of private parsing operations. The synthetic fixture alone would not prove real native representation; actual 869-item equality supplies that evidence. |
| Unnecessary extraction/parsing/normalization | No new parser/helper/framework or whole-snapshot rewrite. Existing raw parsing now separates exactly one required header; raw byte evidence remains untouched. Directory injection is a concrete fixture seam with unchanged operational default. |
| Boundary validation / types / errors | Header shape/type/UUID validation belongs at the saved-file boundary. No new any annotation, cast, type suppression, swallowed error or catch-and-success path. Header refusals propagate as the existing Hold type. |
| Async determinism / resources | Added regression is synchronous, uses unique temporary files and finally cleanup, and contains no sleep/polling. Existing plist test awaits real conversion. Supplemental checks use no timing-based success condition. |
| Complexity / maintenance notes | Finalizer is 644 lines, 629 under the skill's nonblank/non-// counting rule; test 118/111; monitor 86/78. Existing finalizer size and root config lacking exactOptionalPropertyTypes remain maintenance notes, not scoped behavioral failures. Monitor gains a sixth positional parameter; the direct CLI wiring is evident and does not justify an unrequested refactor. |
| Comments / dead code / duplication / hidden cost | No new comment bloat, unused helper, duplicate safety layer, or speculative abstraction. Existing parsing already materialized all records; this change does not introduce a raw-history rewrite or a second production parser. |
| Scope drift | No product/native/vendor/runtime code changed. Monitor delta only selects the evidence-directory prefix with constrained argparse choices; existing read-only journal observer, event subscriptions and cleanup remain unchanged. No human terminal/SSH condition introduced. |

### Code-review report perspective coverage

`M/A/finalizer-initial-review.md`, section "Direct programming / remove-ai-slops review", explicitly covers excessive/useless, deletion-only/removal, tautological, implementation-mirroring, unnecessary extraction/parsing/normalization, type/error discipline, async/resources, complexity and scope. It names B1 and no other concrete blocker. That is prior-finalizer coverage, not approval of this correction.

Also directly consulted `R/A/review.md:129-145` and `R/A/gate-delta-review-approved.md:146-176`; both explicitly cover the same perspectives but concern earlier work. No separate current-delta code-review report or notepad path was supplied. This report provides the direct delta review rather than substituting earlier approval or executor prose for it. Missing separate provenance is a NOTE, not a stated-criterion blocker.

## Exact evidence gaps and limits

1. No live RPC, health/readiness, SQLite, job inspection/mutation, Goal command, finalizer entrypoint, service installation, restart, Docker or runtime operation was performed. Current production health/identity and finalization completion are not independently asserted here. Local approval does not satisfy future runtime checks on their behalf.
2. The parent-reported monitor event smoke was not independently rerun or promoted to verified evidence. Fresh monitor evidence is the complete small source delta, AST parse and real help surface; its unchanged event loop remains outside this B1 re-review.
3. No separate current-delta code review, notepad, or live manual QA matrix was provided. The scoped manual matrix above records this review's actual local checks. The full prior gate was not replayed.
4. LSP unavailable as recorded above; Python type/lint and whole-product checks were not freshly run. No unstated style/architecture criterion is used to block a demonstrated local correction.
5. The first supplemental probe's malformed fixture failed as disclosed above; shipped tests passed on their only invocation.

## Checked artifact paths

- Full diff and changed file content: `R/A/finalize-bootstrap.ts` (changed reader and relevant import/call/entrypoint sections), `R/A/finalize-bootstrap.test.ts`, `R/A/finalizer-snapshot-correction.json`, `R/A/temporary-monitor.py`.
- Relevant unchanged code/config: `R/A/cutover.ts` (TARGET, latestTodo, canonical, assertPreserved and inert entrypoint), `R/A/finalize-bootstrap.tsconfig.json`, `R/A/cutover.tsconfig.json`, `R/tsconfig.json`, `R/package.json`.
- Full parsed/read saved inputs: `D/protected-before.json`, `D/parent-before.jsonl`, `D/goal-before.json`.
- Prior reports/receipts: `M/A/finalizer-initial-review.md`, `R/A/finalizer-verification.json`, cited perspective sections in `R/A/review.md` and `R/A/gate-delta-review-approved.md`.
- Skills: `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, `programming/references/typescript/README.md`, `programming/references/python/README.md` at the installed skill root above.

## Cleanup and terminal decision

The owned test/build root `/tmp/omo-finalizer-delta-gate.tkC8pB` was removed by EXIT cleanup. Both boundary fixture roots (`omo-finalizer-delta-boundary-XfXlWq`, `omo-finalizer-delta-boundary-BLQOye`) were removed in finally. All invoked subprocesses were foreground/awaited; no observer/server/agent was started. Git status remained clean after validation. No reviewtree or production file was edited; this report is the sole persistent artifact written. The parent retains ownership of removing the locked reviewtree.

**APPROVE the narrow local B1 correction in 9631b87. High confidence. No concrete delta blocker. This is not a deployment or live-finalization claim.**
