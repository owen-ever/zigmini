# Gate review: agent-ux-ae654616 todo 2

recommendation: REJECT

Scope: independent AdversarialVerify of `cade4b61aadc540293c8c5058efca3eaf169d7bb`, parent `244e59e0ee996dbbc57f66e48f0111345e9b5a6f`. This does not review later changes in the active worker checkout, approve the rest of the plan, or authorize a merge or deployment.

## Blockers

Criterion IDs below label the existing plan requirements; they do not introduce additional requirements.

### B1 - A successful delete can produce an archive that cannot be listed or restored

- Severity: P1.
- violatedCriterion: `T2-RECOVERABLE` - todo 2(b), (c), (d), and IS-11 require deleted source/output files to remain listed and recoverable. Plan pointer: `.omo/plans/agent-ux-ae654616.md:205-207`.
- evidencePointer: `cade4b61:src/agent/files.ts:23-30`; `cade4b61:src/agent/api.ts:155-157,168-181`; independent direct-API and real-HTTP reproductions below.
- Observation: `agentFileTrashName()` escapes percent and slash but leaves a newline unchanged. `parseAgentFileTrashName()` uses `(.+)` without dotAll and rejects the resulting entry. A regular file named `outputs/line\nbreak.md` passes the path/area/file checks, moves out of knowledge, and gets HTTP 200. The trash list omits it, and restoring the exact returned entry gets HTTP 400 `invalid_trash_entry`.
- User consequence: The API reports a successful reversible deletion, but the operator cannot discover or recover the file through the delivered API immediately afterward. Bytes remain on disk in `.file-trash`; this is not a claim of permanent physical deletion.
- Required correction: Ensure every entry produced by an accepted delete can be parsed, listed, and restored with its original path. Validate the archive representation before moving the source. Add a behavioral round-trip regression using a filename the current writer accepts but the parser rejects; do not merely test the serializer against itself.

Actual independent HTTP output:

```json
{"probe":"HTTP newline deletion roundtrip","deleted":200,"sourceStillPresent":false,"listed":false,"restore":400,"restoreBody":{"error":"invalid_trash_entry"},"archivedBytesStillExist":true}
```

Reproduction, using an isolated home and the committed gateway harness:

1. Create an agent and write bytes to its regular file `knowledge/outputs/line\nbreak.md`, where `\n` denotes one actual LF character.
2. POST `/api/agents/<id>/files/delete` with JSON `{ "path": "outputs/line\nbreak.md" }`. It returns 200 and an `entry` containing the LF.
3. Confirm the source no longer exists and the returned archive entry exists on disk.
4. GET `/api/agents/<id>/files/trash`. It omits that entry.
5. POST `/api/agents/<id>/files/trash/<encodeURIComponent(entry)>/restore`. It returns 400 with `{"error":"invalid_trash_entry"}`.

This was first reproduced against `AgentApi.handle` with the real temporary file store, then independently over HTTP using `startQuestionGateway`, `startAgentRpc`, an isolated home, and free loopback ports.

### B2 - Malformed archive timestamps become cleanup candidates

- Severity: P2.
- violatedCriterion: `T2-GC-MALFORMED` - todo 2 explicitly excludes malformed archive names and uses the filename's UTC timestamp as the sole age authority. Plan pointer: `.omo/plans/agent-ux-ae654616.md:210`.
- evidencePointer: `cade4b61:src/agent/files.ts:28-33`; `cade4b61:src/housekeeping/collectors/agent-file-trash.ts:25-30`; independent collector reproduction below.
- Observation: The parser accepts any finite `Date.parse()` result without checking that it represents the exact canonical timestamp in the name. Bun normalizes February 30 to March 2 and hour 24 to the next day. Both malformed filenames were offered as candidates at fixed now `2026-11-05T00:00:00.000Z`.
- User consequence: Cleanup presents malformed archive entries as eligible, contrary to the stated exclusion rule. Operator confirmation still applies; this is not an automatic-deletion finding.
- Required correction: Reject invalid/noncanonical timestamp components rather than accepting their normalized date, and cover such names in the existing collector guard.

Actual independent collector output:

