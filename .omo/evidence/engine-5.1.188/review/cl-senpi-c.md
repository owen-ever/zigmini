# senpi 변경 기록 검토 C 구간 (작업 2beb4aee)

- 범위: `SCRATCH/dl/senpi-CHANGELOG-2026.12.23-4.md` 3-242줄. 2026.12.23-4부터 2026.12.22까지입니다.
- 항목 수(1단계 명령으로 셈): 40개
- 표의 행 수: 40개
- 빈 버전(항목 없음): 2026.12.22-2, 2026.12.22-1
- 확인 방법: 관련 PR의 파일 목록과 `SCRATCH/maps/filemap.json`을 대조했습니다. 게이트웨이 `src`, `host`, `test/contract`를 검색했습니다. 엔진은 실행하지 않았습니다.
- 표의 "확인됨"은 파일 겹침, 사용처, 소스 내용에만 적용합니다. 실행 중 충돌 여부는 시험 전까지 추정입니다.

## 요약

- 주 분류: A 15, B 1, C 1, D 4, E 19. 합계 40개입니다.
- 이 구간에 세션 파일의 저장 형식 번호를 바꾸는 항목은 없습니다(확인됨: 변경 기록 본문).

큰 위험은 다음과 같습니다.

1. **#9477 멈춘 처리기 건너뛰기.** 60초 넘게 멈춘 처리기는 사람의 다음 입력 때 결과 없이 넘어갑니다. 게이트웨이는 `host/omo-bridge/agent-control.ts:1332`에서 에이전트 지시문과 도구 목록을 넣습니다. `:1363`에서는 허가하지 않은 스킬을 막습니다. 처리기가 멈추면 그 차례에 이 내용이 빠질 수 있습니다. agent-isolation-t17과도 겹칩니다. 코드와 PR 설명은 확인됨, 실제 발생은 추정입니다.
2. **#9491 압축 요청의 그림 제한.** 요약 경로 파일 7개가 바뀝니다. compaction-port를 포함한 압축 패치 대부분과 겹칩니다. 옮길 때 그림 제한과 원문 보호를 함께 지켜야 합니다. 파일 겹침은 확인됨, 충돌은 추정입니다.
3. **#6175 요약 모델 제한.** compaction-port가 고치는 `_resolveCompactionModel`이 바뀝니다. 자기 예비 목록이 있는 세션은 목록 밖의 `compaction.model`을 무시합니다. 쓸 모델이 없으면 요약이 실패합니다. 확인됨(`senpi-188:packages/coding-agent/src/core/agent-session.ts:2665`).
4. **#9467 입력 접수.** `_prompt`의 대기열 분기 세 개가 하나로 합쳐졌습니다. 같은 함수를 account-hold-recheck, compaction-original, extra-usage-release, agent-isolation-t17이 고칩니다. 확인됨. 패치 조각을 다시 맞춰야 한다는 판단은 추정입니다.
5. **#9428 경로 검사 실패 때 거절.** 2초 안에 검사를 끝내지 못한 도구 호출은 실행되지 않습니다. 느린 디스크나 네트워크 폴더에서 `bash`가 거절될 수 있습니다. 코드는 확인됨, 운영 중 빈도는 추정입니다.
6. **#9431, #9420 재시도와 예비 모델.** 예비 모델로 더 빨리 넘어갑니다. fallback-restore와 table-model-missing이 같은 기능을 고칩니다. 파일 겹침은 확인됨, 동작 충돌은 추정입니다.

## 항목 표

