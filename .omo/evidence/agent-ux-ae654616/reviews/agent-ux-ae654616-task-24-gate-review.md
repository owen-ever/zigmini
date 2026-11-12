# Todo 24 design-document gate review

## Decision

- recommendation: REJECT
- status: needs-fix
- phase: AdversarialVerify
- task: 24, design-document portion only
- reviewedCommit: c8a88248
- documentationWorktree: ~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t24
- implementationWorktree: ~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616
- implementationHeadAtInspection: eea8c6a759b2f7cb1c398030e04560173a1a4301
- documentationParent: 3f8dfaeba487d863c6b8bb0cca1c688cd9ec3741
- reviewerTask: st_01a1aa2c
- reviewDate: 2026-11-05

Only this report was written to the repository. No implementation, documentation, test, plan, or executor evidence was edited. The exact report destination in the task overrides the generic attempt-directory destination. No JS eval or todo tool was exposed; an attempt-directory lookup was unnecessary because the destination was explicitly fixed.

## originalIntent

Todo 24 records the unimplemented main-to-agent handoff extension point and brings the design document into agreement with the implemented outputs folder, write restrictions, per-turn file listing, daily-note reminders, and definition comparison. The requested gate additionally names escaped archive filenames and operator-confirmed, 30-day cleanup to macOS Trash as review targets. CHANGELOG and patch notes belong to the orchestrator and are excluded here.

Source of scope: `.omo/plans/agent-ux-ae654616.md:450-458`, especially the changes listed at line 451, plus the review task's explicit factual-verification checklist. IS-25 is the extension-point outcome. The cleanup contract is also stated in IS-11, the plan guardrails, and todos 2 and 6.

## desiredOutcome

A developer reading the changed design sections should understand the actual session/file behavior without deriving different reminder or encoding rules from the prose. They should find the existing trust-carrying input route, upload/list-injection route, and outputs/download route, with three reasons the changes preserve future handoff. The specifically requested archive and cleanup facts should be documented, not silently inferred from older sections.

## userOutcomeReview

The handoff section satisfies IS-25: it identifies `sendText` with `src` and `trust`, the source upload API, next-turn list injection, outputs listing/download, and exactly three reasons the extension remains possible. It clearly labels handoff unimplemented and leaves the future internal caller undecided rather than claiming an internal endpoint already exists.

Most new implementation descriptions and their line references match the code. However, the reminder paragraph describes a per-turn obligation where the implementation tracks successful writes across the session's KST day. The escaping paragraph promises a specific Unicode escape representation that the implementation does not use for common JSON control escapes. The new archive paragraph stops at the directory and restoration claim; it omits the requested archive-name format and cleanup contract. These are documentation corrections, not requests to change production behavior.

## Criteria used for findings

The following are local identifiers for the supplied criteria, not new requirements:

- `T24-DAILY-FACT`: todo 24 must accurately reflect daily-note reminder behavior in section 4.4; the review explicitly requires successful-result counting.
- `T24-ARCHIVE-COVERAGE`: the review explicitly asks to verify escaped-path archive naming and 30-day cleanup with operator confirmation and Trash.
- `T24-ESCAPING-FACT`: the review explicitly requires every changed factual claim about agent-files escaping to agree with the implementation.

## blockers

### B1 - P2: Daily reminder is session/day-scoped, not raised after every unwritten turn

- violatedCriterion: `T24-DAILY-FACT`
- evidencePointer: `docs/agent-sessions-design.md:259`; `host/omo-bridge/agent-control.ts:190,226,366,375`; independent reproduction below.
- Observation: line 259 says a user-input turn ending without writing today's note causes the next turn to receive a reminder. In reality, one successful daily write adds the date to `dailyWritten`; later user turns on the same day do not raise another reminder even if those turns write nothing. That set is cleared at session start, not each turn.
- Reproduction: on a fixed KST day, write today's daily note successfully in turn 1, send a user turn with no write in turn 2, then inspect turn 3. The actual extension produces `reminder: false`.
- Required correction: qualify the condition as no successful write to today's daily note yet in this session. Clarify that each raised reminder is consumed once, but another missed user turn can raise it again while that date is still unwritten. Keep the existing correct successful-tool-result explanation.

