# task-29 H (happy path): docs match the code, bilingual

Tree: branch feat/agent-isolation-8a5b5044-w5-t29, HEAD 1d5eadac5e4219efa7739ae13aae96c6ac948f4f (base 4b0d0c0e + merge 9674a549 of t28 d2daa32a + merge 1d5eadac of gfix 7e677267). Docs change uncommitted.

## Step 0 merges (committed, owen-ever author and committer, no Co-authored-by)
- 9674a549 merge feat/agent-isolation-8a5b5044-w5-t28 (--no-ff): no conflict.
- 1d5eadac merge feat/agent-isolation-8a5b5044-w5-gfix (--no-ff): no conflict (test/unit/agent-isolation-t05.guards.ts auto-merged).
- tsc: `bun run typecheck` in a heavy test slot, clean env: exit 0 (step0/tsc.exit).
- Touched unit files (users of the merged t05/t11 guards): `bun test test/unit/agent-isolation-t05.test.ts test/unit/agent-isolation-t11.test.ts test/unit/agent-isolation-t08.test.ts`.
  - Run 1 without AGENT_TOOL_ENGINE_SOURCE: exit 1, 33 pass / 35 fail, all `engine_hash_mismatch:.../session-router-close.js` from the default contract engine (recorded as bug 532; not a merge defect).
  - Run 2 with AGENT_TOOL_ENGINE_SOURCE = the gfix verifier's E2 revision-3 engine (read only, same input the gfix lane used, reflect/progress.md:20): exit 0, 67 pass / 0 fail (step0/unit2.exit).

## Docs written (each statement points to code; file:line list in scratch/cites.txt)
| Contract | Docs | Code / test |
| --- | --- | --- |
| Seven agent tools; owner adds those plus thread_close, thread_archive; others tool_not_found | manual 2.11 Tool permissions (EN/KO), operator Agent tool permissions (EN/KO), design 4.2 | src/agent/tool-catalog.ts:134-154; src/agent/tool-permissions.ts:1081 |
| Close/archive only threads the agent created; own session refused | manual, operator, design | t16 patch agentSelfThreadOwned / agent_thread_self_refused (host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch:29,60-61); host/omo-bridge/agent-tool-adapters.ts ownedThread |
| Four thread link tools not provided by OMO 5.1.79 | manual, operator, design | tool-catalog.ts:59 NOT_PROVIDED_TOOLS |
| Web search/fetch grant without a site = every public site; protected targets refused | manual, operator, design | agent-tool-adapters.ts:240-251 protectedHost, WHOLE_WEB_TOOLS; :320-328 unnamedCovers |
| Saved vs applied: Allowed only after activate ACK; Applying / Saved / Not confirmed | manual, operator, design | src/agent/tool-permissions.ts:872-915 install/activate; src/agent/tool-delivery.ts:530 no_session; web/agents.js:1592 APPLICATION_STATES, 1627-1641 grantState |
| One-step policy-ack route removed | operator, design, CHANGELOG | test/unit/agent-tool-application.test.ts:14-18 |
| /runtime skills.menu = / menu rule | manual (Skills), operator, design | src/hub.ts:411-418 menuSkillNames; src/agent/api.ts:482; web/agents.js:704 |
| Cursor CLI and Cursor API lanes refused; devin-agent not | manual, operator, design | src/agent/model-lanes.ts:5-15; test/unit/agent-model-lanes.guards.ts:40; ledger record 813 |
| Background memory (facts, reflection, dream) off for registered agents; kibitzer, MEMORY.md, memory tool kept; /reflect, /dream refused | manual, operator, design 4.2/4.3 | t11 patch zgwBg (omo-5.1.79-agent-isolation-t11.patch:29-38); test/contract/agent-memory-background.contract.test.ts:25-26,73 |
| Stop stands until the owner's next message; held requests end; new requests queued | manual 2.13, operator, design | src/hub.ts:3148-3245 (interrupt, settleCancelledInputs, ownerStop, liftOwnerStop, noticeOwnerStopped) |
| Revoke all ends collaboration requests waiting on its cards | manual | src/store.ts:2528 refuseHeldAgentRequest(..., "agent_access_blocked") |
| Agent trash, deleted files, drafts go through housekeeping candidates and Trash (bug 291) | operator (EN/KO), design 3.1 | src/housekeeping/collectors/agent-trash.ts:10-28, agent-file-trash.ts, agent-drafts.ts, shared.ts:117,126 |
| Engine requirement now OMO 5.1.79 + agent_tool_authority | manual, operator | src/engine/compat.json; src/engine/install.ts:199 |

## UI labels
60 labels cited in bold (EN and KO) are found verbatim in web/i18n or the Android string table (scratch/labels-check.txt). Three Korean labels were wrong in my first draft (할 수 있음, 지운 파일, 복원) and were replaced by the dictionary values (할 수 있는 일, 삭제한 파일 ({count}), 되살리기).

## Diagrams (renderer check and screenshots)
- Real `diagramParts` + vendored Marked on the docs (probes/diagram-probe*.ts.txt): base 4b0d0c0e manual.md had 1 malformed opener and 3 of 5 real diagrams rendering; now 0 malformed and 5 of 5 render in both manual.md and manual.ko.md (the sixth fence is the quoted example inside a ````markdown block and correctly stays source).
- Fixed: 2.13 fence opener with text after the language (both languages); 2.13 diagram had a cycle (agent<->inbox), rewritten acyclic (both languages); EN tool-permission diagram had two labels over 48 code points (shortened). These two diagrams showed as source before this change.
- Screenshots (owned headless Chrome, fresh profile under scratch, --mute-audio; Aside not used because the QA needs fixed 1280 and 390 widths and Aside would mean overriding a shared window): qa/{en,ko}-{tools,collab}-{1280,390}.png and qa/control-ko-211-390.png. The web app has no light/dark theme (0 dark rules in web/style.css), so one theme was captured. Diagrams, lists and bold labels render; the right-edge clipping at 390 px also appears on unchanged 2.11 text (control) and comes from the bare QA page without the app panel, not from these docs.

## Android dictionary
android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt gains screens.tool.name.thread_close / thread_archive (same EN/KO text as web/i18n/decisions.js). `./android/build.sh test` (heavy android slot, clean env): exit 0, BUILD SUCCESSFUL in 5m 33s; core 203 tests (1 skipped), app 644 tests (10 skipped, live tests without the fixture wrapper), 0 failures, 0 errors.

## Measurements
pre-android at=2026-12-05T11:23:07Z free_kib=70535964 fseventsd cpu=0.1 rss_kib=16032
post-android at=2026-12-05T11:30:50Z free_kib=70699632 fseventsd cpu=0.1 rss_kib=8960
