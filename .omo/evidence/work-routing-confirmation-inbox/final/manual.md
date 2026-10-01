# F3 Real Manual QA - Confirmation Inbox

Date: 2026-09-30
Worktree: `/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-acceptance`
Baseline: `8c93462c91ead5a8ffbb067b9597bcd21a12fd4f` plus the caller-frozen local maintenance/release delta
Overall verdict: **PASS for F3 manual surface QA**. This is not F2, Task11's independent gate, deployment approval, or physical-device authorization.

## Scope and execution summary

- Fresh web UI: task-owned headless Google Chrome over a fresh isolated gateway, at 1440x900 and 390x844 (also 375, 768, and 1280). Current served `web/app.js` SHA-256 is `506e48a9e1a0b24ce0be4cb04db4b3f0861e35dfe3c9dadb1e541ad9ded4f9c1`.
- Fresh native authority path: only `/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-integration/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo`; three explicit fixture-user `Allow once` choices; no policy broadening or fallback. Matching engine records exist for start, worker report, and publish.
- Fresh browser results: 20 successful core/layout/HTTP assertions before a bounded timeout in the later grouped-question phase; that partial run is used only for the completed assertions. A separate fresh state/reconnect run exited 0 with 17/17 assertions. The separate fresh actual-native/report run exited 0 with 10/10 assertions and no errors.
- REST: fresh `curl -i` GET and expired-resume POST both returned HTTP 200.
- Android visual surface: all 20 current Compose Canvas/Robolectric PNGs were opened and visually inspected. Current app XML contains 36 tests (6 AppModel + 25 Screens + 2 Attachments + 3 Reminder), zero failures/errors/skips. Current `GatewayLiveTest` contains one test executing 7 named API/socket scenarios, zero skipped. No unchanged suite was rerun.
- APK inspected only as an artifact: `android/app/build/outputs/apk/debug/app-debug.apk`, version manifest `0.7.0-beta.1` / code 3, SHA-256 `fde878385db0ed0a64836760e791b74b332e34bc828a615f9130fba4dce5781a`. No install or device action occurred.

## manualQa.surfaceEvidence