### B2 - P2: Requested archive naming and cleanup details are absent

- violatedCriterion: `T24-ARCHIVE-COVERAGE`
- evidencePointer: `docs/agent-sessions-design.md:218-219`; `src/agent/files.ts:25-40`; `src/housekeeping/collectors/agent-file-trash.ts:14-36`; `src/housekeeping/collectors/shared.ts:20,126-127,139-146`; `src/housekeeping/trash.ts:44-59`.
- Observation: the new paragraph says deleted files move to `.file-trash/<id>/` and can be restored. Neither this paragraph nor another new section documents the entry name or what happens after 30 days. There is no base64url claim to contradict, but there is also no escaped-path description to verify. The only older cleanup sentence at line 193 concerns `.trash` and says the cleanup deletes its entries; it does not explain the requested `.file-trash` behavior.
- Actual contract: names are `<UTC ISO timestamp>-<escaped relative path>`. Only `%`, `/`, U+0000-U+001F, and U+007F are encoded as uppercase `%XX`; this is not base64url and is not general URI-component encoding. A valid archived regular file becomes a candidate only when its filename timestamp is more than 30 days old. Operator confirmation is required; the selected file moves to macOS Trash. The collector leaves per-agent container directories in place. There is no automatic permanent deletion at day 30.
- Required correction: add these facts beside the new archive paragraph with current source references. If drafts are mentioned, their age rule is different: `.drafts/` and `.drafts-trash/` use valid JSON `updatedAt`, otherwise the individual file's mtime (`src/housekeeping/collectors/agent-drafts.ts:14-44`). Do not generalize the filename-age rule to drafts. A new draft section is not independently required by todo 24.

### B3 - P3: Not every control character is emitted as a Unicode escape

- violatedCriterion: `T24-ESCAPING-FACT`
- evidencePointer: `docs/agent-sessions-design.md:238`; `host/omo-bridge/agent-control.ts:77-80`; `test/unit/agent-control.test.ts:84-104`; independent reproduction below.
- Observation: line 238 says the named characters are written as `\uXXXX`. `shown()` first uses `JSON.stringify`; ordinary LF, CR, tab, backspace, and form feed use JSON's short escapes. Only the subsequent replacement class forces Unicode escapes for U+007F-U+009F, U+2028/U+2029, and angle brackets. Other C0 controls receive JSON's normal encoding.
- Reproduction: the actual per-turn prompt lists a filename containing LF as `- "outputs/x\nq.txt" (4 B)`, not with `\u000a`.
- Required correction: describe JSON escaping, including short escapes, and distinguish the explicitly Unicode-escaped characters. The safety claim about not injecting lines or tags, including tags assembled across directory separators, remains correct.

## Independent verification and provenance

`git show` confirmed that c8a88248 changes only `docs/agent-sessions-design.md` and `.omo/evidence/agent-ux-ae654616/task-24.txt`. The design diff is 49 additions and 4 deletions; no production or test code is changed. `git diff --check c8a88248^ c8a88248` exited 0.

The commit parent is exactly 3f8dfaeb. Its ancestry already contains the wave-1 merge and fixes for escaped tags (43d8963e), successful daily results/raw dotdot refusal (e3e0cc84), archive restoration/timestamps (ee2380a2), and retired-session reports (63703f39). A diff from 3f8dfaeb to the inspected implementation working tree was empty for all six requested implementation files. The findings therefore do not result from comparing against a later implementation revision.

The documentation worktree's only reported untracked item was `node_modules`, consistent with the common brief. It was not modified.

### Captured checks with explicit exit code 0

1. Actual repository security check, not just scanner unit tests:

```sh
cd ~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t24
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/private-strings.test.ts --test-name-pattern '^every file git tracks'
```

Observed output: `SECURITY_BASELINE_SOURCE baseline`; 1 pass, 27 filtered out, 0 fail, 4 assertions, exit 0. This checks actual tracked files, including the committed design document and executor evidence, against the default real baseline. No baseline override, synthetic terms, allow-list change, or reduced CI mode was used.

2. A direct isolated probe imported the real production extension, `withAgent` and `userTurn` from the existing fixture, and the archive name/parser functions. With a fixed clock of `2026-11-05T03:00:00Z`, it ran the sequence described in B1 and inspected the real generated prompt. Assertions and process exited 0. Exact output:

```json
{"dailySequence":"successful daily write; no-write user turn; next user turn","reminder":false,"listingLine":"- \"outputs/x\\nq.txt\" (4 B)"}
{"archiveEntry":"2026-11-05T03:00:00.000Z-outputs%2Fx%25%0Ay.txt","roundTrip":true}
```

The archive input was `outputs/x%\ny.txt`. The helper's parsed path equaled the original. The daily fixture actually writes the admitted file before emitting its successful tool result; it does not merely set the extension's bookkeeping state. The fixture used a temporary home and random-port local definition server and performed its own shutdown/cleanup. No production gateway or DB was accessed.

### Executor evidence and unconfirmed background run

`task-24.txt:5-6` names a partially abbreviated environment command and records 104 passing tests from doc-links, diagram-web, secret-scan, repo-scan, and security-terms. I read those test entry points. The last three test scanner behavior on fixtures; their counts alone do not establish a clean scan of the submitted documentation. The independent actual-file check above fills that security evidence gap for this review.

I also started a background command to reproduce those five files and then four selected escaping/reminder tests. The tool returned handle `bash_4` and initial passing lines but did not expose a completion result. No monitor or background-output retrieval tool was available. A single later process check found no matching doc-links/agent-control test process remaining. That establishes no remaining matching process, not a passing exit status. I do not count the background run as independently passed. The executor's 104-test result remains an inspected claim, not an independently captured result.

Full `test:all`, Git-object scanning, mutation tests, typechecking, and browser QA were not run for this prose-only gate. No new tests should be added to pin the corrected prose. The report does not authorize merge or deployment.

## Claim-by-claim review matrix

| Changed claim / requested target | Checked implementation | Result |
| --- | --- | --- |
| Applied hash comes from extension session start and warning RPC | `agent-control.ts:196,281`; `src/hub.ts:3013-3024` | Matches. |
| Fresh open equal/missing extension hash vs mixed mismatch | `src/hub.ts:3033-3037` | Matches; fallback also covers an RPC failure. |
| Cold resume compares prior model/thinking before trusting a changed hash | `src/hub.ts:3042-3058` | Matches the described branch. Same hash leaves prior record; missing extension hash leaves it unchanged. |
| Reattachment keeps live definition and notification policy | `src/hub.ts:3038-3042,3060-3066` | Matches when prior applied metadata exists. No prior record or no RPC hash yields no new applied record. |
| Late retired-session result cannot publish applied metadata | `src/hub.ts:3026-3028` | Matches session ID, gateway generation, and rotation-sequence guards. |
| Mixed/unverifiable open state displays stale/unknown | `src/agent/api.ts:96-108` | Matches; knowledge is not part of this comparison. |
| Outputs directory created for new and older agents | `src/agent/files.ts:125-127`; `agent-control.ts:275-281` | Matches; older-agent creation is under acquired lock. |
| Download/delete/restore source and outputs | `src/agent/api.ts:192-245,399-405` | Matches directory and API behavior. Naming/cleanup documentation missing: B2. |
| Allowed writes, source read-only, raw dotdot rejection, canonical path | `agent-control.ts:114-124,207-214,320-334` | Matches ordinary file operations and the existing specific source/lock denial cases. |
| Upload route, same-name suffix, leading-dot/path-character refusal | `src/agent/api.ts:65-70,180-186,438-459` | Matches; uploader also sanitizes accepted filenames and limits bytes. |
| Fresh per-turn source/output listing, depth/count/hidden/link rules | `agent-control.ts:60,81-113,299-305` | Matches; overflow counts files encountered within the admitted depth. |
| Escaping blocks line and cross-directory tag injection | `agent-control.ts:72-80`; fixture output | Safety mechanism matches; exact representation claim fails: B3. |
| Listing failure warns, omits block, continues turn | `agent-control.ts:299-301` | Matches. |
| Daily write counted only after admitted successful result; late results ignored | `agent-control.ts:333-334,361-377` | Matches. Reminder trigger's session/day scope is missing: B1. |
| Last daily date excludes symlink folders/files | `src/agent/api.ts:118-130,143-155` | Matches. |
| Existing handoff input stores source and trust | `src/hub.ts:1030-1068` | Matches normal accepted inputs at 1065-1066; commands/empty input retain existing special handling. |
| Future handoff upload/list/download routes and three reasons | `docs/agent-sessions-design.md:307-320`; API routes above | Meets IS-25 and todo 24 without implementing handoff. |
| Archive names, file and draft cleanup | `src/agent/files.ts:25-40`; both requested collectors; shared collector and Trash implementation | Code verified; requested file-archive documentation absent (B2). Draft behavior checked separately. |
| Language, privacy, diagram | Full design document; actual-file security scan | Korean register/headings/bullets match surrounding text. No new absolute home path or private name found by the actual scan. Only a plain fenced directory tree is changed; no structured diagram is present to validate. |

