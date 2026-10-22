# Task7 runtime lane: INCOMPLETE blocker handoff

The parent explicitly took the candidate preparation/provenance follow-up and
directed this lane to finish only cleanup and this handoff. No further test was
started after that instruction. This is not a task7 completion claim.
There is no verified atomic commit. The working source and selected public
synthetic evidence remain for the parent to inspect and resume.

## Source and immutable inputs

- Worktree: `~/Developer/zigmini-gateway-compaction-784504a7-runtime`.
- Branch: `test/compaction-runtime`.
- HEAD remains `0ed126c20c7b107367f8db2e2f997d6e70d64109`.
- Task6 source: `51dd43f32c8e9bd4f226b57bf685df0504f94c7f`, integrated as HEAD.
- Plan SHA256:
  `418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14`.
- Manifest SHA256:
  `0d5edba12fd9db942eff4d1b3dc7f0aee587e2c18447201efa25eae0dc60c949`.
- Candidate: `/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6`;
  executable beneath it: `node_modules/.bin/omo`.

## Exact packaging/provenance blocker

Expected complete tree:
`bda5d536432ccecccdf5c44205932f70daf9685f4cfecd896cd2a0835c50510d`.
Observed after RPC execution:
`4bdfdbd56d6869a38555941baadda336120e19920d5b14797f23a2a6722a2792`.

Expected launcher graph:
`9f1e259c4e6a2118dedca3c1f9a6729f627b1e5896aee3b5385e1279f9490df6`.
Observed launcher graph:
`5f968bc0cae2824f4fcdbbfb0bcb43c9d6f403ff6b25122dcd6920d380c432eb`.
Both graphs contain 1745 nodes and 5915 edges. All 61 manifest final file
hashes still match. The complete tree increased by one file and 492 bytes.

Changed paths relative to the candidate:

| Path | Before | After |
| --- | --- | --- |
| `node_modules/@code-yeongyu/senpi/dist/modes/rpc/rpc-mode.js` | Pristine source SHA256 `b1a3df9eb15ce89a95e5290f03e14e449e2bf505685eaac766a6a0ffec68ae01`, 13512 bytes | Runtime source SHA256 `494819cbf9978d0635dd1d4630ec45c8f00c3ddaf98658dd1b8d1ffabf15beb6`, 13997 bytes |
| `node_modules/@code-yeongyu/senpi/.omo-engine-prepared` | Absent from original receipt | Added, 7 bytes; SHA256 `83aa6840ad8641f6b3ab309e67415d4d337c37ecd9a8f274a2adc24ed3eb00d4` |

Launcher source, also relative to the candidate:
`node_modules/omo-ai/bin/lib/engine-prepare.js:46-51` calls the installed-engine
preparation path on an unstamped engine and writes the stamp.
`node_modules/omo-ai/bin/lib/rpc-stream-errors.js:25-36` replaces the RPC JSON
serializer with a 485-byte-longer guarded serializer.

This is expected first-launch behavior documented by the upstream launcher
when postinstall did not run. It is not an established compaction logic defect.
It is a mismatch between the tree task6 attested and the runtime task7 executed.
The actual launcher performs the write; this lane did not edit the candidate
manually, alter a patch, rebuild, remove the stamp or restore the RPC source.
Parent owns the resolution and the next bound baseline.

Full reproduction, helper command and before/after receipts:
`attempt-07-runtime/candidate-startup-blocker.md`.

## Criterion matrix

All partial passes below concern the observed prepared artifact, not a verified
unchanged task6 candidate. Later fixture edits also prevent promotion of an
intermediate pass to a final-source pass.

