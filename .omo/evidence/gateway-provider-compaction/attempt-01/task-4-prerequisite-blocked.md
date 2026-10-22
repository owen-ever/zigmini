needs-fix

# Task 4 independent verification

Inspection date: 2026-10-21. This is per-unit verification, not final gate review.

**Task 4 cannot be confirmed in the specified workspace. Its patch, DoneClaim, tests, payload evidence, and mutation evidence are absent. Task 3 is committed, but its independent verdict is `needs-fix`, not `confirmed`.** Missing unit evidence is a failure here, not a deferred task 7 criterion.

All relative paths below are within `~/Developer/zigmini-gateway-compaction-784504a7-preservation`. `V/` means `.omo/evidence/gateway-provider-compaction/attempt-01/`. The approved plan is `~/Developer/zigmini-gateway/.omo/plans/gateway-provider-compaction.md`; I read all 358 lines, including later gates and final verification requirements.

## Reviewed snapshot and exact observations

- Branch: `fix/compaction-preservation`.
- HEAD: `264bfc1e00ebbfaa400108d4de4347c3c6a8ff93`, `fix(engine): stop compaction retries after partial output`.
- HEAD parent: `a3099ef8e62558c973416d1cd13276a72070f8f0`, `fix(engine): retain working context when compaction fails`.
- At inspection, `git status --short --branch` showed only the existing untracked `V/task-3-DoneClaim.md` and `V/task-3-independent-verification.md`. There were no tracked modifications or task 4 untracked files.
- `git diff --name-status HEAD^ HEAD` contained 15 task 3 files: preservation patch, preservation fixture/guards/mutation driver, CHANGELOG, and task 3 receipts. It was not a task 4 durable-intent diff.
- `git diff --stat` was empty.
- `git diff --check HEAD^ HEAD` returned exit 0. The explicit result marker was `DIFF_CHECK_EXIT=0`. This confirms whitespace cleanliness of the task 3 follow-up only.
- A repository filename search for `**/*compaction-intent*` returned no files. Enumeration of `V/` contained task 1, 2, and 3 artifacts, with no task 4 artifacts.

Explicit `test -e` checks returned:

```text
MISSING .omo/evidence/gateway-provider-compaction/attempt-01/task-4-DoneClaim.md
MISSING .omo/evidence/gateway-provider-compaction/attempt-01/task-4-intent.json
MISSING .omo/evidence/gateway-provider-compaction/attempt-01/task-4-rejected.json
MISSING host/omo-check/patches/omo-5.1.35-compaction-intent.patch
MISSING test/unit/engine-compaction-intent.test.ts
```

I read task 3's DoneClaim and independent verification, its committed verification receipt, and its provenance record. A task 4 DoneClaim cannot be read because none exists at the requested location. No implementation in another workspace is assumed to be the requested final implementation.

## Blocking findings

### B1. Task 3 prerequisite is committed but not confirmed

`V/task-3-independent-verification.md:1` says `needs-fix`. Its `:117-119` explicitly blocks task 4 pending correction, regression evidence, and a verified committed increment. The inspected HEAD is still the same `264bfc1` identified by that report at `:86`; no subsequent correction commit exists in this branch.

The prerequisite report documents a common-apply final-fit defect. The persisted candidate is checked without concurrent pending messages, then those messages are installed. Its recorded focused probe accepted a final active estimate of **393019** against an input ceiling of **183616**, saved one compaction entry, and reached success actions (`:25-39`). Those numbers are prior independent reproduction evidence, not a new probe run by this verifier.

The task 3 DoneClaim's passing tests do not supersede this independent failure. Required action is a pending-aware final-fit correction and independent confirmation before task 4 proceeds. This verifier makes no product correction.

### B2. No task 4 implementation or unit evidence is available

The approved plan's `:259-268` requires a new intent patch, source-body retention, actual converted payload assertions, native protected-user-block rewrite assertions, repeated/restart checks, and rejection evidence. The exact missing-file observations above prevent confirmation. No task 4 commit, patch-chain provenance, deterministic result artifact, or actual-code mutation result is available to audit.

The existing source still exhibits the body/metadata gap:

- `test/fixtures/engine/compaction-preservation/extensions--builtin--compaction--task-intent.js.1.txt:5,8-29` caps extracted intent at 4096 bytes, removes task-intent blocks from the returned summary, and returns the intent separately.
- The same file's `:34-57` resolves inherited intent from summary details and caps it again. It skips remote-schema entries.
- `test/fixtures/engine/compaction-preservation/extensions--builtin--compaction--speculative.js.1.txt:295-315` returns `summary: parsedSummary.summaryText` while putting `taskIntent` in `details`.
- The current preservation patch's `:129-132` changes extraction to `validateSummaryResponse(response)` and assigns `summary = parsedSummary.summaryText`; it does not add a protected intent block to the saved summary. These fixture references describe pre-task3 source windows where noted; the cited preservation delta explains the current producer change. No task 4 patch changes this behavior.