All newly cited source paths resolve in the implementation tree and the cited lines cover the stated operations. Bare `agent-control.ts` references follow the full path introduced in the same section.

## Direct remove-ai-slops / programming review

The available skill list and installed skill root expose only `bun-1-4`, not `remove-ai-slops` or `programming`. I applied the criteria supplied in the review prompt directly. I read the Bun skill before test/CLI work.

- Excessive/useless tests: this commit adds no tests. The executor's broad scanner-unit counts are not substitutes for scanning the artifact; the real tracked-file scan was run independently.
- Deletion-only tests and tests merely proving removal: none introduced by this commit.
- Tautological tests: the existing `test/unit/agent-control.test.ts:104` parses a hard-coded encoded string, not generated output. This is a nonblocking pre-existing test-quality note, not a reason to reject the doc commit. This review examined an actual generated prompt.
- Implementation-mirroring/prose-pinning tests: existing exact listing-line assertions check the chosen encoding and are supplemented by injection-boundary assertions. The existing research-rule substring test at lines 117-122 pins prose; it is outside this commit. The requested fixes need no additional prose assertions.
- Unnecessary production extraction, parsing, normalization: no production changes are present. The existing escaping helper, admitted-call map, and archive-name parser correspond to real file/prompt/state boundaries; this documentation task needs no new abstraction.
- Scope/maintenance: the new handoff section stays declarative and explicitly unimplemented. Concise amendments to three existing paragraphs are sufficient; no architecture change, dependency, or cleanup refactor is warranted.
- Nondeterminism: the direct reminder probe used a fixed clock and exact event ordering, with no sleeps or polling. It awaited input/start/tool-result/end events through the existing fixture.

I inspected `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t4-t5-attempt-2-gate-review.md`. It explicitly covers these same slop/programming categories for the underlying extension fixes, including the two test-quality notes above. It is not a separate code-review report for c8a88248. No task-24 code-review report was supplied or found in either inspected reviews directory, so task-specific prior-review coverage cannot be confirmed. This is an evidence note, not a new blocker.

## Adversarial classes

- Malformed input: checked raw dotdot/path validation and archive strict parsing against the cited code; no new input surface in this doc commit.
- Prompt injection: inspected whole-path escaping, including directory-separated closing tags, and reproduced the actual LF representation. No new runtime vulnerability claimed.
- Stale state / cancel-resume: inspected fresh/resumed/reattached branches and retired-session guards; compared daily state across consecutive user turns.
- Dirty worktree: inspected documentation status and compared the six requested implementation files with the exact doc base; no implementation drift found at inspection.
- Misleading success output: distinguished scanner fixture tests from the real repository scan, and unconfirmed background output from a captured exit 0.
- Hung commands: one process-state check found no matching background test process remaining; no completion status was inferred.
- Flaky tests: fixed-clock direct probe; no retry used to turn a failing test green.
- Repeated interruption: not applicable; no interrupted edit workflow and no implementation edits.

## Notes and exact evidence gaps