| Scenario id | Criterion reference | Surface | Exact invocation / action | Expected and observed | Verdict | artifactRefs |
|---|---|---|---|---|---|---|
| WEB-01 | Task8 badge/list independent of chat; pagination; open/close retention | Owned Chrome, real gateway HTTP/WS, 1440x900 | `ZGW_OMO_BIN=<approved> bun .omo/evidence/work-routing-confirmation-inbox/final/run-web-qa.ts`; navigate, observe badge 125 with 50 loaded, open, load 100 then 125, close/open | Global badge remained 125 while local pages grew 50 -> 100 -> 125; items remained after panel state changes. | PASS | A1, A2, A3 |
| WEB-02 | Task8 responsive 1440x900 and 390x844; long options; independent scroll | Owned Chrome UI | Same invocation; device metrics 1440x900 and 390x844; open/closed captures; long-option capture | `scrollWidth` equaled viewport; panel was 380 px desktop and full-width mobile; 15 long options wrapped without horizontal clipping; list scroll remained independent. | PASS | A1, A2 |
| WEB-03 | Task8 keyboard focus/close | Owned Chrome keyboard | Same invocation; open inbox, `Shift+Tab`, `Escape` | Focus stayed inside panel; Escape closed it and returned focus to `#toggle-inbox`. | PASS | A1 |
| WEB-04 | Task8 expired ordinary resume | Owned Chrome + real HTTP | Pick A; click `답변하고 이어가기` | Browser sent `mode:"resume"`, expectedRevision 1 and a submission ID; real POST returned 200. Fresh `curl -i` independently returned 200 and revision 2 / `command_pending`. | PASS | A1, A4 |
| WEB-05 | Task8 retry/duplicate prevention | Owned Chrome + controlled first HTTP response | Pick A; first answer controlled 500; click retry | First status 500, second real status 200, exact same submission ID `d1bcceff-c74c-4fbd-8e29-742612025354`; form stayed recoverable. | PASS | A1 |
| WEB-06 | Task8 actual 409 and revision reconfirmation | Owned Chrome + competing real HTTP + held incoming WS | Select old A; direct competing answer B returns 200; submit stale browser revision | Browser received actual 409 and showed reference-only conflict. Fresh state run proved old rendered payload blocked and new option C submitted only with revision 2. | PASS | A1, A5, A6 |
| WEB-07 | Task8 offline/reconnect behavior | Owned Chrome + controlled HTTP/WS server serving current assets | `bun .omo/evidence/work-routing-confirmation-inbox/final/offline-state-qa.mjs`; close socket, navigate while offline, reconnect | No history frame was sent offline (2 -> 2); reconnect reissued pending exact-report lookup; pagination ownership and chat rows stayed intact. | PASS | A5, A6 |
| WEB-08 | Task8 original-message navigation and shared submission lock | Fresh owned Chrome current assets + actual native decision | State invocation tests the shared lock; native invocation opens the live `zgw_work_start` inbox item and clicks `원문 보기` | Desktop side panel correctly remained open while the matching chat card received focus and `located` highlight. Reset retained the original card lock; later inbox decision stayed locked; socket error released the exact slot. | PASS | A5, A6, A10 |
| WEB-09 | Task15 live grouped answer through inbox | Prior owned Chrome, exact current web source identity | Retained `dynamic-qa` action: answer both required groups A/C with comment through inbox | Decision reached revision 4, status delivered, route `live_response`, with the complete grouped answer/comment. This row is explicitly **prior exact-source evidence**, not fresh. | PASS | A7, A16 |
| WEB-10 | Required permission is new-request-only | Fresh REST display plus prior exact-source browser action | Fresh `curl -i GET`; prior browser opened expired permission then clicked `새 승인 요청` | Fresh API exposed only `request_permission`/`recheck`. Prior exact-source UI showed only `새 승인 요청`, `현재 상황 확인`, `원문 보기` - no old Allow control - and emitted mode `request_permission`. | PASS | A4, A7, A16 |
| WEB-11 | Delivered/pending/review presentation | Owned Chrome current UI + current Compose images | Fresh web traces/captures; open `inbox-pending`, `inbox-conflict`, `inbox-replacement` | Pending cards, submitted/delivering counts, delivered removal, and review/conflict reference text were distinct and readable. Fresh state updates repainted same-revision counters. | PASS | A1, A5, A9 |
| WEB-12 | Task17 live replacement without reload | Prior owned Chrome actual worker/native flow, exact current web source identity | Retained worker replacement action log | Replacement request seq 76 appeared before old resolution seq 106 and was actionable without reload. This row is explicitly **prior exact-source evidence**. | PASS | A8, A16 |
| WEB-13 | Task20 report-only speech selection | Fresh owned Chrome + actual isolated native candidate | `ZGW_OMO_BIN=<approved> bun .../run-task20.ts`; enable speech; start one worker; explicitly Allow once for start/report/publish; release event latch | Native start/report/publish permissions each have matching request/session/correlation and engine `reply:"once"`; publish event seq 47; completion seq 50 names `report_event_seq:47`; TTS body exactly equals seq 47 text. | PASS | A10, A11, A12 |
| WEB-14 | Ordinary speech regression | Fresh owned Chrome + HTTP TTS | Same native run; send `ZGW_TEST_MAIN_PING ORDINARY_USER_SPEECH` after report turn | TTS selected exactly `ORDINARY_USER_SPEECH`, not the prior report. | PASS | A10 |
| AND-01 | Task9 required inbox visual states | Compose Canvas/Robolectric PNGs | Directly open all 20 files in `android/app/build/screenshots` | Pending, expired ordinary, expired permission/new request, conflict, error, offline, reconnect, replacement, long and scrolled-long states were legible and internally consistent; no horizontal clipping observed. | PASS | A9, A13 |
| AND-02 | Task9 narrow header/badge | Compose Canvas/Robolectric PNG | Open `chat-header-inbox.png` and `chat-inbox-badge.png` | 390dp header keeps model, inbox/badge, and speech controls on one line; badge is visible and not clipped. | PASS | A9 |
| AND-03 | Task9 click/revision/submission/reconnect/original wiring | Current Robolectric/Compose JUnit artifacts | Read current `AppModelTest.xml` and `ScreensTest.xml`; no rerun because no source/layout gap | 6 AppModel and 25 Screens tests, zero failures/errors/skips. Named tests cover revision binding, submission identity, real Compose answer click, duplicate chat/inbox identity, reconnect snapshot, offline retry, original navigation, focus/Escape, and long-scroll submit reachability. | PASS | A14 |
| AND-04 | Task10 actual Android API/socket integration | Current GatewayLiveTest artifact, not a physical device | Read `android/core/build/test-results/test/TEST-dev.zigmini.core.GatewayLiveTest.xml` | One test executed 7 named scenarios and reports `SKIPPED=0`: auth, list/paging, chat/memo, CAS/native resume, fresh permission, restart, revocation. | PASS | A15 |

## manualQa.adversarialCases