| 버전 | PR·이슈 번호 | 항목(한 줄 요약) | 분류 | 근거(겹치는 패치 이름, 게이트웨이 파일:줄, 또는 무관 이유) |
|---|---|---|---|---|
| 2026.12.23-4 | #9516 | 다시 연 세션에서 제공자가 메시지를 거절한 뒤 다음 메시지가 "Cannot read properties of undefined"로 실패하던 문제 수정 | A | compaction-port, compaction-recovery와 같은 파일(`packages/coding-agent/src/core/agent-session.ts`)이고 같은 압축 판단 기능입니다. PR 설명의 수정 위치는 `_checkCompaction`입니다. 이 함수를 직접 고치는 패치 조각은 찾지 못했습니다. 파일 겹침 확인됨 |
| 2026.12.23-3 | #9505 | Opus 5.6 지시문: CI나 검토를 기다리는 것을 추가 작업의 이유로 삼지 않음 | D | 운영자가 Opus 5.6을 쓰면 모델의 행동 지침이 바뀝니다. 바뀐 소스는 `claude-opus-5-6.ts`뿐이고 우리 패치는 이 파일을 고치지 않습니다. 확인됨 |
| 2026.12.23-3 | #9431 | 예비 모델로 바뀐 다음 차례에 차단기가 열린 원래 모델은 한 번만 시도하고, 실패하면 바로 예비 모델로 감 | A (D) | fallback-restore(원래 모델 복귀), table-model-missing, opus-5-6(`retry-fallback/settings.ts`), thinking-scope(`settings-manager.ts`). 파일 겹침 확인됨. 동작 충돌은 추정 |
| 2026.12.23-3 | #1631 | 다른 프로세스가 같은 세션을 연 뒤 그림이 깨져 매 차례 실패하던 문제 수정. 세션 파일에서 그림을 다시 읽음 | A | compaction-original(`session-manager.ts`, `agent-session.ts`). 파일 겹침 확인됨 |
| 2026.12.23-2 | #3549 | TUI의 대기 메시지에 전달 상태를 표시하고, 세션을 닫을 때 남은 글을 다시 열 때 대기열에 넣음 | A (E) | compaction-port, compaction-original이 고치는 `agent-session.ts`의 대기열 코드와 같은 파일입니다. 새 상태 표시는 TUI 화면용입니다. 파일 겹침 확인됨 |
| 2026.12.23-2 | #9159 | Windows에 bash가 없을 때 오류 안내 변경 | E | Windows 전용 |
| 2026.12.23-2 | #9420 | 응답 없는 제공자를 같은 모델로 기다리는 시간을 `retry.maxSameModelWaitMs`(기본 300초)로 제한 | A (D) | table-model-missing, opus-5-6(`retry-fallback/settings.ts`), thinking-scope(`settings-manager.ts`), fallback-restore(`agent-session.ts`). 게이트웨이는 이 설정을 쓰지 않습니다(grep 0건). 확인됨 |
| 2026.12.23-2 | #8493 | Windows Terminal에서 Ctrl+V로 그림 붙이기 | E | Windows 터미널 화면 전용 |
| 2026.12.23-2 | #9497 | Git Bash가 없고 WSL 배포판도 없는 Windows에서 내장 셸 사용 | E | Windows 전용 |
| 2026.12.23 | #9463 | 옮긴 데이터 폴더를 네트워크 경로나 장치 경로로 접근하지 못하게 막음 | E | Windows의 데스크톱 앱 전용 |
| 2026.12.23 | #9487 | 설정 다시 읽기(reload)가 실패해도 실행 중인 확장, 터미널, 배경 작업을 유지함 | A (C) | command-keeper, agent-isolation-t13, agent-isolation-t18(`terminal/extension.ts`), agent-isolation-t05(`_buildRuntime`). 게이트웨이 계약 시험이 `reload`를 부릅니다(`test/contract/session-reload.contract.test.ts:100`). 확인됨 |
| 2026.12.22-10 | #9474 | Windows에서 `kill_bash`가 프로그램을 확인하지 못하면 실패한 단계를 알림 | E | Windows 전용 |
| 2026.12.22-10 | #6175 | 자기 예비 모델 목록이 있는 세션은 그 목록 안의 모델로만 요약하고, 없으면 정해진 오류로 실패함 | A (D) | compaction-port가 같은 함수 `_resolveCompactionModel`을 고칩니다. table-model-missing도 `retry-fallback/settings.ts`에서 겹칩니다. 확인됨 |
| 2026.12.22-10 | #9459 | `/claude-account`가 토큰 갱신 직후의 사용량을 채우고, 비어 있으면 이유를 말함 | A | extra-usage-release(`usage-poller.ts`, `usage-cache.ts`, `limit-store.ts`, `usage-capacity.ts`). 확인됨 |
| 2026.12.22-10 | #9467 | 차례나 자동 압축이 끝나는 순간에 보낸 메시지가 대기열에 멈추지 않고 새 차례를 시작함 | A (C) | 같은 함수 `_prompt`를 account-hold-recheck, compaction-original, extra-usage-release, agent-isolation-t17이 고칩니다. 게이트웨이는 접수 응답의 입력 id를 읽습니다(`src/agent/tool-delivery.ts:380`). 확인됨 |
| 2026.12.22-10 | #9474 | Windows arm64에서 `kill_bash` 뒤 프로그램이 남던 문제 수정 | E | Windows 전용 |
| 2026.12.22-10 | #9477 | 확장의 `input`, `before_agent_start` 처리기가 60초 넘게 멈추면 보고하고, 사람의 다음 입력 때 그 처리기를 건너뜀 | A (C, D) | agent-isolation-t17(`_runInputHandlers`), compaction-port, compaction-recovery, agent-isolation-t09(`runner.ts`). 게이트웨이 처리기: `host/omo-bridge/task-control.ts:262`, `host/omo-bridge/agent-control.ts:1332`, `host/omo-bridge/agent-control.ts:1363`. 확인됨 |
| 2026.12.22-10 | #9484 | `auth check`와 `get_auth_providers`가 거절될 키 참조의 이유를 알리고 키 파일을 최대 1초 또는 10초만 기다림 | A (C) | provider-port(`auth-storage.ts`, `model-runtime.ts`), rpc-login(`auth-storage.ts`, `connection-handler.ts`), rpc-port. 게이트웨이는 `status.configured`만 읽습니다(`src/accounts/service.ts:202`). 확인됨 |
| 2026.12.22-10 | #9484 | `auth.json`에 `$file` 키가 있으면 `get_auth_providers` 전체가 실패하던 문제 수정 | C (A) | 게이트웨이의 계정 목록(`src/accounts/service.ts:700`)과 엔진 설치 검사(`src/engine/install.ts:257`)가 이 명령을 씁니다. provider-port, rpc-login과 파일이 겹칩니다. 확인됨 |
| 2026.12.22-10 | #9418 | Node에서 새 버전의 첫 실행 준비 프로세스가 중단 감시보다 먼저 일을 시작하던 문제 수정 | E | Node로 실행할 때의 시작 준비 코드(`runtime-snapshot/prepare-child.ts`)입니다. 패치와 게이트웨이 사용처가 없습니다. 직접 빌드 때 Bun만 쓴다는 전제는 추정 |
| 2026.12.22-10 | #9491 | 그림이 많은 대화의 압축 요청을 일반 차례와 같은 크기로 제한하고, 그래도 거절되면 그림 없이 다시 보냄 | A (D) | compaction-port, compaction-recovery, compaction-original, compaction-original-payload, compaction-long-context, provider-failover, runtime-compat, agent-isolation-t09. 요약 경로 파일 7개가 겹칩니다. 확인됨 |
| 2026.12.22-10 | #9491 | `images.maxHistoricalImages`를 설정해도 그림의 크기 제한이 유지됨 | E | 기본값은 미설정이고 게이트웨이도 이 설정을 쓰지 않습니다(grep 0건). 바뀐 `core/messages.ts`는 패치 대상이 아닙니다. 확인됨 |
| 2026.12.22-9 | #9370 | `tool_search`의 빈 필터를 무시함 | E | 게이트웨이는 도구 이름만 목록에 둡니다(`src/agent/tool-catalog.ts:50`). 바뀐 `tool-search/tool.ts`는 패치 대상이 아닙니다. 확인됨 |
| 2026.12.22-9 | #9428 | 도구 호출의 경로를 2초 안에 모두 검사하지 못하면 호출 전체를 거절함 | D | macOS에서도 `bash`와 파일 도구에 적용됩니다. `senpi-188:packages/coding-agent/src/core/extensions/builtin/moved-path-guard/index.ts`에서 확인됨 |
| 2026.12.22-9 | #9454 | Windows에서 `kill_bash` 뒤 프로그램이 남았을 수 있음을 알림 | E | Windows 전용 |
| 2026.12.22-9 | #9461 | `link/../file`을 링크가 실제로 가리키는 곳으로 검사함 | D | 옮긴 폴더 보호의 경로 해석이 모든 운영체제에서 바뀝니다. 패치 대상 파일은 아닙니다. 파일은 확인됨, 운영 영향은 추정 |
| 2026.12.22-9 | #9472 | RPC 호스트를 멈출 때 멈춘 작업 프로세스가 남던 문제 수정. 호스트가 자식을 직접 띄움 | A (C) | compile-cache-env, git-guard-env(`host-daemon-env.ts`). 게이트웨이는 부모 pid와 `cli-main.js`로 자식을 찾습니다(`host/omo-bridge/rpc-host-gc.ts:52`, `host/omo-bridge/rpc-host-gc.ts:60`). 확인됨 |
| 2026.12.22-8 | #9426 | Git Bash가 없는 Windows용 내장 bash 추가 | E | Windows 전용. 선택 의존성이 하나 늘어남 |
| 2026.12.22-8 | #9416 | 주 버전이 아닌 의존성 갱신 | E | 동작 항목이 아닌 의존성 관리입니다. 직접 빌드할 때는 대상 태그의 잠금 파일을 써야 합니다 |
| 2026.12.22-8 | #9419 | 웹 도구의 HTML 선택자 해석기 `css-what` 보안 갱신 | E | 엔진 내부 의존성입니다. 게이트웨이 계약은 바뀌지 않습니다. 추정(항목 글 기준) |
| 2026.12.22-8 | #9439 | Windows에서 터미널 세션을 멈출 때 하위 프로그램도 끝냄 | E | Windows 전용 |
| 2026.12.22-7 | #9400 | 대화형 화면 종료 중 끊긴 터미널의 `EIO` 오류 처리 | E | 터미널 화면 전용. 게이트웨이는 RPC로 엔진을 씁니다 |
| 2026.12.22-6 | #9394 | 내장 Windows 셸의 스크립트 찾기와 `timeout` 동작 수정 | E | Windows 전용 |
| 2026.12.22-6 | #9395 | Windows 셸을 찾는 순서 통일 | E | Windows 전용 |
| 2026.12.22-5 | #9396 | Claude Opus 5.6에 전용 지시문, 느린 명령 알림, 예비 모델 목록 추가 | B (A, D) | opus-5-6 패치와 같은 문제(5.6이 옛 지시문을 쓰고 예비 목록이 없음)를 고칩니다. sonnet-5-6과는 일부만 같습니다. 확인됨 |
| 2026.12.22-5 | #9396 | Claude Opus 5.6을 Anthropic의 기본 모델과 첫 추천 모델로 지정 | D (A) | `senpi-188:packages/coding-agent/src/core/model-resolver.ts:46`. 게이트웨이에 저장한 모델이 없으면 엔진의 현재 모델을 씁니다(`src/hub.ts:1850`). opus-5-6과 같은 PR입니다. 확인됨 |
| 2026.12.22-5 | #9392 | Windows 내장 셸 사전 빌드의 고지문 검사 변경 | E | 배포 도구 |
| 2026.12.22-4 | 번호 없음 | Windows 셸 사전 빌드 고지문에 대상 전용 의존성 추가 | E | 배포 도구 |
| 2026.12.22-3 | #6361 | macOS에서 Claude CLI 계정의 사용량을 로그인 키체인의 토큰으로 조회함 | A (D) | extra-usage-release(`usage-poller.ts`, `usage-cache.ts`). 게이트웨이의 사용량 화면은 자체 키체인 조회를 씁니다(`src/usage.ts:187`). 확인됨 |
| 2026.12.22 | #9387 | 첫 차례의 강제 `todo` 호출을 못 하는 제공자 오류 때 강제 없이 한 번 다시 시도함 | A | compaction-original이 같은 함수 `_processAgentEvent`를 고칩니다. table-model-missing은 같은 파일의 예비 모델 판단을 고칩니다. `openai-completions` 제공자에만 해당합니다. 확인됨 |

