# B·C·D. 원본 비교, 게이트웨이 입력, 과거 버그

## B. 원래 OMO와의 비교

원본 확인: `~/.zigmini/omo/5.1.51`의 압축 폴더(`dist/core/extensions/builtin/compaction/`)와 `dist/core/compaction/compaction.js`는 npm `@code-yeongyu/senpi@2026.10.27-1` 묶음과 같습니다(`diff -r` 차이 없음). 직접 쓰는 OMO(전역 `omo-ai 5.1.55`, `@code-yeongyu/senpi 2026.10.30-1`)의 `speculative.js`는 원본 5.1.51과 같은 파일입니다.

| 항목 | 원본 5.1.51 (직접 쓰는 OMO와 같음) | 게이트웨이 패치 5.1.51-zgw.6 | 원인 작용 |
| --- | --- | --- | --- |
| 모델 응답의 새 의도 | 그대로 저장: `parsedSummary.taskIntent ?? 상속값` (원본 `speculative.js:306`) | 상속값과 `!==`이면 요약 전체를 버림 (`speculative.js:403-405`) | **있음. 갈라지는 지점** |
| 상속 의도 읽기 | `details.taskIntent`만, 4096바이트 상한 (원본 `task-intent.js:33-55`) | 마지막 요약 본문의 `<task-intent>` 블록 전체, 상한 없음 (`task-intent.js:33-56`, `:46`) | 이번 사건은 868자라 영향 없음 |
| 저장 형태 | 요약 본문에 의도를 넣지 않음 | 요약 본문 앞에 `<task-intent>` + 인용 안내를 붙임 (`taskIntentSummary`, `task-intent.js:95-103`) | 다음 요약 요청의 이전 요약에도 블록이 들어감 |
| 프롬프트 R3 | "Where a previous summary is supplied, treat its User Requests, Final Goal, and Constraints fields as IMMUTABLE. Append, never rewrite" (원본 `prompts.js:22`) | "Preserve original requests and durable constraints as quoted provenance. Latest explicit user steering governs the current goal and next action." (`prompts.js:22`) | **있음.** 갱신을 허용하는 쪽으로 바뀜 |
| 의도 블록 안내 위치 | 안내 문장이 `<task-intent>` 블록 안 (원본 `prompts.js:7-14`) | 안내 문장이 블록 밖, 바로 뒤 (`prompts.js:7-14`) | 안내 문장 자체가 의도에 들어가지 않게 바꾼 것. 문장 내용("Newer explicit user steering overrides it")은 같음 |
| turn_prefix 경로 | 의도가 있으면 의도 지시 없이 turn_prefix 프롬프트 (원본 `prompts.js:217-219`) | update 경로로 넘김 (`prompts.js:217`) | update 경로의 블록 재출력 요구가 더 넓게 적용 |
| 요약 실패 뒤 | 일부 실패(시간 초과, 스트림 잘림, overflow 등)는 결정적 대체 압축 `createRequiredCompactionFallback`으로 적용 (원본 `index.js:325-345`, `:487-496`, `deterministic-fallback.js:120-`) | 대체 압축 없이 실패 이벤트, 차단기 +1, 차례 중단 (`index.js:327-334`, `:497`, `:517`) | 실패의 결과를 키움(원인 자체는 아님) |
| 미리 만든 요약(warm/speculative), idle 적용 | 있음 (원본 `index.js:212` `idle_applied` 등) | 있음 (`index.js:110`, `:194`) | 둘 다 있음. "패치에서 온 코드"라는 앞 답변은 틀림 |
| 복구 경로 | 원본에도 있음(위 대체 압축, `REJECTED_RECOVERY_ENTRY`) | 대체 압축 대신 실패 반환 | 위와 같음 |

검사의 출처: `host/omo-check/patches/omo-5.1.35-compaction-intent.patch`가 `speculative.js`에 비교 검사를 처음 넣었습니다. 같은 내용이 `omo-5.1.44-compaction-port.patch`, `omo-5.1.48-compaction-port.patch`, `omo-5.1.48-compaction-recovery.patch`, `omo-5.1.51-compaction-port.patch`, `omo-5.1.51-compaction-recovery.patch`에 이어집니다(`grep -l 'protected task intent'`).

결정적 재현(E): 같은 실제 응답 12건을 원본 엔진 `runExtensionCompaction`에 넣으면 12건 모두 수용입니다. 패치 엔진은 11건 실패입니다(`replay-results.md`).

## C. 게이트웨이 세션에만 들어가는 입력과 분기 영향

세션: `~/.zigmini-gateway/omo-agent/sessions/zgw-work-c73df03b….jsonl`(68,611,635바이트, 2026-11-14 시작). 집계는 세션 사본에서 했습니다.

