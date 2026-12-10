# 미해결 과제

운영 중 확인됐지만 아직 해결하지 않은 문제를 적습니다. 해결하면 해당 항목에 해결 커밋을 적고 지웁니다.

다음 패치에서 고칠 버그의 목록, 상태, 예정 버전은 [`patch-notes-next.md`](patch-notes-next.md)에 적습니다. 이 문서는 원인 조사의 긴 기록을 둡니다.

## Opus(Claude Agent SDK) 모델을 쓸 때 main 세션 압축

**상태:** 일부 해결(2026-10-04).

- 운영 OMO가 `5.1.10-zgw`로 바뀌었습니다. 넘친 뒤 복구 코드(아래 "omo 최신판의 처리 방식")가 운영에 들어왔습니다.
- 공유 설정 `~/.omo/agent/settings.json`에 `compaction.model = chatgpt-subscription/gpt-6-luna`를 적용했습니다.
- main은 2026-10-04부터 다시 `anthropic-subscription/claude-opus-5-5`로 운영합니다.
- 남은 확인: 아래 "검증 기준" 1~3을 운영 Claude 세션에서 아직 관찰하지 않았습니다.

### 증상

- OMO가 재시작된 뒤(런타임 교체, 브리지 재시작 등) main의 다음 요청이 `Prompt is too long`으로 실패합니다.
- 이어서 모든 요청이 "컨텍스트 압축 실패: Context overflow recovery failed"로 끝나고, 작업 결과 알림(`send_custom_message`)도 실패합니다. main이 아무 답도 못 하는 상태가 됩니다.
- 2026-09-27과 2026-10-03(02:08 KST 런타임 교체 직후, 약 142만 토큰 > 한도 100만) 두 번 발생했습니다.

### 원인

- `anthropic-subscription` 모델은 Claude Agent SDK의 상주 세션으로 돕니다. senpi는 이 경로에서 자동 압축을 하지 않습니다(`core/extensions/builtin/compaction/lane-policy.js`, 거부 사유 `external-owner`).
- SDK는 자기 상주 세션 안에서만 압축하고, 그 경계가 senpi 기록으로 넘어오지 않는 경우가 있습니다(10/03 main에는 `claude-sdk-oauth-compact` 기록 0개).
- 그래서 senpi 쪽 main 기록은 계속 커집니다(10/03 당시 세션 파일 35MB).
- OMO가 재시작되거나 세션이 30분 동안 쉬면 SDK 상주 세션이 사라집니다(senpi `docs/providers.md`: "Idle sessions retire after 30 minutes", "After a senpi process restart the lane always starts fresh"). 그러면 senpi가 쌓인 기록 전체를 요청 하나로 묶어 보내고(`~/.omo/agent/logs/session.log`의 `claude_sdk_oauth_session_continuity kind=flatten`), 이 요청이 한도를 넘습니다. 재시작뿐 아니라 긴 유휴 뒤에도 생길 수 있습니다.
- overflow 복구용 자동 압축도 `external-owner`로 거부돼 빠져나올 수 없습니다(`~/.omo/agent/logs/compaction.log`).

### 함께 확인된 문제

- 컨텍스트가 큰 상태에서 더 작은 모델로 바꾸면, senpi는 전환을 "압축 후 적용"으로 미뤄 둡니다(`AgentSession._setModel`, `_projectSwitchDeferral`).
- 그런데 `host/omo-bridge/model-control.ts`의 `zgw.set_model`은 이 경우에도 성공을 돌려줍니다. 그래서 `PUT /api/model`은 성공처럼 보이지만 모델은 바뀌지 않습니다.
- 모델을 바꾼 뒤에는 `get_state`로 실제 모델을 다시 읽어야 합니다.

### 당시 복구 방법

1. 지금 컨텍스트를 담을 수 있는 큰 GPT 모델로 바꿉니다. `PUT /api/model`로 `gpt-6-luna`(92만)를 지정했고, 이 경우는 전환이 미뤄지지 않습니다.
2. main 세션에 RPC `compact`를 보냅니다. 수동 압축은 어느 모델 경로에서든 senpi가 직접 합니다. 10/03에는 91초 걸렸고 551,692 토큰이 20,922 토큰으로 줄었습니다.
3. 원래 쓰려던 모델(`gpt-6-astra`)로 바꾸고 `GET /api/model`로 확인합니다.

### 권장 해결: 압축 설정 `compaction.model` 지정