1. `docs/agent-sessions-design.md:5` still says source references are based on dev 8c1eeab1, while the new references use the implementation at 3f8dfaeb. The new references themselves are correct. Consider distinguishing historical investigation references from the new implementation sections; this is a provenance note, not an additional blocker.
2. The older `.trash` cleanup wording at line 193 predates this commit. B2 is anchored to the missing requested `.file-trash` details at the new line 219, not to an unrelated demand to rewrite historical sections.
3. No separate task-24 code-review report, manual QA matrix, or notepad path was supplied. The common brief, execution ledger, plan-review notes, executor evidence, and prior extension gate report were inspected instead. This report supplies the independent claim matrix.
4. The background rerun's complete output and exit status were unavailable. The actual tracked-file scan, direct behavioral/archive probe, ancestry comparison, and whitespace check do have captured successful outcomes. No claim is made that this review independently completed the executor's entire test selection or full `test:all`.
5. The actual tracked-file scan ran before this report was created and therefore does not cover the new report file. The report uses repository-relative or tilde-prefixed paths and contains no private fixture/output values. Final integration scanning remains the orchestrator's task.
6. No user-visible application behavior changed in c8a88248. Browser screenshots, release notes, patch-note status updates, whole-plan acceptance, and deployment are excluded from this review.

## Checked artifact paths

Documentation worktree (`~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t24`):

- `docs/agent-sessions-design.md` (full document and exact commit diff)
- `.omo/evidence/agent-ux-ae654616/task-24.txt`
- `package.json`
- `test/unit/doc-links.test.ts`
- `test/unit/repo-scan.test.ts`
- `test/unit/secret-scan.test.ts` (entry points and scanner-test scope)
- `test/unit/security-terms.test.ts`
- `test/unit/private-strings.test.ts:55-143`
- Review directory listing, commit ancestry, worktree status, and the diff/check outputs for c8a88248

Implementation worktree (`~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`):

- `.omo/plans/agent-ux-ae654616.md` (scope, guardrails, related todos, todo 24)
- `.omo/plans/agent-ux-ae654616.review-notes.md`
- `.omo/ulw-execute/brief-common.md`
- `.omo/ulw-execute/ledger.jsonl`
- `.omo/boulder.json`
- `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t4-t5-attempt-2-gate-review.md`
- `src/agent/api.ts`
- `src/agent/files.ts`
- `src/hub.ts:1030-1077,2940-3109`
- `host/omo-bridge/agent-control.ts`
- `src/housekeeping/collectors/agent-file-trash.ts`
- `src/housekeeping/collectors/agent-drafts.ts`
- `src/housekeeping/collectors/shared.ts`
- `src/housekeeping/registry.ts`
- `src/housekeeping/trash.ts`
- `src/gc.ts:139-154` and the `systemGcDeps` default binding
- `test/unit/agent-control.guards.ts:85-207`
- `test/unit/agent-control.test.ts:1-240`
- `test/fixtures/agent-control.ts`

## AdversarialVerify JSON

```json
{
  "phase": "AdversarialVerify",
  "todo": 24,
  "scope": "design-doc only",
  "commit": "c8a88248",
  "status": "needs-fix",
  "recommendation": "REJECT",
  "blockers": [
    {
      "id": "B1",
      "priority": "P2",
      "violatedCriterion": "T24-DAILY-FACT",
      "file": "docs/agent-sessions-design.md",
      "line": 259,
      "observation": "The reminder is suppressed after any successful daily write in the same session/day, not raised after every later unwritten user turn.",
      "evidencePointer": "host/omo-bridge/agent-control.ts:366,375; gate report independent probe"
    },
    {
      "id": "B2",
      "priority": "P2",
      "violatedCriterion": "T24-ARCHIVE-COVERAGE",
      "file": "docs/agent-sessions-design.md",
      "line": 219,
      "observation": "The requested escaped-path entry naming and more-than-30-day operator-confirmed Trash cleanup are absent.",
      "evidencePointer": "src/agent/files.ts:25-40; src/housekeeping/collectors/agent-file-trash.ts:14-36; src/housekeeping/collectors/shared.ts:126-127"
    },
    {
      "id": "B3",
      "priority": "P3",
      "violatedCriterion": "T24-ESCAPING-FACT",
      "file": "docs/agent-sessions-design.md",
      "line": 238,
      "observation": "The text promises Unicode escapes for every control character, but JSON short escapes are retained for LF, CR, tab, backspace, and form feed.",
      "evidencePointer": "host/omo-bridge/agent-control.ts:77-80; gate report generated listing output"
    }
  ]
}
```
