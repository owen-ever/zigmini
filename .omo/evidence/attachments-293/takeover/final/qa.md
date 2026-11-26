# F3. 첨부 기능 293 실제 수동 QA (독립 검증자)

세 차례 실행했습니다. **3차(현재 판정)**는 `f6b1bd9a85306b5b59401146d0597083aebcc6bd`(D5·D6 수정), 2차는 `b2429ba75399b38b55ca9c884de30292d08a8241`(D1-D4 수정·Revoke), 1차는 `9975f987463f22419c863fde89b8de4274734f24`입니다. 이전 기록은 그대로 남겼고, Q 표와 결함 대장은 3차 결과로 갱신했습니다.

## 3차 실행 (f6b1bd9a) — D5·D6 재검증과 스모크

- 트리 HEAD `f6b1bd9a`(시작·종료 동일). 검토 파일 9개(web/attachments.js, web/style.css, web/i18n/attachments.js, src/attachments/service.ts, host/document-reader/DocumentRead.swift, assets/document-reader/manifest.json, runtime/{browser-world,world,model}.ts)의 sha256이 검토 중 바뀌지 않았고, 제품·시험 경로는 `git status`에서 깨끗했습니다(다른 작업이 만든 `test/fixtures/engine/*/evidence` 미추적 시드 파일은 제외, CONFIRMED). 검증자 경로 PI_PROVIDER=`anthropic-subscription`, PI_MODEL=`claude-fable-5-1`(eval, CONFIRMED).
- 격리 게이트웨이 `http://127.0.0.1:50166`(`final/qa/run3-f6b1bd9a/state.json`), `/api/health` 200·omo ready. 선택기 루트 `host-selector-Jwy6E4`. 입력은 2차와 같고 `four.pdf`는 이번 코퍼스의 `all.pdf`(sha256 `03dac7e0…f747`). 브라우저는 `aside repl`(1순위), 제 탭만 열고 닫음. 증거 폴더 `final/qa/run3-f6b1bd9a/`, 공급자 기록 `runtime/model-logs/host-selector-Jwy6E4-ocr.json`. (덧붙임, 버그 405: 이 공급자 기록은 QA worktree에만 있었고 커밋되지 않았습니다. 지금은 보통 시험이 이 폴더에 쓰지 않고, QA에서 `ZGW_TEST_EVIDENCE_DIR=.omo/evidence/attachments-293/runtime`을 주면 같은 `model-logs` 폴더에 씁니다.)

| 항목 | 관찰 결과 | 증거 |
| --- | --- | --- |
| D5 폰 390x844, 칩 4개 + 긴 목록 | light·dark 모두: 메뉴 top 8px, 높이 309.5px(`--menu-room` 309.5px, `--menu-lift` 417.5px), 제목 "FILES ON THIS MAC"·"Close file picker"·검색 입력이 모두 뷰포트 안. 루트 11행(목록 scrollHeight 320 / clientHeight 204)과 `many/` 50행(1450 / 174) 모두 메뉴 안에서 스크롤되고 ArrowUp으로 row-50이 목록 안에 보임(scrollTop 1276.5). 메뉴 하단 317.5 < 트레이 상단 323.5, 칩 4개와 4개 제한 알림은 덮이지 않음. 칩을 모두 지운 뒤에도 메뉴는 화면 안(top 339; 제한 알림이 남아 있어 lift 36px — 알림 위로 띄운 정상 동작). **해결 CONFIRMED** | `run3-f6b1bd9a/D5-phone.out` (`D5_light_rootHeaderOnScreen`, `D5_light_manyHeaderOnScreen`, `D5_light_listScrollsInside`, dark 동일), `D5-phone-light-many-4chips-bottom.png`, `D5-phone-light-root-4chips.png`, `D5-phone-dark-*.png` |
| D6 OCR 경로의 쪽 텍스트 1회 | `four.pdf` Ready(1.5초) → `T11_SCRIPT {}` → 실제 `zgw_attachment_read(view=text)` 결과: `originalSha256` = 원본(CONFIRMED), coverage 4/4, 블록 `[page 1..4: ocr-text]` 각 1회. 1쪽 블록 = `[Page 1 native] NATIVE ORCHID 742 / [Page 1 OCR] (빈 줄)` → "NATIVE ORCHID 742" **정확히 1회**; 3쪽 블록 = `[Page 3 native] NATIVE HEADER 829 / [Page 3 OCR] BLUE ORCHID SEVEN / 파란 하늘 문서 확인` → 헤더 1회 + 스캔 본문; 2쪽 텍스트는 1쪽에 없음. (2쪽·3쪽에 같은 스캔 본문이 있는 것은 픽스처의 '혼합 쪽' 설계) **해결 CONFIRMED** | `run3-f6b1bd9a/D6-smoke.out`, `runtime/model-logs/host-selector-Jwy6E4-ocr.json`(요청 3번째, 2026-11-09T20:11:44+09:00) |
| 스모크: `@` 선택 → 전송 → Revoke | `@보고서` Tab 직후 입력창 비고 칩 1개 → Ready → 전송 뒤 트레이·입력창 비움, Retry 없음 → 보낸 칩의 `Revoke`(확인 문구 동일, 스텁 승인) → `.revoked`, "TXT · 22 B · Text · Unavailable", 전달 메모 + 경고, 링크·버튼 제거, `/download` 410 `attachment_revoked`, 상태 `revoked`. **통과** | `run3-f6b1bd9a/D6-smoke.out` (`smokeSendClearsTray`, `smokeRevokeUnavailable`, `smokeRevokedDownload410`), `D6-smoke-smoke-revoked.png` |

