# Todo 26 independent verification, attempt 1 (gateway work 8a5b5044)

Verifier: senpi-task st_01a2411e, Claude Opus 5.5. This attempt only verified: no product or test file in the worktree was edited, and nothing was committed or pushed. Evidence is in this folder and in ../verify-attempt-1.json.

## Bytes

- The worktree is ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t26, HEAD 474dcca5, with the change uncommitted. All 21 changed or new files match doneclaim.json `sourceSha256` (21/21). The set of changed files equals the doneclaim list, excluding .omo.
- My trees (scratch root ~/Developer/zigmini-gateway-wt/t26-verify1-root):
  - `headg` is a git clone checked out at 474dcca5 (pristine).
  - `finalg` is headg plus the 21 files. `diff -rq` against the worktree (excluding node_modules, .git and .omo) is empty.
  - `handmut` is a copy of finalg used for hand mutants.
  - node_modules is an APFS clone of the int worktree's. package.json and bun.lock sha256 are equal in the worktree and in int.
- Engines are my own, outside $TMPDIR, built offline from the shared read-only stock 5.1.79 with the executor's build scripts:
  - contract engine 5.1.79-zgw.10 (key 5.1.79-3be88f96dda4a94a);
  - E2 revision 3 (patches from `git archive 5a774c7f host/omo-check/patches`).
  The shared stock digest was the same before and after (logs/engine-build.log). My engine digests did not change across any heavy run.

## Judge 1: API change

- The owner list is exactly 9 tools: the real `GET .../tool-permissions/catalog` returns the 7 agent tools plus thread_close and thread_archive.
- In `all[]`: thread tools are addable, js_kernel_guard is blocked, and computer, omo_browser_bridge and omo_desktop_toolkit are not_offered.
- The owner add of each of the 4 excluded tools returns 404 tool_not_found, with 0 grants made and the revision unchanged (qa.json "API excluded tools refused").
- The agent request side is unchanged: AGENT_TOOLS has 7 entries, and `agentToolKey("thread_close")` is null without the owner list.
- Hand mutants of the owner-list check in agentToolKey (negation removal, equality flip, statement deletion, owner list as default) are each killed by the unit guards (logs/a-hand-mutants.log, control 109/0).
- Thread ownership on the real engine (E2r3 + candidates) after an owner grant:
  - another session's thread: agent_thread_not_owned for both tools;
  - the agent's own session: agent_thread_self_refused for both;
  - a thread the agent created: archived, then closed.
  Source: logs/g3-planqa-t26.log, T26_CONTRACT_EVIDENCE. The test case still failed; see N5.
- Ownership x3: 48/0. Todo-16 policy-gate and registry with my zgw.10 engine: 2/0. t16 unit: 21/0.

## Judge 2: acceptance and QA-T26-H/F/A (real surface, task-26-manual-qa.md)

Held on the real owner API and DOM:
- the 51st grant listed and revoked;
- the empty list and the pending-only list blocked from the DOM;
- recovery focuses the search and sends nothing;
- a stale cursor in the DOM restarts and shows the current revision;
- session expiry renews once (403, then client issue, then 200);
- list unavailable (gateway down mid-load) drops the list and offers Retry;
- another agent's cursor gets 400;
- a double click sends one POST;
- a concurrent change gives one POST (409) with no resend;
- an old switch after a block gets 409 and the view stays blocked;
- a late old-card allow gets 409.

The real ACK states came from the wire-level engine double:
- held activate: row "Applying";
- applied: "Allowed" after reopening;
- refused activate: row "Applying", never "Allowed".

Not held: the saved and applied split is broken in two places on the same screen (N2, N3), and saved and applied skills are not shown (N1).

## Judge 3: H-G02 scope

Required by todo 26, so this is blocking.
- plan-crosswalk.md:139 assigns operator-contracts:H-G02 to todos 5, 25 and 26, with the named subcase QA-T26/operator-contracts:H-G02/{H,F,A}.
- Todo 26 says "감사/도구/스킬 행은 plan-crosswalk.md의 T26 대응을 모두 포함한다" and "API가 공급한 상태로 capability/grant/applied를 표시한다". The crosswalk rules say a task-level H/F/A does not replace a row.
- coverage.md row H-G02 asks to "적용 스냅샷으로 메뉴를 만들거나 저장본/적용본의 차이를 명확히 표시". Todo 5 did the menu (applied manifest). Todo 25 supplied the values, `GET /api/agents/:id/runtime` and "저장/적용 스킬 차이를 실제 API로" (todo-25 progress "API contract defined by todo 25 (for todos 26 and 28)"). BC12 requires the API and the UI to separate skill readiness.
- Todo 26 is the only web todo; 28 is Android and 29 is docs. So the web display of saved vs applied skills belongs to 26. Todo 29 only describes it in the manual.
- Real surface: saved skills [alpha, beta], `/runtime` applied [alpha]. The editor box says "2 allowed skills: alpha, beta" with the tip "Only the checked skills appear in this agent's / menu", which is false while the session runs alpha only. The page never requests `/runtime` (qa.json "H-G02 skills in the editor"; s-ack-failed-capabilities-desktop.png).

