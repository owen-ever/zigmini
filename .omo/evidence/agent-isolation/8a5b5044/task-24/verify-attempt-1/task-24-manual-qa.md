# Todo 24 verify attempt 1: manualQa matrix

Surface: the product modules in-process (KnowledgeLock, file-core lockFile/move/publish, Store keep rule, AgentArtifacts
cleanupItems/trashCleanup, housekeeping engine + agent-collaboration collector) and separate OS processes for lock holders, older-bridge
lock code and pending-file writers; the real gateway (src/main.ts) over HTTP and the real OMO for the plan QA command (contract file).
Bytes: an own tree equal to the worktree (19/19 sourceSha256 match, `diff -rq` empty), node_modules = APFS clone of the `-int` worktree's
node_modules. Probe sources: probes/zz-v24-*.txt. All verdicts below were read from logs/u-probe-final2.log (16/0; u-probe-final.log is the 15-case run before I added C-artifact-copy-via-clean), logs/u-probe-head*.log and
the gate logs in logs/.

## surfaceEvidence

| id | criterion | surface | exact invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 | QA-T24-H/F/A (plan QA command) | bun test, real gateway + real OMO (own rev-7 contract engine) | `bun test test/unit/agent-collaboration-cleanup.test.ts test/contract/housekeeping.contract.test.ts` via heavy.sh (slot `test`) | PASS 22/0 (16 T24 guards, T10 x2, contract A-E real OMO, G real gateway HTTP) | a-planqa |
| S2 | fail-first L1-L4, C1-C5 (executor claim) | executor's own probe on my d7b96066 tree | `bun test test/unit/t24-failfirst.scratch.test.ts` (headp) | PASS (all nine reproduce exactly as fail-first.md says) | a-head |
| S3 | lock: fd not inherited | KnowledgeLock in a holder process that launches 3 children (Bun.spawn, child_process.spawn, exec) and is SIGKILLed | probe `L-fd` | PASS: children alive, another process takes the lock | a-final |
| S4 | lock: probe can see a leak (control) | same, child handed the lock fd explicitly (stdio fd 3) | probe `L-fd-control` | PASS: lock stays held while that child lives, free after it ends | a-final |
| S5 | lock: two incarnations in one process | two KnowledgeLock objects, same session, one process | probe `L-inc` | PASS: second refused; stale release of the first removes nothing | a-final |
| S6 | no recovery by time or one PID | holder process; mtime 1970, legacy-shaped record with dead PID, dead PID + incarnation, empty record | probe `L-time-pid` | PASS: all refused while the kernel lock is held; free only after the holder's crash | a-final |
| S7 | older-bridge PID-only record | record {sessionId,pid} naming a live unrelated process, PID 1 (other user), then a dead PID | probe `L-legacy-reuse` | PASS (no wrong takeover); PID of another user throws EPERM (see finding F4) | a-final |
| S8 | replaced lock path | symlink (dangling / to a record outside), directory, FIFO, hard link, rename race | probe `L-path` | PASS: symlink/dir/FIFO refused (lock_failed), nothing written outside; rename race leaves one writer | a-final |
| S9 | lock path symlink through the extension | agent-control write gate (withAgent fixture) | probe `L-ext-symlink` | PASS: write blocked (`lock_failed`), new session start throws, decoy never created (d7b96066 wrote the decoy outside the folder) | a-final, a-head2 |
| S10 | P3 mixed versions | older-bridge lock code (verbatim d7b96066/main) in a child process vs KnowledgeLock | probe `L-mixed` | PASS: each side refuses while the other lives; crash of either frees it | a-final |
| S11 | cleanup roots | symlinked agent folder to another work root, request folder to an evidence folder, `.collaboration` and `trash` as symlinks, crafted ids/keys | probe `C-roots` | PASS: never listed, never moved, outside folders untouched | a-final |
| S12 | new reference after scan | grant, revoked grant + reader, transfer stage, security hold appear after the scan | probe `C-after-scan` | PASS: all four refused, rows staged, files stay; control artifact moves | a-final |
| S13 | unknown/running/open | interrupted request with running then unknown activation; open request; select-all | probe `C-unknown-running-open` | PASS: kept with reason, direct moves refused, select-all moves 0 | a-final |
| S14 | QA-T24-F failure points | EIO in publish write, stage DB commit failure, result DB commit refusal, real SIGKILL of a pending writer, select-all with live writer and older receipt | probe `C-fail` | PASS: leftovers observable; live and unknown kept; file count equal before/after, nothing lost | a-final |
| S15 | B-t24-1 | replayed exact publish x3 | probe `B-t24-1` (final) / `H-B-t24-1` (head) | PASS: final 1 entry; d7b96066 4 entries (3 pending leaks) | a-final, a-head2 |
| S17 | artifact replaced after scan, through housekeeping clean | housekeeping engine clean({ids}) with the collector | probe `C-artifact-copy-via-clean` | PASS for different bytes (artifact_digest_conflict, row and file stay); identical bytes ARE moved (finding F5) | a-final2 |
| S16 | never system trash | ZGW_TRASH_BIN and PATH `trash` tripwire for the whole probe file | probe `T-trash` | PASS: never called | a-final |