- `D5-phone.out`의 `D5_light_noChipsMenuOnScreen`·`D5_dark_noChipsMenuOnScreen`이 false인 것은 제 점검식의 기대값(lift 0px) 오류입니다. 그때 제한 알림이 남아 있어 메뉴는 알림 위 top 339에 화면 안으로 떠 있었고 제목·닫기 버튼도 보였으므로 제품 결함이 아닙니다(CONFIRMED).
- **D7 (관찰, 낮음, CONFIRMED)** 4개 제한 알림은 칩을 모두 지워도 남습니다. 측정: 칩 0개에서 `#document-note`가 표시 중(top 705, `--menu-lift` 36px; `web/style.css:20`의 `.host-file-status:empty`면 숨겨지므로 내용이 있는 상태). 코드: `web/attachments.js:234`가 알림을 넣고, 칩 제거 경로 `forget()`(`web/attachments.js:193`)은 그 칩의 오류 문구와 같을 때만 지웁니다. 알림 문구 자체는 이 시점에 캡처하지 않았습니다. 요청 범위 밖의 작은 표시 문제라 막지 않고 보고만 합니다.
- 정리(3차): 게이트웨이(pid 91095)·픽스처 모델·browser-world 종료(`GATEWAY_EXIT=0`, `/tmp/zgw-heavy.lock` 해제, `ps`에 없음). `host-selector-Jwy6E4` → `~/.Trash`(로그 SELECTOR_TRASH, CONFIRMED); `zgw-contract-GRECUm`·`attachment-corpus-…`는 `$TMPDIR`에서 사라짐(CONFIRMED, 목적지 `~/.Trash`는 하네스 코드 기준 GUESS). Aside 탭 14개 모두 사용자 탭, 제 탭 0개. `~/.zigmini`는 `heavy-slots`만 변경(0개 남음), `data/` 미접근. swap 1933.5/3072 MiB, 디스크 여유 43 GiB. `run3-f6b1bd9a/gateway.err`의 명령 echo 1줄을 `~`로 치환.
- 보안 검사: 이 문서와 `verification/f3.json`에 있던 이메일 형태의 시험 값 2곳을 값 없이 서술형으로 바꿨습니다(검사 규칙은 건드리지 않음). `bin/zigmini scan <트리> --scope all` 결과는 종료 코드 0, 걸린 규칙 없음, 0건입니다(`verification/f3.json`의 `security_scan`, CONFIRMED).
- **결론(소유자 확인 단계)**: 3차 변경은 메뉴 높이 제한(`--menu-room`)과 OCR 중복 제거뿐이며 키 처리·조합 처리 코드는 그대로입니다. 따라서 2차에서 적은 그대로, 사람이 다시 확인할 단계는 **`t11-channels/ime-test-steps.md` 5번 하나**입니다(조합을 끝낸 뒤 Enter 한 번 더 → `보고서.txt` 칩 생성과 입력창의 `@보고서` 삭제가 깨끗한지). 외관 확인은 여전히 유효합니다.

## 공통 사항