| Scenario id | Criterion reference | Adversarial class | Expected behavior | Verdict | artifactRefs |
|---|---|---|---|---|---|
| ADV-01 | Task8 failure QA | transient 500 | Preserve selection and retry with the same submission ID; no duplicate logical submission | PASS | A1 |
| ADV-02 | Task8 failure QA | concurrent stale revision / 409 | Preserve old choice only as reference; require reconfirmation against newest revision/options | PASS | A1, A5 |
| ADV-03 | Task8 failure QA | offline transport | Send no answer/history request while disconnected; disable action and resync on reconnect | PASS | A5 |
| ADV-04 | Task8 badge/pagination | partial local page vs global counters | Badge remains server-global while pages append and terminal updates overtake stale snapshots | PASS | A1, A5 |
| ADV-05 | Task8 accessibility/responsive | long CJK question, 15 options, narrow width | Wrap within viewport, preserve independent scroll and reachable actions | PASS | A2, A9 |
| ADV-06 | Task8 duplicate submit | chat and inbox represent the same action | One shared lock/submission identity; later representation cannot submit concurrently | PASS | A5, A14 |
| ADV-07 | Task8 reconnect | report history lookup races pagination/reconnect | Reissue named lookup only on current socket; never mutate chat or speak unrelated text | PASS | A5 |
| ADV-08 | Task7/8 permission | stale approval reuse | Expired permission exposes only fresh request/recheck; old approval cannot be submitted | PASS | A4, A7 |
| ADV-09 | Task7 native authority | fabricated/unmatched receipt | Delivered only after matching session/request/correlation engine receipt | PASS | A10, A11 |
| ADV-10 | Task20 speech | report-only completion after ordinary turn | Select exact `report_event_seq`; ordinary response still selects itself | PASS | A10 |
| ADV-11 | Task9 visual state | offline/error/conflict/replacement | Keep selected reference, visibly distinguish retry/reconfirm/new question, disable invalid action | PASS | A9, A14 |
| ADV-12 | Physical-device-only behavior | physical Android device, TalkBack, real IME | Not triggered because installation/device use was explicitly prohibited; Canvas/Robolectric evidence does not represent these surfaces. | not_applicable | A13 |
| ADV-13 | Production auth/model/pin | live profile/global settings mutation | Not triggered; all native/browser work used isolated fixture and task-owned profile, with no production mutation. | not_applicable | A17 |

## manualQa.artifactRefs

| id | kind | Description | Path |
|---|---|---|---|
| A1 | browser trace JSON | Fresh current-source layout, global paging, focus, expired resume, 500 retry, and actual 409; only completed assertions are used because its later grouped-question phase timed out | `.omo/evidence/work-routing-confirmation-inbox/final/traces/final-qa.json` |
| A2 | PNG set | Fresh viewed desktop/mobile responsive and long-option captures | `.omo/evidence/work-routing-confirmation-inbox/final/screenshots/{desktop-open-1440x900.png,final-390-open.png,mobile-long-options-390x844.png}` |
| A3 | action/run log | Exact fresh core browser invocation, including the bounded later-phase timeout | `.omo/evidence/work-routing-confirmation-inbox/final/traces/web-run.log` |
| A4 | HTTP transcript | Fresh `curl -i` GET list and POST expired resume with headers/bodies/status | `.omo/evidence/work-routing-confirmation-inbox/final/traces/curl-http.log` |
| A5 | browser trace JSON | Fresh current-source offline/reconnect, lock, conflict, exact-history and speech assertions; 17/17 pass | `.omo/evidence/work-routing-confirmation-inbox/final/traces/offline-state-qa.json` |
| A6 | PNG set | Fresh viewed conflict/reference and shared-lock captures | `.omo/evidence/work-routing-confirmation-inbox/final/screenshots/{socket-conflict-reference.png,reset-http-lock.png}` |
| A7 | prior exact-source browser trace | Retained actual grouped inbox answer and no-old-permission-reuse evidence; the later unrelated continuation error is not used | `.omo/evidence/work-routing-confirmation-inbox/final/traces/prior-exact-source-dynamic-qa.json` |
| A8 | prior exact-source native/browser trace | Retained actual worker replacement raw timeline and extracted seq ordering | `.omo/evidence/work-routing-confirmation-inbox/final/traces/{prior-exact-source-worker-replacement.json,prior-exact-source-worker-replacement-analysis.json}` |
| A9 | PNG set | Copies of all 20 current Android Compose captures, each opened during this QA | `.omo/evidence/work-routing-confirmation-inbox/final/screenshots/android-*.png` |
| A10 | fresh browser/native trace JSON | 10/10 actual candidate assertions, complete WS/HTTP timeline, exact report/TTS and empty errors | `.omo/evidence/work-routing-confirmation-inbox/final/traces/task20-qa.json` |
| A11 | matching engine receipts | Fresh native main and worker journals with asked/replied once pairs and actual report/publish tool results | `.omo/evidence/work-routing-confirmation-inbox/final/traces/zgw-contract-uY2hk4/sessions/{zgw-main.jsonl,zgw-work-d510e8e0d3c1b887542d3f3ac4c59d5716273e6ed1619af6e7aa8460562a1de7.jsonl}` |
| A12 | PNG | Fresh viewed actual report/publish browser result | `.omo/evidence/work-routing-confirmation-inbox/final/screenshots/task20-1440x900.png` |
| A13 | visual audit text | Explicit list of all 20 opened PNGs, findings, and Canvas/Robolectric limitation | `.omo/evidence/work-routing-confirmation-inbox/final/traces/android-artifact-audit.txt` |
| A14 | JUnit XML | Current AppModel and Screens click/revision/submission/focus/reconnect evidence | `android/app/build/test-results/testDebugUnitTest/{TEST-dev.zigmini.app.AppModelTest.xml,TEST-dev.zigmini.app.ScreensTest.xml}` |
| A15 | JUnit XML | Current seven-scenario Android API/socket execution, zero skipped | `android/core/build/test-results/test/TEST-dev.zigmini.core.GatewayLiveTest.xml` |
| A16 | source-identity audit | Current source, APK, web/Android screenshot, and copied prior-artifact SHA-256 values | `.omo/evidence/work-routing-confirmation-inbox/final/traces/source-hashes.txt` |
| A17 | cleanup audit | Task-owned profiles/processes removed; unrelated pre-existing temp root preserved | `.omo/evidence/work-routing-confirmation-inbox/final/traces/cleanup-audit.txt` |
| A18 | APK artifact | Staged APK inspected by hash only; no installation | `android/app/build/outputs/apk/debug/app-debug.apk` |