## adversarialCases

| id | criterion | adversarial class | expected behavior | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | no recovery by time | stale mtime / age | live kernel holder keeps the lock | PASS | a-final (L-time-pid) |
| X2 | no recovery by one PID | dead PID in a live holder's record, reused PID after a crash | holder keeps it; crash frees it regardless of PID | PASS | a-final (L-time-pid), a-planqa |
| X3 | older-bridge record abuse | legacy record with reused live PID / forged over a live holder | never handed over while that PID lives or while a kernel holder exists | PASS | a-final (L-legacy-reuse, L-time-pid) |
| X4 | fd leak to children | crash of the holder while children live | children do not hold the lock; control proves detection | PASS | a-final (L-fd, L-fd-control) |
| X5 | replaced path / symlink / rename race | `.lock` swapped | no write outside, no double holder at the gates | PASS | a-final (L-path, L-ext-symlink) |
| X6 | two incarnations in one process | same session twice | one holder; the older end never frees the newer | PASS | a-final (L-inc) |
| X7 | mixed bridge versions (P3) | old and new lock code at once | mutual refusal; crash recovery both ways | PASS | a-final (L-mixed) |
| X8 | replaced cleanup path after scan | file and folder swapped | never moved (id names the scanned identity; move re-checks identity) | PASS | a-planqa (guard + contract G), a-final (C-roots) |
| X9 | new reader/grant/transfer/hold after scan | reference appears between scan and selection | refused, file and row stay | PASS | a-final (C-after-scan) |
| X10 | unknown / running activations | execution not quiesced or unknown | kept, refused | PASS | a-final (C-unknown-running-open) |
| X11 | live grants | grant not revoked | refused | PASS | a-final (C-after-scan) |
| X12 | still-usable unbound stage | stage `staged` | not a candidate, refused | PASS | a-planqa (guard "unbound stage seal") |
| X13 | another work root / evidence folder as target | symlinks, crafted keys and ids | never listed or moved; trash symlink refused | PASS | a-final (C-roots) |
| X14 | crash and failure leftovers (F) | EIO, DB failure, SIGKILL | observable, deletable only when nothing keeps them; live/unknown preserved | PASS | a-final (C-fail) |
| X15 | in-flight snapshot of an older bridge during a zero-downtime update | claim.json without requestId while its seals exist | should keep the seals while that snapshot may finish | FINDING F2 (deletable, recoverable product trash only) | a-final (C-P4) |
| X17 | replaced artifact file after scan via the real clean path | identical-bytes swap | ideally refused like file kinds | FINDING F5 (moved; same bytes, so no data change; different bytes refused) | a-final2 |
| X16 | permanent delete / macOS Trash | any path | moves only into `.collaboration/trash`; no trash program | PASS | a-final (C-fail nothingLost, T-trash) |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| a-final | log | probes on the final bytes, first full run (15/0) | logs/u-probe-final.log |
| a-final2 | log | all 16 probes on the final bytes | logs/u-probe-final2.log |
| a-head | log | executor fail-first probe + my head probe on d7b96066 | logs/u-probe-head.log |
| a-head2 | log | head probe rerun with the real-path root fix (3/0) | logs/u-probe-head2.log |
| a-planqa | log | plan QA command on the final bytes | logs/g-planqa.log |
| a-probes | source | probe sources | probes/ |
