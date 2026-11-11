# T5 E2 correction, attempt 4

Scope: E2-01 delivered image coverage and E2-02 bounded OCR continuation only.
Runtime observed: chatgpt-subscription / gpt-6-astra.
Worktree: ~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3.

The prior attempt-3 candidate and all independent failed receipts remain immutable.
The decisive OCR reproduction is wave1/verification/engine-attempt2-continuation-probe.ts,
with a consistent two-page original and matching metadata.

## Checks fixed before implementation

1. Add regressions in the existing contract entry through owned engine helpers.
   Run only the new E2 cases against the preserved attempt-3 candidate: expected red.
2. Correct actual document source; freeze the unified patch and fixed manifest hashes.
   Build once through existing buildPatched with explicit task-owned root and patchDir.
3. Run the full affected attachment-engine contract entry once against that new candidate.
   Require missing-image refusal before local subscription HTTP dispatch and exact bounded
   OCR content/cursor provenance. Existing Q18 queue/reopen/compaction/replay checks run
   because the changed resolver is their runtime input. No model semantics claimed.
4. Run existing plus new watcher cases and fresh bounded actual-code mutations.
   Require zero survivors, no equivalence waivers and at least 20 percent watchers.
5. Run the whole existing typecheck once on the combined changed input. Report other-lane
   errors without editing those files. Fingerprint the actual complete candidate tree.
6. Freeze source/interface delta, command exits, resource snapshots, payloads and cleanup.
   Write attempt-4/done-claim.json, then task-5/done-claim.json last.

Each heavy command uses the clean environment, existing heavy slot, bounded Perl alarm
and engine/run.ts pre/post resource probe. Command monitors deliver completion; no polling.
Owned runtime/mutant roots are listed and moved to Trash by the existing fixtures.
Candidates, source and failure evidence are preserved. No production reads or writes.

## Boundary decision

OCR readiness is a trusted resolver/preparation prerequisite, not a claim that every
prepared page fits in one response. Engine coverage describes delivered content only.
An initial partial response must retain its opaque grant-bound nextCursor. Follow-up
tool reads stay text/image and retain source/digest/cursor metadata; no engine loop
collects the entire prepared document. T6 owns cursor authorization and final read-range
validation. This task must not invent managed authentication or alter T4/T6 contracts.

Public provider documents were read on 2026-11-06:
https://developers.openai.com/api/docs/guides/file-inputs
https://platform.claude.com/docs/en/build-with-claude/pdf-support
No provider routing or public payload limit changes are part of this correction.