- 검증자 경로: PI_PROVIDER=`anthropic-subscription`, PI_MODEL=`claude-fable-5-1` (세 차례 모두 프로세스 환경에서 eval로 확인, CONFIRMED). 유료·실제 모델 호출 없음.
- 실행 표면: `test/fixtures/attachments/runtime/browser-world.ts`(route `ocr`)를 `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 3600 bun test/fixtures/attachments/runtime/browser-world.ts <stop> <state>`로 띄웠습니다. 공용 잠금 `/tmp/zgw-heavy.lock`을 잡고 한 번에 하나만 실행했고, 정지 파일로 끝냈습니다.
- 공급자 모드 표기: **F = fixture-provider** (공급자 답변만 각본 `runtime/model.ts`; 엔진·네이티브 선택기·문서 읽기 도구·HTTP/WS/UI는 실제), **N = 네이티브/단위 시험 증거**(공급자 없음), **R = real-provider**. 의미(semantic) 응답 증명은 F에서 불가능하며 화면의 "T11_TURN_END"는 픽스처 각본입니다. **real-provider Q03은 세 차례 모두 실행하지 않았습니다(NOT RUN)** — 실제 모델 호출 허가 없음.
- 브라우저: 1순위 `aside repl`(Aside CLI 1.26.906.1630)만 사용. 제가 `openTab`으로 연 탭만 쓰고 흐름마다 `closeTab`으로 닫았습니다. 하위 순위 엔진은 쓰지 않았습니다. 뷰포트 1440x1000·390x844, `emulateMedia` light·dark. `web/style.css`에 `prefers-color-scheme` 규칙이 없어 두 스킴의 팔레트는 같습니다(CONFIRMED).
- 홈 경로는 `~`로 씁니다. 운영 홈 `~/.zigmini`는 허용된 `heavy-slots` 폴더 외에 바뀐 최상위 항목이 없고, `~/.zigmini/data`는 열지 않았습니다(세 차례 모두 `find -newer`, CONFIRMED).

## 2차 실행 (b2429ba7) — 수정 확인

- 트리 HEAD `b2429ba7`(시작·종료 동일). 검토 파일 15개(web/attachments.js, web/i18n/attachments.js, web/style.css, web/index.html, web/app.js, host/document-reader/{HostSelector,DocumentRead,Protocol}.swift, src/attachments/{host-selector,service,api}.ts, src/hub.ts, runtime/{browser-world,world,model}.ts)의 sha256이 검토 중 바뀌지 않았습니다(CONFIRMED). 작업 트리에는 다른 노드가 고친 시험 픽스처 4개(`test/fixtures/attachments/api/mutation-run.ts`, `documents/native-harness.ts`, `documents/pdf-budget-mutant.ts`, `documents/read-ocr-mutant.ts`)가 있었고, browser-world 실행 경로가 가져오지 않는 파일입니다(grep, CONFIRMED).
- 격리 게이트웨이 `http://127.0.0.1:65398` (`final/qa/run2-b2429ba7/state.json`), `/api/health` 200·omo ready. 선택기 루트 `host-selector-q6Upcd`. 추가 입력: 1차와 같은 파일에 더해 세계가 만든 코퍼스의 4쪽 PDF(`all.pdf`: 본문 텍스트·스캔·혼합·빈 쪽)를 `four.pdf`로 복사(sha256 `f0c36c79…dd75`).
- 증거 폴더: `final/qa/run2-b2429ba7/` (스크립트 `*.js`, 출력 `*.out`, 캡처 `*.png`, `gateway.log`, `gateway.err`, `state.json`). 공급자 요청 기록: `.omo/evidence/attachments-293/runtime/model-logs/host-selector-q6Upcd-ocr.json`.

