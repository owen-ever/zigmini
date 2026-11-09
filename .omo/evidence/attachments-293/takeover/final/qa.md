# F3. 첨부 기능 293 실제 수동 QA (독립 검증자)

- 대상 트리: `~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3`, 결합 SHA `9975f987463f22419c863fde89b8de4274734f24` (검증 시작·종료 시 `git rev-parse HEAD` 동일, CONFIRMED).
- 검증자 경로: PI_PROVIDER=`anthropic-subscription`, PI_MODEL=`claude-fable-5-1` (프로세스 환경에서 eval로 확인, CONFIRMED). 유료·실제 모델 호출 없음.
- 실행 표면: `test/fixtures/attachments/runtime/browser-world.ts`(route `ocr`)를 `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 3600 bun test/fixtures/attachments/runtime/browser-world.ts <stop> <state>`로 띄웠습니다. 공용 잠금 `/tmp/zgw-heavy.lock`을 잡고 한 번만 실행했고, 정지 파일 `final/qa/stop`으로 끝냈습니다(`final/qa/gateway.log`: `T11_BROWSER_GATEWAY_READY` → `T11_BROWSER_GATEWAY_STOPPED`, 종료 코드 0, 잠금 해제 CONFIRMED).
- 격리 게이트웨이: `http://127.0.0.1:50128` (`final/qa/state.json`), `/api/health` 200·omo ready (CONFIRMED). 운영 홈 `~/.zigmini`는 허용된 `heavy-slots` 폴더 외에 바뀐 최상위 항목이 없습니다(`find -newer`, data/ 제외, CONFIRMED). `~/.zigmini/data`는 열지 않았습니다.
- 브라우저: 1순위 `aside repl` (Aside CLI 1.26.906.1630) 사용. 제가 `openTab`으로 연 탭만 쓰고 각 흐름 끝에 `closeTab`으로 닫았습니다. 종료 후 `listBrowserTabs()` 14개(모두 사용자 탭), 제 탭 0개 (CONFIRMED). 하위 순위(BrowserSkill·headless Chrome)는 쓰지 않았습니다. 뷰포트 1440x1000·390x844, `emulateMedia` light·dark. 참고: `web/style.css`에는 `prefers-color-scheme` 규칙이 없어 light·dark 캡처의 팔레트가 같습니다(body `rgb(49,51,56)` 양쪽 동일, CONFIRMED).
- 공급자 모드 표기: **fixture-provider** = 공급자 답변만 각본(`runtime/model.ts`), 엔진·네이티브 선택기·문서 읽기 도구·HTTP/WS/UI는 실제. 의미(semantic) 응답 증명은 이 모드에서 불가능하며 아래 표에서 분리해 적습니다. **실제 공급자(real-provider) Q03은 실행하지 않았습니다**(허가 없음, 유료·실제 모델 호출 금지).
- 추가 입력: 소유한 격리 홈 `host-selector-BBYOif/home/Downloads`에 검증용 파일을 넣었습니다(`many/row-01..60.txt`, `sub/inner.md`, `sub/deeper/leaf.txt`, `.secret.txt`, `photo.jpg`, `archive.zip`, `readme.html`). 저장소의 제품·시험 파일은 고치지 않았습니다(검토 파일 9개의 sha256 시작·종료 동일, `git status` 제품 경로 깨끗함, CONFIRMED).
- 증거 폴더: `.omo/evidence/attachments-293/takeover/final/qa/` (흐름 스크립트 `*.js`, 출력 `*.out`, 캡처 `*.png`, `gateway.log`, `gateway.err`, `state.json`). 공급자 요청 기록: `.omo/evidence/attachments-293/runtime/model-logs/host-selector-BBYOif-ocr.json` (바이트 대신 digest).

## 이번 F3에서 직접 수행한 실제 표면 사례

