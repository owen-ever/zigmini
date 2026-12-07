# task-29 verify attempt 2: notes

Verifier: independent adversarial verifier (Claude Opus 5.5), senpi-task st_01a24618. I only read the worktree. All runs used a git clone (`git clone --no-hardlinks` of the worktree, HEAD 1d5eadac, plus the 12 uncommitted files and the task-29 evidence) under ~/Developer/zigmini-gateway-wt/t29-verify2-root. Its node_modules was an APFS clone of the int worktree's. Paths below are relative to this folder unless they start with `~`.

## 0. Bytes
All 12 sha256 values in attempt-2/doneclaim.json match the worktree. HEAD is 1d5eadac5e4219efa7739ae13aae96c6ac948f4f. `git status` shows only those 12 files plus the untracked task-29 evidence. The final gate run printed the same hashes again (logs/gates.log).

## 1. F1 (way back after Revoke all)
- **Copies.** Every copy now names only the owner's add from the search:
  - manual.md/.ko.md:447 ("While access is blocked, the agent's new requests are refused and no card appears. To use tools again, add a tool with **Search permissions**").
  - operator.md:237 and operator.ko.md:258 (`agent_access_blocked` until the owner adds a tool from the editor search).
  - web/i18n/agents.js `agents.tool.blocked.help` and `agents.tool.all.confirm`, in EN and KO.
  - EN and KO say the same thing. **Search permissions** and **권한 검색** are the real `agents.tool.search.label` values. A search of the docs, dictionaries, Android strings and src finds no other revoke-all recovery text that offers the inbox. Two stale code comments remain (N2).
- **Code flow.** Confirmed against the source:
  - `proposal()` throws `agent_access_blocked` while access is blocked (src/agent/tool-permissions.ts:591). `Store.createAgentToolRequest` runs it in the same transaction before any card is made (src/store.ts:4046-4058).
  - `revokeAll` closes every pending card (tool-permissions.ts:1126-1146).
  - `ownerGrant` re-opens access (tool-permissions.ts:1083).
  - The answer path also re-opens access on an allow (tool-permissions.ts:651), but no card can be pending while access is blocked.
- **Real surface.** The run used an isolated gateway with the real owner API and the Aside CLI. I read `aside guide repl` first, the run used its own tab and closed it (OPEN 0), and the viewport and colour scheme were restored. There were 20/20 checks on the final bytes (qa/final/qa.json, logs/qa-final.log):
  - **Single revoke (S1).** Access stays open, and the revoked row shows the EN `agents.tool.reallow` line with `aria-describedby`.
  - **Agent request while open (S2).** It creates a pending `agent_tool_grant` card (curl transcripts).
  - **Revoke all (S3).** It closes that card (status closed, reason `agent_access_revoked`). The blocked help and the confirmation show only the search, and no row carries an inbox line.
  - **Agent request while blocked (S4).** It is refused with `agent_access_blocked` and no card appears.
  - **Korean (S5).** The KO blocked help and the KO confirmation are the dictionary values.
  - **Recovery (S6).** The help button focuses the search. Adding from the search re-opens access, and the agent's next request creates a card.
  - **Captures.** Desktop 1280x900 and mobile 390x844.
  - **How the agent request was made.** The gateway was stopped, and the isolated Store ran `createAgentToolRequest`, the same call `/internal/agent-tools/request` makes. That is the method the todo-26 verifier and test/fixtures/agent-tool-grant-pages-live.ts use. The signed engine transport itself was not exercised.
- **Fail-first on the real surface.** The same script ran against the attempt-1 web bytes. Attempt 1 did not change web/: its doneclaim lists 9 files, none under web/, so HEAD web/app.js and web/i18n/agents.js are the attempt-1 bytes and this is a reconstruction, not a substitute. 4 copy checks fail: EN and KO blocked help, EN and KO confirmation (logs/qa-a1web.log, qa/a1web).
- **The app.js change.**
  - It is correct and harmless. `renderToolGrantRow` has one caller (web/app.js:7176), which already passed `page`.
  - On the real surface the guarded state (a revoked or blocked row while access is blocked) never appears: the list query excludes revoked grants (tool-permissions.ts:1400), Revoke all leaves no active grant, and the web reloads the list after Revoke all.
  - Observed: in both the final and attempt-1 web, the blocked view lists no row. With the reload held, the frame between the Revoke all answer and the reload draws no revoked row under a blocked view (S3 observed check). See N3.
- **Tests.**
  - Fail-first on the final test bytes (logs/failfirst.log):
    - V1 (attempt-1 web): 61/2. C10 fails on the pin and T26 H on the reallow line.
    - V2 (final dictionary, HEAD app.js): 62/1. T26 H fails on the reallow line.
    - Final: 63/0.
  - Hand mutants of the changed lines:
    - M1 (inverted guard), M2 (`if (false)`), M3 (`if (true)`) and M4 (`aria-describedby` dropped) are killed.
    - M5 (EN `blocked.help` reverted) survives. The pins are Korean shipped copy, which is the repo's existing pattern (agent-tool-web.test.ts:489).
  - **Weakened test (N1).** T26 H used to render a blocked page with an empty list and assert `.pe-empty` is absent. Attempt 2 replaced that page with one holding a revoked row, so the assertion now holds trivially.
    - M6 makes the empty-list hint ("When the agent needs a tool during its work, it asks for permission in the inbox.") also show while blocked. It survives all 230 tests of the 6 web unit files that render this section (logs/m6.log).
    - The attempt-1 test killed M6: control passes, M6 fails at line 801, `.pe-empty` toBeNull (logs/m6b.log).
    - Blocked with an empty list is exactly the real-surface state (S3), and that hint would be the F1-class wrong way back.