| 재검증 항목 | 관찰 결과 | 증거 |
| --- | --- | --- |
| D1 거부 유형 사유 | `photo.jpg`, `archive.zip` 행 라벨이 "Unsupported file type"로 바뀜(`documents.entry.unsupported`). 게이트웨이 미지원 문구는 더 안 나옴. **해결 CONFIRMED** | `run2-b2429ba7/A-d-light.out` `D1_refusedRowLabel`, `A-d-light-D1-refused-label.png` |
| D2 `@폴더` + Enter | `@many` Enter → 폴더 50행이 필터 없이 뜨고, 검색 입력은 비고, 입력창에는 `@`만 남음(`Next 50`·`Parent` 표시). 이어서 `row-5`를 치면 입력창 `@row-5`, 검색 입력 `row-5`, 폴더 안 결과 10행(row-50..59). 폴더 안에서 검색어를 친 뒤 `Parent`를 눌러도 검색어가 비워짐. Escape는 `@row-5` 초안 유지. **해결 CONFIRMED** | `A-d-light.out` `D2_enterFolderClearsQuery`, `D2_laterTypingSearchesInside`, `parentConsumesQuery`; `A-d-light-D2-folder-after-enter.png`, `A-d-light-D2-typed-inside-folder.png` |
| D3 메뉴가 트레이·알림을 덮음 | 4칩 + 5번째 거부 상태에서 메뉴 하단이 트레이 상단 위에 놓임: 데스크톱 light 메뉴 562.5-697.5 / 트레이 703.5-887 / 알림 895-923, `--menu-lift` 227.5px; 데스크톱 dark 동일; 폰 light·dark 메뉴 182.5-317.5 / 트레이 323.5-697 / 알림 705-733, lift 417.5px. `elementFromPoint`로 칩 4개·알림 모두 메뉴에 덮이지 않음. 칩이 없으면 lift 0px. **요청 사례 해결 CONFIRMED** (단 D5 참고) | `B-d-light-revoke.out` `D3_menuAboveTrayAndNotice`, `liftZeroWithoutChips`; `C-phone-lift.out` `D3_phone_light_*`, `D3_phone_dark_*`, `D3_desktop_dark_*`; `B-d-light-revoke-D3-menu-lifted-over-4chips.png`, `C-phone-lift-phone-light-menu-lifted.png`, `C-phone-lift-phone-dark-menu-lifted.png`, `C-phone-lift-desktop-dark-menu-lifted.png` |
| 선택 시점 치환(choose-time) · Q04 검색어 치환 | `초안 @보고서` Tab 직후(영수증 전, 칩 상태 "Selecting") 입력창 값이 `초안 `. 선택 직후 바로 `@qa`를 쳐도 1.5초 뒤 값 `@qa`·메뉴 열림·`qa report.txt` 1행 → 1차 D4 경합 재현 안 됨. **CONFIRMED** | `A-d-light.out` `Q04_queryReplacedAtChooseTime`, `D4_newSelectorSurvivesReceipt` |
| 선택 중 칩 제거 | `keep.txt`가 "9 B · Selecting"일 때 × → 2.5초 뒤에도 칩 없음(부활 없음), 알림 없음. 이어 보낸 메시지의 문서는 `보고서.txt` 1건뿐. **CONFIRMED** | `A-d-light.out` `removeChipDuringSelectionStaysRemoved`, `sendAfterRemoveDuringSelectionHasOnlyRemaining` |
| 전송 파일의 Revoke | 보낸 메시지 칩에 `Revoke` 버튼(aria-label "Revoke 보고서.txt"). 확인 문구(기록): "Revoke 보고서.txt? The agent can no longer read it and it can no longer be downloaded. What was already read, downloaded copies and anything made from the file stay as they are." 확인을 취소(confirm=false)하면 행이 그대로(링크·버튼 유지). 승인하면 행이 `.document-chip.revoked`가 되고 메타 "TXT · 22 B · Text · Unavailable", 링크·버튼 제거, 전달 메모 + 경고: "The agent had already received the file. Revoked. Not taken back: what the agent already read, downloaded copies, outputs made from the file, and copies already handed to collaborating agents." 이후 `/download` 410 `attachment_revoked`, 상태 API state `revoked`. **CONFIRMED**. 참고: Aside 환경은 네이티브 `confirm`을 자동 응답해 대화상자 이벤트를 잡을 수 없어(`page.on('dialog')` 미발화, 첫 클릭이 바로 회수됨 = `B2-*.out`), 취소/승인 두 경로는 페이지 안 `window.confirm` 스텁으로 답을 바꿔 검증했습니다. 제품 코드는 `documentActions.confirm → globalThis.confirm(text)`를 호출 시점에 읽으므로 같은 경로입니다. 네이티브 대화상자 자체의 외관은 캡처하지 못했습니다 | `B3-d-light-revoke.out` `revokeDismissKeepsRow`, `confirmTextStatesCaveat`, `revokeAcceptShowsUnavailableAndCaveat`, `deliveryNoteShown`, `revokedDownloadRefusedOtherGrantServed`; `B3-d-light-revoke-revoked-row-live.png` |
| 새로고침 뒤 권한별 Unavailable | 같은 `보고서.txt`를 메시지 C·D·E에 각각 보냄. C·D 회수 뒤 새로고침: C·D 행은 "Unavailable" + 경고(전달 메모 없음)·링크·버튼 없음, C의 `qa report.txt`와 E의 `보고서.txt`·`qa report.txt`는 링크·`Revoke` 유지. E의 다운로드 200(본문 `T11_BROWSER_KO 한글`). **CONFIRMED** (서버 `withGrantState`가 메시지별 `grantRevoked`를 붙임) | `B3-d-light-revoke.out` `reloadShowsUnavailablePerGrant`, `otherRowsUnaffectedLive`; `B3-d-light-revoke-revoked-after-reload.png` |
| 4쪽 PDF 실제 읽기 경로 | `four.pdf` 선택 → 1.3초 만에 "PDF · 26937 B · Ready · OCR text". `T11_SCRIPT {}` 전송 → 각본 공급자가 `zgw_attachment_read(view=text)` 호출 → 다음 요청의 **실제 도구 결과**: `originalSha256` = 원본 sha256(CONFIRMED), `truncated:false`, `coverage.totalPages 4`, pages 1..4 각 1개, 본문에 `[page 1: ocr-text]`…`[page 4: ocr-text]`가 순서대로 한 번씩. 2쪽 OCR 문장("BLUE ORCHID SEVEN / 파란 하늘 문서 확인")은 2쪽·3쪽(혼합 쪽) 블록에만 있고 1쪽 블록에 없음 → **쪽 간 반복 없음 CONFIRMED**. 단, OCR 경로에서 네이티브 텍스트가 있는 쪽(1쪽·3쪽)은 자기 블록 안에서 같은 문장이 3번 나옴(D6 참고) | `D-four-pdf.out`, `D-four-pdf-four-pdf-chip.png`; `runtime/model-logs/host-selector-q6Upcd-ocr.json`(요청 9번째, 2026-11-09T19:34:23+09:00) |
| 모델 공급자 페이로드 증명 (F) | 2차 전송들(`F3 run2 A`, `F3 revoke C/D/E`, `T11_SCRIPT {}`)이 공급자 요청에 `[첨부 문서: …]` 목록(attachmentId/name/format/bytes/readMode)과 `zgw_attachment_read` 도구를 담아 도착. 실제 의미 응답 증명은 없음(픽스처) | `runtime/model-logs/host-selector-q6Upcd-ocr.json` |