| 사례 | 관찰 결과 | 증거 |
| --- | --- | --- |
| `@` 메뉴 열기(데스크톱 light/dark, 폰 light/dark) | 열림. 헤더 "FILES ON THIS MAC", 닫기 버튼, 검색 입력(combobox), Home·Computer 버튼, 숨김 파일 체크박스, 목록, 상태줄. 모든 뷰포트에서 메뉴가 뷰포트 안이고 가로 넘침 없음 | `qa/d-light-menus-host-menu-root.png`, `qa/d-dark-menu-root.png`, `qa/p-light-menu-root.png`, `qa/p-dark-menu-root.png`, `qa/*.out` 의 `menuWithinViewport`/`phone*InsideViewport` true |
| 슬래시 스킬 메뉴와 비교 | 컨테이너(배경 `rgb(43,45,49)`, 테두리, 반경 8px, 그림자, max-height 360px, 패딩 4px)와 행(폰트, 16px, 패딩 7px 10px, 반경 6px, 간격 10px, 활성 배경 `rgb(64,66,73)`, 이름 색 `rgb(219,222,225)`, 모노스페이스 이름 폰트)이 동일. 데스크톱·폰 모두 같은 좌우·하단 좌표(528-1424 / 8-382) | `qa/d-light-menus.out` (`menuContainerMatch`, `menuGeometryMatch` true; `menuItemMatch`는 비활성 첫 행과 비교해 false였고 선택 가능 행으로 재확인 `selectableRowNameColorMatchesSlash` true in `qa/d-light-folders.out`), `qa/p-dark.out` `phoneSlashAndFileMenuSameFrame` true, `qa/d-light-menus-slash-menu.png`, `qa/p-dark-slash-menu.png` |
| 폴더 이동 | 포인터로 `▸ many` 진입 → 50행, `Parent`·`Next 50` 표시. `▸ sub` → `▸ deeper`, `inner.md`; `deeper` 진입 후 `Parent`로 복귀; `Home` 루트는 `▸ Downloads`; `Computer` 루트는 비어 있음(픽스처). 다시 `@`를 열면 Downloads에서 시작 | `qa/d-light-paging.out`, `qa/d-light-hidden-search.out`, `qa/d-light-hidden-search-subfolder.png`, `qa/d-light-hidden-search-home-root.png` |
| **결함 D2** 입력창 `@many` + Enter로 폴더 진입 | 폴더에는 들어가지만 검색어 "many"가 폴더 검색어로 남아 "No matching files in this directory."가 뜨고 입력창에도 `@many`가 남음. 검색 입력을 비우면 50행이 보임 | `qa/d-light-folder-enter-enter-folder-with-query.png`, `qa/d-light-folder-enter.out` (`folderEnterViaTypedQueryShowsFiles` false, `clearingQueryShowsFolder` true) |
| 50행 스크롤 | 목록 scrollHeight 1450 / clientHeight 254, 마지막 행은 처음에 안 보임. ArrowUp이 row-50으로 감싸며 스크롤(selVisible true), ArrowDown이 row-01로 복귀, 휠은 목록만 스크롤(page scrollY 0). `Next 50` → row-51..60 10행, 마지막 페이지에 Next 없음. 2페이지에서 row-55 선택 → 칩 생성 | `qa/d-light-paging.out`, `qa/d-light-paging-many-page1-top.png`, `qa/d-light-paging-many-page1-bottom.png`, `qa/d-light-paging-many-page2.png`, `qa/p-dark-many-page1-bottom.png` |
| 숨김 파일 | 기본에 `.secret.txt` 없음 → 체크 시 표시 → 해제 시 다시 숨김 | `qa/d-light-hidden-search.out`, `qa/d-light-hidden-search-hidden-on.png` |
| 검색 | 폴더 검색 입력 `qa` → `qa report.txt` 1행, `ZZZ` → 0행 + 빈 상태 문구, `RE` → `readme.html`·`qa report.txt`(대소문자 무시). 입력창 `@keep` → 1행이고 검색 입력에 `keep`이 비침. 검색 입력에서 Escape → 메뉴 닫히고 입력창 포커스, 초안 `@` 유지 | `qa/d-light-hidden-search.out`, `qa/d-light-hidden-search-search-qa.png` |
| 파일 선택(키보드·터치) | Tab/Enter 선택, ArrowUp/Down 이동, aria-activedescendant 갱신. 폰에서 pointerdown(touch)으로 폴더 진입·행 선택. 선택 영수증 뒤 약 120ms에 입력창의 `@검색어`가 지워짐 | `qa/d-light-send.out`, `qa/d-dark.out` (`queryRemovedAfterSelectReceipt` 119ms), `qa/p-light-b.out` |
| 트레이 칩 | 선택 직후 "9 B · Selecting" → "TXT · 22 B · Ready · Text" + 인코딩 선택(utf-8/utf-16le/utf-16be/euc-kr/cp949) + 제거 버튼(`aria-label="Remove <이름>"`). 데스크톱 4칩 2x2, 폰 2칩 세로 전체폭(358px), 제거 버튼 28x24px | `qa/d-light-send-tray-4chips.png`, `qa/d-light-send-tray-4chips-ready.png`, `qa/d-dark-tray-4chips.png`, `qa/p-light-b-tray-2chips.png`, `qa/p-dark-tray-2chips.png`, `qa/d-light-paging-tray-1chip-selecting.png` |
| 칩 제거 | `drop.txt`, `keep.txt` 제거 → 2칩 남음; 폰에서 탭 제거; 준비 중(big.pdf "Preparing")인 칩 제거 → 10초 안에 사라짐 | `qa/d-light-send.out` (`removeTwoChipsLeavesTwo`), `qa/p-light-b.out` (`tapRemoveChip`), `qa/d-dark.out` (`bigChip`) |
| 전송 | 6회 전송(데스크톱 light 2건 문서, dark 1건, 폰 light 1건, 폰 dark 2건) 모두 메시지에 문서 칩("TXT · 22 B · Text", 다운로드 링크) 생성, 트레이 비워짐, 입력창 비움, `Retry submission` 없음 | `qa/d-light-send-sent.png`, `qa/d-dark-sent.png`, `qa/p-light-b-sent.png`, `qa/p-dark-sent.png`, 각 `.out` 의 `*ClearsTray`/`trayClearedAfterSend` true |
| 거부 유형 | `photo.jpg`, `archive.zip` 행 `aria-disabled=true`, pointerdown 해도 칩 생성 없음 | `qa/d-light-menus.out` (`refusedTypesDisabled`, `refusedClickNoChip` true), `qa/d-light-menus-refused-row.png` |
| **결함 D1** 거부 행 라벨 | 거부 행 오른쪽 라벨이 "This gateway does not support Mac file attachments."(게이트웨이 전체가 미지원이라는 문구). 원인(CONFIRMED): `web/attachments.js:107-109`의 `reason(code, fallback)`이 `documents.${code}` 키를 먼저 찾는데, 네이티브 사유 `unsupported`(`host/document-reader/HostSelector.swift:119`)가 `web/i18n/attachments.js:4`의 `documents.unsupported`(게이트웨이 미지원 문구)와 충돌 | `qa/d-light-menus-host-menu-root.png`, `qa/d-light-menus.out` rows[].label |
| 4개 제한 | 4칩 뒤 5번째(`readme.html`) Tab → 칩 4개 유지, 알림 "A message can include at most four distinct documents." | `qa/d-light-send.out` (`fifthFileRefusedWithLimitNotice` true), `qa/d-light-send-tray-4chips-ready.png`(메뉴 닫힌 뒤 알림 보임) |
| **결함 D3** 메뉴가 트레이·알림을 덮음 | 메뉴가 열린 동안 메뉴(790-925px)가 트레이 아래 두 칩(keep/drop)과 제한 알림(895-923px)을 덮음(`elementFromPoint`가 메뉴 요소). 5번째 선택이 거부된 순간 사용자는 이유를 볼 수 없음 | `qa/d-dark.out` (`limitNoticeVisibleWhileMenuOpen` false, `chipsNotCoveredByOpenMenu` false), `qa/d-dark-menu-over-tray.png`, `qa/d-light-send-tray-4chips-limit-notice.png` |
| 모델 공급자 페이로드 증명 (fixture-provider) | 웹 전송이 엔진을 거쳐 공급자 요청에 `[첨부 문서: …][{"attachmentId","name":"보고서.txt","format":"txt","bytes":22,"readMode":"text"}]` 와 `zgw_attachment_read` 도구(도구 39개 중)를 포함해 도착(요청 1·2·3). `T11_SCRIPT {}` 전송(폰 light)에서는 각본 공급자가 `zgw_attachment_read`를 호출했고 **실제 도구 결과**가 다음 요청에 실림: 헤더 `originalSha256=9e7fdd09…ecbef`(원본 `보고서.txt` sha256과 동일, CONFIRMED), `representationSha256` 동일, `truncated:false`, `view:text`, `coverage.pages[0].representation=native-text`, 본문 `T11_BROWSER_KO 한글` | `.omo/evidence/attachments-293/runtime/model-logs/host-selector-BBYOif-ocr.json`, `qa/p-light-b.out` |
| 실제 의미 응답 증명 | 없음. 화면의 답변 "T11_TURN_END"는 픽스처 각본이며 문서 이해 증거가 아닙니다 | `qa/d-light-send-reply.png`, `qa/p-light-b-reply.png` |
| 같은 출처 다운로드·상태 | `/api/attachments/<id>` + 헤더 200(state bound), `/download` 200 본문 `T11_BROWSER_KO 한글`, 헤더 없는 상태 조회 403, 쿠키 스크립트 비노출 | `qa/d-light-send.out` `sameOriginDownloadAndStatus` |
| big.pdf(300쪽 한도 픽스처, ocr 경로) | 90초 동안 "PDF · 88870 B · Preparing" 유지, 준비 중 제거 성공. 한도 판정 결과는 이 창 안에서 관찰하지 못함(미확정, 실패 아님) | `qa/d-dark-big-pdf-chip.png`, `qa/d-dark.out` |
| **관찰 D4 (GUESS)** 선택 직후 빠른 재입력 | 폰 light 1차 시도에서 터치 선택 직후 곧바로 `@보고서`를 입력하자 메뉴가 열리지 않아 실패. 코드상 `context.selected(draft, item.span)`(`web/attachments.js:171`)이 영수증 도착 시 현재 텍스트에서 span(`@`)을 지우므로, 영수증 전에 타이핑한 새 `@…`의 `@`가 지워질 수 있음(`replaceAttachmentQuery`, 31-34행). 재시도에서 영수증을 기다린 뒤에는 통과. 결정적 재현은 하지 않음 | `qa/p-light.out` (repl.js:9 실패), `qa/p-light-b.out` 통과 |

