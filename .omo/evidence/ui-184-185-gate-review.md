# 185 / 199 독립 최종 검토

- recommendation: **APPROVE — 185 / 199의 로컬 구현 범위만 승인합니다.**
- integrationSecurityStatus: **BLOCKED**. dev 통합, 커밋, push, 배포를 승인하지 않습니다.
- confidence: 높음. 지정한 화면, 소스, 실패 기록, 검사 영수증을 직접 확인했습니다. 통과한 검사와 화면 캡처를 다시 실행하지 않았습니다.
- implementationBlockers: 없음.
- 검토일: 2026-10-23. 기준: `55fd077a29e5084f84123f5c6cd498918d93a984`, 명령 3.
- 검토 작업본: `~/Developer/zigmini-ui-184-185-4848f076`.

## originalIntent / desiredOutcome

사용자는 정확히 두 문제를 고치려고 했습니다. 웹에서 이동 버튼이 마지막 안내와 일반 답변을 덮지 않아야 합니다(185). Android에서는 360dp, 글꼴 1.5배, 긴 모델명, 확인함 123건, 음성 사용 가능 조건에서도 모델을 선택할 수 있어야 합니다(199). 기존 한 줄 헤더, 모든 버튼, 접근성 이름과 동작을 유지해야 합니다.

184는 음성 버튼 잘림의 미확정 제보로 남겨야 합니다. 196–198, 200–201은 다른 작업입니다. 202는 발견 기록만 허용됩니다. 보안 실패와 구현 승인은 분리해야 합니다.

## userOutcomeReview / 요구사항 확인

| 기준 | 판단 | 직접 확인한 근거 |
| --- | --- | --- |
| C185-READ: 안내·일반 답변이 이동 버튼에 가리지 않음 | 충족 | `web/style.css:102`는 메시지 스크롤 영역 밖에 64px를 확보합니다. 버튼 34px와 오른쪽 위치 20px를 제외하면 10px가 남습니다. 지정한 웹 최종 PNG 12개를 모두 직접 열었습니다. 320/390/1440, 두 OS 색상 선호에서 본문과 버튼이 분리됩니다. |
| C185-ACTION: 기존 이동·읽지 않음·키보드 동작 유지 | 충족 | `web-185/browser-report.json`과 `test/fixtures/scroll-nav-browser.mjs:80-137`. 실제 이전/다음 클릭, 합성 socket 입력, unread 출현, 더블클릭으로 맨 아래 이동 및 unread 해제, 키보드 focus가 기록돼 있습니다. 이벤트를 동작 전에 구독합니다. CSS 외 제품 웹 동작 변경은 없습니다. |
| C199-WIDTH: 동일한 360dp 입력에서 모델 선택 복구 | 충족 | `Screens.kt:725-751`. 확인함·음성·모델 최소 폭을 먼저 예약하고 앞 상태 그룹의 최대 폭을 제한합니다. 원본/수정 360dp 기본·확대글꼴 PNG와 두 확대글꼴 crop을 직접 대조했습니다. 원본 확대글꼴에서 없던 모델 버튼이 수정본에서 복구됩니다. 메뉴 PNG와 선택 후 XML도 일치합니다. |
| C199-PRESERVE: 한 줄·모든 컨트롤·동작·접근성 유지 | 충족 | `HeaderLayoutTest.kt:62-145`, `android-184/fixed-test.xml`, native QA와 원본 native XML. 화면 안 경계, 겹침, 최소 컨트롤 크기, 선택·음성·확인함·상태·연결·버전 동작을 확인했습니다. 상태 문구는 시각적으로 줄지만 native text와 연결/버전 actions는 유지됩니다. 모델의 전체 이름도 native tree와 메뉴에 남습니다. |
| CSCOPE: 두 수정만 수행, 184와 다른 작업 구분 | 충족 | 실제 diff의 제품 변경은 CSS 한 선언과 Android 헤더 측정/말줄임 및 인접 helper입니다. debug fixture는 `ZigApp`에 합성 상태만 줍니다. 설정·알림·작업 상태 내용·엔진·버전은 바꾸지 않았습니다. CHANGELOG와 184/199/202 문서의 구분도 확인했습니다. |
| CREGRESSION: 실제 회귀와 소스 변이 방어 | 충족 | 원본 JUnit은 모델 표시와 선택에서 2건 실패합니다. 최종 runtime JUnit은 7/7입니다. 웹 영수증의 24개 변이 원문을 현재 CSS 각 줄과 대조했고 모두 일치했습니다. gutter 변이 2개도 포함합니다. Android는 실제 compiled-source 후보 14개를 모두 죽였고 기존 mutator가 설명하는 동등 inline-marker store 2개만 제외했습니다. |
| CEVIDENCE: 실제 화면·실패 보존·공개 증거 무결성 | 충족 | 지정한 웹 12개, native 전체 10개와 원본/수정 crop을 직접 열었습니다. 첫 실패·중단 기록을 확인했습니다. 원본 native 18개와 공개 JSON을 별도 읽기 전용 검증으로 대조했습니다. SHA-256 18/18, 노드 671/671, 계약 필드 전부 동일합니다. |
| CCLEANUP: 소유 자원 정리 | 기록상 충족 | 두 QA의 cleanup 기록, capture script, 웹 finally 정리를 확인했습니다. SDK/AVD/adb와 browser/server의 소유 범위를 구분합니다. 과거 종료 상태를 새 실행으로 재현하지 않았습니다. 검토자는 서버·에뮬레이터·브라우저를 시작하지 않았습니다. |

