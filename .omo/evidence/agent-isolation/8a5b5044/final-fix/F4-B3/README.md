# F4-B3 fix: skills that need an SDK root agents never get read "not runnable", not "ready"

Finding F4-B3 (`final/F4.md`, `final/F4.json`, IS-3): ulw-loop and ulw-research import the agent-toolkit SDK
(`OMO_AGENT_TOOLKIT_SDK_ROOT`), which a registered agent never gets (only the DAG SDK is approved,
`src/agent/skill-requirements.ts:41`). They were still reported `ready`, and neither web nor Android said so.

Scope kept: the agent-toolkit SDK stays unapproved for registered agents. Approving it is an operator decision, and this change does not make it. Branch
`feat/agent-isolation-8a5b5044-ffix-r3`, base INT `466b9881` (tree `acd3d1fa`).

## 1. Which skills (code flow, real 5.1.79 registration)

The gateway binder derives each bound skill's SDK roots from its bound texts (`bindSkill` -> `skillRequirement`).
`skill-sdk-scan.json` runs that binder over every skill package of the revision-15 engine clone (5.1.79-zgw.15). The
registry contract (`T19 registry`, run `contract-registry-2`) asserts the same over every skill the real agent session
registers.

| Skill | SDK roots named | Before | After |
| --- | --- | --- | --- |
| ulw-loop (S09) | agent-toolkit (unapproved) | `ready`, body in the prompt, `/skill:ulw-loop` ran, its package was in the shell | `missing_sdk`: not runnable |
| ulw-research (S01) | agent-toolkit (unapproved, `references/research-collection.md`) | `ready`, its report script ran half-way (T19-H used it) | `missing_sdk`: not runnable |
| init-deep (S05) | DAG SDK (approved), named only as a code span `` `OMO_DAG_SDK_ROOT` `` | `ready`, but the binder missed the root, so the session never got it and the DAG step could not run | detected: the session gets the DAG root, and `workflow` is in its requirement |
| dag-library, mass-ulw | DAG SDK (approved) | `ready` | `ready`; `workflow` was already in the requirement |
| all others | none | - | unchanged |

Confirmed root causes, each shown by code flow and a real run:

- **Readiness ignored the SDK.** `skillState` (`host/omo-bridge/agent-control.ts:271-283`) returned `ready` for any bound
  skill whose bytes matched. `requirement.sdk[].approved=false` was reported but never read, so the menu (`src/hub.ts:417
  menuSkillNames`), the input gate (`agent-control.ts:1366`), the launch packages (`:1146`) and the prompt (`:1339`) all
  treated the skill as runnable.
- **Code-span SDK roots were missed.** `skillRequirement` only read `env("OMO_X")`. init-deep writes "with the dag SDK
  (`OMO_DAG_SDK_ROOT`)", so `skillBinding().sdkRoots` (`:297`) never gave it the root.
- **The DAG SDK needs the workflow tool.** Seen in the real run `contract-registry`: once init-deep's cell had the root,
  its DAG run stopped at `permission_pending` for `workflow`. omo-ai `runtime/dag/sdk.js:5,39` sends every call through
  `tool.workflow`.
- **No coded notice for a running session.** A running session's warnings went out only through `ui.notify(message)`, so
  the Hub's notice had no code (`src/hub.ts:3747`). Only the startup list carried `code`.

## 2. Readiness change (one place, no parallel rule)

- `src/agent/skill-requirements.ts`:
  - `:69`: an SDK root counts when named in code (`env("OMO_X")`) or as a code span of an `OMO_*_SDK_ROOT`.
  - `:43,72`: an approved SDK adds the tool it calls (DAG SDK -> `workflow`).
  - `:57 unapprovedSdkRoots()` is the one rule for "needs a root agents never get".
- `agent-control.ts:282`: `skillState` returns the new state `missing_sdk` (after `rebound` and `changed`, before
  `missing_resource`). It sits beside `missing_resource` in `SkillState` with the same reporting path (`zgw.agent_skills`
  items, `warn("skill_<state>:<name>")`). `missing_sdk` is **not usable**, so every existing state gate applies with no
  new rule:
  - the `/` menu leaves it out (`menuSkillNames` keeps ready and missing_resource);
  - `/skill:<name>` and `$<name>` are refused with `skill_missing_sdk:<name>` (`:1366`);
  - the shell launch gets no package of it (`:1146`);
  - the prompt leaves out its body (`:1339`), so the model never starts its workflow half-way;
  - the bind sends `skill_missing_sdk:<name>` (`:993`).
- Warning channel (`agent-control.ts:954`, `src/hub.ts:422-432,3469`): the warning event now carries
  `{ code, message, startup }`. The Hub turns a running session's warning (`startup: false`) into the same coded notice
  `{ kind: "agent-warning", level, code, message }` that it already emits for the startup list. A startup warning is
  shown once, from that list. `ui.notify` is no longer used for these warnings, so nothing is shown twice.