## Q01-Q18 (한 행씩)

공급자 모드 열: F = fixture-provider(각본 답변, 실제 엔진·도구), N = 네이티브/단위 시험 증거(공급자 없음), R = real-provider(실행 안 함).

| Q | 관찰 결과 | 증거 경로 | 공급자 모드 |
| --- | --- | --- | --- |
| Q01 | **통과(F3 직접)**: 웹 `@` → TXT 선택·전송, 원본 SHA와 도구 읽기 헤더 SHA 동일, 도구 결과에 센티널 `T11_BROWSER_KO 한글`, 같은 출처 다운로드 200/헤더 없음 403. MD(`inner.md`)·HTML(`readme.html`) 선택 가능·Ready까지 확인(전송은 런타임 하네스 Q01이 HTML/MD/TXT digest 3건·toolResults 3·htmlNetworkCalls 0으로 통과) | `final/qa/p-light-b.out`, `runtime/model-logs/host-selector-BBYOif-ocr.json`, `final/qa/d-light-send.out`, `final/run-9975f987/runtime/coverage.json` Q01 | F |
| Q02 | F3 미재실행(웹 범위). 런타임 하네스: 미등록 403, 앱 포트 브라우저 401, 승인 기기 200. Android 화면 증거는 t8 노드 소유 | `final/run-9975f987/runtime/coverage.json` Q02, `takeover/t8-android-ui/task-8-android.md` | F / N |
| Q03 | fixture: 런타임 하네스 통과(ocr 센티널 text/scan/mixed/rotated, pages 커버리지, native-document `/v1/responses` 파일 digest 4건). F3: 300쪽 PDF가 90초 동안 Preparing(미확정). **real-provider Q03: 실행하지 않음(NOT RUN)** — 실제 모델 호출 허가 없음 | `final/run-9975f987/runtime/coverage.json` Q03, `final/qa/d-dark.out` | F, R(미실행) |
| Q04 | **통과(F3 직접, 결함 동반)**: 키보드 Tab/Enter/Arrow/Escape, aria-activedescendant, 터치 선택, 검색어 치환(영수증 뒤 ~120ms). t11 브라우저 증거: IME Enter 미전송, 이메일·이스케이프·따옴표 `@`에 메뉴 미개방, 빈 결과 Enter 미전송 모두 true. **결함 D2**(타이핑한 폴더명으로 진입 시 검색어 잔류), **D4 GUESS**(빠른 재입력 경합) | `final/qa/d-light-paging.out`, `final/qa/d-dark.out`, `final/qa/p-light-b.out`, `takeover/t11-channels/browser/results.json`, `final/qa/d-light-folder-enter.out` | F |
| Q05 | **통과(F3 직접)**: 선택 전 Escape → 초안 유지·칩 0; 준비 중(big.pdf) 제거 → 칩 제거; 4칩 중 2개 제거 후 나머지 2개만 전송. 하네스: 미준비 전송 거부 `attachment_not_ready` | `final/qa/d-light-hidden-search.out`, `final/qa/d-dark.out`, `final/qa/d-light-send.out`, `coverage.json` Q05 | F |
| Q06 | F3 미재실행. 하네스: 다른 대화 전송 `attachment_scope_mismatch`, 회전 뒤 `attachment_revoked` | `coverage.json` Q06, `takeover/t9-lifecycle/task-9-lifecycle.json` | F / N |
| Q07 | 하네스: 재시도 1메시지, 변경 페이로드 `submission_conflict`. F3: 6회 전송 모두 Retry 버튼 없이 완료(불확정 상태 미발생) | `coverage.json` Q07, `final/qa/*.out` `retry:false` | F |
| Q08 | 하네스: leaf-link/hard/pipe not-selectable, 교체 inode 202, swap·ancestor 409. F3: 미지원 유형 행 비활성(단 **결함 D1** 라벨) | `coverage.json` Q08/Q08-swap/Q08-ancestor, `final/qa/d-light-menus.out` | F |
| Q09 | F3 미재실행(HTML 선택 가능·인코딩 선택 UI 존재만 확인). 네이티브 시험 증거: hostile HTML·인코딩·invalid 처리 | `takeover/t4-finish/task-4-documents.json`, `final/qa/d-light-paging.out` (인코딩 목록) | N |
| Q10 | F3 미재실행. 하네스: `attachment_revoked` 부활 거부, 장벽 뒤 미전달 | `coverage.json` Q10/Q10-barrier | F |
| Q11 | F3 미재실행. 하네스: crash/corrupt → error, sealed 복구 → ready | `coverage.json` Q11 | F |
| Q12 | **통과(F3 직접, 결함 동반)**: 5번째 파일 거부·알림, 칩 4개 유지. 하네스: `too_many_attachments`, 교차 대화 참조 불가. **결함 D3**: 열린 메뉴가 알림과 아래 칩을 덮음 | `final/qa/d-light-send.out`, `final/qa/d-dark.out`, `coverage.json` Q12 | F |
| Q13 | F3: 300쪽 PDF 90초 Preparing, 한도 결과 미관찰(미확정). 네이티브 시험 증거로 커버 | `final/qa/d-dark.out`, `takeover/t4-finish/task-4-documents.json` (`limits`) | N |
| Q14 | F3 미재실행. 네이티브 시험 증거(샌드박스·OCR 취소) | `takeover/t4-finish/task-4-documents.json` (`ocr_cancel`, `resource_injection`) | N |
| Q15 | **부분 통과(F3 직접)**: 기존 `/` 스킬 메뉴 유지, 파일 메뉴와 같은 프레임·스타일. 이미지 첨부·붙여넣기·드롭, 보류 메시지 승인, 구 앱 경고는 F3에서 수행하지 않음(Android q15 증거는 t8 노드) | `final/qa/d-light-menus-slash-menu.png`, `final/qa/p-dark.out`, `takeover/t8-android-ui/q15-result.json` | F / N |
| Q16 | F3 미재실행. 생명주기 시험 증거 | `takeover/t9-lifecycle/task-9-lifecycle.json` | N |
| Q17 | F3 미재실행. 패키지 노드 증거 | `takeover/t10a-package/task-10-package.json`, `takeover/t10a-package/q17.log` | N |
| Q18 | F3 미재실행. 하네스: cold seed 재읽기 true, compaction completed, 공급자 변경 뒤 fixture-vision-b | `coverage.json` Q18 | F |

