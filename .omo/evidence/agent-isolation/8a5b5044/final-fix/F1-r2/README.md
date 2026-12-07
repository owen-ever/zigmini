# F1 round 2 fixes (work 8a5b5044): R2-B1, R2-B2, R2-N1, R2-N2, F2-r2 R1

Branch feat/agent-isolation-8a5b5044-ffix-r2 from INT 466b9881. Engine: the revision-15 contract engine (`5.1.79-zgw.15`, cache key
`5.1.79-e4dc7aef8e73e767`, an APFS clone of an existing cache; agent-tool contracts clone its isolation base `5.1.79-zgw.14` and apply the
candidate manifest). Scripted local models only; no real network, browser, account or paid model. Run records: `records.jsonl`.
Code and tests: commit 795241a5 (the bytes every run used); this evidence and the generators: the commit after it.

## R2-B1: T066 schedule_wakeup (todo 17)

What T066 is on the real engine and in the gateway catalog:

- 5.1.79 registers `schedule_wakeup` in its builtin loop extension (`<builtin:loop>`, exposure `search`, lazy activation off). The loop
  extension offers it only while a dynamic `/loop` runs; outside one every call fails with "schedule_wakeup can only be used while a
  dynamic /loop is active." (engine `core/extensions/builtin/loop/tools.js`).
- The gateway catalog classes it `self_state`, operations `["self"]`, grantable (`src/agent/tool-catalog.ts` ENGINE_ROWS).
- A `/loop` starts only from a command: the Hub sends a peer's request as one JSON envelope (`ZGW_COLLABORATION_INPUT`, src/hub.ts
  "A single JSON value keeps slash/control/envelope-looking peer bytes literal"), and nativeCommand is only `!authored`.

New cases in `test/contract/agent-goal-wake.contract.test.ts` (real engine host started like the production bridge, the agent bound by the
Hub, run `f1r2-t066-cases`, 3 pass):

| Case | What it shows |
| --- | --- |
| T17-H T066 | The owner's `/loop` offers the tool to the registered agent; the agent's granted call sets its own wake ("Scheduled loop <id> in 60s"); the loop waits; the wake comes once as the loop's next tick (about 63 s, the engine's minimum delay is 60 s); the owner's `/loop stop <id>` ends the loop. |
| T17-A T066 | Outside a loop the agent's own call is refused and sets no wake (no tick, no loop). |
| T17-F T066 | After the owner's Stop the loop is suspended with its timer cancelled (engine `pauseAttributedLoop` pauses every live loop on a user abort with no attributed tick), so no tick comes until the owner resumes it. |

Defect found (reproduced on the real engine, run `f1r2-t066-probe`, log `logs/probe-t066.log`, git-ignored here):

- After the owner revokes `schedule_wakeup`, the wake already set still fires: the loop's next tick starts a model turn. The turn's
  `schedule_wakeup` calls then fail ("Tool schedule_wakeup not found"), so no tool runs, but the wake itself is not re-checked.
- After a host restart, an overdue wake is dispatched at session start (the loop's recovery tick) before the Hub binds the reopened
  session: a model turn ran with the policy still pending (2 loop ticks and 2 refused calls before `bind`).
- Cause (confirmed by code): the todo-17 engine patch (`host/omo-check/patches/omo-5.1.79-agent-isolation-t17.patch`) admits only goal
  continuations and scheduled prompts through `agentWakeAdmission` (sources `goal` and `schedule`). The loop extension's `fireDue` and
  session-start recovery dispatch ticks with no admission; its own hold check (`sessionHeld`) sees only engine pause holds.
- Fixing it changes an engine patch (a new engine revision) and needs a rule for owner-started fixed loops (they have no agent tool to
  check). Not done in this lane; the row stays "not covered" (rows.md section "R2-B1 T17 (T066)").

## R2-B2: the browser need of S01, S03, S11, S14, S15, S25, S30 (todo 20)

Each skill's `QA-S-<skill>-H flow` (`test/contract/agent-skill-registry.contract.test.ts`) now also holds `zgw_aside` (the owner's whole-tool
grant) and runs its browser need through the gateway's own zgw_aside path: agent-control's registered tool, the production Aside adapter
and the fake official CLI (`test/fixtures/aside-control.ts`, moved unchanged from the todo-20 contract) running the adapter's real scripts on
the simulated browser. The browser holds one tab of the user's (`https://user.example/inbox`) and opens synthetic pages only. Every flow
lists the tabs, tries to close the user's tab (refused `borrowed_target`), opens its own tab, runs the need, and closes its tab. The case
asserts every page-side effect (DOM reads, clicks, fills, navigations) lies in the one tab it opened, that it closed exactly that tab, and
that the user's tab saw nothing. S14 browser got its own H flow (it had none).

### R2-B2 browser need per skill