경로를 줄여 쓴 `Screens.kt`는 `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt`입니다. 아래의 `web-185/`와 `android-184/`는 모두 `.omo/evidence/ui-184-185/` 아래입니다.

## 코드 검토와 remove-ai-slops / programming 확인

두 skill의 실제 SKILL.md와 TypeScript reference를 읽고, 이번 diff의 제품 코드·테스트·fixture를 직접 검토했습니다. 별도 리뷰 패널은 만들지 않았습니다. 이 절이 이번 단일 검토의 코드 리뷰 보고서이기도 합니다.

- 과도한/쓸모없는 테스트, 삭제만 확인하는 테스트, 요청한 제거만 확인하는 테스트, 자기 자신과 비교하는 테스트, 문서·프롬프트 문구 고정 테스트는 추가되지 않았습니다.
- Android allocation guard는 수식과 가까운 단위 검사입니다. 이것만으로 UI를 승인하지 않았습니다. 원본 실패, 실제 Compose 경계·동작 검사, 원본/수정 APK 화면과 native actions가 독립적인 근거입니다. optional model/voice, 재연결 문구, 경계값과 null 분기도 확인합니다.
- 웹 guard는 기존 CSS guard 구조를 재사용합니다. 새 경계 검사는 64라는 값만 고정하지 않고 메시지 여백과 버튼 점유 폭을 비교합니다. CSS parser는 기존 코드입니다. 이번 제품 코드에 새 parsing/normalization 계층은 없습니다. 단위 guard만으로 브라우저 배치를 보증하지 않고 실제 화면과 geometry 영수증을 함께 확인했습니다.
- `headerLeadMaxWidth`는 제품 호출 한 곳을 위한 작은 추출이며 6개 인자를 받습니다. 유지보수 부담은 작지만 존재합니다. 기존 compiled-source mutation seam으로 실제 allocation을 검사하는 목적이 분명합니다. 일반화 계층이나 추가 의존성은 만들지 않았습니다. 별도 refactor를 승인 조건으로 요구하지 않습니다.
- 기존 큰 `Screens.kt` 파일은 skill의 크기 기준상 주의점입니다. 이번 목표는 두 UI 수정입니다. 기존 파일 분할은 범위 밖 NOTE이며 차단 사유가 아닙니다.
- mock으로 UI를 대체하지 않습니다. debug fixture는 실제 `ZigApp`과 실제 header callback으로 상태를 바꿉니다. 웹 fixture는 기존 isolated gateway harness와 synthetic provider를 사용합니다. 실제 모델 호출은 없습니다.
- fixed sleep이나 통과할 때까지 retry를 추가하지 않았습니다. 브라우저는 scrollend/MutationObserver와 bounded timeout을 사용합니다. Android 캡처는 native idle을 사용합니다. 700ms는 version long-press 제스처 자체입니다.
- 보안 규칙·allowlist·scanner·제품 assertion을 통과에 맞춰 바꾼 diff는 없습니다. 첫 fixed-test의 좌표 수정은 아이콘 내부 경계가 아니라 실제 semantic control 경계를 측정하게 한 수정입니다. 최소 폭 조건과 화면/겹침 조건은 유지돼 있습니다.

기존에 별도 code-review 보고서나 notepad 경로는 입력으로 제공되지 않았습니다. 단일 reviewer 지시 아래 이 보고서가 코드 검토와 gate 검토를 함께 기록합니다. 누락된 선행 리뷰가 있었다고 가정하거나 그 승인을 대신 인용하지 않았습니다.

## 보안 / 통합 blockers