## 결함 목록 (고치지 않고 보고만 합니다)

1. **D1 (product, CONFIRMED)** 미지원 유형 행에 게이트웨이 미지원 문구가 붙습니다. 재현: Downloads에 `photo.jpg`를 두고 `@` 입력. 기대: "Not selectable"류의 행 단위 사유. 근거: `web/attachments.js:107-109`, `web/i18n/attachments.js:4`, `host/document-reader/HostSelector.swift:119`.
2. **D2 (product, CONFIRMED)** `@폴더명` + Enter로 폴더에 들어가면 검색어가 폴더 안 검색어로 남아 빈 목록("No matching files in this directory.")이 되고 입력창에 `@폴더명`이 남습니다. 재현: `many/` 폴더가 있을 때 `@many` Enter. 근거: `web/attachments.js:183` (`choose`가 디렉터리면 `list(row.entryToken)`만 호출), `:194` (`query: p.query ?? p.span?.query`).
3. **D3 (product, CONFIRMED)** 파일 메뉴가 열려 있는 동안 메뉴가 트레이의 아래 줄 칩과 `#document-note`(4개 제한 알림)를 덮습니다. 재현: 4칩 뒤 `@readme` Tab. 근거: `web/style.css:227` (`.host-file-menu { position:absolute; bottom: calc(100% + 6px); z-index:10 }`), 측정값 `final/qa/d-dark.out` `overlap`.
4. **D4 (product, GUESS)** 선택 영수증 전에 새 `@검색어`를 입력하면 영수증 처리(`context.selected` → `replaceAttachmentQuery`)가 새 텍스트의 `@`를 지울 수 있습니다. 1회 관찰(`final/qa/p-light.out`), 결정적 재현 없음.