```json
{"name":"2026-02-30T00:00:00.000Z-source%2Fbad-date.txt","parsed":{"deletedAt":1772409600000,"path":"source/bad-date.txt"},"candidate":true}
{"name":"2026-01-01T24:00:00.000Z-source%2Fbad-hour.txt","parsed":{"deletedAt":1767312000000,"path":"source/bad-hour.txt"},"candidate":true}
```

Reproduction: Supply `agentFileTrashCandidates()` with npm roots, a `.file-trash/aaaaaaaa` directory containing regular files with those names, and `deps.now()` fixed at `Date.parse("2026-11-05T00:00:00.000Z")`. Both names appear in the result. No real cleanup operation was used for this malformed-name probe.

## Original intent and desired outcome

originalIntent: Let operators upload several files without overwriting previous uploads, remove mistaken knowledge files without losing recovery, download their source material and generated outputs, and distinguish file areas. Keep deleted files outside the whole-agent archive and offer only eligible old files for operator-selected cleanup.

desiredOutcome: Duplicate uploads receive numbered names. Deletion of allowed regular source/output files produces a discoverable and restorable archive. Colliding restores retain both sets of bytes. Downloads return the requested bytes with a safe attachment filename. Notes, memory, folders, locks, traversal, and symlinks cannot be deleted through this API. Cleanup uses valid filename UTC time, preserves the 30-day window, and moves only operator-selected candidates through the existing Trash mechanism. New agents have an outputs folder; clones start with empty outputs.

userOutcomeReview: The ordinary workflow, security path boundary, collision behavior, downloads, area metadata, clone behavior, and cleanup integration were reproduced successfully. The implementation nevertheless fails the recovery promise for an accepted filename and fails the explicit malformed-name exclusion. Passing acceptance suites do not cover these counterexamples. Todo 2 needs fixes before approval.

## Criteria and verification matrix

| Criterion | Result and evidence |
| --- | --- |
| T2-AC: named unit and contract acceptance tests | PASS. Exact-commit checks produced 198 passing unit/guard tests across 10 files and 11 passing HTTP contract tests; zero failures. TypeScript check exited 0. Commands and limits are below. |
| T2-UPLOAD: duplicate names get the next free number | PASS. Guards and independent probes returned `a.txt`, `a (2).txt`, and later free names; extensionless and multi-extension cases are in the guard. No replacement API was added. |
| T2-DELETE: allowed areas, regular files, protected files | PASS for normal paths. Direct probes rejected notes, MEMORY.md, source/output folders, `source/.lock`, and `outputs/x.lock` with 400. Regular source/output files moved to `.file-trash/<id>/`. The successful-delete recovery exception is B1. |
| T2-TRASH / T2-RESTORE | PASS for ordinary and percent-containing paths, missing-parent restoration, newest-first metadata, and collisions. FAIL for newline filenames: B1. Restoring an already-restored entry returns 404. |
| T2-DOWNLOAD | PASS. Real HTTP returned exact output bytes. Direct probes allowed source, notes, and MEMORY.md and rejected folders and outside areas. Non-ASCII, spaces, apostrophes, double quotes, parentheses, and star were encoded in the attachment header. |
| T2-AREAS | PASS. Tests check source, outputs, notes, memory, other, files, and directories; HTTP independently confirmed source metadata. |
| T2-PATH-BOUNDARY | PASS in the tested cases. Literal `..`, encoded query traversal, absolute paths, backslashes, NUL, empty/dot components, linked files, linked parent directories, dangling links, and archive-root symlinks were refused. No outside bytes changed. |
| T2-GC-AGE | PASS for valid names. Fixed-now probes and committed guards checked 31 days, 29 days, exactly 30 days, and 30 days plus 1 ms. Old folder/file mtimes did not age a young entry. FAIL for malformed timestamps: B2. |
| T2-GC-INTEGRATION | PASS. Kind and registry entries exist; `confirmation` is `operator`, reversibility is `trash`, and fake `deps.remove` received only the selected file. `src/gc.ts:102,146-149` defaults to `moveToTrash`. Existing agent-trash source is byte-unchanged. `/api/gc` over HTTP includes `agent-file-trash` in counts. |
| T2-OUTPUTS | PASS. New agents have `knowledge/outputs`; the clone guard and independent real-file probe confirmed output bytes are not copied. |
| T2-GUARDS | PASS. Three new agent API guards and one collector guard exist and execute through the unit suites. Existing mutation pairs import their guard modules and the updated mutation regions. Four of the eight added test cases are guards, exceeding 20%. Fresh mutation execution belongs to plan todo 27 and was not claimed here. |
| TDD evidence | PRESENT. The before artifact contains genuine failures; after artifact contains passing results. Several before failures occur in fixture setup because outputs or the new export did not exist yet, so they are weaker than endpoint-specific failing assertions. |
| Must NOT | No Android/delegation implementation, field-order change, rule-content description, knowledge-hash change, security-rule weakening, replacement API, or new permanent-deletion action in this diff. Tests use isolated homes; no operating DB was opened or operating service restarted. |
| Commit metadata and privacy | PASS for this commit. Author and committer are `owen-ever`; message has no Co-authored-by trailer. A literal scan of all 22 changed files, including evidence, found no home absolute path or local account name. This does not claim a full private-baseline scan. |
| i18n | PASS by direct inspection and the gc-web suite. The added English/Korean noun labels naturally identify deleted agent knowledge files, and the age reason is paired in both languages. No layout behavior changed. |

