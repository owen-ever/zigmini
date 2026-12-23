# OMO 5.1.165~5.1.172 변경 분류 (cl-omo-b)

- 범위: `SCRATCH/src/omo-188/CHANGELOG.md` 240~402행. 버전 5.1.172에서 5.1.165까지입니다.
- CHANGELOG 항목 수: 70. 릴리스 글에서 더한 행: 0. 표 행 수: 70.
- 항목이 없는 버전: 5.1.170. CHANGELOG에 절이 없고, 릴리스 글의 항목은 5.1.168, 5.1.169 항목의 반복입니다.
- 릴리스 글은 `###` 제목 아래의 PR 링크 글머리만 대조했습니다. 커밋 목록은 뺐습니다. CHANGELOG에 없는 항목은 찾지 못했습니다.
- A 판정은 번들 파일이 같다는 것만으로 하지 않았습니다. 같은 소스 파일이나 같은 기능을 패치가 고칠 때만 A입니다.

## 요약

| 주 분류 | 개수 |
|---|---|
| A | 5 |
| B | 0 |
| C | 1 |
| D | 18 |
| E | 46 |

주요 위험입니다.

1. 위임 category 4개가 은퇴합니다(#17343, #17350). `category-models` 패치가 고치는 모델 표의 상류 파일이 바뀝니다. 파일 변경은 확인됨, 패치 재작성 영향은 추정입니다.
2. librarian이 explore로 합쳐집니다(#17345). `test/contract/agent-skill-registry.contract.test.ts:155`가 실패할 것으로 봅니다(추정). 게이트웨이 목록은 `src/agent/skill-requirements.ts:45`입니다.
3. Senpi 2026.12.20-7 핀(#17371)은 `extra-usage-release`의 `limit-store.ts`, `usage-capacity.ts`를 바꿉니다. `agent-session.ts`와 RPC 파일도 바꿉니다. 파일 겹침은 확인됨입니다.
4. 모델별 구독 한도 분리(#17334)는 `extra-usage-release`, `account-hold-recheck`와 같은 기능입니다. 동작 겹침은 추정입니다.
5. host 세션 취소 방식이 바뀝니다(#17294). `agent-isolation-t18`의 `cancelTask` 흐름과 맞물립니다(추정).
6. 작업 실행 모드 선택의 경합 수정(#17465)은 `agent-isolation-t14`, `t15` 영역입니다(추정).

12-19 검토의 감시 항목 중에서는 category 병합과 위임 모델 표만 다시 바뀝니다. evidence 자동 삭제, 차단 질문 답 처리, 신뢰 기본값, 턴 마감, 자동 재개, settings.json 파싱 차단을 바꾸는 항목은 이 범위의 글에서 찾지 못했습니다.

## 항목 표

| 버전 | PR·이슈 번호 | 항목(한 줄 요약) | 분류 | 근거(겹치는 패치 이름, 게이트웨이 파일:줄, 또는 무관 이유) |
|---|---|---|---|---|
| 5.1.172 | #17536, #17502 | 설정 이전 잠금 갱신이 소유 상실을 보고 | E | 설정 이전 잠금 내부 수정. omo.js·omo-task.js 번들은 같지만 패치 기능과 다름 |
| 5.1.172 | #17531 | gh 명령 뒤 안내가 명령·SDK 호출을 적고 매번 표시 | D | omo.js 안내 문구와 빈도 변경(github-cli-reminder). 패치와 기능 다름 |
| 5.1.172 | #16545, #16378, #17531 | gh CLI 전용 명령에는 안내를 띄우지 않음 | D | 위 안내의 발동 조건 변경 |
| 5.1.172 | #17527 | 재개한 Claude 세션이 thinking 바인딩 거절에서 복구 | D | Senpi 2026.12.21-4 핀 포함(senpi#9299, packages/ai anthropic-messages.ts). 패치 대상 파일 아님. 확인됨 |
| 5.1.172 | #17525 | 디버깅 도구 예제 정정 | E | 스킬 참고 문서, 예제, 검사 스크립트 수정. 패치와 게이트웨이 사용 없음 |
| 5.1.172 | #17525 | 디버깅 정리 예제를 기록된 프로세스·경로로 한정 | E | 스킬 참고 문서, 예제, 검사 스크립트 수정. 패치와 게이트웨이 사용 없음 |
| 5.1.172 | #17524 | Go 스킬 도구 버전·예제 정정 | E | 스킬 참고 문서, 예제, 검사 스크립트 수정. 패치와 게이트웨이 사용 없음 |
| 5.1.172 | #17524 | Go 검사기에 큰 파일 검출 추가 | E | 스킬 참고 문서, 예제, 검사 스크립트 수정. 패치와 게이트웨이 사용 없음 |
| 5.1.172 | #17522 | Rust 참고 문서 정정 | E | 스킬 참고 문서, 예제, 검사 스크립트 수정. 패치와 게이트웨이 사용 없음 |
| 5.1.172 | #17522 | Rust 검사기에 큰 파일 검출 추가 | E | 스킬 참고 문서, 예제, 검사 스크립트 수정. 패치와 게이트웨이 사용 없음 |
| 5.1.172 | #17520 | LSP 데몬 시작 잠금을 원자적으로 변경 | E | packages/lsp-daemon/src/lock.ts. agent-isolation-t10도 같은 번들(lsp-daemon cli.js)을 고치지만 잠금 기능은 아님(추정) |
| 5.1.172 | #17519 | TypeScript 참고 문서·스캐폴드 핀 정정 | E | 스킬 참고 문서, 예제, 검사 스크립트 수정. 패치와 게이트웨이 사용 없음 |
| 5.1.172 | #17519 | TypeScript 검사기에 큰 파일 규칙 추가 | E | 스킬 참고 문서, 예제, 검사 스크립트 수정. 패치와 게이트웨이 사용 없음 |
| 5.1.172 | #17461 | 원격 대화 watch 정지 때 콜백 해제 | E | 원격 watch 전용. agent-isolation-t16이 고치는 omo-thread-client.js와 번들은 같지만 기능이 다름 |
| 5.1.172 | #17068 | Kibitzer recall 뒤 프로젝트 MCP가 끊기지 않음 | D | sidecar가 세션의 프로젝트 신뢰 결정을 받음. 패치에 kibitzer 수정 0건 |
| 5.1.172 | #17516 | 설정 이전 잠금 해제에 nonce와 tombstone 확인 | E | 설정 이전 잠금 내부 수정 |
| 5.1.172 | #17356 | 창 입력이 고정된 background 전달을 지킴 | D | computer-use 입력 경로 변경. 게이트웨이 사용 0건 |
| 5.1.172 | #17353 | computer 헬퍼가 멈춘 지점과 최신 관찰을 보고 | D | computer-use 헬퍼 결과 형식 추가. 게이트웨이 사용 0건 |
| 5.1.171 | #17521 | 팀 작업 상태 갱신 직렬화 | E | team-core 내부 경합 수정. 패치에 team tasklist 수정 0건 |
| 5.1.171 | #17517 | Python 스캐폴드 타입·lint 수정 | E | 스킬 참고 문서, 예제, 검사 스크립트 수정. 패치와 게이트웨이 사용 없음 |
| 5.1.171 | #17517 | Python 참고 문서 정정 | E | 스킬 참고 문서, 예제, 검사 스크립트 수정. 패치와 게이트웨이 사용 없음 |
| 5.1.171 | #17515 | github 스킬의 CI 실패 예제 수정 | E | 스킬 참고 문서, 예제, 검사 스크립트 수정. 패치와 게이트웨이 사용 없음 |
| 5.1.171 | #17510 | github 스킬에 작업 그룹 목록과 흐름 참고 추가 | D | 번들 스킬 지시문 변경. 게이트웨이는 스킬 본문을 읽음(src/agent/skill-requirements.ts:62) |
| 5.1.171 | #17352 | computer-use 벤치마크 짝 비교 | E | 릴리스·CI·테스트 도구 |
| 5.1.169 | #17481 | Senpi 2026.12.20-15를 올바른 무결성 값으로 고정 | E | Senpi 핀 갱신. 엔진 내용은 senpi 변경 검토 몫 |
| 5.1.169 | #17438 | gateway receipt 테스트 잠금 대기 조정 | E | OMO 내부 테스트만 변경 |
| 5.1.168 | #17479 | REG-016 잠금파일 무결성 검증 수정 | E | 릴리스·CI·테스트 도구 |
| 5.1.168 | #17479 | 같은 버전의 오래된 설치 내용 테스트 추가 | E | 릴리스·CI·테스트 도구 |
| 5.1.168 | #17474 | pin bump golden을 결정적으로 생성 | E | 릴리스·CI·테스트 도구 |
| 5.1.168 | #17473 | cancel-lane 테스트의 시간 경합 제거 | E | 릴리스·CI·테스트 도구 |
| 5.1.168 | #17471 | Senpi 2026.12.20-11 golden 재기록 | E | 릴리스·CI·테스트 도구 |
| 5.1.168 | #17467 | Senpi 핀을 2026.12.20-11로 갱신 | D | 20-8~20-11 포함: 압축 뒤 빈 응답 판정 수정(senpi#9085), ChatGPT 크레딧 확인(#9180). 패치 겹침은 senpi 검토에서 확인 필요 |
| 5.1.168 | #17465 | host 예열과 겹쳐도 작업 실행 모드가 같음 | A | agent-isolation-t14, t15가 작업 실행 모드(execution_mode, executionModeGate)를 고침. 상류는 senpi-task/src/manager/execution-mode.ts. 같은 함수인지는 추정 |
| 5.1.168 | #17463 | 로컬 런처가 --omo-home을 따름 | E | 소스 체크아웃용 런처. 게이트웨이 사용 0건 |
| 5.1.168 | #17454 | rollback이 확인 안 된 소켓을 덮지 않음 | E | 게이트웨이가 쓰지 않는 CLI (src, host, test/contract 검색에서 사용 0건) |
| 5.1.168 | #17453 | 잘못된 옛 flat 설정을 건너뛰고 다음 실행에 재시도 | D | 설정 이전 동작 변경(omo-native agent-dir.js). 패치 대상 아님 |
| 5.1.168 | #17446 | rollback-prepare가 소유 정보 불완전 시 거부 | E | 게이트웨이가 쓰지 않는 CLI (src, host, test/contract 검색에서 사용 0건) |
| 5.1.168 | #17441 | install.setup.apply 완료 단계 보고 | E | 게이트웨이가 쓰지 않는 CLI (src, host, test/contract 검색에서 사용 0건) |
| 5.1.168 | #17437 | omo update의 거절 빌드 오류 문구 | E | 게이트웨이가 쓰지 않는 CLI (src, host, test/contract 검색에서 사용 0건) |
| 5.1.168 | #17434 | daemon stop --drain이 목록 불완전 시 거부 | E | 게이트웨이가 쓰지 않는 CLI (src, host, test/contract 검색에서 사용 0건) |
| 5.1.168 | #17429 | daemon stop --drain이 가짜 성공을 보고하지 않음 | E | 게이트웨이가 쓰지 않는 CLI (src, host, test/contract 검색에서 사용 0건) |
| 5.1.168 | #17399 | /bug 전송 실패 때 저장 보고 재시도 안내 | E | 버그 보고 기능. 게이트웨이 사용 0건 |
| 5.1.168 | #17389 | 모델 사용 한도 때 작업에 reset 시각 표시 | D | senpi-task turn-outcome, turn-settlement 변경. 패치에 reset 시각 처리 0건. 게이트웨이 src/usage.ts의 resetsAt은 별도 계정 조회 |
| 5.1.168 | #17350 | 옛 ultrabrain 설정·요청을 deep으로 이전 | D | omo-config-core legacy-category-names.ts. category-models 패치의 모델 표와 같은 영역이지만 별칭만 변경 |
| 5.1.168 | #17348 | 은퇴한 category 모듈의 SDK 빌드 검사 정리 | E | 릴리스·CI·테스트 도구 |
| 5.1.168 | #17335 | remote open이 장치 없음·오프라인을 알림 | E | 게이트웨이가 쓰지 않는 CLI (src, host, test/contract 검색에서 사용 0건) |
| 5.1.168 | #17332 | 읽을 수 없는 OmO 키체인 폴더를 이름으로 알림 | E | OmO 계정 키체인 CLI. 게이트웨이 사용 0건(src/usage.ts의 키체인 읽기는 Claude CLI 항목) |
| 5.1.168 | #17332 | account store disable 실패 안내 | E | OmO 계정 키체인 CLI. 게이트웨이 사용 0건(src/usage.ts의 키체인 읽기는 Claude CLI 항목) |
| 5.1.168 | #17262, #17254 | standalone 바이너리 코드 공유로 크기 축소 | E | 릴리스·CI·테스트 도구 |
| 5.1.168 | #16730 | memory recall이 검색어가 더 많은 구절을 표시 | D | memory-core recall 발췌 변경. memory-receipts 패치(추정치 계산)와 기능 다름 |
| 5.1.168 | #17425 | TypeScript 7.1.2 업그레이드 | E | 릴리스·CI·테스트 도구 |
| 5.1.168 | #17371 | Senpi 2026.12.20-7: 모델·계정 한도 reset 시각 분리, 하위 프로세스 보고 | A | senpi#9074가 limit-store.ts, usage-capacity.ts 변경(extra-usage-release). senpi#9068이 agent-session.ts와 RPC 변경(rpc-port 계열, compaction-port, update-background, command-keeper 영역). [D]. 파일 겹침 확인됨 |
| 5.1.168 | #17345 | librarian을 explore로 통합 | C | test/contract/agent-skill-registry.contract.test.ts:155가 visual-qa의 librarian을 기대. src/agent/skill-requirements.ts:45 CHILD_TYPES에 librarian 있음. [A: category-models, agent-model-requirements.ts] [D] |
| 5.1.168 | #17345 | 옛 agents.librarian 설정 무시 | D | 설정 파일은 그대로 두고 값만 무시. 게이트웨이 쪽은 src/agent/skill-requirements.ts:45 |
| 5.1.168 | #17344 | 브라우저 스킬이 omowright 0.5.3 번들 | D | BrowserSkill CLI 0.7.1 설치. 게이트웨이 코드 사용 아님 |
| 5.1.168 | #17343 | artistry, git, writing, ultrabrain 위임 제거 | A | category-models(상류 model-core/src/category-model-requirements.ts, 패치가 고치는 모델 표). [D] |
| 5.1.168 | #17340 | Senpi 2026.12.20-4: temporarily busy 재시도 | D | 일시 오류를 턴 종료 대신 재시도(PR 17340 본문). 패치 겹침은 확인 안 함 |
| 5.1.168 | #17337 | programming 스킬에 TLA 모델 참고 추가 | D | 번들 스킬 지시문 변경 |
| 5.1.168 | #17337 | review-work, debugging 등에 순서 안전 지시 추가 | D | 번들 스킬 지시문 변경 |
| 5.1.168 | #17254 | CI와 릴리스가 Bun 1.5.0 사용 | E | 릴리스·CI·테스트 도구 |
| 5.1.168 | #17369 | Windows 관찰 probe 추가 | E | Windows 전용 |
| 5.1.167 | #17334 | Senpi 2026.12.20-3: 모델별 구독 한도가 계정 전체를 막지 않음 | A | extra-usage-release, account-hold-recheck와 같은 사용 한도 차단 기능. senpi#9061은 anthropic-subscription/failover.ts 변경(패치 대상 파일 아님). [D] |
| 5.1.167 | #17331 | Senpi 2026.12.20-2와 Linux golden 갱신 | E | Senpi 핀 갱신. 엔진 내용은 senpi 변경 검토 몫 |
| 5.1.167 | #17330 | 긴 세션의 /new, /resume, reload 메모리 누수 수정 | D | feedback, telemetry 구성요소 수정. 패치와 기능 다름 |
| 5.1.167 | #17294 | host 세션 취소가 종료 확인까지 child를 유지 | A | agent-isolation-t18이 cancelTask 호출을 추가. 상류는 senpi-task manager/lifecycle 취소 흐름 변경. run-resume-repeat(rev 24)도 omo-task.js. 같은 함수인지는 추정 |
| 5.1.166 | #17318 | macos-15 parity CI 경로 변경 | E | 릴리스·CI·테스트 도구 |
| 5.1.166 | #17317 | skip_omo_ai 릴리스 경로 추가 | E | 릴리스·CI·테스트 도구 |
| 5.1.166 | #17303 | Keychain helper 경로를 업그레이드에도 고정 | E | OmO 계정 키체인 CLI. 게이트웨이 사용 0건(src/usage.ts의 키체인 읽기는 Claude CLI 항목) |
| 5.1.166 | #17300 | pin bump를 원자적으로 갱신 | E | 릴리스·CI·테스트 도구 |
| 5.1.165 | #17297 | Senpi 2026.12.19-12 고정 | E | 5.1.164와 같은 senpi 핀. Senpi 핀 갱신. 엔진 내용은 senpi 변경 검토 몫 |

## B 흡수 후보

없음. 이 범위에서 패치나 `docs/patch-notes-next.md`의 열린 버그와 같은 문제를 고치는 항목은 찾지 못했습니다(추정). `extra-usage-release`는 구매한 추가 사용량의 차단 해제입니다. #17334, #17371은 모델별·계정별 한도 분리라서 다른 문제입니다.

## D 운영 동작 변화

- #17343: 이전에는 artistry, git, writing, ultrabrain으로 위임했습니다. 이후에는 visual-engineering, quick, unspecified-low, unspecified-high로 읽습니다.
- #17350: ultrabrain의 이전 대상이 unspecified-high에서 deep으로 바뀝니다. 직접 쓴 deep 설정이 우선합니다.
- #17345: librarian 작업자가 있었습니다. 이후에는 explore가 문서·상류 조사까지 하고 agents.librarian 설정은 무시됩니다.
- #17371: 모델 한도와 계정 한도의 reset 시각을 따로 둡니다.
- #17334: 모델 하나의 구독 한도가 계정 전체를 막던 것이 그 모델만 막게 바뀝니다.
- #17340: "Service is temporarily busy"에 턴이 끝났습니다. 이후에는 재시도합니다.
- #17389: 작업이 모델 사용 한도에 걸리면 제공자가 준 reset 시각을 보입니다.
- #17527: thinking 바인딩 거절로 실패하던 재개 Claude 세션이 같은 모델로 다시 시도합니다.
- #17068: Kibitzer recall 뒤 프로젝트 `.omo/mcp.json` 서버 호출이 실패했습니다. 이후에는 계속 동작합니다.
- #17531: gh 안내가 실행당 한 번이었습니다. 이후에는 해당 gh 호출마다 나옵니다.
- #17356: 고정한 background 창 입력은 foreground로 바꾸지 않습니다. 자동 전달의 전환에는 사람 허가가 필요합니다.
- #17344: 브라우저 스킬이 BrowserSkill CLI 0.7.1을 설치합니다.
- #17337, #17510: programming, review-work, debugging, refactor, github 스킬의 지시문이 바뀝니다.

## main이 다시 확인할 것

- #17345: 5.1.188 빌드의 visual-qa 스킬에 librarian이 남는지 확인이 필요합니다. 근거는 `omo-188:packages/omo-senpi/plugin/scripts/senpi-compatibility-guidance.mjs:18`이 explore만 적는다는 것입니다. 빌드는 하지 않았습니다.
- #17294, #17465: 패치 hunk와 상류 함수가 실제로 겹치는지 patch 노드의 대조가 필요합니다.
- #17467: 2026.12.20-8~11의 압축 빈 응답 수정(senpi#9085)과 compaction 패치의 겹침은 확인하지 않았습니다.
- #17340: senpi 쪽 재시도 변경 파일과 `provider-failover`의 겹침은 확인하지 않았습니다.
- 글머리(`- `)가 아닌 문단 두 개는 항목 수에서 뺐습니다. 242행 omowright 0.5.4 갱신(#17534)은 E에 해당합니다. 248행 mailbox 잠금 원자적 발행(#17518)은 team-core 내부 수정이라 E로 봅니다.