아래 두 건은 **dev 통합 차단**입니다. 185/199 구현 결함으로 분류하지 않으며, 이번 UI 범위에서 수정을 요구하지 않습니다.

1. violatedCriterion: **CSEC-HISTORY — 전체 원격 refs 이력 검사 통과**
   - observation: `+refs/*:refs/*` mirror 149 refs의 기존 Git-object 검사가 14,922건으로 실패했습니다. ordinary clone의 적은 refs 결과로 대체할 수 없습니다.
   - evidencePointer: `.omo/evidence/ui-184-185/security-evidence.md`의 Full remote history, `.omo/evidence/ui-184-185/security-fixed.log:67-83` (`FINAL_EXIT=1`).
2. violatedCriterion: **CSEC-PAYLOAD — 전체 제출 artifact 검사 통과**
   - observation: 5,448개 입력에 대한 CLI가 기존 24개 파일의 home-path 74건으로 실패했습니다. 변경 파일과 새 APK에는 finding이 없습니다. 그래도 전체 제출 보안 gate는 실패입니다.
   - evidencePointer: `.omo/evidence/ui-184-185/submission-security.json:1-24`, `.omo/evidence/ui-184-185/security-evidence.md`의 Artifact gate, `submission-files.txt`.

`submission-files.txt`가 현재 indexed 파일을 모두 포함하는지, finding 74건이 변경 파일에 속하지 않는지, 두 APK가 입력 목록에 있는지를 읽기 전용 검증으로 확인했습니다. PNG/APK가 text-pass skipped 목록에 있다는 사실을 전체 scan 제외로 해석하지 않았습니다. `scripts/secret-scan.ts:267-269`는 전체 목록을 다시 `scanPrivateFiles`로 보냅니다. `scripts/private-strings.ts:161-177`는 ZIP/APK entry, DEX, binary strings를 검사합니다. 이 경로의 scanner diff는 없습니다.

공개 native JSON은 UI assertion을 바꾸지 않습니다. 노드별 bounds/text/content-desc와 clickable/long-clickable/enabled/focusable/focused/checkable/checked/selected/scrollable 및 class/index/resource-id를 모두 원본과 대조했습니다. 제외된 비밀번호 여부 값은 전부 false였고 hint는 비어 있었습니다. raw XML 18개는 삭제하지 않았습니다. 이 증거 투영을 전체 보안 통과라고 부르지 않습니다.

## 검사 영수증과 동일성

- `test-all.log:3005-3015`: typecheck 후 unit 2,434 pass / 1 fail, 최종 exit 1. 이 실행을 전체 성공으로 재표기하지 않습니다.
- `security-fixed.log:1-4,75-83`: 수정된 제안 payload의 tracked-file 검사는 pass, mirror 검사는 fail입니다.
- `contract.log:295-300`: 별도 unchanged-source contracts 132/132, exit 0.
- `android-all.log:347-350`: 전체 Android test/build 성공, exit 0.
- `android-184/fixed-test.xml`: runtime 7/7. `original-test.xml`, `fixed-first-test.xml`, `mutation-first-failure.xml`의 실패도 보존돼 있습니다.
- 웹 mutation seed `48631686`: 24/24, survivors 0. Android seed `1756047877`: behavioral 14/14, equivalent 2, survivors 0.
- 실제 build output APK와 캡처에 사용한 `android-184/fixed.apk`의 SHA-256을 다시 계산했습니다. 둘 다 `7a31db6e04bb03328e46ea766255fa4feee82b1fe12b16f051c67a1537c3125f`입니다.
- `git diff --check`는 exit 0입니다. 통과한 suite와 UI는 재실행/재캡처하지 않았습니다.
- `test-log-format.md`: 표시 label에서 Q가 ~로 바뀐 제약을 확인했습니다. 원래 test name의 정확한 사본으로 쓰지 않았습니다. counts, exit code, JUnit을 사용했습니다.

## 직접 연 화면과 확인한 artifact paths

웹 최종 12개:
- `web-185/notice-320-light.png`, `notice-320-dark.png`, `notice-390-light.png`, `notice-390-dark.png`, `notice-1440-light.png`, `notice-1440-dark.png`.
- `web-185/message-320-light.png`, `message-320-dark.png`, `message-390-light.png`, `message-390-dark.png`, `message-1440-light.png`, `message-1440-dark.png`.

Android 전체 10개:
- `android-184/original-font-1.0.png`, `original-font-1.5.png`, `fixed-font-1.0.png`, `fixed-font-1.5.png`.
- `android-184/original-360-font-1.0.png`, `original-360-font-1.5.png`, `fixed-360-font-1.0.png`, `fixed-360-font-1.5.png`.
- `android-184/fixed-360-voice-on.png`, `fixed-360-model-menu.png`.