OMO의 "자동 압축" 스위치는 두 개입니다.

| 스위치 | 대상 | Claude(`anthropic-subscription`)에서 |
| --- | --- | --- |
| senpi `compaction.enabled`(세션 상태의 `autoCompactionEnabled`) | senpi가 가진 대화 기록(세션 파일) | 켜져 있어도 동작하지 않음(`external-owner`) |
| Claude Code `autoCompactEnabled: true`(senpi가 SDK를 띄울 때 항상 켬) | Claude Code 상주 세션의 대화 | 동작하지만 senpi 기록은 줄지 않음 |

`compaction.model`을 지정하면 Claude 경로에서도 첫 번째 스위치가 다시 동작합니다. senpi가 지정한 모델로 자기 기록을 요약해 평소에도 작게 유지하므로, 재시작이나 30분 유휴 뒤 flatten이 일어나도 넘치지 않습니다(`lane-policy.js`의 `getCompactionSettings().model` 분기). 게이트웨이 코드를 바꿀 필요가 없습니다.

- **설정 위치와 형식:** OMO agent 디렉터리의 `settings.json`에 `"compaction": { "model": "<provider>/<modelId>" }`를 넣습니다. 형식이 틀리거나 모델을 찾지 못하면 세션 모델로 요약합니다(`AgentSession._resolveCompactionModel`).
- **공식 문서 상황(senpi 2026.10.2 기준):** `docs/settings.md`의 압축 설정 표에는 `compaction.model`이 없습니다. CHANGELOG("Re-enable senpi compaction on Claude SDK OAuth lanes when `compaction.model` is configured … falling back safely to the session model")와 코드 주석("compact on a cheaper/different model")에만 있고, 권장 모델은 적혀 있지 않습니다.
- **요약 모델 고르는 기준(우리 판단):** 요약할 기록을 한 번에 담을 수 있도록 컨텍스트가 커야 하고, 인증이 되어 있어야 합니다. 2026-10-03 사용자 결정으로 `chatgpt-subscription/gpt-6-luna`(컨텍스트 92만)를 씁니다. 요약 시간 제한(`compaction.summarizationMaxDurationMs`)의 기본값은 입력 크기에 따라 늘어납니다.
- **요약 모델이 적용되는 범위(5.1.12 확인):** `compaction.model`은 기본 압축 경로의 요약 호출에만 쓰입니다(`agent-session.js`의 `_resolveCompactionModel`). OMO 내장 압축 확장이 요약을 먼저 만들면(유휴·선행 요약, `compaction/speculative.js`의 `context.model`) 세션 모델로 요약하고, `threshold`·`overflow` 압축도 그 결과를 먼저 쓸 수 있습니다. 2026-10-03 격리 시험에서 루나를 설정했는데도 확장 경로가 세션 모델(Sonnet)로 요약한 것을 호출 스택으로 확인했습니다. 따라서 이 설정의 핵심 효과는 "Claude 경로에서 senpi 자동 압축을 다시 켜는 것"이고, 루나가 직접 요약하는 것은 기본 경로뿐입니다. 확장 경로에는 Claude 장애·한도에서 분리되는 효과가 없습니다.
- **줄어드는 것:** 원본 세션 파일이 아니라 다음 요청에 쓰이는 유효 문맥입니다. 세션 파일은 append-only라 압축 뒤에도 그대로 남습니다.
- **대가:** senpi가 압축하면 Claude 상주 세션을 새로 시작하므로 그 턴은 프롬프트 캐시 이점을 잃습니다.
- **적용 범위:** 게이트웨이 OMO의 agent 디렉터리가 `~/.omo/agent`(사용자 CLI와 공유)라서 사용자 CLI에도 같이 적용됩니다. CLI도 Claude를 쓰면 같은 문제가 생길 수 있어 함께 해결됩니다.
- **적용 시점:** 2026-10-04에 적용했습니다(사용자 결정). 격리 환경에서는 Claude 인증이 거절돼 사전 검증하지 못했습니다.
- **검증 기준:** "루나 호출 여부"가 아니라 아래를 모두 확인합니다. 압축 경로(확장 / 기본 / Claude SDK 자체)는 트리거 이름이 아니라 실제 호출 경로와 모델로 구분해 기록합니다.
  1. Claude 세션에서 자동 요약이 성공합니다. `compaction.log`의 `accepted`만으로는 부족합니다. 결정적 축소(deterministic fallback)도 `accepted`로 기록되기 때문입니다.
  2. 다음 요청의 유효 문맥이 줄어듭니다.
  3. OMO 재시작과 30분 유휴 뒤에도 다음 요청이 한도 안에 들어갑니다.
