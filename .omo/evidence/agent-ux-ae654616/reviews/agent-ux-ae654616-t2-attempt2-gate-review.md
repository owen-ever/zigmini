# Gate review: agent-ux-ae654616 todo 2, attempt 2

recommendation: APPROVE

blockers: []

Reviewed commit: `c8fe8d4b6aaa078cd2aa3ab433f1bc15ad9fe6b6` on `feat/agent-ux-ae654616-t2fix`.
Reviewer: `omo-native-gate-reviewer`, task `st_01a1a9f1`.
Reviewed worktree: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t2fix` (read-only).
Report location: main workspace `.omo/evidence/agent-ux-ae654616-t2-attempt2-gate-review.md`.

This approves the scoped todo 2 behavior at the specified commit, not the remaining plan, merge, deployment, or a later worker HEAD.

## Original intent and user outcome

originalIntent: Operators need non-overwriting uploads, reversible deletion of mistaken source/output files, restoration without overwriting newer files, downloads, file-area metadata, and operator-selected cleanup after the retention period.

desiredOutcome: A successful deletion produces an archive that the operator can list and restore with its original bytes. Malformed archive timestamps must not make a knowledge-file archive eligible for cleanup. The fix must preserve the ordinary workflow and the existing path/security boundaries.

userOutcomeReview: Both previous blockers are resolved in independent reproductions. A newline-named file now returns 200 on delete, appears with its exact original path in the trash list, restores with 200, and retains its content. February 30 and hour 24 no longer normalize into eligible archive times. The additional requested filename, time, fallback, stale-state, and filesystem-boundary probes passed. The required tests and typecheck have directly observed successful exit codes. No remaining failed success criterion was found.

## Previous blockers and requested adversarial matrix

References in this section are to the reviewed worktree at `c8fe8d4b`.

| Criterion / probe | Independent result | Evidence pointer |
| --- | --- | --- |
| T2-RECOVERABLE: original LF filename repro | PASS. Delete 200, exact path listed, restore 200, original content intact. Reproduced both through the real AgentApi served on an ephemeral loopback HTTP server and through the complete isolated gateway harness. | `src/agent/files.ts:30-40`; `src/agent/api.ts:187-235`; HTTP observations below |
| CR, U+2028, U+2029, tab, bell, literal `%0A` | PASS. Each accepted output filename was deleted, listed and restored under its exact name with exact bytes. DEL and U+001F were also exercised in the direct HTTP probe. `%0A` remains literal text rather than being decoded twice. | Same writer/parser/API paths; committed behavioral tests at `test/unit/agent-api.test.ts:157-178` and `test/unit/agent-api.guards.ts:196-221`; independent probes also cover U+2029 |
| Lowercase/unknown escapes | PASS. Literal archive entries containing `%2f`, `%0a`, `%41`, `%zz` or incomplete `%2` were omitted from listing, refused on restore with 400, and left on disk. | `src/agent/files.ts:36`; independent malformed-entry probe |
| 255-byte archive-name boundary after escaping | PASS. `"x".repeat(214) + "\n.md"` under outputs produces a 255-byte archive component and round-trips. Repeating 215 produces 256 bytes: delete returns 400 `path_too_long` before moving the source, which retains `boundary` bytes. | `src/agent/api.ts:204-210`; independent boundary probe |
| T2-GC-MALFORMED: original Feb 30 and hour 24 repros | PASS. Both parse as null for file archives and yield no file-trash candidate. Whole-agent timestamp extraction returns NaN for these impossible, correctly shaped timestamps. | `src/agent/files.ts:14-22,35-40`; `src/housekeeping/collectors/agent-file-trash.ts:25-28`; independent fixed-clock probes |
| Hour 25, leap second, missing Z | PASS. `2026-01-01T25:00:00.000Z`, `2026-01-01T00:00:60.000Z`, and `2026-01-01T00:00:00.000` are rejected by the strict parser and file-trash parser/collector. Malformed entries remain archived and restore returns 400. | Same parser paths; direct HTTP and collector probes |
| Valid leap day | PASS. `2028-02-29T23:59:59.999Z` is accepted unchanged. | `utcIsoTime`; independent parser assertion |
| agent-drafts updatedAt fallback | PASS. Eleven invalid input classes, each with 29-day and 31-day mtimes, use the file mtime. Cases include the four invalid timestamps above, null, number, boolean, array, empty object, malformed JSON, and numeric updatedAt. Valid old updatedAt wins over fresh mtime; valid young updatedAt wins over old mtime. | `src/housekeeping/collectors/agent-drafts.ts:14-36`; independent fixed-clock matrix |
| agent-trash NaN path | PASS. Impossible timestamp-shaped entries are skipped even with mtime 0. An untimed legacy directory still uses its 31-day mtime and is eligible. No change to the collector source was needed. | `src/housekeeping/collectors/agent-trash.ts:18-21`; independent fixed-clock probe |
| stale_state | PASS. Repeating restore returns 404. A colliding restore returns `source/x (3).txt`, keeping both replacement and original bytes. A cleanup candidate removed from the current listing is re-judged as `keep/no_longer_a_candidate`. | `src/agent/api.ts:165-171,215-234`; `src/housekeeping/collectors/shared.ts:133-139`; independent full-gateway and collector probes |
| dirty_worktree | PASS with disclosed setup residue. HEAD remained the specified commit; tracked and staged diffs were empty before and after the checks. The only status entry was pre-existing `?? node_modules`, a symlink to the main checkout's dependencies. | Observed git commands below |
| misleading_success_output | PASS as a review method. Assertions checked actual listings, bytes, preserved malformed entries, collision contents, and cleanup targets, not just success headings or HTTP codes. Historical mutation failures and the reviewer's own probe error are disclosed below. | Independent observations and evidence limitations |

The whole-agent collector deliberately retains its existing mtime fallback for names that have no recognized timestamp shape. The missing-Z rejection above concerns the strict time parser and knowledge-file archive parser/collector, not a new prohibition on legacy whole-agent folder names.

## Remaining todo 2 acceptance

| Requirement | Result |
| --- | --- |
| Duplicate uploads return numbered names; restore collisions do not overwrite | PASS through guards and independent full HTTP workflow. The first two uploads returned `x.txt` and `x (2).txt`; restoring the old x.txt after uploading a replacement returned `x (3).txt`. |
| Delete source/output regular files; refuse notes, MEMORY.md, folders, locks, traversal | PASS through the executed API guards, plus direct full-gateway checks of MEMORY.md, notes/daily, outputs folder, and `../x`. |
| Trash list includes path, size, deletedAt; successful restore empties that entry | PASS through executed API tests and real HTTP. The ordinary archived input reported its expected 8-byte size. |
| Download exact output bytes with attachment disposition; source, notes and memory remain readable | PASS through the executed download guard and real HTTP output download. Traversal and symlink downloads returned 400 without changing the outside secret. |
| File area metadata | PASS in `agent-api.test.ts` and the lifecycle contract. |
| New agents have outputs; clones do not copy output contents | PASS in the executed `agent-files` unit/guard suite. |
| Cleanup uses filename age only; 31 days eligible, 29 days ineligible even with old container mtime | PASS in fixed-clock probes, committed collector guard, and the separately executed real-file GC test. Exactly 30 days is kept; 30 days plus 1 ms is covered by the guard. |
| Cleanup is operator-selected, uses Trash removal, keeps the container folder | PASS in the guard, the real-file GC integration using fake Trash, and the independent fake-remove probe. No real deletion of agent data was used. |
| Whole-agent cleanup excludes .file-trash and .drafts contents | PASS in the executed real-file GC tests; distinct collectors report their own counts. |
| `/api/gc` counts includes agent-file-trash | PASS through the full isolated gateway: counts contained `agent-file-trash: 0` and `agent-drafts: 0`. |
| Registry and English/Korean labels | PASS by inspection of `registry.ts`, `shared.ts`, `web/gc.js`, `web/i18n/gc.js`, and 47 passing GC/GC-web tests. No layout change is part of this fix. |
| Required guards and minimum guard share | PASS. Original API guards cover deletion areas, naming, and downloads; collector guard covers timestamp-only ages. The fix adds two guards and three unit test cases, so its new-case guard share is 2/5, above 20%. Existing schema guard extensions do not inflate that count. |
| Commit author/trailer/privacy | PASS for inspected committed change scope. Author and committer are owen-ever; no Co-authored-by trailer. Literal home-path scans of changed source/test/web/evidence files found no actual home absolute path. The `/qa/home/...` fixture match is not a user's home path. This is not a full private-baseline security scan. |

## Reproduced commands and results

Runtime: Bun 1.4.2 (744846f84). All commands below ran from the reviewed worktree.

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-api.test.ts test/unit/agent-files.test.ts test/unit/housekeeping-*.test.ts test/unit/agent-api.guards.ts test/unit/agent-files.guards.ts test/unit/housekeeping-collectors.guards.ts
# 185 pass, 0 fail, 459 expect() calls, 10 test files, 4.02 seconds.
# UNIT_VISIBLE_EXIT=0

bun run typecheck
# tsc --noEmit
# TYPECHECK_VISIBLE_EXIT=0

env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/agent-api.contract.test.ts
# 11 pass, 0 fail, 89 expect() calls, 922 ms.
# CONTRACT_VISIBLE_EXIT=0

env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/gc.test.ts test/unit/gc-web.test.ts
# 47 pass, 0 fail, 463 expect() calls, 800 ms.
# GC_INTEGRATION_VISIBLE_EXIT=0
```