## B 흡수 후보

- **#9396과 opus-5-6 패치.** 시험으로 증명하기 전까지 후보입니다. 대상 소스에서 네 부분을 확인했습니다.
  - 모델 목록: 대상 소스의 `packages/ai/src/providers/data/anthropic.json`에 `claude-opus-5-6`이 있습니다(확인됨).
  - 예비 모델: 우리 패치와 같은 목록입니다(확인됨: `senpi-188:packages/coding-agent/src/core/retry-fallback/settings.ts:85`).
  - 강제 도구 호출: Opus 5.6을 거절 모델로 다룹니다(확인됨: `senpi-188:packages/ai/src/utils/prompt-cache-ttl.ts:73`).
  - 지시문: 우리 패치는 5.5 지시문을 쓰고, 상류는 5.6 전용 지시문을 씁니다(확인됨: `senpi-188:packages/coding-agent/src/core/extensions/builtin/prompt-preset/matchers.ts:291`). 패치를 빼면 지시문이 바뀝니다.
- **#9396과 sonnet-5-6 패치는 일부만 겹칩니다.** 모델 목록과 강제 도구 호출은 대상 소스에 있습니다(확인됨). Sonnet 지시문 표시는 5.5만 받습니다(확인됨: `senpi-188:packages/coding-agent/src/core/extensions/builtin/prompt-preset/matchers.ts:303`). 따라서 5.6에 5.5 지시문을 주는 부분은 남겨야 합니다.
- category-models는 이 항목으로 흡수되지 않습니다. 하위 작업 분류표는 OMO 쪽 파일입니다.
- 이 구간에서 `docs/patch-notes-next.md`의 미해결 버그와 같은 문제로 입증한 항목은 없습니다.