## Independent commands and observations

The original task named the worker checkout `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-w1`. Its source was not edited. The diff was inspected with `git -C <worker> show cade4b61 -- src test web`; all source reads and executions used a detached checkout at `$TMPDIR/verify-t2` with the requested node_modules symlink.

Confirmed revision and parent:

```text
cade4b61aadc540293c8c5058efca3eaf169d7bb
244e59e0ee996dbbc57f66e48f0111345e9b5a6f
```

Runtime: Bun 1.4.2 (744846f84).

```sh
cd "$TMPDIR/verify-t2"
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-api.test.ts test/unit/agent-files.test.ts test/unit/agent-definition.test.ts test/unit/housekeeping-guards.test.ts test/unit/gc.test.ts test/unit/gc-web.test.ts test/unit/housekeeping-engine.test.ts test/unit/housekeeping-api.test.ts test/unit/housekeeping-ported.test.ts test/unit/housekeeping-trash.test.ts
# 198 pass, 0 fail, 737 expect() calls; 10 files; 1.84s.
# ACCEPTANCE_VISIBLE_EXIT=0

env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/agent-api.contract.test.ts
# 11 pass, 0 fail, 89 expect() calls; 1 file; 1086ms.
# CONTRACT_VISIBLE_EXIT=0

bunx tsc --noEmit -p .
# TYPECHECK_VISIBLE_EXIT=0
```

The initial background sessions `bash_4`, `bash_5`, and `bash_6` returned handles but their completion output was unavailable through the exposed tool interface, which lacked bash_output/monitor. They were no longer present in a subsequent process inspection. Each check was run once more in a directly observed short command to close that evidence gap; the displayed final summaries and exit codes above, not the lost background results, support the pass claims. No test was edited, skipped, retried because of a failure, or weakened.

The unchanged housekeeping-trash suite also exercised its existing real temporary-file Trash round trip. It reported inability to enumerate the Trash directory due to macOS EPERM, then verified movement and moved its temporary file back. The new collector's candidate-cleaning test and the independent collector probe used fake/injected removal, as specified.

Additional direct probes printed:

```text
PATH_BOUNDARY_PROBES_PASS
STALE_STATE_BYTES_COLLISION_CLONE_PASS
ARCHIVE_PARENT_SYMLINK_PASS
AGE_BOUNDARY_CONFIRMATION_OLD_COLLECTOR_PASS
```

These markers followed assertions on responses and bytes, not merely a successful process launch. Collision verification kept `new bytes` in `source/x.txt` and restored `old bytes` to `source/x (3).txt`. The outside secret retained its exact contents after all link probes.

Attachment header observed for a filename containing Korean letters, a space, double quotes, an apostrophe, parentheses, and star:

```text
attachment; filename*=UTF-8''%EB%B3%B4%EA%B3%A0%20%22quote%22%20%27%28x%29%2A.md
```

