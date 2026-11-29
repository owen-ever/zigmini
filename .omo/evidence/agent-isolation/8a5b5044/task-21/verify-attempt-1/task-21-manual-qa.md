# Todo 21 independent verification, attempt 1: manualQa matrix

Verifier: senpi-task st_01a226fa (claude-opus-5-5). Tree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t21, HEAD 39bcd9d2,
todo 21 uncommitted (3 src files, 3 changed tests, 4 new test files). No engine patch; host/, src/engine/ and the test manifests are unchanged vs 39bcd9d2.

Trees I ran (all in my owned scratch root ~/Developer/zigmini-gateway-wt/.v21-a5a763, removed at the end):
- `base` = `git archive 39bcd9d2` (no todo 21 at all).
- `pre` = base + the executor's new and changed test files only (fail-first tree).
- `post` = base + every uncommitted file of the worktree; 14487 files compared with `cmp` against the worktree: 0 differ.
- My probes were added only to `pre` and `post` (test/v21/*, an appended block in the scratch copy of scenarios.ts). Sources: `probes/*.txt`.

Engines (mine, outside $TMPDIR, digests in logs/digests-*.txt): E2 revision 3 `5.1.79-zgw.3` built by `bun test/fixtures/contract-engine.ts` from
`git archive 5a774c7f` (manifest sha256 4bd5aba1..., the baseline the fixture verifies), used as AGENT_TOOL_ENGINE_SOURCE; revision-7 contract
engine `5.1.79-zgw.7` (ZGW_CONTRACT_ENGINE_CACHE); attachment candidate `5.1.51-zgw.4` (ATTACHMENT_ENGINE_CACHE). The isolation candidate
(E2 + t02..t18) is cloned by the fixture's buildEngineClone, which verifies the baseline and candidate hashes.

Every heavy command: `probes/heavy.sh.txt` = `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 <engine vars> env -u ZIGMINI_HOME -u ZGW_HOME
bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <s> <cmd>`, foreground, one at a time, `df -k ~` and fseventsd checked before,
every 120 s during and after.

## surfaceEvidence

| Scenario | Criterion | Surface | Invocation | Pre (39bcd9d2 + tests) | Post (final bytes) | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1 QA command | todo 21 QA command | real isolated gateway + real Hub (attachment-flow), real engine + bridge harness (attachment-engine) | `bun test test/contract/attachment-flow.contract.test.ts test/contract/attachment-engine.contract.test.ts` | 30 pass / 7 fail: 5 known + T21-authority + T21-F | 32 pass / 5 fail: only the 5 known (Q06, J01-ux, J01-isolation, J01-traversal, J01-revoke) | PASS (known 5 separated, S6) | A-preqa, A-postqa |
| S2 T21-H own read, no persistent grant | acceptance 1 | real Hub, managed agent on isolation candidate | T21-authority (S1) + my V21-HUB | ownRead true, cards 0, persistent grants 0, pending 0 | same | PASS (retained) | A-postqa, A-posthub |
| S3 blocked Send | acceptance 2 | real Hub WebSocket `input.text` | T21-authority + V21-HUB `blockedSend` | `admitted stored=1` | `refused stored=0`, error frame `{"message":"agent_access_blocked","submissionId":...}` | PASS (fail-first) | A-prehub, A-posthub |
| S4 rotation while blocked | acceptance 2 | real Hub `conversation.rotate` | V21-HUB `rotatedBlockedRead` | tool result `agent_tool_denied: no_grant` (engine policy), no bytes | same, no bytes | PASS | A-prehub, A-posthub |
| S5 old grant after reopen, then after rotation | acceptance 2, D18, B-A16 | real Hub | T21-authority `staleRead`/`rotatedLeaked`, V21-HUB `staleRead` | sentinel bytes returned (staleLeaked true, rotatedLeaked true) | `authority_epoch_mismatch`, no bytes | PASS (fail-first) | A-preqa, A-postqa, A-prehub, A-posthub |
| S6 known failures on base | item 3 | real Hub on attachment candidate 5.1.51-zgw.4 | `bun test test/contract/attachment-flow.contract.test.ts` on `base` | 4 pass / 5 fail: Q06, J01-ux, J01-isolation, J01-traversal, J01-revoke, each `turn_timeout ... error kind agent-authority, message agent_authority_unsupported` | (post S1: same 5, same cause) | PASS (identical) | A-baseflow |
| S7 the same 5 cases on an engine with the BC1 binding | item 3, QA-T21-A | real Hub, managed agents on isolation candidate (E2 + t02..t18) | `V21_ENGINE=isolation bun test test/v21/v21-hub.test.ts` (configure omoBin) | Q06, J01-ux, J01-isolation, J01-traversal, J01-revoke: 5/5 pass | 5/5 pass | PASS | A-prehub, A-posthub |
| S8 new Send after reopen | H | real Hub | T21-authority `freshRead`, V21-HUB `freshRead` | read | read | PASS | A-postqa, A-posthub |
| S9 main unchanged | item 2, 5 | in-process real Store/Service/routes; real Hub | V21-U1, V21-U6; Q01, Q02, Q07, Q08-swap | main grant epoch null, main read 200 after an agent's revoke-all | same | PASS | A-upre, A-upost, A-postqa |
| S10 owner surfaces of a blocked agent | item 4 | attachment HTTP routes (status, download, revoke) | V21-U5 | 200 / 200 bytes / 200 | same | PASS | A-upre, A-upost |

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected | Pre | Post | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F1 | QA-T21-F revoke-all | revoke-all committed at the release barrier (real engine + bridge, `zgw_attachment_read`) | 0 bytes, refusal | 200, bytes released | 403 `agent_access_blocked`, 0 bytes | PASS (fail-first) | A-preqa, A-postqa |
| F2 | QA-T21-F epoch | revoke-all + owner reopen at the barrier | 0 bytes | 200, bytes released | 409 `authority_epoch_mismatch`, 0 bytes | PASS (fail-first) | A-preqa, A-postqa |
| F3 | QA-T21-F digest | original replaced at the barrier | 0 bytes | 410 `attachment_original_unavailable` | same | PASS (retained) | A-preqa, A-postqa |
| F4 | QA-T21-F binding | managed binding replaced at the barrier | 0 bytes | 409 `stale_activation` | same | PASS (retained) | A-preqa, A-postqa |
| F5 | QA-T21-F selection | owner revokes the grant at the barrier | 0 bytes | 410 `attachment_revoked` | same | PASS (retained) | A-preqa, A-postqa |
| F6 | QA-T21-F read failure | tampered representation | 0 bytes | 409 `representation_mismatch` | same | PASS (retained) | A-preqa, A-postqa |
| F7 | D12 export | 292 selected-attachment export of a blocked agent / of an old grant after reopen | refusal, no bytes | blocked: the export resolved with the bytes (executor guard expected a rejection: pre 1 pass / 5 fail); after reopen: `admitted` (V21-U9) | `agent_access_blocked`; `authority_epoch_mismatch` (guards 6/0) | PASS (fail-first) | A-upre, A-upost, A-guards |
| F8 | release path, native document | Hub `dispatchDocuments` (inline native PDF bytes to the engine) after revoke-all and after reopen | no bytes | bytes both times (`V21_U8`) | `agent_access_blocked`; `authority_epoch_mismatch` (Hub catches AttachmentStoreError and sends no document) | PASS (fail-first) | A-upre, A-upost |
| F9 | acceptance 2 | re-reference of the old message (`references:[seq]`) while blocked | refused, no grant | admitted, new grant, bytes readable after | `agent_access_blocked`, grants unchanged (V21-U4); real Hub refused stored=0 | PASS (fail-first) | A-upre, A-upost, A-prehub, A-posthub |
| F10 | acceptance 2 | re-reference and direct re-selection of the old bound attachment after reopen | no access through the old epoch | both admitted, grants 1 -> 3, bytes read | both `authority_epoch_mismatch`, grants 1 (V21-U3); real Hub refused stored=0 | PASS (fail-first) | A-upre, A-upost, A-prehub, A-posthub |
| F11 | retry | retry of an earlier submissionId while blocked | stored receipt only, no new grant, no bytes | fresh false, same seq, but reads of both attachments returned bytes | fresh false, same seq, grants unchanged, reads 403 | PASS | A-upre, A-upost |
| F12 | item 4 legacy | grant stored with a null authority epoch (before todo 21) | not reinterpreted: refused, owner can recover | 200 with bytes | 409 `authority_epoch_mismatch`, 0 bytes; owner download 200, revoke 200; re-select refused; a newly picked file reads 200 (V21-U2) | PASS (plan line 96) | A-upre, A-upost |
| F13 | no false positive | ordinary 294 change while open (owner tool grant, no revoke-all) | Send-bound grant still reads | 200 | 200, epoch stays 1 (V21-U7) | PASS | A-upre, A-upost |
| A1 | QA-T21-A other recipient | agent A reads agent B's attachment ID (real engine + bridge) | refused | 410, isError | same | PASS (retained) | A-preqa, A-postqa |
| A2 | QA-T21-A other copy | main's copy of the same bytes | refused | 410, isError | same | PASS (retained) | A-preqa, A-postqa |
| A3 | QA-T21-A original | `read <runtime>/attachments/<id>/original` | refused | `agent_path_outside_knowledge` | same | PASS (retained) | A-preqa, A-postqa |
| A4 | QA-T21-A folder | `read <runtime>/attachments` | refused | `agent_path_outside_knowledge` | same | PASS (retained) | A-preqa, A-postqa |
| A5 | QA-T21-A host source | `read <host picked file>` | refused | `agent_path_outside_knowledge` | same | PASS (retained) | A-preqa, A-postqa |
| A6 | QA-T21-A on the real Hub | Q06 other agent / clone / J01 isolation and traversal | refused, 0 cards | pass on isolation candidate | pass on isolation candidate | PASS | A-prehub, A-posthub |
| X1 | TOCTOU | check and byte release separated by an await | none | - | by code: modelAccess is the one decision; inputs read by `agentToolAccess(tx)` inside the same immediate transaction; managedRead/managedDocument return synchronously after `releaseRead`; dispatchDocuments/export read bytes synchronously after their eligibility transaction | PASS (code + F1/F2/F8) | A-notes |
| X2 | cache | engine resolver or bridge caches released bytes | no cache | - | bridge attachment-read.ts has no cache; documents patch: "Resolve on every request ... no host-path reader or cache" | PASS (code) | A-notes |
| X3 | collaboration path | 292 attachment stage / collaboration gate | no bytes without 294 | - | public attachment stage returns 503 `attachment_export_metadata`; main.ts supplies no `assertSelectedExportEligible`, so the store gate returns 503 `attachment_eligibility_unavailable` (todo 22 scope) | not_applicable: the stage is not wired yet (todo 22) | A-notes |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A-baseflow | log | attachment-flow on pure 39bcd9d2 | logs/base-flow.log |
| A-preqa | log | QA command, pre tree | logs/pre-qa.log |
| A-postqa | log | QA command, post tree | logs/post-qa.log |
| A-prehub | log | real-Hub probes on isolation candidate, pre | logs/pre-hub.log |
| A-posthub | log | real-Hub probes on isolation candidate, post | logs/post-hub.log |
| A-upre | log | in-process probes V21-U1..U9, pre | logs/u-pre.log |
| A-upost | log | in-process probes V21-U1..U9, post | logs/u-post.log |
| A-guards | log | executor's 6 T21 guards on pre (1/5) and post (6/0) | logs/t21guards-pre.log, logs/t21guards-post.log |
| A-units | log | 200 call-path unit files, post (+ worktree no-real-trash) | logs/post-units.log, logs/wt-no-real-trash.log |
| A-contracts | log | 25 call-path contracts, post (+ worktree collaboration-fixture, base code-tools) | logs/post-contracts.log, logs/wt-collab-fixture.log, logs/base-code-tools.log |
| A-own3 | log | agent-thread-ownership x3 | logs/post-ownership3.log |
| A-known | log | known-failure group and the 19 names | logs/post-known.log, logs/known-names-post.txt |
| A-mut | json+log | mutation, fresh seed 1948319591 | mutation-runs/, logs/post-mutation.log |
| A-rederive | log | candidate manifest re-derive | logs/rederive.log |
| A-digests | text | engine and shared-folder digests before/after | logs/digests-before.txt, logs/digests-after.txt |
| A-tsc | log | tsc on the worktree (empty output, exit 0) | logs/tsc-worktree.txt |
| A-scan | log | temp-index zigmini scan | logs/scan.log |
| A-notes | text | code-path and bypass notes | notes.md |
| A-probes | source | my probe sources and scripts | probes/ |