| Row | Skill | Need served through zgw_aside | Page-side effects (own tab T100 only) | Unmet part (owner) | Result |
| --- | --- | --- | --- | --- | --- |
| S01 | ulw-research | read a source page | 1 DOM read; opened and closed T100 | webfetch (todo 8, no real network) | pass |
| S03 | frontend | capture and read its page | 2 DOM reads | generate_image (todos 9 and 12, P08) | pass |
| S11 | ultimate-browsing | read, follow to the next page, read | 2 DOM reads; navigation to `/page/next` | web_search_exa (todo 8, not grantable) | pass |
| S14 | browser | read, click, read, fill, capture | 7 DOM reads; click e0, fill e1 | - | pass |
| S15 | visual-qa | capture and read | 2 DOM reads | viewport sizes: zgw_aside has no viewport operation (todo 20) | pass |
| S25 | review-work | read and click (its own QA) | 3 DOM reads; click e0 | - | pass |
| S30 | computer-use | capture its own tab | 1 DOM read | desktop input, accessibility tree and processes: computer is not grantable (todo 26, bug 549, `NO_ADAPTER_TOOLS`) | browser part passes; the todo-20 row stays "not covered" because computer (a todo-20 tool row) is unmet |

Run `skill-registry`: 60 pass, 0 fail (the 26 earlier H flows, the new S14 flow, 33 registry cases). The per-flow rows of that run are in
`skill-flow-rows.json` (from the run's `T19_QA_S_ROWS`). Merge3 wording fix (final/F1-r3.md R3-N2): the two S30 `owner` labels there
read "todo 26 (bug 549, operator decision D)" in this run and now read "todo 26 (bug 549, NO_ADAPTER_TOOLS)", as the test's label does;
the basis of the `computer` limit is bug 549, not an operator decision. Nothing else in the file changed.

## R2-N1 and R2-N2: generators

- `final-fix/F1-links/build_qa_index.py`: a skill row the table marks "pass" now takes its status from the H flow's own run
  (`skill-flow-rows.json`): "pass (<tools> ran in the H flow)" names the derived tools the owner todo owns (plan-crosswalk tool rows;
  `task` for named children, `zgw_aside` for a browser need) that ran; with none it reads "no derived need". Skill entries now name the
  F1-r2 flow run as their source and, for todo 20, this README.
- `final-fix/F1-links/crosswalk_gen.py`: a qa-index entry marked `superseded` no longer counts as evidence by its own record; the link names
  the superseding production-path record (`final-fix/F2-B1/README.md`) and the tables show it. A "no derived need" entry is its own state.
  The totals table counts both.

Regenerated in this branch (`python3 -I build_qa_index.py <F1-links source> <F1-r2 flow source>`, then `python3 -I crosswalk_gen.py`):

- qa-index.json: 714 entries (536 kept, 88 owner links, 38 rows with the new R2-B1 T066 row, 52 skill rows with S11/20, S14/20 and
  S15/20 added; 165 superseded kept with their marker). Skill statuses: 37 pass, 10 no derived need, 5 not covered (unmet needs).
- No derived need (10): S03/T4, S04/T17, S07/T11, S07/T16, S09/T13, S13/T7, S16/T4, S16/T7, S17/T10, S29/T12. F1-r2 R2-N1 also named
  S18/T10 and S26/T10; their derived requirements name `read`/`find`/`write` (S18) and `grep` (S26), which are todo-10 tool rows, and
  those tools ran, so they stay "pass". S03/T4, S13/T7, S16/T4 and S16/T7 are newly marked.
- crosswalk (covered / partial / not covered): audit 135/0/1, added 10/2/0, tools 86/9/1, skills 20/11/0 (was 19/12/0: S14 and S15 move
  to covered with their todo-20 records; S30 moves to partial because its todo-20 desktop need is unmet). Links that rely only on a superseded record, shown with the superseding F2-B1 record: audit 30, tools 61.
  Links with no derived need: skills 10.

## F2-r2 R1: Android Korean network-error text

`screens.tool.error.network` (Korean) read "바뀜 것은 없습니다"; the web's `agents.tool.error.network` reads "바뀐 것은 없습니다". Fixed in
`android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt`. The Android build runs in a container that mounts only
`android/`, so it cannot read `web/i18n`; the comparison is the repository's existing shipped-copy test `test/unit/agent-tool-action-copy.test.ts`,
now built on `test/unit/agent-tool-copy.guards.ts`: every `screens.tool.error.*` text must equal the web text it copies (failed before:
`copy-before`, passed after: `copy-after`). `./android/build.sh test` (android slot, Docker already running): BUILD SUCCESSFUL.

## Tests and mutation

New test cases: 5 (T17-H/A/F T066, `QA-S-browser-H flow`, the tool-error copy guard); seven existing H flows gained the browser steps.
Mutation-watch guards: the tool-error copy guard (new) and the action-card copy guard (moved into the same guards module), watched by the
new spec `test/mutation/agent-tool-copy.test.ts` (local only, not in test:all or CI): 1 of 5 new cases = 20 %. Run `mut-copy`: fresh
random seed 407994699, 57 candidates, 20 sampled, 20 killed, 0 survivors, 0 excluded (`mutation/2026-12-07T182855.124Z-agent-tool-copy-seed407994699.json`;
replay with ZGW_MUTATION_SEED=407994699). The T066 cases and the H flows test engine and fixture behavior, not a gateway source region,
so no mutation spec loads them.

## Cleanup

Scratch root `~/Developer/zigmini-gateway-wt/ffix-r2-root` (engine cache clone, run logs, runner script) is removed after the commit. The
zgw-* folders that appeared in the shared temp folder during these runs belong to other lanes' unit tests (compile-cache, contract, no-tailscale,
t14-authority guards; none of them is loaded by these runs) and were left alone; these runs left none.