The independent HTTP driver was run via the heavy test slot using `startQuestionGateway` and `startAgentRpc`. It reproduced create, two uploads, file listing with areas, delete, archive listing, restore, output download, encoded traversal refusal, folder refusal, and `/api/gc` counts before probing B1. Actual output:

```json
{"probe":"HTTP happy flow + traversal + folder refusal + GC counts","pass":true,"counts":{"db-backup":0,"omo-version":0,"update-file":0,"temp-dir":0,"rpc-daemon":0,"agent-trash":0,"agent-file-trash":0}}
```

Its finally block stopped the isolated gateway and fake RPC and removed the isolated home. Output confirmed `HTTP_PROBE_CLEANUP gateway stopped; fake RPC stopped; isolated home removed`.

Before cleanup, `git status --short` in the verification checkout showed only `?? node_modules`, and `git diff --exit-code cade4b61` returned 0. The unchanged existing collector was also checked with `git diff --exit-code 244e59e0 cade4b61 -- src/housekeeping/collectors/agent-trash.ts`.

The checkout was then moved, using an absolute destination, to `~/.Trash/verify-t2-st_01a1a9df`. `git -C ~/Developer/zigmini-gateway worktree prune` completed, and the original temporary checkout path no longer existed. No worker checkout was modified and no commit was created.

## Adversarial classes

- stale_state: Repeated restoration of the same returned entry gives 404. Restoring while the original name is occupied chooses a free numbered name and preserves both contents. Missing delete targets return 404. No stale-state defect was found in these tested cases.
- dirty_worktree: The active worker's later edits could not affect the pinned checkout. HEAD/parent and tracked cleanliness were checked before disposing of it.
- misleading_success_output: B1 was discovered by checking post-delete listing, restore, and filesystem state rather than trusting HTTP 200. Historical QA success headings were not treated as proof; ordinary HTTP behavior was independently replayed.
- malformed input: Missing/non-string paths, null, arrays, invalid JSON, invalid URI escapes, dot components, absolute paths, backslashes, and NUL were refused. Invalid archive timestamp normalization is B2. The collector also accepted timestamped payloads `not-a-knowledge-path` and `..%2Fescape`; those are not used as additional independent blockers because restore still validates the decoded destination and the collector only targets the archive file itself.
- symlinks: Both source/output file links and parent-directory links, dangling links, the archived-file link, and a linked `.file-trash` root were refused. Restore destination links were rejected before touching archived bytes. Outside secret bytes were unchanged.
- timing/flakiness: New tests use synchronous filesystem transitions and fixed guard timestamps; the real-file age test uses 29/31-day distances rather than a fragile near-now boundary. No fixed sleep or polling delay was added. The HTTP harness signals readiness from gateway output and bounds waits.
- prompt injection: Not applicable to this scoped file API; no model prompt construction was changed.
- cancel/resume and interruption: No long-running deletion state was introduced. Delete/restore use synchronous renames after validation. Existing deletion-admission contracts passed; no crash-atomicity guarantee beyond the stated task was inferred.

## Direct remove-ai-slops and programming review

Neither requested skill was available in the advertised skill root, which contained only bun-1-4. An additional lookup of local Claude skill paths did not find `remove-ai-slops` or `programming`. The criteria supplied in the review prompt were applied directly to the full diff, added tests, guards, and production code.