- Runtime if one is still selected (real engine, run `contract-workspace-chain-2`, `T19-H ulw-research (F4-B3)`):
  - the report says `missing_sdk`;
  - `$ZGW_SKILL_PACKAGES/ulw-research` does not exist in the shell;
  - the approved DAG SDK still runs a node for dag-library in the same cell.

## 3. Web, Android, docs (real labels)

| Where | English | Korean |
| --- | --- | --- |
| Editor box, **Cannot** column (`web/agents.js:705-708`, `agents.cap.skills.sdk`) | Can't run for an agent ({count}): {names} | 에이전트가 실행할 수 없는 스킬 {count}개: {names} |
| Its tooltip (`agents.cap.skills.sdk.tip`) | These skills need an engine toolkit that agents aren't given, so they aren't in the / menu and can't be run. | 에이전트에게 주지 않는 엔진 도구 모음이 필요한 스킬이라 / 메뉴에 없고 실행할 수 없습니다. |
| Chat notice, web (`web/agents.js:1730 agentWarningText`, `web/app.js:1478`) and Android (`Chat.kt:82 noticeText`, `ChatStrings` `chat.agentWarning.skillMissingSdk`), same wording | Notice: The {name} skill can't run: it needs an engine toolkit that agents aren't given. | 알림: {name} 스킬은 실행할 수 없습니다. 에이전트에게 주지 않는 엔진 도구 모음이 필요합니다. |

The skill is no longer listed as "Saved, not in the open session yet". Android has no agent editor. Its surfaces are the
`/` menu (from `/api/commands`, which leaves the skill out) and the chat notice.

Docs, edited together:

- `docs/manual.md:425` and `docs/manual.ko.md:425` (Skills): the **Cannot** / **할 수 없는 일** line and the notice text.
- `docs/operator.md:236` and `docs/operator.ko.md:257` (Runtime view): the `missing_sdk` state.

## 4. Tests: fail before, pass after

The "before" runs use the HEAD tree (`git archive 466b9881`) with only the new or changed test files copied in, under
`<scratch>/before`.

| Area | New or changed tests | Before | After |
| --- | --- | --- | --- |
| Gateway readiness | t05 `F4-B3 QA-T05-F ... missing_sdk`; t19 `F4-B3 requirements`, `F4-B3 launch`; `agent-control.test.ts` warning payload (2 cases) | `unit-before`: 7 fail | `unit-after-4`: 78/0; `unit-after-3`: 305/0 (t05, t19, t26, agent-tool-web, agent-web, agent-control, t08) |
| Web | t26-web `F4-B3 ... missing_sdk`; t26-web N1 and `agent-tool-web.test.ts` N1 (`missingSdk` field) | in `unit-before` (fail) | `unit-after-5`: 21/0 |
| Contracts, real 5.1.79 | registry: `T19 registry` (SDK and workflow assertions), `QA-S-<skill>-H/F/A` (missing_sdk, no package); skill-workspace: `T19-H ulw-research (F4-B3)` | `contract-before`: 4 fail (ulw-loop H/F/A, ulw-research H/F/A, T19 registry, T19-H ulw-research) | `contract-registry-2`: 59/0; `contract-workspace-chain-2`: 13/0 (chain included) |
| Android | `AgentWarningNoticeGuardTest` (2) | `android-before`: BUILD FAILED, `Unresolved reference 'noticeText'` | `android-test-2`: `./android/build.sh test` BUILD SUCCESSFUL (guard XML 2/0/0) |
| Types | - | - | `tsc-final` exit 0 |

Wider sweep: `unit-sweep` ran 95 files (`test/unit/agent-*`, `hub*`, `chat*`): 1825 pass and 22 fail. All 22 are T04 and T22-D10 engine-backed guards that need a pinned engine (`gateway OMO is not pinned`). `unit-sweep-engine` reran those two files with the cloned engine as `ZGW_OMO_BIN`: 50/0.

### Mutation watch (fresh random seeds; records in `mutation/`)

| Run | Seed | Mutants | Survivors |
| --- | --- | --- | --- |
| New spec `test/mutation/agent-skill-sdk-readiness.test.ts`, all candidates (`mutation-sdk-readiness-all`) | 311074185 | 45/45 killed | 0 |
| same, sample (`-3`) | 647438176 | 40/40 | 0 |
| `agent-isolation-t19` (`mutation-t19`) | 2121577215 | 105/105 | 0 |
| `agent-isolation-t26` (`mutation-t26`) | 649568712 | 20/20 | 0 |
| `agent-isolation-t05` gateway suite (`mutation-t05-gateway`) | 1749975531 | 12/12 | 0 |
| Android `AgentWarningNoticeMutationTest` (`noticeText`) | 45511772082390 | 12/12 (6 dead-store markers excluded by the mutator) | 0 |
| Android `AgentConversationMutationTest` (`ChatState.apply`) | 45532967607858 | 12/12 | 0 |

The first two runs of the new spec failed, and both failures were real gaps. Their records are kept:

- Seed 1895777661, 20/40 survivors. The t26-web loader fell back to the repository's unmutated `web/` when it was given
  a full-tree copy. Its loader now also takes `<root>/web/agents.js`.