관찰(결함 아님): 폰 칩 제거 버튼 28x24px(44px 권장보다 작음, 기존 `.text-btn` 크기와 동일). big.pdf 한도 판정은 90초 창 안에서 미관찰.

## 정리

- 소유 프로세스: 게이트웨이(pid 50069)·픽스처 모델(pid 50053)·browser-world 모두 종료(`ps`에 없음, CONFIRMED).
- 임시 폴더: `host-selector-BBYOif` → 하네스가 `~/.Trash/host-selector-BBYOif`로 이동(`gateway.log` SELECTOR_TRASH, CONFIRMED). `zgw-contract-Bhx0N7` → `$TMPDIR`에서 사라짐(CONFIRMED); 목적지는 하네스 `trash()`(`runtime/world.ts:21-24`) 경로상 `~/.Trash`(GUESS, 이 프로세스에서 `~/.Trash` 목록 조회가 "Operation not permitted"). 직접 삭제한 것은 없습니다.
- 자원: 시작/종료 swap 1818.5/3072 MiB(59%), 디스크 여유 77→76 GiB(15 GiB 선 위), fseventsd RSS 5.5 MiB, `/tmp/zgw-heavy.lock` 없음.
- 홈 절대경로: `final/qa/gateway.err`의 명령 echo 1줄을 `~`로 치환했습니다. 그 밖의 qa 산출물과 모델 로그에는 홈 경로가 없습니다(grep, CONFIRMED).
