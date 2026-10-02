# 미해결 과제

운영 중 확인됐지만 아직 해결하지 않은 문제를 적습니다. 해결하면 해당 항목에 해결 커밋을 적고 지웁니다.

## Opus(Claude Agent SDK) 모델을 쓸 때 main 세션 압축

**상태:** 미해결. 2026-10-03 장애 이후 main은 `chatgpt-subscription/gpt-6-astra`로 운영 중입니다. Opus 등 `anthropic-subscription` 모델로 다시 바꾸기 전에 해결해야 합니다.

### 증상

- OMO가 재시작된 뒤(런타임 교체, 브리지 재시작 등) main의 다음 요청이 `Prompt is too long`으로 실패합니다.
- 이어서 모든 요청이 "컨텍스트 압축 실패: Context overflow recovery failed"로 끝나고, 작업 결과 알림(`send_custom_message`)도 실패합니다. main이 아무 답도 못 하는 상태가 됩니다.
- 2026-09-27과 2026-10-03(02:08 KST 런타임 교체 직후, 약 142만 토큰 > 한도 100만) 두 번 발생했습니다.

### 원인

- `anthropic-subscription` 모델은 Claude Agent SDK의 상주 세션으로 돕니다. senpi는 이 경로에서 자동 압축을 하지 않습니다(`core/extensions/builtin/compaction/lane-policy.js`, 거부 사유 `external-owner`).
- SDK는 자기 상주 세션 안에서만 압축하고, 그 경계가 senpi 기록으로 넘어오지 않는 경우가 있습니다(10/03 main에는 `claude-sdk-oauth-compact` 기록 0개).
- 그래서 senpi 쪽 main 기록은 계속 커집니다(10/03 당시 세션 파일 35MB).
- OMO가 재시작되면 SDK 상주 세션이 사라집니다. senpi가 쌓인 기록 전체를 요청 하나로 묶어 보내고(`~/.omo/agent/logs/session.log`의 `claude_sdk_oauth_session_continuity kind=flatten`), 이 요청이 한도를 넘습니다.
- overflow 복구용 자동 압축도 `external-owner`로 거부돼 빠져나올 수 없습니다(`~/.omo/agent/logs/compaction.log`).

### 함께 확인된 문제

- 컨텍스트가 큰 상태에서 더 작은 모델로 바꾸면, senpi는 전환을 "압축 후 적용"으로 미뤄 둡니다(`AgentSession._setModel`, `_projectSwitchDeferral`).
- 그런데 `host/omo-bridge/model-control.ts`의 `zgw.set_model`은 이 경우에도 성공을 돌려줍니다. 그래서 `PUT /api/model`은 성공처럼 보이지만 모델은 바뀌지 않습니다.
- 모델을 바꾼 뒤에는 `get_state`로 실제 모델을 다시 읽어야 합니다.

### 당시 복구 방법

1. 지금 컨텍스트를 담을 수 있는 큰 GPT 모델로 바꿉니다. `PUT /api/model`로 `gpt-6-luna`(92만)를 지정했고, 이 경우는 전환이 미뤄지지 않습니다.
2. main 세션에 RPC `compact`를 보냅니다. 수동 압축은 어느 모델 경로에서든 senpi가 직접 합니다. 10/03에는 91초 걸렸고 551,692 토큰이 20,922 토큰으로 줄었습니다.
3. 원래 쓰려던 모델(`gpt-6-astra`)로 바꾸고 `GET /api/model`로 확인합니다.

### 해결 후보 (결정 필요)

- **senpi 압축 설정에 `model` 지정:** `lane-policy.js`가 공식으로 열어 둔 방법입니다. 지정하면 SDK 경로에서도 senpi가 직접 압축합니다. 게이트웨이 OMO의 agent 디렉터리가 지금 `~/.omo/agent`(사용자 CLI와 공유)라서, 게이트웨이 전용 agent 디렉터리를 쓰거나 CLI 영향까지 감안해 정해야 합니다.
- **`anthropic-subscription` `resumeMode: "off"`:** senpi가 매 요청을 직접 만들고 압축도 senpi가 맡습니다. SDK 상주 세션의 캐시 이점은 잃습니다.
- **게이트웨이 쪽 보호 장치:** main에서 수동 압축을 거는 경로가 지금은 없습니다. 압축 명령을 노출하거나, OMO 재시작·런타임 교체 전에 SDK 경로 세션을 먼저 압축하는 절차를 두는 방법이 있습니다.
- **`zgw.set_model` 보완:** 전환이 미뤄졌으면 성공 대신 미뤄졌다고 알리도록 고칩니다.