The guards are executed by their associated `.test.ts` wrappers; naming `.guards.ts` on the command line does not create additional tests. The output explicitly showed the new archive round-trip and strict-time guards running.

Initial background handles `bash_3`, `bash_4`, and `bash_5` did not expose completion receipts through this interface, which lacks bash_output and monitor. The same required commands were therefore rerun once in directly observed short foreground calls. The pass claims use those actual summaries and exit codes, not the initial handles. No tests were changed, skipped, or rerun to hide a product failure.

The independently constructed direct-HTTP/file/collector matrix printed `ADVERSARIAL_PROBES_PASS` after all assertions. Its observed output included:

```json
{"probe":"escaped-name-byte-limit","size":255,"status":200,"originalContentPreserved":true}
{"probe":"escaped-name-byte-limit","size":256,"status":400,"originalContentPreserved":true}
{"probe":"malformed-archive-entries","entries":9,"listed":0,"restore":400,"preserved":true}
{"probe":"agent-trash-NaN-path","invalidTimestampCandidates":0,"legacyMtimeFallback":true}
{"probe":"agent-drafts-fallback","invalidInputClasses":11,"youngKept":true,"oldOffered":true,"validUpdatedAtOverridesMtime":true}
```

That probe used the committed `agent-api.guards.ts` fixture (real temporary Store, Hub, AgentFileStore and AgentApi), a loopback port 0 server, and fixed-clock collector inputs. It did not open the operating gateway DB. Its background call exposed the final assertion marker, but not a separate process-exit receipt.