- **Mutation sentinel (20% rule).** None is required:
  - The 20% rule counts new test cases (docs/patch-notes-next.md #44), and attempt 2 added 0. It only edited assertions inside two existing cases.
  - The changed lines (web/app.js 7158, 7233-7240) are in no mutation-spec region: 0 mutants of 13 app.js region sets fall in 7140-7260 (mutation-regions.txt).
  - Fresh-seed runs of 13 specs that mutate or copy web/app.js or web/i18n/agents.js:
    - 12 specs: 0 survivors (mutation-runs/*.json, logs/mut.log).
    - agent-collaboration-notice: its own fresh seeds, all killed.
    - agent-collaboration-f3: stops before sampling with `f3_mutation_anchor_missing:hook-not-registered`. This has been pre-existing since d7b96066 (todo 23); see N5. The changed bytes play no part: src/ and the f3 files equal HEAD.
  - The first mutation run (logs/mut-run1-badtmp.log) failed only because I pointed TMPDIR at my scratch: the fixture refuses temp dirs outside /tmp or /var/folders. It is not counted.

## 2. F2
- Patch notes: no `### 546.` heading and no `| 546 |` row; 546 is left unused.
- Bug 266 gains one observation (line 1597):
  - the seeds 1907890818400124 (ARETURN#0:returnNull) and 1912883953386024 (IFEQ#0:negate);
  - the 474dcca5 reproduction;
  - evidence task-28/progress.md:54 and task-28/verify-attempt-2/notes.md:69, both tracked and both saying what the note says.
- The cause stays 추정 ("감시 누락인지 동등 변이인지 확인하지 않음"), and the status stays 미착수.
- CHANGELOG: "bugs 522-545 and 547-550 and improvements 551-553 ... (546 is unused: that finding is the existing bug 266)".

## 3. F3, F4, F6, parity, labels, links, privacy
- F3: "섷니다" and "풀니다" have 0 hits. "적용으로 셉니다" and "중단을 풉니다" are present.
- F4: operator.md:245 and operator.ko.md:266 now say every registered agent, with or without a tool policy, and that "sessions that are not registered agents (main, work and ordinary CLI sessions)" keep it. This matches src/hub.ts:4358 and the contract test.
- F6: the CHANGELOG says "bug 434 (the image switch was process-wide) is fixed".
- EN and KO match paragraph by paragraph for every attempt-2 change: manual 447, operator 237/258 and 245/266, dictionary.
- Labels on the changed lines (Search permissions/권한 검색, Revoke all tool access/전체 도구 접근 회수, Find a tool to add/추가할 도구 찾기) are dictionary values.
- Links on the 428 added lines: 35, bad 0. Manual diagrams through the product `parseDiagram`: EN 6/6 and KO 6/6 rendered, 0 rejected. The sixth is the quoted example in the ````markdown block.
- Added lines: 0 en/em dashes, 0 home paths, 0 user name, 0 emails, 0 IPv4, 0 URLs, 0 token-like strings (docs-checks.txt).

## 4. Numbers 522-553
I ran `git fetch` (requested by the brief); origin/dev is still 693ebcbe (2026-12-05 12:07 KST). Across 980 refs (735 unique commits) and 39 other worktrees, 0 hits for the heading or table row of 522-553 in patch notes, CHANGELOG and open-issues. The positive control on the t29 copy gives 62 hits: 31 headings plus 31 rows, 32 numbers minus 546. The origin/dev maximum is 521.

## 5. Attempt-1 confirmations
- **Merges.** `git merge-tree --write-tree` of each merge's parents equals the commit tree: 9674a549 = 7c15a153, 1d5eadac = 659f3aea.
- **Claims.** All 30 claims are still at their cited lines with their key tokens. The trash row is 496, not 497 (the drafts row), and `agents.model.unavailable` is "{model} (unavailable for agents)". Row 27 (F1) is fixed. devin-agent is unchanged and correct.
- **CHANGELOG compatibility notes.** Still present: `skills.menu`, `application`, policy-ack removed, background memory off (551), /reflect and /dream, the Cursor saved model kept and not started, older rows `unknown`, bug 522 as the release gate.
- **Android.** ScreensStrings.kt sha256 473e38c5… equals attempt-1's tested bytes, and no other Android file differs, so the Android test is not needed.

## 6. Gates on the final bytes
- tsc: `bun run typecheck`, exit 0 (gates/tsc.txt).
- Units: 19 files (agent-tool-web, agent-web, agent-tool-names, agent-editor-update, agent-collaboration-web, settings-i18n-web, ui-language, web-i18n-c, manual, manual-layout, manual-compact, doc-links, diagram-web, misc-text, agent-model-lanes, agent-tool-application, agent-tool-request, agent-tool-catalog, agent-isolation-t26): 479 pass / 0 fail (gates/units.txt).
- Mutation: see 1.
- Scan: see scan.txt.
- Each heavy command ran in its slot with free disk at 67-68 GiB (>= 28) and fseventsd RSS at 7-10 MiB (gates/measure-heavy.txt).