## Judge 3: visual issues

- V1, the disabled revoke-all keeps its full danger fill: computed bg rgb(218,55,60), opacity 1, cursor pointer while `disabled` (qa.json). The cause is that `#pe-tool-revoke-all` is in `.pe-tool-all`, so style.css:839 (`.pe-actions .text-btn.danger:disabled`) does not match it.
  - In the blocked state this is the most prominent control, and it looks usable. That fails the plan's visual-engineering expectation that UI states are perceivable.
  - Low severity and not blocking, but it is a one-rule fix in code todo 26 touches, so fix it here.
- V2, "Saved as policy revision 0. No session is open, so it applies when the next one opens." appears on an agent where nothing was saved. Low, not blocking. Wording for todo 26 or 29, for example no line at revision 0.
- V3, the internal name "edit" wraps letter by letter: 23 px wide, 2 lines ("edi"/"t") at 1280 px, and 19 px at 390 px (h-51-desktop-light.png).
  - This conflicts with the naming rule that the internal name is small secondary text: it reads as noise.
  - Low, not blocking. The layout predates this todo.

## Judge 5: B-t26-1, B-t26-2 and the re-anchor

- B-t26-1 is confirmed on pristine 474dcca5 (logs/m-B1-pristine-webspecs.log). agent-tool-web-names, agent-tool-web, agent-web and the agent-web model-select bundle all die at control with `Cannot find module './agent-model-lanes.js'`. This is deterministic.
  - Effect: `bun run test:mutation` fails on every run until the three tree lists add web/agent-model-lanes.js. That blocks the final gate (dev-merge rule).
  - It is pre-existing (since todo 9's import), and the owner is integration or todo 30.
- B-t26-2 is confirmed on pristine with seed 76068730. The survivor is host/omo-bridge/agent-tool-adapters.ts:441 equality-flip, out of 20 sampled from 163 candidates.
  - It fails only when sampled, about 12% of runs from this mutant alone. That still makes the final `test:mutation` gate unreliable until it is guarded or declared equivalent.
  - It is pre-existing; the owner is todo 1/16 or integration.
- The re-anchored agent-tool-request anchor does NOT target the same rule (N4).
  - The pristine anchor yields 9 mutants on lines 407-412 (the membership check, the catalog lookup, the zgw_aside digest branch and the return). The new anchor yields 0, and candidates drop from 48 to 39 (logs/p-region-*.json, p-regions-*.jsonl).
  - The cause is `test/fixtures/mutation.ts` region(): the new first line opens and closes `{ readonly name: string }`, so the brace region ends on that line.
  - The todo-26 spec's own `agentToolKey(` and `OWNER_GRANT_TOOLS:` regions give 0 mutants for the same reason, although mutation.md lists agentToolKey as covered.

## Gates on the final bytes (logs/)

| Gate | Result | Log |
| --- | --- | --- |
| tsc 7.0.2 `--noEmit -p .` | exit 0 | g1-tsc.log |
| whole unit suite `bun scripts/test-split.ts unit` | shared 6409 pass / 2 fail: T12 generate_image (8/0 alone) and bug-418 lab (same on pristine); 5 timing files alone, all exit 0 | g2-units.log, g2b-*.log |
| plan QA + todo-26 tests + owner-grant contract | 71 pass / 1 fail: the owner-grant contract's order assertion (N5); every behaviour assertion held | g3-planqa-t26.log |
| todo-25 unit + contract | 22/0 | g4-t25.log |
| todo-16 t16 unit (E2r3) / policy-gate + registry (zgw.10) | 21/0 / 2/0 | g5a-t16-unit.log, g5-t16-zgw10.log |
| ownership x3 | 48/0 | g7-ownership-x3.log |
| known group final / pristine | see verify-attempt-1.json gates.known | g8-known-*.log |
| mutation agent-isolation-t26, fresh seeds | 87195696 20/20; 2048730299 all 91/91 | m-t26-final-1.log, m-t26-final-all-and-request.log |
| mutation agent-tool-request (final) | 1337769618 38/38, but without the agentToolKey mutants (N4) | m-t26-final-all-and-request.log |
| sentinels | 12 guards of 21 new cases = 57% (>= 20%) | counts in this file's run |
| scan | see verify-attempt-1.json gates.scan | scan-1.log |