### 2차에서 새로 본 것

- **D5 (2차 발견, product, CONFIRMED, 낮음 → 3차 f6b1bd9a에서 해결)** 폰 너비(390x844)에서 칩 4개 + 긴 목록(루트 11행 → 메뉴 높이 360px)이면 들어 올린 메뉴의 상단이 뷰포트 위로 42.5px 나갑니다(메뉴 top -42.5, bottom 317.5; 트레이 323.5-697). 제목 "FILES ON THIS MAC"과 "Close file picker" 버튼이 화면 밖, 검색 입력 상단이 잘립니다. 목록·칩·알림은 보입니다. 원인(CONFIRMED): `.host-file-menu` `max-height: min(360px, 45vh)`가 트레이 위 남은 공간(`--menu-lift`)을 고려하지 않음(`web/style.css:227`, `web/attachments.js` `lift()`). 1차에는 메뉴가 트레이를 덮던 자리라 이 상태가 없었습니다. 재현: 폰 너비, 파일 4개 선택, `@` 입력. 증거 `C-phone-lift.out` `D3_phone_light_rootMenuInViewport`/`D3_phone_dark_rootMenuInViewport`(false), `C-phone-lift-phone-light-root-menu-lifted.png`. 데스크톱(1000px)은 여유가 있어 해당 없음. 고치지 않고 보고만 합니다.
- **D6 (2차 관찰, 낮음 → 3차 f6b1bd9a에서 해결)** OCR 경로(`readMode ocr`)에서 네이티브 텍스트가 있는 쪽은 `service.ts` `readPdfPages`가 `document.text` 결과와 `document.ocr` 결과를 `${text}\n${ocr}`로 잇고, 헬퍼의 OCR 출력이 다시 `[Page N native]`/`[Page N OCR]` 두 절을 담아(`DocumentRead.swift:192`) 같은 문장이 한 쪽 블록 안에 3번 들어갑니다(1쪽 "NATIVE ORCHID 742" ×3, 3쪽 "NATIVE HEADER 829" ×3). 쪽 간 반복은 아니며 내용은 맞습니다. 토큰 낭비·혼동 여지가 있어 기록합니다(코드상 의도된 연결로 보임: GUESS).

### 소유자(운영자)의 실제 IME·외관 확인이 여전히 유효한지

기록: `takeover/t7-ime/owner-real-ime.json`, `takeover/t7-ui/owner-retest.json` (web/attachments.js sha `7b6c554d…`, style.css `69d00772…`; 확인 항목 "file menu looks like the skill menu", "Mac files button matches neighbor", "Enter during @보고서 composition does not select; next Enter creates chip", "plain 안녕 sends with one Enter"). `final/fidelity.md`는 이 기록을 `7f918709` 시점 기준으로 수용했습니다.