추가 직접 연 이미지: `web-185/before-390.png`, `android-184/original-360-header-1.5.png`, `fixed-360-header-1.5.png`, `tps-large-header.png`.

읽거나 검증한 나머지 주요 경로:
- `review-input.md`, `plan.md`, `command-2.md`, `command-3.md`, `security-evidence.md`, `test-log-format.md`, `test-all.log`, `contract.log`, `android-all.log`, `security-fixed.log`, `submission-security.json`, `submission-files.txt`.
- `web-185/qa.md`, `reproduction.md`, `browser-report.json`, `first-start-failure.md`, `first-browser-failure.md`, `mutation/2026-10-23T101555.363Z-chat-overflow-web-seed48631686.json`.
- `android-184/native-qa.md`, `reproduction.md`, `verification.md`, `handoff.md`, `capture.sh`, 세 실패 JUnit과 최종 JUnit, mutation receipt, `native-public.json`, 원본 native XML 18개의 계약 필드와 해시, `fixed.apk`, 실제 APK build output.
- 제품/테스트/fixture diff 전체, `Screens.kt` 주변 header/model 코드, 기존 `WorkStatusLayoutGuardTest.kt`의 `CodeMutator` 동등 변이 판정, `web/style.css` 주변 배치, 두 DESIGN, CHANGELOG, patch notes, 기존 scanner 경로.

## Notes / exact evidence gaps

- `docs/patch-notes-next.md:155,563`의 “현재 제출 파일 보안검사는 통과”는 tracked-file 검사 pass를 가리키지만 전체 artifact CLI pass로 읽힐 수 있습니다. 정확한 전체 상태는 `security-evidence.md`처럼 tracked-file PASS / artifact CLI FAIL / full-history FAIL입니다. 문서 전체에서 보안 차단을 유지하고 있으므로 구현 차단으로 분류하지 않았습니다. 최종 인계에서는 세 검사를 반드시 구분해야 합니다.
- notice 6개의 개별 geometry 수치는 최종 `browser-report.json`에 다시 들어 있지 않습니다. 해당 JSON은 앞선 matrix의 PNG를 재사용했다고 명시합니다. `first-browser-failure.md`의 완료 기록과 직접 연 6개 PNG가 근거입니다. notice 수치까지 최종 JSON에 있다고 주장하지 않습니다.
- 실제 OS 선호 두 조건에서 앱은 기존 dark 색상입니다. 새 light theme 검증이라고 부르지 않습니다.
- 184 원래 음성 잘림은 여전히 미확정입니다. 이 수정의 완료 항목이 아닙니다.
- 과거 cleanup 실행의 종료를 새로 재현하지 않았습니다. 해당 기록과 teardown 코드를 감사했습니다.
- 이 세션에는 JS eval 도구가 없어 toolkit status의 currentAttemptDir를 조회하지 못했습니다. 지정한 fallback으로 이 gate report를 `.omo/evidence/ui-184-185-gate-review.md`에 기록합니다.

## 최종 결론

185와 199의 사용자 결과와 요구된 증거 계약은 충족합니다. **범위 구현 APPROVE, dev 통합 및 전체 보안 BLOCKED**입니다. 기존 보안 실패 두 건은 면제하지 않습니다. 소스·문서·테스트 수정, 커밋, 브랜치 변경, 배포, 폰 조작은 수행하지 않았습니다. 검토자가 쓴 파일은 이 보고서 하나입니다.

## 2026-10-23 동일 검토자 문서 후속 확인

**문서 표현 관련 NOTE는 해결됐습니다.** 아래 내용은 같은 검토자가 반환했고 부모가 보존했습니다.

`docs/patch-notes-next.md:47-51,153-155,561-563`을 확인했습니다. 185·199의 표와 본문은 로컬 수정 완료·dev 통합 보류로 일치하며, 기존 범위 APPROVE 보고서를 참조합니다. 보안 결과도 명확히 구분합니다.

- tracked-file 검사: **PASS**
- 전체 제출 CLI: **74건 FAIL**
- 전체 원격 이력: **14,922건 FAIL**

범위 구현 **APPROVE**와 전체 통합 **BLOCKED**를 유지합니다. 184는 **미확정**입니다. 병합·배포 승인이 아닙니다.

이번 확인은 수정된 문단과 기존 보고서에 한정했습니다. 테스트·캡처를 반복하지 않았으며 검토자는 파일을 수정하지 않았습니다.