A second probe used `startQuestionGateway` and `startAgentRpc` through the heavy test slot, a temporary home, and free ports. Its full-gateway assertions completed and printed:

```json
{"probe":"full-gateway-http","duplicates":["x.txt","x (2).txt"],"restoreCollision":"x (3).txt","repeatRestore":404,"newlineAndSeparatorsAndControls":"all restored with exact content","download":200,"protectedPaths":400,"traversal":400,"symlink":400,"gcCounts":{"db-backup":0,"omo-version":0,"update-file":0,"temp-dir":0,"rpc-daemon":0,"agent-trash":0,"agent-file-trash":0,"agent-drafts":0}}
```

The subsequent collector subprobe initially failed because my fake `remove` returned the numeric result of `Array.push`, instead of the documented void/TrashResult contract. This was a reviewer fixture error, not a product failure. The finally block stopped the gateway/RPC and removed the temporary home (`HTTP_PROBE_CLEANUP_COMPLETE`). I corrected only the inline fake's return behavior and reran the affected collector subprobe; it exited 0:

```json
{"probe":"original-hour24-and-stale-cleanup","hour24Candidate":false,"NaNPathSkipped":true,"confirmation":"operator","fakeRemoveExactTarget":true,"staleCandidate":"keep"}
```

Git verification before/after the work:

```text
HEAD c8fe8d4b6aaa078cd2aa3ab433f1bc15ad9fe6b6
git diff --exit-code: 0
git diff --cached --exit-code: 0
git status --short: ?? node_modules
```

`git diff --check c8fe8d4b^ c8fe8d4b` reported trailing whitespace in the retained failed-test diff at `task-2-fix-before.txt:134,139`. This is a non-blocking log-format note, not a failed behavior criterion. The existing housekeeping-trash suite reports macOS EPERM when enumerating ~/.Trash, but its temporary-file movement/restoration check passes; the new collector tests use injected removal as required.

## Direct remove-ai-slops and programming review

Loaded and consulted the installed `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md` under the current OMO package. Applied their review perspectives without implementing their cleanup workflows, because this task explicitly permits only a report artifact.

- Excessive/useless tests: The new API tests verify real filesystem/API behavior, not only helper outputs. There is some overlap between the control-character unit test and guard, but the guard serves the required mutation pair and the unit test checks exact contents. The large strict-time guard groups parser, collector, and draft behaviors; splitting it could improve failure localization, but it is not a functional blocker.
- Deletion-only/removal-only tests: None of the added regressions merely assert that code or a file disappeared. They check discoverability, restored paths/bytes, refusal with retention, or eligibility.
- Tautology and implementation mirroring: The literal expected escape string in the collector guard pins a storage representation and is not independent round-trip evidence by itself. The independently supplied input filenames, HTTP listing/restoration, and literal malformed entries provide that evidence. No output-derived expected value substitutes for the user's requested outcome.
- Prose pins: The added schema comment-preservation assertion checks byte preservation of user-supplied definition content, not preferred prompt prose. The flow-map assertions check parsed schema/name/description. No new natural-language prompt snapshot was found.
- Production extraction/parsing/normalization: `utcIsoTime` has concrete callers in knowledge-file archives, whole-agent timestamp extraction, and drafts. Exact ISO round-trip validation rejects normalization instead of adding speculative correction. The compact percent codec remains storage-specific; no dependency, general normalization layer, or speculative abstraction was added.
- Boundary/type/error practice: The new parser validates untrusted disk names once. The draft reader still tolerates malformed JSON at its documented fallback boundary. Its JSON.parse assignment to a narrower optional-property type is less honest than retaining unknown, although the requested primitive/null/object cases were independently exercised and work. This is a maintenance note, not evidence of a failed criterion. Existing broader API structure, test assertions, and module size were not turned into architecture-taste blockers.
- Scope: The new schema guard cases are adjacent todo 1 coverage added after surviving mutations; they do not change schema production behavior. The draft strict-time adjustment is within the explicitly requested sibling regression check. No security rule weakening, suppression, test deletion, or unrelated production extraction was found.
- Async/determinism: New filesystem transitions are synchronous; collector tests use fixed clocks. No new sleep/polling wait was introduced. The real gateway harness subscribes to readiness output and bounds its waits.

The previous gate report explicitly covers both skill perspectives and the requested excessive/useless, deletion-only, tautological/implementation-mirroring, parsing/normalization, and maintenance/scope checks. Its earlier claim that these skills were unavailable describes that session, not this one. A separate current code-review report was not supplied or found among the named task evidence, so its checklist coverage cannot be confirmed; the previous report does not replace this direct review.

## Artifact review and exact evidence gaps

Checked artifacts:

- Worker `.omo/plans/agent-ux-ae654616.md`: original intent, constraints, verification strategy, todo 2, adjacent draft context.
- Root `.omo/evidence/agent-ux-ae654616-t2-gate-review.md`: both original repros, prior criterion IDs, prior skill/coverage review and notes.
- Full fix diff `c8fe8d4b^..c8fe8d4b`, original todo 2 source/web diff at `cade4b61`, commit metadata, and changed-path list from `cade4b61^..c8fe8d4b`.
- Worker `.omo/evidence/agent-ux-ae654616/task-2-fix-before.txt`, `task-2-fix-after.txt`, `task-2-fix-qa.txt`, `task-2-fix-mutation.txt`, and `task-2-files-api.txt`.
- The five copied housekeeping mutation JSON artifacts in that same directory with timestamps `041522.629Z`, `041603.036Z`, `041607.552Z`, `041927.351Z`, and `041938.621Z`: seed/verdict/kill evidence inspected. Historical survivors remain disclosed in the text artifact.
- `src/agent/files.ts`, `src/agent/api.ts`, `src/housekeeping/collectors/agent-file-trash.ts`, `agent-trash.ts`, `agent-drafts.ts`, `shared.ts`, and registry/label references.
- `test/unit/agent-api.guards.ts`, `agent-api.test.ts` through its changed hunks, `agent-files.guards.ts` through its changed hunks, `housekeeping-collectors.guards.ts`, `gc.test.ts`, and executed related suites.
- `test/contract/agent-api.contract.test.ts`, `agent-api.harness.ts`, `question-notifications.harness.ts` (fixture/readiness/cleanup sections), and independent executions using them.

Exact gaps and non-blocking notes:

1. No separate current code-review report, notepad path, or standalone QA matrix was supplied. The QA scenarios are present in `task-2-fix-qa.txt` and `task-2-files-api.txt`; a separate report's skill coverage cannot be attested.
2. Executor scratch QA drivers are not retained. Their success prose was not treated as proof; equivalent behaviors were independently exercised with committed fixtures.
3. The mutation text references `.omo/evidence/mutation/2026-11-05T041938.621Z-housekeeping-collectors-seed1322493621.json`, which is absent in this worktree. A copied artifact with that basename exists under `.omo/evidence/agent-ux-ae654616/`. Historical failures and later passing replays/fresh results are recorded, not silently treated as a uniformly green run. I inspected evidence but did not independently execute a fresh mutation suite; that was not among this review's requested commands.
4. Full test:all, full private-baseline scanning, plan-wide UI/E2E, and a before/after operating-home file marker were not run. This scoped approval does not replace those later plan gates.
5. The LSP reference lookup failed because this workspace's TypeScript 7.0.2 installation provides no tsserver.js. Literal caller inspection was used; the actual required `bun run typecheck` completed successfully.
6. The custom compact archive representation still differs from the plan's base64url wording. The original evidence documents the concrete 255-byte reason. The earlier gate treated this as a disclosed variance, not an independent blocker; this review preserves that assessment. The 256-byte rejection is safe and does not claim unlimited output-name deletion support.
7. No JS eval tool was exposed. The equivalent JS SDK status call was executed through bun -e and returned `ULW_LOOP_PLAN_MISSING` for this child session. Therefore the requested fallback report path is used, with an attempt2 suffix to preserve the original rejection artifact. No loop plan was created or altered.
8. Initial background completion receipts were unavailable; required test/typecheck outcomes were recovered by directly observed runs. The direct custom matrix's completed assertion marker was visible, but its separate exit receipt was not. The full gateway's later nonzero composite exit came from the disclosed reviewer fake-return error; the affected collector check was corrected and independently completed with exit 0.

## AdversarialVerify JSON

```json
{
  "kind": "AdversarialVerify",
  "todo": 2,
  "attempt": 2,
  "commit": "c8fe8d4b6aaa078cd2aa3ab433f1bc15ad9fe6b6",
  "recommendation": "APPROVE",
  "verdict": "pass",
  "blockers": [],
  "needsFix": [],
  "resolvedCriteria": ["T2-RECOVERABLE", "T2-GC-MALFORMED"],
  "checks": {
    "requiredUnitAndGuards": {"passed": 185, "failed": 0, "exitCode": 0},
    "gcIntegrationAndWeb": {"passed": 47, "failed": 0, "exitCode": 0},
    "agentApiContract": {"passed": 11, "failed": 0, "exitCode": 0},
    "typecheck": {"exitCode": 0},
    "stale_state": "pass",
    "dirty_worktree": "tracked tree clean; only pre-existing node_modules symlink untracked",
    "misleading_success_output": "verified responses against listings, bytes and actual targets"
  },
  "report": ".omo/evidence/agent-ux-ae654616-t2-attempt2-gate-review.md",
  "scope": "Todo 2 at the specified commit; no merge or deployment approval"
}
```