- **외관 확인: 여전히 유효합니다.** 2차 diff에서 메뉴·버튼 스타일은 바뀌지 않았고, 바뀐 것은 `.slash-menu, .host-file-menu`의 `bottom`에 `var(--menu-lift)`가 더해진 것뿐입니다(`web/style.css:227`). 칩·알림이 없으면 lift 0px로 1차와 같은 자리이고(CONFIRMED), 칩이 있을 때의 새 위치는 제가 데스크톱·폰, light·dark 캡처로 확인했습니다. 사람이 다시 볼 필요는 없습니다(단 D5는 코드 수정이 필요한 결함으로 따로 보고).
- **실제 IME 확인: 한 단계만 다시 필요합니다.** 키 처리(`api.key`, keyCode 229·`isComposing` 가드, `committed` 로직, compositionstart/end 리스너)와 `attachmentQuery`는 diff에 없어 그대로입니다(CONFIRMED). 그래서 "조합 중 Enter는 선택하지 않는다", "이메일 형태의 시험 입력(ime-test-steps.md 6번 단계의 값, 여기서는 생략)에 메뉴가 안 열린다", "`안녕`은 Enter 한 번에 전송"은 그대로 유효합니다. 바뀐 것은 선택 시점입니다: 예전에는 선택 영수증이 온 뒤(약 120ms 뒤, 키 이벤트 밖)에 입력창의 `@보고서`를 지웠는데, 이제는 `choose()`가 그 Enter의 keydown 처리 안에서 동기적으로 입력창 값을 다시 씁니다(`web/attachments.js` `choose()` → `context.selected(draft, p.span)`). 조합 확정 직후의 Enter keydown 안에서 textarea 값을 바꾸는 상호작용은 소유자가 시험한 것과 다르므로, **다시 확인할 단계는 `t11-channels/ime-test-steps.md` 5번 하나입니다**: "조합을 끝낸 뒤 Enter를 한 번 더 누르면 `보고서.txt` 칩이 생기고 입력창의 `@보고서`가 지워져야 합니다" — 남는 자모·중복 글자·캐럿 이상이 없는지 보면 됩니다. 2·3·4·6번은 다시 할 필요가 없습니다. 참고로 합성 이벤트(`CompositionEvent` + keyCode 229)로는 1차 t11 검사와 2차 선택 시점 검사가 모두 통과했으나, 실제 macOS 한글 입력기는 도구로 움직일 수 없습니다.

## Q01-Q18 (한 행씩, 2차 결과에 3차 재검증 반영)