- **루나 실패 시 Sonnet 재시도(후속):** 확장 경로는 이미 세션 모델로 요약하므로, 이 재시도는 기본 경로에서 실제로 필요하다고 확인될 때로 범위를 줄입니다. 결정적 축소가 끝난 뒤 다시 압축하면 원문을 다시 요약한다는 보장이 없으므로, 재시도는 원문을 유지한 상태에서 해야 합니다.

### omo 최신판(5.1.10~5.1.12)의 처리 방식

omo 최신판은 이 문제를 아래와 같이 다룹니다(`anthropic-subscription/cold-seed-budget.js`, `compaction/lane-policy.js`). 이전 운영 런타임(5.0.1-task7)에는 없었습니다. 2026-10-04부터 운영 `5.1.10-zgw`에 있습니다.

1. **보내기 전 예산 검사:** flatten·bootstrap처럼 기록 전체를 다시 보내는 요청은 보내기 전에 크기를 어림잡습니다(UTF-8 바이트/4). 모델 한도를 넘으면 SDK로 보내지 않고 "The conversation is too long to resend … Compacting it and retrying" 오류로 바로 멈춥니다. 이 어림값은 이전에 거절됐을 때 제공자가 알려준 실제 토큰 수로 보정합니다.
2. **실패 표시:** 한도를 넘어 실패한 턴에는 `claude_sdk_oauth_cold_seed_overflow` 표시를 남깁니다. 표시는 세션 기록에 저장되므로 OMO가 재시작돼도 복구할 수 있습니다.
3. **복구 압축은 senpi가 맡음:** 마지막 압축 이후 마지막 응답이 이 표시를 달고 있으면, SDK 경로에서도 overflow 복구 압축을 senpi가 직접 하고 다시 보냅니다. 평소 상주 세션의 자동 압축은 여전히 SDK가 맡습니다.
4. **수동 압축:** 어느 경로에서든 senpi가 직접 합니다. 5.0.1도 같습니다.

5.1.12(senpi 2026.10.2)도 이 두 파일이 5.1.10과 똑같습니다. 다만 이것은 넘친 뒤에 복구하는 것이고, 평소에 senpi 기록을 줄이지는 않습니다. 코드로만 확인했고 실제 SDK로 시험하지는 않았습니다. task7과 shared-auth 변경은 `host/omo-check/patches/omo-5.1.10-*.patch`로 옮겨져 운영 빌드에 들어 있습니다.

### 게이트웨이에서 같은 효과를 내는 방법(보조)

`compaction.model`을 지정하면 아래 "미리 줄이기"는 OMO가 자체로 합니다. 설정을 쓸 수 없을 때만 게이트웨이 쪽에 둡니다.

omo가 쓰는 원리는 두 가지입니다. 하나는 "flatten이 넘치면 senpi가 압축한다", 다른 하나는 "수동 압축은 언제나 senpi가 한다"입니다. 게이트웨이는 RPC `compact`(수동 압축)와 `get_state`의 `contextUsage`만으로 지금 런타임에서도 같은 효과를 낼 수 있습니다.

- **미리 줄이기(권장):** main이 `anthropic-subscription`일 때는 senpi 자동 압축이 꺼져 있습니다. 그러므로 main이 쉬고 있을 때 `contextUsage.tokens`가 기준(예: 모델 컨텍스트의 50%)을 넘으면 게이트웨이가 RPC `compact`를 보냅니다. senpi 기록이 항상 한도 안에 있으면 OMO가 재시작돼 flatten이 일어나도 넘치지 않습니다. 기존 5분 주기 세션 점검 자리에 붙이면 됩니다.
- **OMO 재시작 전 압축:** 런타임 교체·브리지 재시작 절차에, SDK 경로를 쓰는 세션을 먼저 `compact`하는 단계를 넣습니다.
- **넘친 뒤 복구(omo 1~3단계의 게이트웨이판):** main 요청이 `Prompt is too long` 또는 `Context overflow recovery failed`로 끝나면, 게이트웨이가 `compact`를 한 번 보내고 결과를 사용자에게 알립니다. 다시 보낼지는 연속성 보호 정책(자동 재전송 없음)에 맞춰 사용자가 정합니다.
- **주의:** SDK 경로에서 수동 압축을 하면 요약도 그 모델로 만듭니다. 요약할 기록이 한도보다 크면 실패할 수 있습니다. 미리 줄이기를 우선하고, 이미 너무 커졌다면 10/03처럼 큰 컨텍스트 GPT 모델로 잠시 바꿔 압축합니다. 압축 설정에 `model`을 지정해 두면 요약 모델을 고정할 수도 있습니다.

