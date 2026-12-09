# Task 16 progress (thread tools and relocation limited to what a registered agent owns; model provenance kept)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f (verified before the first edit). Uncommitted.

## Engine used

- Shared E2 root ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0 only read: 91/91 revision-1 patched hashes (omo/5.1.79-zgw)
  and 91/91 original hashes (omo/5.1.79) against the revision-1 manifest (git show 053badd3), ZIGMINI-MODIFIED.md sha256 e2d894921e308d76... (before).
- Owned temp root `$TMPDIR/t16-Ov9zUjaa`: stock omo/5.1.79 APFS-cloned (`cp -cR`) into `zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79`, then
  `bun test/fixtures/contract-engine.ts` (repository builder) built the shipped revision 3 `5.1.79-zgw.3` there.
- Every run: `AGENT_TOOL_ENGINE_SOURCE=<temp>/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3`, `ZGW_CONTRACT_ENGINE_CACHE=<temp>/zgw-contract-engine`,
  no ZGW_OMO_BIN; `buildEngineClone` verifies the revision-3 hashes and applies the candidate patches per world.

## 5.1.51 -> 5.1.79-zgw (E2) mapping of the plan's engine references (todo 16)

| Plan reference (5.1.51) | E2 5.1.79 (revision 3 + candidate t02-t14) |
| --- | --- |
| thread tools T045-T061 (omo-ai thread extension) | `omo-ai/plugin/extensions/omo.js` (one 1.5 MB line): tool objects `m,g,v,y,w,b,_,k,x,S,I` (create, list, read, send, interrupt, close, handoff, rename, set_model, set_reasoning, archive) at offset ~1471600-1475700; shared receipt wrapper `h(op, toolCallId, args, ctx, run)` at ~1466000; target resolution `obe` at 1432093; read `wbe` 1438887; create `i_e` 1455281; set_model `d_e` 1463160; rename `c_e` 1464173 |
| thread_report / outbox / outbox_ack / answer | same file `_be` at 1441227 (relay calls `n.report/outbox/ack/answer`, store `listBindings` filter `session_durable_id`) |
| thread_bind / unbind / rebind / bindings (T054-T057) | not registered by 5.1.79 (operator decision 2026-11-21, command_seq 64); the relay keeps `bind/unbind/rebind/bindings` without a tool |
| thread_close / thread_archive (T094, T095, new in 5.1.79) | `omo.js` tools `b` (close, `obe(...,n.thread??"self")` then `control.close`) and `I` (archive, `setArchived`) |
| thread host open | `omo.js` `bwe` -> `omo-thread-client.js` `openLocally` (`Np`) -> `openSession` (`open_session` RPC; `context` was replaced by the initial-skills context) |
| relocation T072-T073 | `@code-yeongyu/senpi/dist/core/extensions/builtin/relocate-session/index.js` (tools), `modes/rpc/session-relocation.js` (`RpcSessionRelocation`, host_request to the offering client), `modes/rpc/session-relocation-channel.js` |
| authority, lineage, transfer (todo 13/14) | `core/extensions/builtin/permission-system/dispatch.js` (`agentLineage` registry, `openAgentChildTransfer`, `agentAllowedModels`, `checkExternalToolResource`, `agentToolGuard`) |

## Status

- Root cause run: probe on the real engine (governed agent, granted thread tools): thread_list all_scope listed the ungoverned main session; thread_set_model self
  switched the agent to a model outside its own (fixture-other); thread_close/archive of another session only created a held card (policy-excluded).
- Fail-first run (HEAD code, HEAD candidate manifest, new test files): contract 1 pass / 9 fail + unit 0 / 10 -> 2 pass / 18 fail (logs/fail-first.log).
- Fix installed: t16 patch + manifest entry + gateway adapters/catalog/permissions/hub. Unit guards 10/0 (logs/unit-2.log).
- Diagnosis (probe2, probe3, real engine): (1) thread_send relays its text with quotes escaped, so the scripted model's CALL line got empty arguments; delivery itself
  was `started` -> the test checks delivery in the thread's transcript. (2) The host's `host_request` carries `sessionId`; the fixture's `host_response` must name it.
  (3) The thread error builder (`PO`) throws `unknown thread error code` for a code outside its list: every t16 refusal now uses `scope_denied` with
  `details.reason` (the engine's own pattern, e.g. permission_preset_wider).
- Contract 10/0 (logs/contract-2.log). Old-contract expectations of todos 1 and 14 updated (shared-file edits in doneclaim.json). Mutation sweep 86/86.
- Plan QA A 65/0 (logs/plan-qa-A.log); call-path contracts 62/1 (logs/contracts-B.log; the 1 = todo 14 legacy revive hash check, fixed, re-run 10/0 in
  logs/contract-process-children.log); units 706/0 across 34 files (logs/units-final.log).
- Known failures 11/19, same 19 names; tsc exit 0; final fresh mutation seed 2046260657 30/30; fail-first-final (HEAD scratch, final test bytes) 3/17.
- Done: DoneClaim (doneclaim.json), H/F/A, mutation.md, cleanup.md, qa-index rows. Last step: temp-index scan, then the owned temp root to the Trash. Not paused (disk lowest 17.3 GiB, fseventsd under 12 MB).