Thus details-only retention cannot be accepted as proof of the actual next model payload.

## Criterion verdicts

Every FAIL below means the specified snapshot does not provide the implementation and evidence required to confirm that criterion. Where no test exists, it is not a claim that a new test was executed and failed.

| Task 4 criterion | Verdict | Evidence and reason |
| --- | --- | --- |
| Task 3 independently confirmed and committed | **FAIL** | Both task 3 commits exist, but independent verdict remains `needs-fix`; B1. |
| Full source body retained separately from 4096-byte metadata | **FAIL** | No intent patch or cap-boundary evidence. Existing extraction removes the block and caps metadata; B2 source references. |
| Whole/split/update at multiple keep boundaries | **FAIL** | No `engine-compaction-intent.test.ts`, task 4 fixture, or geometry results. Task 3 acceptance is not evidence for durable-intent boundary preservation. |
| Later explicit direction controls current action; original request remains provenance | **FAIL** | No task 4 implementation or payload assertions covering direction changes and one-answer-only restrictions. |
| Repeated compaction deduplicates protected blocks | **FAIL** | No initial/repeated/update assertions over saved body and actual payload. Parser removal alone does not establish protected-block preservation or deduplication. |
| Saved summary and actual next `convertToLlm` payload contain protected facts, not details alone | **FAIL** | No task 4 payload evidence; existing source returns body and intent separately. Approved S2 `:92-93` expressly requires both saved body and next input. |
| Model-altered anchor cannot replace original protected source | **FAIL** | No task 4 original-versus-mutated-anchor rejection or restoration evidence. |
| Native opaque envelope remains unchanged, outside one valid protected retained user message | **FAIL** | No final native rewrite payload fixture or assertions. Task 3 independent report `:105` explicitly limits its simplified Responses converter evidence and disclaims actual outgoing payload fidelity. |
| Native source-ID/provenance dedup across initial, repeated, and restart paths | **FAIL** | No task 4 source-ID protected-block data or restart/rewrite results. Plan `:97-98` requires exact source-based preservation, not importance heuristics. |
| Protected native block participates in pre-dispatch and final active-model budget | **FAIL** | No task 4 budget evidence. Task 3's final pending-union fit is already independently blocked. No post-response rejection or pre-dispatch ineligibility evidence exists for the new block. |
| Empty, truncated, changed-anchor, and oversized task 4 candidates preserve old context | **FAIL** | `task-4-rejected.json` absent. Task 3 strict-response failures do not prove the new task 4 body/anchor/payload behavior. |
| Existing `.5` rules and ordered patch provenance remain valid through task 4 | **FAIL for task 4** | `V/task-3-provenance.json:2-20,102-105` records `.5`, 36 reconstructed manifest files with zero mismatches, prior model/refusal hashes, and task 3 hash. No task 4 input/output hashes or patch exist. Prior provenance is not a task 4 chain receipt; this verifier did not rebuild `.5`. |
| Deterministic failure evidence and actual code mutants | **FAIL** | No task 4 baseline failure, passing control, code-mutant definitions, seed, assertion kills, survivor count, or guard ratio. Task 3 mutant evidence cannot establish sensitivity to an absent task 4 implementation. Plan `:163` requires at least 20% guards and bounded actual code mutants. |
| Required committed-diff whitespace check | **PASS, limited scope** | Independently ran `git diff --check HEAD^ HEAD`, exit 0. HEAD is task 3, not task 4. |

## Verification scope and later gates

No duplicate suites or focused module probe were run. There is no task 4 module or artifact to probe, and another task 3 probe would repeat the existing independent finding without resolving missing task 4 evidence. I did not run LSP, typecheck, or mutation execution for a nonexistent task 4 change. Prior task 3 passing commands are receipts, not new executions by this verifier.

Unit-level payload, cap, source-ID, direction, deduplication, final-fit, and mutation failures above remain task 3/4 blockers. They must not be postponed to task 7.

Separately, the approved later gates remain open:

- Task 6: manifest chain, immutable candidate revision, pristine-package build, launcher graph and hashes.
- Task 7: candidate-backed gateway/RPC continuity, production-size automatic geometry, resident/restart/work ownership, web/Android QA, and separately authorized live Claude/GPT first-answer recall.
- Task 8: latest-dev integrated checks, fixed security gate, scoped review, one dev integration and push.
- F1-F4: final plan, quality, real QA, and ideal-state audits.

No live-provider success, first-answer recall, installed-engine validation, candidate packaging, final gate approval, merge, commit, or deployment is claimed.

## Cleanup and disposition

This verification created no server, browser, SDK session, child task, monitor, test process, temporary module, or other persistent runtime. Read-only Git commands settled before reporting. No owned runtime resource remains.

Only this report was written. Existing untracked task 3 reports were not modified. No product files, commits, merges, live providers, installation files, or operating services were changed.

**Disposition: needs-fix.** Supply independently confirmed task 3 final-fit correction and the actual committed task 4 implementation plus its unit evidence before requesting confirmation again.