### 해결 후보와 상태

- **senpi 압축 설정에 `model` 지정:** 적용됨(2026-10-04, `gpt-6-luna`).
- **omo 5.1.10 이상 도입:** 적용됨(2026-10-04, `5.1.10-zgw`).
- **`anthropic-subscription` `resumeMode: "off"`:** 미적용. senpi가 매 요청을 직접 만들고 압축도 senpi가 맡습니다. SDK 상주 세션의 캐시 이점은 잃습니다.
- **게이트웨이 쪽 보호 장치:** 미적용. 위 "게이트웨이에서 같은 효과를 내는 방법"입니다.
- **`zgw.set_model` 보완:** 미적용. 전환이 미뤄졌으면 성공 대신 미뤄졌다고 알리도록 고칩니다.

## OpenAI 원격 압축 뒤 Claude 모델로 바꾸면 맥락을 잃음

**상태:** 미해결. 우회 절차만 있습니다.

### 증상과 원인

- `chatgpt-subscription` 모델 세션에서 압축하면 senpi는 OpenAI 원격 압축을 씁니다(`compaction/openai-remote*.js`). 결과는 암호화된 OpenAI 전용 항목 1개와 한 줄 요약("OpenAI remote compaction retained 1 native item")입니다.
- 이 항목은 같은 제공자·API(`chatgpt-subscription` + `openai-codex-responses`)의 모델만 읽습니다(`openai-remote-model.js`의 `matchesOpenAiRemoteCompactionIdentity`).
- 모델 전환 처리(`compaction/model-selection.js`)에는 다른 제공자용 변환이 없습니다. 그래서 압축 뒤 Claude로 바꾸면 Claude는 한 줄 요약과 압축 뒤 기록만 봅니다.
- 2026-10-04 main 압축(73.6만 → 1만 토큰)에서 확인했습니다.

### 우회 절차 (2026-10-04에 사용)

1. GPT 모델 상태의 main에게 맥락을 `~/.zigmini-gateway/handoff/main-context.md` 파일 하나에 쓰게 합니다. 파일은 덮어씁니다.
2. 작업자가 파일을 읽고 낡은 사실을 바로잡습니다.
3. `PUT /api/model`로 Claude 모델로 바꾸고 `GET /api/model`로 확인합니다.
4. Claude main에게 그 파일을 읽고 맥락으로 쓰게 합니다.

## OMO 상류: 새 기억 저장소의 첫 커밋 경쟁 (버그 535)

- **증상:** 새 기억 저장소를 처음 쓰는 두 작업이 동시에 시작하면 회고·꿈 실행이 "initialize local memory failed: nothing to commit"으로 실패하고 `active.lock`이 남거나, 사실 추출이 "your current branch 'main' does not have any commits yet"으로 대기에 머뭅니다. 에이전트 격리 작업 8a5b5044의 검증에서 약 5회에 1회 봤습니다.
- **원인(확인됨, git 단계 재현):** stock OMO 5.1.79의 저장소 초기화는 잠금 없이, head를 다시 보지 않고 첫 커밋을 만듭니다. 회고·꿈 실행과 사실 추출은 `.git`이 있는지만 보고 초기화를 부르고, 쓰기 잠금은 기억 도구만 잡습니다.
- **영향:** 새 설치나 새 기억 저장소의 첫 배경 실행. 운영 영향은 낮습니다. 게이트웨이 시험은 main 기억 쪽지를 먼저 써서 저장소를 미리 만듭니다.
- **처리:** OMO 상류 문제입니다. 패치 예정 노트 [버그 535](patch-notes-next.md)에서 추적합니다. 게이트웨이 패치로 고칠지는 정하지 않았습니다.
- **근거:** `.omo/evidence/agent-isolation/8a5b5044/reflect/verify-attempt-1/notes.md:93-101`, `.omo/evidence/agent-isolation/8a5b5044/reflect/A.md:17`.
