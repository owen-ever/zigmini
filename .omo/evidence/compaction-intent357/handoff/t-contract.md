# t-contract: 5 contract failures after improvement 357, stimulus adapted

Files changed: test/contract/agent-compaction.contract.test.ts, test/contract/compaction-deadlock.contract.test.ts,
test/contract/compaction-policy.contract.test.ts, and the fixture test/fixtures/compaction-deadlock-model.ts. Only
compaction-deadlock.contract.test.ts and agent-compaction.harness.ts (model "deadlock", used only by agent (d)) load
this fixture. Not committed. No assertion was removed, no test was skipped, and no timeout was changed.

## Cause 1: deadlock (2 tests) and agent (d)
Mechanism (engine 5.1.51-zgw.8, plan R-4'): on the OpenAI-compatible wire every summary failure the fake could return
("empty" body, HTTP 400 invalid_request_error) is eligible. The 400 is a terminal provider failure
(SummaryRequestError, non-transient, failureKind undefined), so the engine applies the deterministic fallback. That
wire has no ineligible failure that still sends a request: only Anthropic-style stopDetails "refusal" makes
SummaryRequestError refused=true, which is failure kind "refused".
Fixture change: the deadlock fixture now registers provider fake-summary (api anthropic-messages, on the same fake
server, /v1/messages) and sets it as compaction.model. Summary modes on that wire: empty (eligible), provider (the old
400 terminal provider error, eligible), refused (stop_reason "refusal", ineligible), normal. Main answers stay on
fake/fake-1 with the OpenAI wire. A summary request that reaches the main wire now gets an explicit 400.

| test | old stimulus | new stimulus |
| --- | --- | --- |
| bug 224 refusal closes only its input | mode empty (kind empty) | mode refused (kind refused) |
| bug 224 two real blocking failures rotate | mode "refusal" = HTTP 400, kind provider | mode refused (kind refused) |
| agent (d) consecutive failures retire | default mode empty | explicit /__mode/refused |

Why this is not a weakening: the gateway path under test is still driven end to end. A real summary request is sent,
compaction_end arrives with accepted false, the prompt is refused with the same REFUSAL code, the input is closed as
prompt_rejected, and two distinct request ids rotate the session (compaction_failed). The hub counts every failed
non-manual compaction (src/hub.ts compactionFailuresInRow), whatever its kind. Every assertion about rotation,
closing, detach, handoff, retirement calls, summary-request counts and late old-session output is unchanged. Only the
failure-kind literal follows the stimulus: "empty"/"provider" became "refused".

Added contract-change tests (the old stimulus now yields an accepted fallback and no rotation):
- compaction-deadlock: "357 contract change: a terminal provider summary failure applies the protected fallback and
  does not rotate". Mode provider; compaction_end pre_prompt accepted true, fallback.summaryFailure kind provider with
  requestSent true; the answer arrives; the prompt has no error; session.compaction is [running, completed];
  main.input.handled, session.rotated, abort and close_session are all 0; the thread is unchanged; the requests are
  [summary, main].
- agent-compaction: "agent (d) 357 contract change: a terminal provider summary failure applies the fallback and
  keeps the session". Same checks for an agent conversation; the one prompt runs in the original session.

## Cause 2: production registry geometry at above / overflow
Old: the FACTS reached records[0].summary only through the fake model's <task-intent>. R-1 now strips that block,
and the seeded owner message carried no receipt, so the protected record was empty (R-6').
New contract: the facts must come from a gateway-receipted original input. After seedCompaction, the test adds to
the seeded owner message entry ("Build the public ledger. " + FACTS) the receipt the gateway sends beside
clientInputId. It is built with src/engine/original-input.ts originalInput({origin human, receiptId
messageReceiptId(1)}), the field the engine stores on that user entry (as the C1 contract shows). The content and the
measured -1/+1 geometry are unchanged, and the trigger prompt stays "".
I tried sending the receipted facts as the trigger prompt first and rejected it: that input sits in the kept tail
after the cut, so the protected record stayed empty.
New assertions: the summary starts with the protected-original region, the region's textBlocks contain exactly
[factText] (byte-equal), and each FACT is in the region. The old checks are kept: each FACT is in the summary and in
the next main request.

## Verification (clean env, foreground)
- `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8
  env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/agent-compaction.contract.test.ts
  test/contract/compaction-deadlock.contract.test.ts test/contract/compaction-policy.contract.test.ts`
  -> exit 0: 18 pass, 0 fail, 925 expect() calls, 18 tests across 3 files, 92.29s.
  This includes the 5 earlier failures and the 2 new contract-change tests.
- `bun run typecheck` (tsc --noEmit, same clean env) -> exit 0.
- Earlier filtered runs: geometry -t "production registry" 3 pass; deadlock file 2 pass and the new test passed
  after its field was corrected to the observed fallback.summaryFailure; agent -t "agent (d)" 2 pass.

## Notes
- .omo/evidence/agent-collaboration-292/.../f3-receipts.jsonl was already modified before this task. I did not
  touch it.
- Not run here: test:all, mutation, and scanner.