| Criterion | Result | Evidence / exact remaining limit |
| --- | --- | --- |
| Real candidate launcher/bridge/RPC, HTTP fake allowed | PARTIAL | New contract tests execute that chain. No extracted methods replace it. Immutable identity is blocked above. |
| Actual production geometry, not a low fake window | PARTIAL | Candidate catalog `anthropic/claude-sonnet-5-5`: 1000000 window, 128000 max output; actual fake runtime reports the same geometry. Default reserve/keep settings are retained. |
| ThresholdTokens-1 | OBSERVED PASS, not final lane pass | Measured 799999; actual speculative_started, no threshold/hard-limit trigger. Selected geometry evidence is under task-7-continuity. |
| ThresholdTokens+1 | OBSERVED PASS, not final lane pass | Measured 800001; actual threshold_trigger, accepted summary, source-ID records and next HTTP payload facts checked. |
| Production overflow route | OPEN / FAIL | Last replay timed out waiting for hard_limit_trigger after the turn settled. The exact route still needs diagnosis, not a permissive replacement assertion. |
| Valid user/assistant/tool synthetic sequence | IMPLEMENTED, partial runtime use | New seed uses the actual candidate SessionManager and awaits persistHeaderNow; no append_user_message repetition is called semantic recall. |
| Actual outbound G | PARTIAL | Passing above-boundary replay checked stored summary and actual next HTTP payload for the public facts. Later anchor-only fixture output requires a new bound run. Whole/split/update/repeat/UTF-8 complete runtime matrix remains open. |
| Manual success through gateway | OPEN / FAIL | New gateway scenarios observed queued and extension_event, then timed out awaiting compaction_end. No manual success is claimed. |
| Manual structured refusal through actual Claude adapter | OBSERVED PASS, not final lane pass | Existing SDK seam, native module import, real auth preparation/adapter and resident registry. refusal kind remained refused; source records and semantic active projection retained. |
| Resident invalidation on success only | OBSERVED PASS, not final lane pass | Native SDK fixture observed pendingForkReason=compaction on accepted manual summary, unchanged resident state after refusal. Later request-rule assertions need a final run. |
| Prior .5 rules / snapshot=false / no history injection | OPEN for final runtime | Assertions were added using SDK options, auxiliary rule counts and original records. These additions are not declared finally verified. No .5 source was edited. |
| Native identity through ordinary gateway restart, no repeated accepted input/tool | EXISTING TEST PASS | Requested runtime group passed its existing reconnect test; one original input and one write. This is identity/dispatch proof only. |
| Quiet native rotation / unrelated approvals | EXISTING TEST PASS | Existing runtime test passed. Not compaction success evidence. |
| Old record IDs versus active working projection | PARTIAL | New tests query get_entries separately from get_messages and actual HTTP payloads. Semantic projection omits diagnostic timestamps, not text/tool content. |
| Concurrent input during refusal/timeout/partial/empty | OPEN | New manual gateway scenarios did not reach terminal assertions. Native refusal append was checked by the SDK scenario only. |
| Pending input exactly once through failure/restart/recovery | OPEN | New gateway cases failed before proving it. No identity-only repetition is promoted to this gate. |
| Goal/todo/running child, same parent and explicit recovery | OPEN / FAIL | Tightened existing gateway test timed out waiting specifically for failed notice. Existing success ownership contract also failed prompt admission. Paused goal fixture is not called an active-goal proof. |
| Stale revision | OPEN in runtime lane | Existing unit guards remain; no new complete actual-runtime proof. |
| SDK-owned automatic stand-down | OPEN in runtime lane | Existing unit evidence is not substituted for a new complete native runtime scenario. |
| GPT native remote continuity/replay | OPEN in runtime lane | Existing unit guards remain; no new complete actual-runtime proof. |
| Speculative / idle success and failure handoff | PARTIAL / OPEN | Speculative trigger observed below threshold. Complete idle/warm handoff cases remain open. |
| Requested full contract command | FAIL | 12 passed / 6 failed, exit 1. Unchanged continuity and ownership contracts reported pending compaction admission failure. |
| Requested full runtime command | FAIL | 2 passed / 6 failed, exit 1, 502.12 seconds. |
| Genuine typecheck | PASSED for recorded intermediate source | Actual tsc --noEmit exited 0 twice. No clean final-source complete group is claimed. LSP failed because TypeScript 7.0.2 has no tsserver.js. |
| Executable mutation guards | PASS, scoped reused guards | Intent seed 3216185209 and preservation seed 16127995 killed 8/8 each; survivors/timeouts 0; combined relevant guards 118/128 including ten new runtime scenarios. |
| Fixed staged/tracked/history/package security | NOT RUN in this lane | Parent redirected to cleanup/handoff before any commit. No private-list values were read or scanner weakened. |
| Verified atomic commit | NOT CREATED | No source, candidate or complete runtime gate is falsely certified. Changes remain unstaged. |
| UI, Android, actual approved live utility calls, task8, final gates | OPEN / PARENT OWNED | Not performed or claimed here. No test:all, dev/main integration, push, release, version or APK change. |