| Q | 관찰 결과 | 증거 경로 | 공급자 모드 |
| --- | --- | --- | --- |
| Q01 | **통과(F3 직접, 3차 갱신)**: 웹 `@` → TXT 선택·전송, 실제 도구 읽기 헤더 SHA = 원본 SHA, 센티널 `T11_BROWSER_KO 한글`(1차), 2차에는 PDF(`four.pdf`)도 선택→Ready→전송→실제 도구 읽기 헤더 SHA = 원본 SHA. 3차(f6b1bd9a)에서 `four.pdf` 읽기와 `@보고서` 선택·전송을 다시 확인했습니다. 같은 출처 다운로드 200/헤더 없음 403(1차). MD·HTML은 선택·Ready까지 확인, 전송은 런타임 하네스 Q01(HTML/MD/TXT digest 3건, htmlNetworkCalls 0) | `final/qa/p-light-b.out`, `final/qa/run3-f6b1bd9a/D6-smoke.out`, `final/qa/run2-b2429ba7/D-four-pdf.out`, `runtime/model-logs/host-selector-{BBYOif,q6Upcd,Jwy6E4}-ocr.json`, `final/run-9975f987/runtime/coverage.json` Q01 | F |
| Q02 | F3 미재실행(웹 범위). 런타임 하네스: 미등록 403, 앱 포트 브라우저 401, 승인 기기 200. Android 화면 증거는 t8 노드 소유 | `final/run-9975f987/runtime/coverage.json` Q02, `takeover/t8-android-ui/task-8-android.md` | F / N |
| Q03 | fixture: 런타임 하네스 통과(ocr 센티널, pages 커버리지, native-document 파일 digest). **3차 갱신**: 4쪽 PDF(텍스트·스캔·혼합·빈 쪽)를 OCR 경로의 실제 읽기로 쪽별 블록 4개, 커버리지 4/4, 쪽 간 반복 없음, 각 쪽의 네이티브 문장은 블록당 1회(D6 해결). **real-provider Q03: 실행하지 않음(NOT RUN)** | `coverage.json` Q03, `run3-f6b1bd9a/D6-smoke.out`, `runtime/model-logs/host-selector-Jwy6E4-ocr.json`, `run2-b2429ba7/D-four-pdf.out` | F, R(미실행) |
| Q04 | **통과(F3 직접, 3차 스모크 반영)**: 키보드 Tab/Enter/Arrow/Escape, aria-activedescendant, 터치 선택(1차). 2차: 검색어 치환이 선택 시점에 동기적으로 일어남(`초안 @보고서` → `초안 `), 폴더 진입이 검색어를 소비하고 이후 입력이 폴더 안을 검색(D2 해결), 선택 직후 새 `@` 입력이 영수증에 지워지지 않음(D4 해소). 3차 스모크에서 `@보고서` Tab 직후 입력창이 비는 것을 다시 확인했습니다. t11 합성 IME 검사(IME Enter 미전송, 이메일·이스케이프·따옴표 `@` 메뉴 미개방)는 1차 코드 기준이며 키 처리 코드는 2차에서 바뀌지 않음. **실제 한글 IME는 위 5번 단계 1건을 사람이 다시 확인해야 함** | `run3-f6b1bd9a/D6-smoke.out`, `run2-b2429ba7/A-d-light.out`, `final/qa/d-light-paging.out`, `takeover/t11-channels/browser/results.json`, `takeover/t7-ime/owner-real-ime.json` | F |
| Q05 | **통과(F3 직접, 2차 갱신)**: 선택 전 Escape → 초안 유지(1·2차); 준비 중(big.pdf) 제거(1차); **선택 중("Selecting") 제거 → 부활 없음, 나머지만 전송**(2차); 4칩 중 2개 제거 후 전송(1차). 하네스: 미준비 전송 거부 | `run2-b2429ba7/A-d-light.out`, `final/qa/d-dark.out`, `final/qa/d-light-send.out`, `coverage.json` Q05 | F |
| Q06 | F3 미재실행. 하네스: 교차 대화 `attachment_scope_mismatch`, 회전 뒤 `attachment_revoked` | `coverage.json` Q06, `takeover/t9-lifecycle/task-9-lifecycle.json` | F / N |
| Q07 | 하네스: 재시도 1메시지, 변경 페이로드 `submission_conflict`. F3: 1·2차 전송 모두 Retry 버튼 없이 완료 | `coverage.json` Q07, `final/qa/*.out`, `run2-b2429ba7/*.out` | F |
| Q08 | **2차 갱신**: 하네스(leaf-link/hard/pipe not-selectable, swap·ancestor 409)에 더해 웹의 거부 행 라벨이 행 단위 사유("Unsupported file type")로 바뀜(D1 해결). hardlink/size_limit/nonregular 라벨은 i18n에 추가됐으나 실제 표면에서는 unsupported만 확인 | `coverage.json` Q08*, `run2-b2429ba7/A-d-light.out` | F |
| Q09 | F3 미재실행(HTML 선택 가능·인코딩 선택 UI만 확인). 네이티브 시험 증거 | `takeover/t4-finish/task-4-documents.json` | N |
| Q10 | F3 미재실행. 하네스: 부활 거부, 장벽 뒤 미전달 | `coverage.json` Q10/Q10-barrier | F |
| Q11 | F3 미재실행. 하네스: crash/corrupt → error, sealed 복구 → ready | `coverage.json` Q11 | F |
| Q12 | **통과(F3 직접, 3차 갱신)**: 5번째 파일 거부·알림, 칩 4개 유지(1·2차). D3 해결로 알림이 메뉴 열린 채로도 보임(데스크톱·폰, light·dark). 3차: 폰 + 4칩 + 긴 목록에서도 메뉴 헤더가 화면 안이고 목록은 메뉴 안에서 스크롤(D5 해결) | `run3-f6b1bd9a/D5-phone.out`, `run2-b2429ba7/B-d-light-revoke.out`, `run2-b2429ba7/C-phone-lift.out`, `coverage.json` Q12 | F |
| Q13 | F3: 300쪽 PDF 90초 Preparing, 한도 결과 미관찰(1차, 미확정). 네이티브 시험 증거. 2차 미재실행 | `final/qa/d-dark.out`, `takeover/t4-finish/task-4-documents.json` | N |
| Q14 | F3 미재실행. 네이티브 시험 증거(샌드박스·OCR 취소) | `takeover/t4-finish/task-4-documents.json` | N |
| Q15 | **부분 통과**: 기존 `/` 스킬 메뉴 유지, 파일 메뉴와 같은 프레임·스타일(1차 데스크톱·폰). 2차 CSS는 두 메뉴에 같은 lift를 적용(diff, CONFIRMED; 칩 있는 상태의 슬래시 메뉴는 재캡처 안 함). 이미지 첨부·붙여넣기·드롭, 보류 승인, 구 앱 경고는 F3에서 수행하지 않음 | `final/qa/d-light-menus-slash-menu.png`, `final/qa/p-dark.out`, `takeover/t8-android-ui/q15-result.json` | F / N |
| Q16 | **통과(F3 직접, 2차 신규·3차 스모크 재확인)**: 전송 파일 Revoke — 확인 문구에 되돌릴 수 없는 것 명시, 취소 시 변화 없음, 승인 시 Unavailable + 전달 메모 + 경고, 다운로드 410 `attachment_revoked`, 새로고침 뒤 권한별 표시, 같은 파일의 다른 메시지 권한은 영향 없음. 3차 스모크에서 승인 경로 재확인. 영구 삭제·Trash·tombstone 재시도는 생명주기 시험 증거 | `run2-b2429ba7/B3-d-light-revoke.out`, `run3-f6b1bd9a/D6-smoke.out`, `run2-b2429ba7/B3-d-light-revoke-revoked-{row-live,after-reload}.png`, `takeover/t9-lifecycle/task-9-lifecycle.json` | F |
| Q17 | F3 미재실행. 패키지 노드 증거 | `takeover/t10a-package/task-10-package.json`, `takeover/t10a-package/q17.log` | N |
| Q18 | F3 미재실행. 하네스: cold seed 재읽기, compaction, 공급자 변경 | `coverage.json` Q18 | F |

