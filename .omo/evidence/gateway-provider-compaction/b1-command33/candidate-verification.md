# Parent closure of revision7 candidate and native phase

Verdict: **CONFIRMED for this phase**, not final feature approval.

The initial verifier's `needs-fix` snapshot is preserved in `candidate-verification-initial.md`. It correctly reported that the then-available native evidence was incomplete. The parent did not treat the DAG's completed status as success. The parent requested current-command completion, cleanup and ownership transfer. The already-started corrected run subsequently completed; the parent did not start a repeat native run.

## Package

The original package evidence remains confirmed. The parent independently matched all 61 actual candidate files to the manifest, all five authored source contents to the packet hashes, and the serialized prepared launcher graph to its digest. Existing builder, isolated installer smoke, 37 package/revision/install tests and genuine typecheck all have exit0 receipts. Prepared `.6`/`.7` differ only in the six idle event/declaration files. Old candidates and patches remain intact.

## Native result

`runtime-parent-handoff.json` is the original final worker receipt. The parent read the raw decisive outputs, current source hashes and individual native scenario JSON files:

- `mon_442SY02RKB2HEDYQ`: 11 passed, 0 failed, 886 assertions, exit0, 37.86 seconds. The original eight runtime groups remain.
- `mon_BYDCKEY7R3DRERMF`: final genuine typecheck exit0.
- Actual idle success and actual idle context-budget rejection each emitted a native start/end pair with `blocking:false`. The real gateway stored and transmitted zero wait notices.
- Actual blocking consumption retained four stored/transmitted records, including duplicate-frame replay. Manual normal/refusal/timeout/partial/empty controls passed.
- The WorkWatcher received the actual producer frames and did not create a compaction-failure observation for nonblocking idle failure. Existing blocking failure, restart and explicit recovery remain covered.
- All three authored runtime/model/harness files match the hashes recorded for the passing run. All five imported package inputs remain byte-identical to their packet.

The setup uses unchanged production geometry: one-million-token context, 800000 threshold, initial synthetic source 700000 tokens, ordinary reserve/retention settings. The fake provider's completed main usage crosses the threshold; the real `agent_end` triggers `armIdleApply`. Idle cases send no compact RPC and inject no ideal idle frame. The blocking control appends public history only after the first turn settles, then uses a real new prompt. The protocol barrier before history inspection is on the same owning RPC connection.

## Earlier attempts and scope

Attempt01 failed before native execution because the directory was supplied instead of the launcher. Attempt02 did not establish the requested idle path and timed out. The corrected setup separates initial below-threshold history from completed-turn usage and avoids transcript changes during the held turn. Attempt03 passed the idle cases but did not trigger the blocking control; attempt04 adds sufficient post-turn public source and the ordering barrier. All failures and their original partial records remain. No candidate or production policy changed during these fixture corrections.

The in-process actual-source 109-test result is separately labeled and is not substituted for the native run. No real-provider call, new browser capture or Android build occurred.

## Ownership and remaining gates

The runtime worker released source ownership after the bounded execution ended. Its monitors, owned fixture processes, sockets, stores, temporary root and dependency link are cleaned; the parent observed the runtime root/link absent. Candidate and evidence remain. The package-security temporary directory noted as unknown by the early verifier belongs to the parent, not the runtime worker.

The parent owns final latest-dev repository checks, a fresh complete mutation run, fixed security/history, the original reviewer's B1/F1-F4 follow-up, and the single authorized dev integration. This phase result does not waive them.