- Seed 402996752, 4/40 survivors. The guards were too weak: they did not check exact startup flags, the toolkit root
  adding no tool, an empty sdk/menu line, or the no-menu answer. The guards were made exact. No product code changed.

New behavior tests: 8 (t05 1, t19 2, t26-web 1, Android guards 2, plus the 2 mutation runners). 6 are mutation-watch
guards run under seeded mutants (75%, at least 20%). The engine suite of t05 was not run; it needs the separate E2
engine source and is outside these regions.

### Real screen (Aside CLI, own tabs, isolated gateway with the real engine and fake model)

Script: `<scratch>/scripts/f4b3-qa.ts`, run `web-qa-5`. The agent allows ulw-loop and ulw-plan. Results are in
`screens/report.json`.

- `screens/f4b3-desktop-1280-editor-box.png`, `screens/f4b3-mobile-390-editor-box.png`: **할 수 있는 일** shows
  "지금 / 메뉴에 있는 스킬 1개: ulw-plan"; **할 수 없는 일** shows "에이전트가 실행할 수 없는 스킬 1개: ulw-loop". At
  390 px the box fits (left 16, right 374, no overflow).
- `screens/f4b3-desktop-1280-chat-notice.png`, `screens/f4b3-mobile-390-chat-notice.png`: "알림: ulw-loop 스킬은 실행할
  수 없습니다. 에이전트에게 주지 않는 엔진 도구 모음이 필요합니다." No raw code is shown for it.
- `/api/commands` for the agent: `["skill:ulw-plan"]` only.
- Tabs opened and closed by recorded ID (`D60198F8...`/`FD8E1432...` and the earlier failed attempts). A final
  `listBrowserTabs()` check found none of the 10 recorded IDs open.
- Runs `web-qa` to `web-qa-4` failed on my script, and each fix was a script change, not a product change:
  - `web-qa`: the agent source was refused (400);
  - `web-qa-2`, `web-qa-3`: the script read the thread-id header `#conv-thread` instead of the chat rows;
  - `web-qa-4`: a diagnostic run. It showed `zgw.agent_warning` (`startup:false`) reaching the gateway's link.

## 5. Run records

`runs.jsonl` has one line per run. Each line records: command (home as `~`, session file as `<session>`), cwd, HEAD,
`HEAD^{tree}`, the uncommitted files and the hash of their diff (this folder excluded), exit, seconds, sanitized log
path (`runs/<name>.log`), free disk and fseventsd memory before and after. Free disk stayed 87-96 GiB; fseventsd stayed
7-15 MB.

- Final diff hash before the commit: `569ebe459003`. The runs at `9411747bff5a` differ from it only in test files that
  those runs do not load. The changed files after that point are the t05, t19 and t26-web guards and the new mutation
  spec, and each was rerun on the final bytes.
- Runner issue, now fixed: `android-test` (exit -1) hung in a nested slot wait. My clean-env wrapper dropped
  `ZGW_HEAVY_SLOT`, so `build.sh` asked for a second slot. Log: `runs/android-test-nested-wait.log`.
- Docker: on (used by `./android/build.sh`). I did not start or stop it.

## 6. Shared files and what ffix-r2 must pick up

- **Shared with ffix-r2:** `test/contract/agent-skill-registry.contract.test.ts`. My edits: the vocabulary loop (code-span
  roots), the init-deep, workflow and only-ulw-loop/ulw-research assertions, and the H/F/A state and package
  expectations for `missing_sdk`. They do not touch the T066 record, the generators or the Android Korean string.
- **Rows for the index (`qa-index.json`, crosswalk), to link to this folder:**
  - IS-3 / F4-B3: `final-fix/F4-B3/README.md`, `skill-sdk-scan.json`, `screens/*`, `runs.jsonl`.
  - S01 ulw-research and S09 ulw-loop: state `missing_sdk` (`QA-S-ulw-research-H/F/A`, `QA-S-ulw-loop-H/F/A`,
    `T19-H ulw-research (F4-B3)`). Their earlier "ready" H rows are superseded.
  - S05 init-deep: the requirement now has the DAG SDK and `workflow` (`QA-S-init-deep-H flow` runs the DAG through the
    SDK).
  - `final-fix/F1-B1/README.md` "Unmet needs" row `OMO_AGENT_TOOLKIT_SDK_ROOT`: now reported to the owner as
    `missing_sdk`, not hidden.
- I did not edit CHANGELOG.md, `docs/patch-notes-next.md`, `qa-index.json` or the crosswalk files.

## 7. Follow-ups (not fixed here)

- **Misleading startup notices.** An agent session also shows the startup notices
  "에이전트 요청이 제한되었습니다: skill_unavailable:ulw-loop / ulw-plan" (seen in the screen run). The bundled skills
  register after `session_start`, so the first bind calls them unavailable, and they bind on the first turn. This
  behavior came before this change (startup list path); it is a bug candidate for the patch notes owner.
- **No readiness before a session opens.** With no open session, the editor's next-session line cannot know that a
  skill is `missing_sdk`. The requirement is derived from bytes bound inside the session. Knowing it earlier would need
  a registry read outside a session.