## D 운영 동작 변화

주 분류나 부 분류가 D인 항목 중 운영자가 알아볼 수 있는 변화입니다.

- **#9396 기본 모델.** 전: Anthropic 기본 모델은 Opus 5.5입니다. 후: Opus 5.6입니다. 저장한 모델이 있으면 그 모델을 유지할 것으로 봅니다(추정).
- **#9396 예비 모델.** 전: 우리 패치에서 Fable의 예비 모델은 Opus 5.6으로 시작하지 않습니다. 후: Fable 5 계열과 GPT-6.2 Astra의 첫 예비 모델이 Opus 5.6입니다. GPT에서 Claude로 넘어가는 감시 목록 항목이 다시 바뀝니다.
- **#9396 느린 명령 알림.** 전: 알림이 없습니다. 후: Opus 5.6에서 15초 넘는 명령 뒤 최대 1분에 한 번 모델에 알림을 넣습니다.
- **#9505 기다릴 때의 행동.** 전: 기다림을 줄이는 일을 찾으라고 지시합니다. 후: 요청한 일만 끝내고 무엇을 기다리는지 말하라고 지시합니다.
- **#9428 경로 검사.** 전: 경로 64개까지만 자세히 검사하고 일부 검사 오류는 통과시킵니다. 후: 모든 경로를 2초 안에 검사하지 못하면 거절하고 이유를 알립니다.
- **#9461 링크 경로.** 전: `link/../file`을 글자대로 줄여 검사합니다. 후: 링크가 가리키는 실제 위치로 검사합니다.
- **#9420 응답 없는 모델.** 전: 기본값에서 예비 모델까지 약 30분 걸릴 수 있습니다. 후: 실패한 시도 시간이 합계 300초가 되면 다음 실패 때 넘어갑니다. 예비 모델이 있을 때만 적용합니다.
- **#9431 원래 모델 복귀.** 전: 다음 차례에 고장 난 원래 모델을 여러 번 다시 시도합니다. 후: 한 번만 시도합니다.
- **#6175 요약 모델.** 전: 목록 밖의 아무 인증된 모델로도 요약할 수 있습니다. 후: 자기 목록이 있는 세션은 목록 안에서만 요약합니다.
- **#9477 멈춘 세션.** 전: 처리기가 멈추면 이후 메시지가 대기열에만 쌓입니다. 후: 60초 뒤 멈춤을 보고하고 다음 메시지로 풀립니다.
- **#9491 그림이 많은 대화.** 전: 요청이 너무 커서 압축이 실패할 수 있습니다. 후: 그림을 24MiB 안으로 줄이고, 거절되면 그림 없이 다시 보냅니다.
- **#6361 Claude 사용량.** 전: macOS의 CLI 계정은 첫 차례 전까지 엔진에 사용량이 없습니다. 후: 엔진이 키체인을 읽어 먼저 조회합니다. 키체인을 읽지 못하면 한 시간 뒤 다시 시도합니다.