| 입력 | 이 세션의 양 | 영향받는 분기 | 근거 |
| --- | --- | --- | --- |
| 작업 명령 `ZGW_WORK_COMMAND` | 전체 26건(seq 1~28), 직전 압축(11-17, 6978행) 뒤 9건(seq 19~27, 실패 중 28) | 보호 의도 검사(5번). 모델이 새 명령을 의도 블록에 넣음 | 실패 응답의 의도 블록에 "최신 사용자(main) 지시(command_seq 19~27)가 우선합니다", "하위 작업은 Claude 구독(유료 API 금지)으로 띄웁니다"가 들어감(SDK 기록 `4b535d32…`) |
| 자동 계속 `goal-continuation` | 전체 154건 857,210자, 직전 압축 뒤 72건 522,650자 | 같은 분기. "Keep the full objective intact"와 목표 전문을 매번 넣음 | 세션 custom_message 집계 |
| 깨우기·알림·기억 주입(버그 364 종류) | 직전 압축 뒤 `omo-senpi:wake` 18건, `senpi-monitor` 25건, `omo-kibitzer:recall` 12건, `omo-memory:notice` 16건 | 요약할 양을 늘려 임계값 도달을 앞당김. 의도 검사 실패와 직접 관련 근거 없음 | 같은 집계 |
| 큰 도구 결과(버그 319) | 직전 압축 뒤 toolResult 173건 587,049자 | 요약 요청 크기. 이번 실패 종류(`incomplete`)와 무관. 요청 입력은 약 68~74만 토큰으로 창 안 | SDK 기록 usage |
| 세션 수명·크기 | 5일, 실패 때 81~89만 토큰(창 100만) | 차례 시작 전 차단 압축(임계값)과 idle 미리 요약이 자주 돎 | `~/.omo/agent/logs/compaction.log` |
| 보호 의도에 저장된 것 | 첫 압축(11-14, 885행, gpt-6-luna, turn_prefix)에서 모델이 쓴 868자 블록: ORIGINAL_REQUEST(첫 명령의 한 줄), TASK_TYPE, MUST_PRESERVE, MUST_NOT_LOSE. 첫 명령 원문은 9,700자 | 보호 의도 검사의 비교 기준 | 6개 압축 항목의 의도 해시가 모두 같음(`286f5b4af0e6`) |
| 대화 모델 변경 | 11-19 05:42 UTC `chatgpt-subscription/gpt-6-astra` → `anthropic-subscription/claude-opus-5-5`(7901행) | 요약 모델이 같은 공급자의 `claude-sonnet-5-5`로 바뀜 | 압축 항목 details `requestedModel` |
| 브리지 확장 custom 항목 | `work-custody`, `session-lifecycle`, `claude-sdk-oauth-binding`, `zgw.native_permission_replied` 등 | 대화 메시지가 아니라 요약 입력에 들어가지 않음(`custom`은 LLM 메시지로 바뀌지 않음, 추정) | 실패 창 304개 항목 집계 |

main 대화: `gateway.log`의 `incomplete` 8건은 모두 "Compaction changed protected task intent"이고 요약 모델은 `chatgpt-subscription/gpt-6-astra`·`gpt-6.1-sol`입니다. 응답 원문은 없습니다.

## D. 과거 압축 버그

| 번호 | 다룬 것 | A의 분기 | 상태 | 왜 이번 실패가 계속되는가 |
| --- | --- | --- | --- | --- |
| 10 | OpenAI 원격 압축 뒤 Claude로 바꾸면 맥락 손실 | 원격 압축 경로(이번 사건 무관) | 미해결, 우회만 (`docs/patch-notes-next.md:1129`) | 다른 경로 |
| 11 | Opus main 압축 대책 운영 미검증 | 요약 모델 선택 | 미해결 (`:1137`) | 검사 자체를 다루지 않음 |
| 74 | 같은 압축 기록이 100ms 안에 2~3번 쓰임 | 세션 기록 쓰기 | 미해결 (`:1190`) | 무관 |
| 81 | 늦게 등록된 MCP 도구가 차례 전 압축을 취소 | 차례 시작 전 차단 압축 | 미해결, 운영 0건 (`:1291`) | 무관 |
| 144 | main 세션 교체 기준 재정의 | 시작 조건(세션 교체) | 기록만 (`:1939`) | 작업 세션에 적용 안 됨 |
| 177 | Sonnet 거절 뒤 비상 축소 수용 | 거절(refused) 분기 | 미해결 (`:1530`) | 다른 분기 |
| 223 | 압축 실패 종류·이유 로그(main) | 실패 기록 | 출하 0.9.0-beta.3 (`CHANGELOG.md:426`) | 기록만 함. 작업 세션에는 없음(버그 383) |
| 224 | 압축 실패 뒤 main 교착, 2회 실패 새 세션 | 실패 뒤 복구(main) | 출하 0.9.0-beta.3 (`CHANGELOG.md:375`, `:383`) | 실패 원인을 없애지 않음. 작업 세션에는 없음 |
| 235 | 계정 차단 때 원래 오류가 진단에 안 남음 | 실패 기록 | 미해결 (`:909`) | 무관 |
| 319 | 큰 도구 결과로 "Prompt is too long" 2회 실패 | 요청 크기 `context_budget` | 미해결 (`:758`) | 종류가 다름(`context_budget`) |
| 357 | 요청 원문을 코드로 보존, 글자 비교 대체 | **보호 의도 검사(5번)** | 계획, 미착수 (`:1651`) | 바로 이 검사를 다루지만 구현 안 됨 |
| 362 | 요약 호출 사용량이 세션에 없음 | 사용량 기록 | 미해결 (`:304`) | 무관. 이번 실패 12번의 사용량도 세션에 없음 |
| 364 | 숨은 주입 글이 요약을 앞당김 | 시작 조건(양) | 미해결 (`:320`) | 실패 원인이 아님 |

줄 번호는 이 worktree(dev `dfb10d44` 기준)의 파일입니다. 엔진 쪽 수정 패치로 이어진 번호는 찾지 못했습니다.