## Commands, exits and initial failures

`attempt-07-runtime/commands.md` gives the exact composable heavy/env-i/deadline
commands and their exits. Both requested commands were executed and failed;
neither was skipped or weakened. The last focused contract replay had four
passes and one failure, exit 1. It is not a complete lane pass.
The executable mutation command exited 0 after three seconds.

Preserved initial failures include five typecheck diagnostics; tool-presence
misclassification of auxiliary HTTP calls; initial provider-entry timeouts;
wrong SDK module identity under the extension loader; timestamp-only active
projection differences; unchanged contract admission failures; overflow trigger
timeout; and the tightened gateway notice failure. The native import correction
let the real adapter reach the intended SDK seam.

Four early SDK test cases used a different SDK-boundary module instance and
reached authentication errors with the public synthetic token. No real
credential was supplied or inspected. The exact SDK-internal query/HTTP count
was not instrumented, and is not claimed to be zero or a live-provider success.
This limitation is explicit in commands.md. Parent-owned approved live evidence
must remain separate.

No raw harness logs, original real-user conversation, credentials or private
home paths are archived. Earlier selected local fake-provider addresses are
public synthetic loopback values, not operational hosts.

## Final retained source hashes

These hashes identify the uncommitted handoff source, not verified artifacts.
The last code edit removed an unused fake SDK method. Parent directed no further
tests on the unbound candidate. The documentation and cleanup receipts have
their own later content and are not included in this source-only table.

| Source path | SHA256 |
| --- | --- |
| `CHANGELOG.md` | `cdaf17c49486ad80d06aef8d2f6208736e6aa971a15c9d6325441c698d48c8fd` |
| `test/contract/harness.ts` | `45443e2f8f93912dd1e84f6fb3ca26801642e47ef192c9256e9f660956cd1e68` |
| `test/contract/compaction-policy.contract.test.ts` | `100daa232b763f7cf1e7db0d865f38a9ced93938dc9476481b1e800322561ccb` |
| `test/runtime/session-continuity-gateway.test.ts` | `0b6ad17ad560cc3bdffc1eb60fd1ada317559f5d478f9b2f4fc566aa7c36bb92` |
| `test/runtime/compaction-gateway.test.ts` | `fc10bd02bf9605f4b28bbdb6be066f8826867a3ec20b22caa7183062e9b6c8bd` |
| `test/fixtures/compaction-policy.ts` | `79d6b93018bb8b889951ab079368d96c6b715f23f1140f8e7ce14fc4e53a7a99` |
| `test/fixtures/compaction-runtime-model.ts` | `166ef84bc856364de37c3f20056d516bbcb59bb4d3375064dca015f529dc3711` |
| `test/fixtures/compaction-runtime-probe.ts` | `22d9330dade689f8fbe54dfa14b88217de3e668c39b9449471265d0ee1f41cce` |
| `test/fixtures/compaction-runtime-sdk.ts` | `d7b0cdfb82ec47f1bfdc1921cbf673dc275442c1001d14e760879a36f0d72589` |

## Cleanup and disposition

All eight native monitor commands exited. None is pending.
Harness finally cleanup reported no teardown errors. No remaining command line
matched this lane's owned source. Four observed random fixture roots were also
checked absent. The relative dependency symlink was removed; the task-local
mutation lock is absent. No browser or Android resource was opened by this lane.
Disk availability stayed 44 GiB. fseventsd RSS was 7072 to 9472 KiB. Shared Bun
RSS changes cannot be attributed to this lane. Detailed bounded claims are in
`attempt-07-runtime/cleanup.json`.

The read-only candidate, source and evidence remain for the parent. No
candidate restoration, rebuild, source commit, amend, branch merge, push,
operational service/DB access or installed-engine replacement was performed.
`CHANGELOG.md` has an Unreleased entry that explicitly says runtime proof is
blocked. The parent personally owns all follow-ups and any resumed scoped
runtime work after packaging/provenance is resolved.