## Source identity and counts

Authoritative full values are in A16. Key values:

- `web/app.js`: `506e48a9e1a0b24ce0be4cb04db4b3f0861e35dfe3c9dadb1e541ad9ded4f9c1`
- `web/decisions.js`: `7bb821a536fcb3e7c743391b3b53e1f94cad6e644cdf7f7766188b9dc8cf2e87`
- `web/style.css`: `d8f74e00a961701cb56673d7aba8226992e39c49657afd9d468fcf8924f87631`
- `AppModel.kt`: `75a6c196f1049791d03be509cb40c6615d552bbb4e57e69e7a984abc5f60cb32`
- `Screens.kt`: `b982323ca87d28a05a9dd8f2063a9da044455868fc7b9a0109e50e5b6e5972c4`
- `Decisions.kt`: `2aec372007ea327ee28c4eb9256a8a681a2049094c34c4648550b438102e883a`
- `Protocol.kt`: `3e3cedf0647a4e61320556abc394b61832f2f9f83b9fef1c45a859cb48f09782`
- APK: `fde878385db0ed0a64836760e791b74b332e34bc828a615f9130fba4dce5781a`
- Fresh executions used in verdict: 20 completed core assertions, 17 state/reconnect assertions, 10 actual-native/report assertions, 2 successful `curl -i` requests.
- Current inspected Android artifacts: 20 PNGs; 36 app tests with zero failures/errors/skips; 7 named live API/socket scenarios with zero skipped.

## Residual limits

1. Android evidence is Compose Canvas/Robolectric and current JUnit/API/socket evidence, not physical-device, TalkBack, real IME, microphone, or installation QA.
2. Task11's Android live artifact proves real `GatewayApi`/`GatewaySocket` against the fixture, not a physical phone.
3. The first fresh combined browser driver timed out during grouped-question continuation after its 20 cited assertions had completed. No later assertion from that run is claimed. Grouped live inbox delivery and live worker replacement are reused only because current web product hashes exactly match their retained source; each is labeled prior.
4. Seeded REST rows prove display, paging, resume acceptance, and state presentation only. Native delivery authority comes from the separate fresh actual-candidate run and matching engine journals, not from seeded rows.
5. TTS QA verifies exact text selection/request, not audible synthesis quality.
6. Parent-supplied broad test/build results were not rerun as substitutes for manual QA. This report only cites current artifacts it independently opened/read.

## Cleanup

Parent cross-check: opened the 1440x900 desktop and 390x844 long-option
screenshots directly. Inbox cards and options wrap without horizontal overlap;
the mobile inbox fills its viewport and continues vertically. Parsed A5 contains
17 assertions, all passing. This cross-check does not claim a second browser run.

All task-owned Chrome profiles from successful and aborted runs were removed. Fresh gateway/bridge/native fixture roots were stopped by fixture teardown and archived evidence was retained under `final/traces`; no owned process remained. Two aborted-run browser profiles were found by the audit and explicitly removed. The unrelated pre-existing `zgw-contract-gateway-hot-reload-7sJxiR` temp root was preserved. No product file, production profile, native/vendor/global auth/model/pin, device, deployment, or commit was changed by this QA.