## main이 다시 확인할 것

- **#9477:** 멈춘 `before_agent_start`를 건너뛴 차례에도 등록 에이전트의 도구 제한이 유지되는지 시험해야 합니다. 이 검토는 제한이 풀린다고 입증하지 않았습니다.
- **#6175:** 하위 작업의 예비 목록에 요약용 모델이 들어 있는지 OMO 쪽 코드에서 확인해야 합니다. 없으면 설정한 요약 모델을 쓰지 않습니다.
- **#9472:** 직접 빌드가 묶음 파일을 쓰면 자식의 실행 경로가 `cli-main.js`와 다를 수 있습니다(추정). `host/omo-bridge/rpc-host-gc.ts:52`의 판별식을 새 빌드에서 확인해야 합니다.
- **#1631:** 업데이트 인계 중 두 엔진이 같은 세션을 여는 경우와 관련될 수 있습니다(추정). PR도 폴더를 지운 프로세스를 밝히지 못했습니다.
- **#9396:** 운영 설정의 기본 모델은 열어 보지 않았습니다. 기본 모델 변화가 이 설치에 적용되는지는 미확인입니다.
- **함수 겹침:** 패치 조각의 글을 5.1.79 원본과 맞춰 함수 이름을 찾았습니다. 일부 조각은 이름을 찾지 못했습니다. 패치별 검토의 결과를 우선해 주십시오.
