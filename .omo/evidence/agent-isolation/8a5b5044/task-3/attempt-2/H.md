# Task 3, attempt 2 - H (happy path): QA-T03-H

- Worktree: `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t03`, branch `feat/agent-isolation-8a5b5044-w1-t03`, HEAD `cf3f5deda30ac8087d808d38b8e93baca61b6599` (todo 1 + todo 2). All changes are uncommitted. `git diff --stat` and the new files are listed in `doneclaim.json` and `cleanup.md`.
- Candidate engine: E1 source `~/.zigmini/omo/5.1.51-zgw.8` (revision 8). Baseline manifest sha256 `19911ca33b9c6aa3c749b5ebf8bf30a81e165ca3b321d779c2adeaf642b81eb0`. Candidate manifest `test/fixtures/agent-isolation-candidate.manifest.json` sha256 `7645e6615282859b2b6d8d372c84797fdefd5baaa5a71d48c67e23804c5f9c63` (patches t02 + t03). t03 patch sha256 `f7f7d7f3c8b2dabf51698eca5f261e746bd7fcec62647ec85ffd79720dd98bae`. Patched hashes: agent-session.js `85838328fd12f2c82c8685316bd0d56daa2087c1748f609f2ecb718d027a3c2c`, connection-handler.js `8be903abcafd402c974412e9c00ecff47f2068a2d755a782df0056dda3d515fb`. I rebuilt both from the E1 files plus the t02 patch and checked the hashes (`attempt-2` patch work in the temp root, now in the Trash).
- Model: the fixture's local scripted HTTP server only. No paid or subscription model was called.

## Command
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-races.contract.test.ts`
Exit 0 (`logs/qa-final.log`): races 17/0, resume 6/0, origin 8/0.

## RR-01
QA-T03-H (`test/contract/agent-tool-origin.contract.inproc.ts`). U1 (`input-h`) holds an edit. Then:
1. The engine's inspection names U1 as the call's origin.
2. A host expectation without a clientInputId, or with another one, is `binding_mismatch / agent_tool_origin_mismatch`, and nothing runs (new engine check in attempt 2).
3. The owner allows the card the Hub made (bound to `input-h`).
4. One effect, one stored result, one continuation, admitted once as U1's work.

Observed (`AGENT_TOOL_ORIGIN_EVIDENCE` in `logs/qa-final.log`):
`{"id":"QA-T03-H","outcome":{"state":"resumed"},"runs":1,"engine":{"started":1,"results":1,"resumeIntents":1,"admissionReceipts":1,"admittedInputs":1},"finalsAdded":1,"origin":{"origin_input_seq":1,"origin_client_input_id":"input-h"},"continuation":{"state":"continued","originInputSeq":1,"admittedInputId":"<the continuation id>"}}`
The engine refuses a resume for any other durable session (`agent_tool_session_mismatch`).

## G07
A collaboration request only stores the owner outcome. Delivery returns `stored` and never calls resume: the guard "T03 continuation: accepted:false with duplicate:false ..." (engine log `inspect, policy, execute`) and `agent-tool-resume.contract.inproc.ts` "292 N6".

## B-F02 (hold -> signed request -> card)
- `test/contract/agent-tool-aside-hold.contract.test.ts` runs the real bridge (`host/omo-bridge/agent-control.ts`) in a real engine clone. The held zgw_aside call becomes a card through the signed request. The bridge now signs the native input of the call's turn (`input-aside-probe`), and the Hub binds the card to it (`requests` = `[200]`). The owner's allow runs it once and continues once. Exit 0 in `logs/contract-regression-1-final.log` (final tree, 16/0 across 6 files).
- Guard "T03 route" proves the route binds the signed owner input, and a root reply run's input to the owner message its admission recorded.

## Tool rows
`test/unit/agent-isolation-t03.test.ts` "T03 tool rows T074/T075/T078" (unit, `logs/unit-final.log` exit 0):
- T074 request_user_input and T075 tool_search: each card uses the tool's catalog key and is bound to the owner input. The production deliverer runs it once (one `zgw.agent_tool_execute`). A repeat delivery is the same continuation. The continuation becomes `continued` at the owner message. The engine holding other args for the same card gives `binding_refused / args_mismatch` with 0 engine calls, and the row stays `ready`.
- T078 ask_user_question is `bootstrap: true` in the catalog contract, so no card, delivery or continuation exists for it. request_user_input and tool_search are `bootstrap: false` (B-A13).
- Limit: unit level. The real builtin adapters are not loaded in the `--no-extensions` engine fixture (todo 6's file). Registration is todo 1.

## T092 / T093
`test/unit/agent-isolation-t03.test.ts` "T03 held request": the zgw_tool_request card names the requested tool's winning registration. The guard "T03 binding: a held call matches only its own card input; a zgw_tool_request card matches only its own held status call" shows such a card can run only its own held `zgw_tool_status` call.

## Unit and typecheck on the same tree
- `env -i ... bun run heavy test -- bun test <17 unit files that import tool-delivery, tool-permissions, agent-tool-request, AgentToolInternalApi or agent-control>`: exit 0, 348/0 (`logs/unit-final.log`).
- `env -i ... bun run heavy test -- bunx tsc --noEmit`: exit 0, no diagnostics (`logs/tsc-final.log`).

## Resource teardown
Each engine fixture moved its temp root to the Trash (`AGENT_TOOL_FIXTURE_CLEANUP` lines in the logs). See `cleanup.md`.