## 결함 대장 (고치지 않고 보고만 합니다)

| ID | 상태 | 내용 |
| --- | --- | --- |
| D1 | **해결 (2차 CONFIRMED)** | 거부 행 라벨 → `entryReason()`·`documents.entry.*` (`web/attachments.js`, `web/i18n/attachments.js`) |
| D2 | **해결 (2차 CONFIRMED)** | 폴더 진입이 검색어를 소비 (`enter()`), 이후 입력은 폴더 안 검색 |
| D3 | **해결 (2차 CONFIRMED)** | `lift()` + `--menu-lift`로 메뉴가 트레이·알림 위에 뜸(데스크톱·폰, light·dark) |
| D4 | **해소 (2차 CONFIRMED, 1차는 GUESS)** | 선택 시점 치환으로 영수증이 입력창을 건드리지 않음 |
| D5 | **해결 (3차 CONFIRMED)** | `lift()`가 `--menu-room`(트레이 위 남은 공간 − 14px)을 두고 `.host-file-menu` max-height가 `min(360px, 45vh, var(--menu-room))`로 제한됨. 폰 + 칩 4개 + 50행에서도 헤더가 화면 안, 목록은 메뉴 안에서 스크롤 |
| D6 | **해결 (3차 CONFIRMED)** | 헬퍼가 네이티브 텍스트에 이미 있는 줄을 OCR 절에서 제외(`DocumentRead.swift` `addedLines`)하고 서비스는 `text = ocr`만 사용 → 쪽 텍스트가 블록당 1회 |
| D7 | **관찰, 미해결 (CONFIRMED, 낮음)** | 4개 제한 알림이 칩을 모두 지운 뒤에도 남음(`web/attachments.js:193`, `:234`). 막는 항목 아님 |

## 정리 (2차)

- 소유 프로세스: 게이트웨이(pid 83902)·픽스처 모델·browser-world 모두 종료(`ps`에 없음, CONFIRMED). `GATEWAY_EXIT=0`, `/tmp/zgw-heavy.lock` 해제.
- 임시 폴더: `host-selector-q6Upcd` → 하네스가 `~/.Trash/host-selector-q6Upcd`로 이동(`gateway.log` SELECTOR_TRASH, CONFIRMED). `zgw-contract-8jOaqe`, `attachment-corpus-0e0001f6e5b62e16` → `$TMPDIR`에서 사라짐(CONFIRMED; 목적지는 하네스 `trash()`/`releaseCorpus()` 경로상 `~/.Trash`, GUESS — 이 프로세스에서 `~/.Trash` 조회는 "Operation not permitted"). 직접 삭제한 것은 없습니다.
- Aside: 종료 후 탭 14개(모두 사용자 탭), 제 탭 0개 (CONFIRMED).
- 자원: swap 1933.5/3072 MiB(63%), 디스크 여유 54→50 GiB(15 GiB 선 위; 감소분은 다른 작업), fseventsd 정상. 
- 홈 절대경로: `run2-b2429ba7/gateway.err`의 명령 echo 1줄을 `~`로 치환. 그 밖의 산출물에는 홈 경로 없음(grep, CONFIRMED).

## 1차 실행 기록 (9975f987, 2026-11-09 16:3x KST)

- 격리 게이트웨이 `http://127.0.0.1:50128`, 선택기 루트 `host-selector-BBYOif`, 증거 `final/qa/*`(스크립트·출력·캡처), 공급자 기록 `runtime/model-logs/host-selector-BBYOif-ocr.json`. 종료 코드 0, 잠금 해제, 탭 0개, `host-selector-BBYOif`는 `~/.Trash`로 이동(로그 CONFIRMED).
- 통과: `@` 메뉴 4뷰포트, 슬래시 메뉴와 컨테이너·행 스타일·좌표 동일, 폴더 이동(포인터)·Parent·Home/Computer, 50행 스크롤·ArrowUp/Down 감싸기·휠·`Next 50`·2페이지 선택, 숨김 토글, 검색(필터·빈 상태·대소문자), 키보드·터치 선택, 트레이 칩(Selecting→Ready, 인코딩 선택, 제거 버튼, 4칩, 5번째 거부), 칩 제거(클릭·탭·준비 중), 6회 전송(문서 블록, 트레이 비움, Retry 없음), 같은 출처 다운로드 200/403, 실제 `zgw_attachment_read` 결과 SHA = 원본 SHA.
- 결함: D1(거부 행 라벨), D2(`@폴더` Enter 검색어 잔류), D3(메뉴가 트레이·알림 덮음) CONFIRMED, D4(빠른 재입력 경합) GUESS. 300쪽 PDF는 90초 동안 Preparing(미확정). 폰 칩 제거 버튼 28x24px(관찰).