- Excessive/useless tests: The new collector guard covers deterministic eligibility and fake removal; the real-file GC test checks the filesystem/integration path. Those are complementary. The small archive-location API test overlaps the lifecycle test but protects the explicitly named separation from whole-agent cleanup.
- Deletion-only/removal-only tests: Tests verify archival location, metadata, restoration, contents, and collision behavior, not just absence after deletion. No test merely asserts removal of requested code or a feature.
- Tautological or implementation-mirroring tests: Most checks assert API responses and disk effects. `test/unit/agent-api.test.ts:71` pins the new escaped filename representation, while the plan specifies base64url; this is an implementation-contract assertion, not independent evidence that the representation meets the original intent. The GC real-file test generates names with the production writer, which could conceal a shared writer/parser bug; the independent literal-name guard mitigates that only for its narrow existing cases. B1 demonstrates the missing accepted-input round trip.
- Prose pinning: The new collector guard checks that the rendered reason contains `30`, rather than pinning a whole sentence. Machine-consumed area, kind, error, and entry values are legitimately asserted. No new whole-prose snapshot test was introduced.
- Production extraction/parsing/normalization: The small area, numbered-name, path, and attachment helpers each have concrete behavior. No new package or general abstraction was introduced. The custom archive encoding/parser is necessary storage logic but diverges from the stated format, does not round-trip all accepted filenames, and silently normalizes invalid dates. B1/B2 are correctness findings, not architecture-taste objections.
- Mutation coverage: The three added API guards are `file-delete-allows-only-regular-files-in-source-and-outputs`, `same-name-upload-and-restore-take-the-next-free-number`, and `file-download-reads-only-regular-files-in-knowledge-areas`. The collector guard is `agent-file-trash-ages-by-the-name-timestamp-only`. `test/mutation/agent-api.test.ts` and `test/mutation/housekeeping-collectors.test.ts` load these guard modules. Regions cover area/numbering/delete/download decisions and collector age decisions. The parser itself is not registered as a new mutation region; registration must not be represented as proof of malformed-parser coverage.
- Maintenance/scope: Existing expected kind lists were updated consistently without skipping tests. No security allowances, type suppressions, replacement action, or unrelated production refactor was added.
- Peer-report cross-check: No separate code-review report or notepad path for todo 2 was supplied or found among the task-2 artifacts. Its explicit skill-perspective/overfit checklist therefore cannot be confirmed. This input gap is recorded rather than replaced by this gate's direct pass. It is not an additional blocker for the scoped todo acceptance.

## Notes and specification variance

1. Archive encoding differs from todo 2(b). `src/agent/files.ts:19-24` writes a path with only percent/slash escaped, not base64url. The executor discloses this in `task-2-files-api.txt:81-85`: base64url of the maximum allowed 180-byte upload filename plus prefix would exceed the filesystem's 255-byte filename limit. That is a concrete reason to revise the plan, but the evidence does not contain explicit acceptance of the format change. The deviation is not hidden; the independent functional rejection rests on B1/B2, not a preference for one encoding.
2. The size limitation is not eliminated for outputs: a regular output with a 233-byte basename, or a nested path with 150- and 104-byte components, returns 400 `path_too_long` at `src/agent/api.ts:169`. The source remains intact because the check precedes rename. This is a safe but undocumented deletion limit to resolve with the archive-format decision, not a separate claim of lost data.
3. The before artifact's missing-directory/module errors prove the old tree cannot run all new scenarios, but do not independently prove each endpoint assertion was red before implementation. The duplicate-upload before assertion is a direct behavioral failure. No before transcript was reconstructed or altered in this review.

## Checked artifact paths

All source/test references below are at `cade4b61`, not the active worker HEAD.

- `.omo/plans/agent-ux-ae654616.md`: original intent, IS-11, Must have, Must NOT have, Verification strategy, todo 2 in full, and todo 27's later mutation/full-check gate. The initially supplied root-relative path was absent in the main checkout; the plan was read in the named worker and cross-checked in the pinned checkout.
- Full commit metadata and diff against `244e59e0`.
- `.omo/evidence/agent-ux-ae654616/task-2-before.txt`.
- `.omo/evidence/agent-ux-ae654616/task-2-after.txt`.
- `.omo/evidence/agent-ux-ae654616/task-2-files-api.txt`, including its QA matrix, cleanup claim, and disclosed encoding deviation.
- `src/agent/api.ts`, `src/agent/files.ts`.
- `src/housekeeping/collectors/agent-file-trash.ts`, `shared.ts`, unchanged `agent-trash.ts`, and `src/housekeeping/registry.ts`.
- `src/gc.ts` dependency/removal wiring.
- `test/unit/agent-api.test.ts`, `agent-api.guards.ts`, `agent-files.guards.ts`.
- `test/unit/gc.test.ts`, `gc.guards.ts`, `gc-web.test.ts`.
- `test/unit/housekeeping-collectors.guards.ts`, `housekeeping-api.test.ts`, `housekeeping-engine.guards.ts`, `housekeeping-engine.test.ts`, `housekeeping-ported.test.ts`.
- `test/mutation/agent-api.test.ts`, `test/mutation/housekeeping-collectors.test.ts`.
- `test/contract/agent-api.contract.test.ts`, `question-notifications.harness.ts`; the existing `agent-api.harness.ts` was imported and exercised by the independent HTTP probe.
- `web/gc.js`, `web/i18n/gc.js`.
- `.omo/evidence/agent-ux-ae654616-t1-t8-gate-review.md` was read only for surrounding review context; its pass claims were not used as evidence for todo 2.

## Exact evidence gaps and limits

1. No separate todo 2 code-review artifact, manual-QA matrix file beyond the prose in task-2-files-api.txt, or notepad path was supplied. The direct review and independent probes above are explicit, not an assertion those missing inputs exist.
2. The executor's scratch QA driver is not retained with its committed evidence. This gate independently rebuilt the relevant workflow with existing committed harnesses; the original driver/provenance cannot be attested.
3. Fresh mutation runs, full test:all, full private-baseline security scanning, and plan-wide UI/E2E checks were not run. The plan assigns those to later execution phases. Guard existence/registration and changed-file privacy scans do not substitute for them.
4. No before/after operating-home filesystem marker was available, so the executor's operating-home-cleanliness claim was not independently reconstructed. This gate invoked no operating DB access, production restart, or production write API.
5. This tool interface exposed no JS eval cell, and `OMO_AGENT_TOOLKIT_SDK_ROOT` was unset in the shell environment. A usable agentToolkit status SDK was not found in the available package lookup, so `currentAttemptDir` could not be queried. No loop directory for this child/root session was present among the inspected local loop directories. The report uses the requested fallback `.omo/evidence/agent-ux-ae654616-t2-gate-review.md` and does not invent an attempt number.
6. The first background checks' completion results were unavailable. Directly observed reruns resolved the acceptance/typecheck outcome; their true exit codes are recorded above.

## AdversarialVerify JSON

```json
{
  "todo": 2,
  "commit": "cade4b61aadc540293c8c5058efca3eaf169d7bb",
  "recommendation": "REJECT",
  "verdict": "needs-fix",
  "failure_class": "behavioral_correctness",
  "blockers": [
    {
      "id": "B1",
      "violatedCriterion": "T2-RECOVERABLE (todo 2b/2c/2d, IS-11)",
      "observation": "Deleting outputs/line\\nbreak.md returns 200 and removes the source, but its archive is omitted from the trash list and restore returns 400 invalid_trash_entry.",
      "evidencePointer": "cade4b61:src/agent/files.ts:23-30; src/agent/api.ts:155-181; this report B1 independent HTTP output"
    },
    {
      "id": "B2",
      "violatedCriterion": "T2-GC-MALFORMED (todo 2 collector malformed-name exclusion)",
      "observation": "Invalid UTC dates such as 2026-02-30 are normalized by Date.parse and included as cleanup candidates.",
      "evidencePointer": "cade4b61:src/agent/files.ts:28-33; src/housekeeping/collectors/agent-file-trash.ts:25-30; this report B2 collector output"
    }
  ],
  "evidence": [
    "Pinned detached checkout: 198 unit/guard tests pass, 11 contract tests pass, typecheck exits 0.",
    "Independent path traversal, absolute path, backslash, NUL, symlink, lock, folder, collision, stale-state, attachment, age-boundary, and clone probes completed.",
    "Real isolated HTTP workflow passed for ordinary files and reproduced B1; fixed-now collector probe reproduced B2.",
    "Worker checkout untouched; verification checkout moved to macOS Trash and worktree metadata pruned."
  ],
  "repro": [
    "Use a detached checkout of cade4b61 and the clean-environment acceptance commands in this report.",
    "Create a regular outputs filename containing LF, delete it, then list and restore the exact returned entry: 200 delete, omitted archive, 400 restore.",
    "At fixed now 2026-11-05T00:00:00.000Z, list an archive file named 2026-02-30T00:00:00.000Z-source%2Fbad-date.txt: it incorrectly becomes a candidate."
  ],
  "confidence": 0.99
}
```
