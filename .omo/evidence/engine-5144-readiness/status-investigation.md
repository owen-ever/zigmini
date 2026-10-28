# 버그 200: 상태 알림 계약 조사

## 결론과 범위

2026-10-23 읽기 전용 조사입니다. 작업 트리는 `~/Developer/zigmini-engine-5144-readiness`, 브랜치는 `fix/engine-5144-readiness`, HEAD는 요청한 `55fd077a29e5084f84123f5c6cd498918d93a984`와 일치했습니다. 최초 작업 트리는 깨끗했습니다.

**입증된 결함은 테스트의 인과 관계 부재입니다.** 현재 테스트는 알림을 발생시키지 않고 공유 이벤트 배열을 즉시 검색합니다. 알림 계약은 확장이 `ctx.ui.notify(message, level)`를 호출했을 때의 프레임 형식입니다. 세션 시작이나 정상 모델 응답이 반드시 알림을 발생시킨다는 계약은 확인되지 않았습니다. 따라서 기존 실패는 후보 엔진의 알림 전송 회귀를 입증하지 않습니다.

원본 로그는 `typeof notify?.message === "undefined"`만 보존합니다. 이는 검색 결과가 없을 때와 검색된 프레임에 `message`가 없을 때 모두 가능합니다. 원본 이벤트 덤프가 없으므로 **실패 당시의 두 경우를 구분할 수 없습니다.** 런타임 원인 전환 실험도 이번 조사에서는 실행하지 않았습니다.

최소 수정 권고는 알림 계약 테스트의 입력과 동기화만 보완하는 것입니다. 제품 코드, 설치 엔진, 후보 패치, compat 기대값을 바꿀 근거는 없습니다. 이 보고서는 테스트 수정이나 엔진 교체 완료를 주장하지 않습니다.

## 출처 표기

- `R` = `~/Developer/zigmini-engine-5144-readiness`
- `S` = `~/Developer/zigmini-omo-check-5377caaa`
- `E` = `S/.omo/evidence/omo-5144-5377caaa`
- `B` = `~/.zigmini/omo/5.1.35-zgw.8/node_modules/@code-yeongyu/senpi`
- `C` = `~/Developer/zigmini-omo-check-5377caaa-lab/engine/omo/5.1.44-zgw/node_modules/@code-yeongyu/senpi`

`S`, 기존 lab, 설치된 `.8`은 읽기만 했습니다. 아래 줄 번호는 이 조사에서 읽은 파일 기준입니다.

## 원본 실패와 후보 비교

| 대상 | 정확한 근거 | 관측 결과 |
|---|---|---|
| 고정 입력 | `E/results.md:11-15`, `E/execution-inputs.md:5-12` | 같은 기준 소스, 기준 OMO 5.1.35/Senpi 2026.10.16, 후보 OMO 5.1.44/Senpi 2026.10.21-3 |
| 기준 실패 | `E/baseline-suite.log:2980-3003` | 플러그인 로드·도구 제공 검사는 통과. 143행의 문자열 단언에서 Expected `"string"`, Received `"undefined"` |
| 후보 실패 | `E/candidate-suite.log:2980-3003` | 동일한 테스트, 동일한 143행, 동일한 값으로 실패 |
| 기준 전체 결과 | `E/baseline-suite.log:3211-3220` | 계약 131 통과/1 실패, 전체 명령 종료 1 |
| 후보 전체 결과 | `E/candidate-suite.log:3290-3301` | 계약 129 통과/3 실패, 전체 명령 종료 1 |
| 후보의 다른 실패 | `E/results.md:44-46` | versions의 compat 불일치와 재로드의 변동 `idleMs` 비교. 버그 200과 별개 |
| 명시적 알림 성공 | `E/baseline-suite.log:3078-3082`, `E/candidate-suite.log:3098-3102` | 두 엔진 모두 기존 계정 명령 알림 계약 통과 |

마지막 성공 사례의 의미는 테스트 소스로 확인했습니다. `R/test/contract/provider-accounts.contract.test.ts:53-70`은 이벤트 경계와 세션을 지정해 대기자를 먼저 등록합니다. 이후 `/gpt-account`를 보내고, `handled` 응답과 `notifyType: "info"`, 메시지에서 파싱한 계정 목록을 검사합니다. 단순히 테스트 이름이 통과한 것을 알림 성공으로 추정한 것이 아닙니다. 실제 제공자 호출이 아니라 합성 인증 자료와 로컬 하네스에서 수행된 기존 증거입니다.

기존 보고서도 같은 한계를 기록했습니다(`E/results.md:44`). 재로드 한 파일 수정 허가는 별도 범위였습니다(`E/results.md:48-51`). 이번 조사에서 그 허가를 알림 테스트 수정 허가로 확대하지 않았습니다.

## 현재 계약 경로: trigger -> notification -> RPC -> assertion

1. **원래 테스트의 trigger가 비어 있습니다.** `R/test/contract/omo-plugin.contract.test.ts:141-145`는 동기 테스트입니다. `h.events.find(...)` 뒤 두 단언만 있습니다. 명령, `notify` 호출, 대기자가 없습니다. 앞의 테스트는 `get_protocol_info`와 도구 목록만 검사합니다(`:130-139`). 원본 `S/test/contract/omo-plugin.contract.test.ts:130-145`도 같으며 두 파일의 읽기 전용 비교는 차이 없이 끝났습니다.
2. **하네스 ready는 알림 수신 완료 신호가 아닙니다.** `R/test/contract/harness.ts:326-347`은 `OmoClient`가 ready이면 반환합니다. 알림 완료를 기다리지 않습니다. 실제 클라이언트 ready 조건은 프로토콜 조회와 `set_client_info` 완료입니다(`R/src/omo/client.ts:165-188`).
3. **실제 발생 호출의 예가 존재합니다.** `B/dist/core/extensions/builtin/gpt-account.js:71-84`와 `C`의 같은 파일 같은 행은 명령을 등록하고 목록 분기를 호출합니다. `:14-25`는 목록을 구성해 `ctx.ui.notify(..., "info")`를 호출합니다. 이 동작은 위 인접 계약에서 관측됐습니다. 원래 버그 200 테스트는 이 명령을 보내지 않습니다.
4. **RPC 알림 형식은 양쪽에서 같습니다.** 기준 `B/dist/modes/rpc/connection-handler.js:337-346`, 후보 `C/dist/modes/rpc/connection-handler.js:356-365`는 `type: "extension_ui_request"`, UUID `id`, `method: "notify"`, 전달받은 `message`, `notifyType`을 출력합니다. 응답을 기다리지 않습니다.
5. **세션 태그가 붙습니다.** 기준 같은 파일 `:180-191`, 후보 `:191-202`에서 `output`은 `routingSessionId`를 붙인 뒤 `writeImmediate`를 호출합니다. 따라서 재현은 대상 세션을 검사해야 합니다.
6. **브리지는 notify를 전달합니다.** `R/host/omo-bridge/bridge.ts:280-312`는 대화상자만 재전송 관리 대상으로 보관합니다. ready 연결의 notify는 마지막 `deliver(link, line)`에 도달합니다. 여기서 검사한 것은 코드 경로이며, 이번에 전송을 새로 실행한 것은 아닙니다.
7. **클라이언트와 하네스가 이벤트를 전달합니다.** `R/src/omo/client.ts:216-244`는 응답이 아닌 현재 연결 프레임을 `handlers.onEvent`로 보냅니다. `R/test/contract/harness.ts:330-339`가 배열에 추가하고 등록된 대기자를 해제합니다. `:349-362`는 과거 이벤트 검색과 향후 이벤트 구독을 지원합니다.
8. **현재 assertion은 원인과 결과를 연결하지 않습니다.** `omo-plugin.contract.test.ts:142`는 세션이나 새 이벤트 경계 없이 첫 notify를 고릅니다. 우연히 다른 알림이 있으면 잘못 통과할 수도 있습니다. `:143-144`의 메시지 형식·레벨 검사는 유지해야 하지만, 먼저 자기 트리거의 이벤트를 확보해야 합니다.
9. **게이트웨이 notice 변환은 별도 소비 단계입니다.** `R/src/hub.ts:1944-1951`은 현재 소유 세션을 확인한 뒤 notify를 `notice`의 `message`와 `level`로 변환합니다. 원래 테스트는 Hub를 만들지 않으므로 제목의 “shown as gateway notices”까지 직접 검증하지는 않습니다.

설치 엔진의 계약 문서도 notify를 호출 기반 fire-and-forget 메서드로 설명합니다(`B/docs/rpc.md:4299-4302,4317,4321,4402-4411`). 자동 시작 알림을 의무화한 계약으로 읽을 근거는 없습니다. `setStatus`는 별도 메서드입니다. 후보 구현은 `C/dist/modes/rpc/connection-handler.js:370-377`에서 `statusKey/statusText`를 사용합니다. 상태 표시 이벤트를 notify로 바꾸거나 메시지 단언을 setStatus에 맞추면 계약을 바꾸게 됩니다.

## 가설 판정과 남은 불확실성

| 가설 | 판정 |
|---|---|
| 후보만 notify 직렬화를 깨뜨렸다 | 원본 실패의 설명으로 지지되지 않습니다. 기준도 동일 실패이며 양쪽의 명시적 알림 계약은 통과했습니다. 양쪽 notify 출력 필드도 같습니다. |
| 원래 테스트가 발생 조건 없이 이벤트를 가정했다 | 소스로 입증됐습니다. 공유 배열의 incidental event에 의존하는 것이 테스트 결함입니다. |
| 알림은 나중에 도착했는데 즉시 검색해서 놓쳤다 | 가능하지만 원본 이벤트 시각 자료가 없어 확정할 수 없습니다. 트리거 전 구독으로 제거해야 할 경쟁 조건입니다. |
| 특정 OMO 플러그인의 시작 알림이 실제로 사라졌다 | 미확정입니다. 원래 테스트는 특정 생산자, 시작 알림 내용, 발생 조건을 지정하지 않습니다. 인접 native 알림 성공은 모든 플러그인 생산자의 정상 동작을 보장하지 않습니다. |

확정할 수 없는 것을 “엔진 알림 고장”이나 “엔진 전체 정상”으로 바꾸지 않습니다. 특정 플러그인 시작 알림이 별도 요구사항이면 생산자와 의무 발생 조건부터 특정해야 합니다. 이번 범위에서는 제품 수정 경계를 넓히지 않습니다.

## 최소 수정 경계와 정당성

권고 범위는 `R/test/contract/omo-plugin.contract.test.ts`의 해당 테스트와 그 테스트 소유 임시 확장 fixture입니다. fixture 문자열을 같은 테스트 파일에 두면 저장소 변경은 한 파일로 제한할 수 있습니다. 기존 플러그인 로드·도구 제공 검사는 유지합니다. `harness.ts`, 브리지, 클라이언트, 엔진 패치, compat는 바꾸지 않습니다.

테스트 목적은 “확장이 명시적으로 발생시킨 notify가 해당 세션의 RPC 이벤트로 전달된다”로 정확히 적습니다. 전용 확장으로 알림을 만들었다면 OMO 플러그인의 특정 자동 알림을 검증했다고 보고하지 않습니다. 이것은 기대값을 실제 실패에 맞춰 낮추는 수정이 아닙니다. 기존 메시지·레벨 단언을 보존하고, 정확한 세션·상관 토큰·새 이벤트 경계·실제 생산자 호출을 추가하는 수정입니다. skip, 빈 값 허용, 예외 무시, 재시도, 고정 sleep은 필요하지 않습니다.

더 적은 코드의 대안은 기존 native 명령 `/gpt-account __zgw_notify_probe__`의 사용법 오류 알림입니다. 양쪽 `gpt-account.js:76-103`은 미지원 하위 명령을 `usage`로 보내고 `:11-12`는 error notify만 발생시킵니다. 기준 `account-display-name.js:5-8`도 해당 토큰은 즉시 통과시킵니다. 다만 이 대안은 고유 토큰을 메시지에 넣지 않으므로 전용 fixture보다 상관관계 증명이 약합니다. 권고 재현은 아래 전용 fixture입니다. 계정 추가·변경·로그인 명령은 사용하지 않습니다.

## 결정적 재현과 최소 검증 계획

아래는 후속 구현·실행 계획입니다. 이번 조사에서는 실행하지 않았습니다.

### 이벤트 기반 재현

1. 작업 소유 임시 폴더에 전용 확장을 만듭니다. 기존 확장 주입 예시는 `R/test/contract/session-reload.contract.test.ts:16-44`입니다. `startHarness({ extensions: [probePath] })`가 실제 확장을 로드하게 합니다. fixture는 `pi.registerCommand("zgw-notify-probe", ...)`를 등록하고, 핸들러는 인수로 받은 상관 토큰에 대해 `ctx.ui.notify(token, "warning")`를 한 번 호출합니다. 외부 서비스, 도구, 모델, 인증 저장소는 호출하지 않습니다.
2. 해당 하네스에서 새 interactive 세션을 엽니다. `sessionPath`는 `h.sessionDir` 아래, `cwd`는 `h.workDir`로 지정합니다. 확장 등록이나 세션 열기가 실패하면 그대로 실패시킵니다.
3. UUID 상관 토큰과 `mark = h.events.length`를 만듭니다. 트리거 전에 `h.waitForEvent`를 등록합니다. 조건은 새 이벤트, 대상 `sessionId`, `type === "extension_ui_request"`, `method === "notify"`, `message === token`입니다. 이벤트 제한은 10초입니다.
4. `prompt`로 `/zgw-notify-probe <token>`을 보냅니다. 대기 Promise와 명령 Promise는 함께 await하며 전체 동작은 기존 `within(..., ..., 15_000)`으로 제한합니다. `R/test/contract/harness.ts:89-98`의 도구를 재사용합니다. 이 제한은 실패 상한이며 성공을 위한 지연이 아닙니다.
5. 명령 응답의 `disposition === "handled"`를 확인합니다. 이벤트의 `sessionId`, 고유 `id`, 정확한 토큰, `notifyType === "warning"`을 확인합니다. 기존 문자열 검사와 허용 레벨 검사를 보존합니다. 토큰은 사람이 읽는 안내 문구가 아니라 기계가 소비하는 상관 값입니다.
6. 트리거 전후 `fakeModelRequests().length`가 같은지 확인합니다. 실제 제공자 호출은 금지합니다. 원래 실패 테스트가 다른 테스트에서 누적된 이벤트로 통과하지 않도록 이 테스트는 자체 세션과 fixture를 사용합니다.
7. `finally`에서 `h.stop()`을 await한 뒤 전용 확장 임시 폴더만 제거합니다. 하네스의 프로세스 종료·파이프 drain·소유 프로세스 정리는 `harness.ts:210-275`를 재사용합니다. sleep, polling, 사용자 세션 접근은 없습니다.

이 절차는 버그 200의 누락된 발생 조건과 대기를 채웁니다. 원래 2026-10-23 실행의 “이벤트 자체 부재/필드 부재”를 소급 복원하지는 않습니다. 수정 후 실패 시에는 대상 세션의 이벤트 종류·필드 존재 여부·종료 코드만 남겨 두 경우를 구분합니다.

### 실행 입력과 명령

담당자는 후속 readiness 구현 실행자입니다. 기준은 위 고정 SHA에서 필요한 테스트 보완만 한 동일 트리입니다. 런타임은 원본과 같은 Bun 1.4.2/macOS arm64, 기존 설치 의존성·Python 소유 프로세스 정리 도구를 사용합니다. 의존성이 없으면 설치하지 말고 선행 조건 미충족으로 기록합니다.

두 엔진에 서로 다른 새 시험 루트를 씁니다. 기존 `S`와 기존 lab 경로에 쓰지 않습니다. `ZGW_OMO_BIN`을 반드시 지정합니다. 하네스의 기본 fallback은 개인 PATH를 고를 수 있으므로 사용하지 않습니다(`R/test/contract/harness.ts:419-422`). `HOME`, `ZGW_HOME`, `ZIGMINI_HOME`, `OMO_MEMORY_HOME`, `TMPDIR`은 시험 소유 경로여야 합니다. provider 키와 운영 RPC 환경은 전달하지 않습니다. 원본 환경 분리 근거는 `E/execution-inputs.md:25-40`이며 하네스 자체 분리는 `R/test/contract/harness.ts:138-176,292-305`입니다.

후속 실행 예시는 다음과 같습니다. 먼저 테스트 보완이 구현돼 있어야 합니다. `RUN` 폴더의 home/gateway/tmp 하위 폴더를 준비한 뒤 실행합니다. 기준과 후보를 순차 실행하며 매번 새 `RUN`을 사용합니다.

```sh
cd ~/Developer/zigmini-engine-5144-readiness
ENGINE="$HOME/.zigmini/omo/5.1.35-zgw.8/node_modules/.bin/omo"
# 후보 실행에서는 다음 경로로 ENGINE만 바꿉니다.
# ENGINE="$HOME/Developer/zigmini-omo-check-5377caaa-lab/engine/omo/5.1.44-zgw/node_modules/.bin/omo"
RUN="$(mktemp -d /tmp/zgw200.XXXXXX)"
mkdir -p "$RUN/home" "$RUN/gateway" "$RUN/tmp"
env -u ZIGMINI_HOME -u ZGW_HOME -u CI -u ZGW_HEAVY_SLOTS -u ZGW_HEAVY_SLOT \
  bun run heavy test -- /bin/sh -c '
    exec env -i PATH="/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
      USER="$USER" LOGNAME="$LOGNAME" HOME="$1/home" \
      ZGW_HOME="$1/gateway" ZIGMINI_HOME="$1/gateway" TMPDIR="$1/tmp" \
      OMO_MEMORY_HOME="$1/memory" ZGW_OMO_BIN="$2" \
      ZGW_HEAVY_SLOT="$ZGW_HEAVY_SLOT" DO_NOT_TRACK=1 LANG=en_US.UTF-8 \
      bun test test/contract/omo-plugin.contract.test.ts
  ' sh "$RUN" "$ENGINE"
```

실행 상한은 엔진별 10분, 이벤트 10초, 트리거 15초입니다. 기존 setup과 teardown의 상한은 `omo-plugin.contract.test.ts:6-17`의 각 180초입니다. 긴 실행은 기존 monitor와 공유 heavy slot으로 관리합니다. 새 임시 스크립트는 만들지 않습니다.

| 확인 대상 | 기존 명령·실행 순서 | 통과 조건·증거 |
|---|---|---|
| 테스트 변경의 타입 | `bun run typecheck` 한 번 | exit 0. 변경한 테스트의 타입 포함 |
| 명시적 알림 계약 | 위 명령을 기준, 후보 순으로 각 한 번 | 파일 전체 통과, 정확한 세션·토큰·레벨, 추가 모델 요구 0, teardown 완료, exit 0 |
| native 생산자의 기존 증거 | 원본 provider-accounts 계약 결과 재사용 | 소스와 실행 입력이 같은 범위에서만 재사용. 위 비교표 참조 |
| 최종 개발 통합 | 후속 구현 전체가 준비됐을 때만 격리 환경에서 `bun run test:all` | 타입·단위·계약과 기존 보안검사 유지. 이번 조사에서는 미실행 |

최종 개발 통합 명령은 이번 좁은 원인 조사의 통과 조건에 추가하지 않습니다. 현재 candidate versions 불일치와 기존 재로드 실패를 무관한 기대값 변경으로 없애지 않습니다. 수정한 알림 계약의 결과와 원래 전체 검사의 실패를 별도로 보고합니다.

출력에는 종료 코드, 입력 SHA, 명시적 엔진 경로, 상관 토큰, 기대 이벤트와 실측 이벤트의 관계, 모델 요구 차이, teardown 결과를 남깁니다. 저장 전에 홈 경로를 `~`로 표시합니다. 인증 파일과 비밀 값은 증거에 포함하지 않습니다. `RUN`은 종료·소유 프로세스 회수를 확인한 뒤 해당 실행이 만든 것만 삭제합니다. 정지에 실패한 fixture는 소유 정보를 남깁니다. 다른 작업이나 운영 서비스는 정지하지 않습니다.

### 뮤테이션 감시 테스트 선택지

이번 보고에서는 구현·실행하지 않습니다. 후속 작업에서 새 테스트 케이스를 추가한다면 20% 이상을 감시 대상으로 지정하고, 다음 1개 케이스를 사용할 수 있습니다.

- 대상은 `R/src/omo/client.ts:244`의 `this.handlers.onEvent(record as OmoEvent);`입니다. 실제 제품 코드의 문장 삭제를 사용합니다. 설치 엔진과 보존 중인 lab은 변경하지 않습니다.
- guard는 복사한 제품 `OmoClient`를 실제 loopback WebSocket에 연결합니다. 서버는 `get_protocol_info`에 `mode: "multi"`, `set_client_info`에 성공 응답을 반환합니다. 이는 `client.ts:165-188`의 실제 handshake를 유지합니다.
- ready 뒤 먼저 상관 토큰 이벤트의 수신 Promise를 등록합니다. 다음으로 서버가 notify 프레임을 보냅니다. guard는 원래 프레임과 `onEvent`의 일치를 검사합니다. 이벤트 제한은 1초입니다. 변이하지 않은 control은 정상적으로 변이 실행 상한의 10분의 1 안에 끝나야 합니다. sleep은 사용하지 않습니다.
- 변이 후보는 같은 행의 문장 삭제와 해당 호출에 false 조건을 삽입하는 코드 변이 2개로 제한합니다. 실행마다 새 무작위 seed로 1개를 선택합니다. 둘 다 이벤트 손실을 일으키므로 어느 변이든 guard가 실패하지 않으면 감시 실패입니다. seed·후보 집합·선택 변이·before/after·검출 guard를 저장합니다. 같은 seed로 재현합니다. 단순 입력 무작위화가 아닙니다.
- 기존 `test/fixtures/mutation.ts:119-145,164-174,250-301`의 후보 열거·seed 선택·복사 실행·control 검사를 재사용합니다. 별도 후보인 false 조건 삽입도 `Mutant`로 기존 `runMutant`에 전달할 수 있습니다. guard가 변이 복사본의 모듈을 로드하는지 확인합니다. 원래 작업 트리를 잘못 검사하지 않습니다.
- 후속 구현에서 `test/mutation/omo-status-notify.test.ts`를 추가했을 때 실행 명령은 `ZGW_MUTATION_FILE_S=60 ZGW_MUTATION_TOTAL_S=120 bun run test:mutation omo-status-notify`입니다. 이 파일이 현재 존재한다고 가정하지 않습니다. 변이 하나의 상한은 10초, 전체는 120초입니다. 기존 감독 프로세스의 회수를 유지합니다. runner의 필터와 상한은 `R/scripts/mutation-run.ts:3-10,19-23`에 있습니다.

이 선택지는 RPC 이벤트 손실을 검출합니다. 플러그인 생산자 호출을 증명하지 않으므로 위 실제 엔진 계약을 대체하지 않습니다. CI에는 추가하지 않습니다.

## 보존, 보안검사, 이번 확인 결과

이번에 실행한 것은 파일 읽기, 제한 검색, 작업 브랜치·HEAD·상태 확인, 원본 테스트와 차이 비교, 보고서 작성뿐입니다. 테스트, 설치, CI, 제공자 호출, 운영 DB 열기, 운영 쓰기, 커밋, push, merge, 다른 작업 깨우기는 하지 않았습니다. 새 파일은 이 보고서뿐입니다. 공유 작업 트리의 다른 작업자 변경은 수정하지 않습니다.

보안검사의 이름, 규칙, 허용 목록, 입력 집합은 변경하지 않습니다. 전체 추적 파일과 도달 가능한 Git 객체의 기존 검사는 `R/test/unit/private-strings.test.ts:19-30`입니다. `test:all`의 포함 근거는 `R/package.json:57-63`입니다. 원본의 알려진 보안 미해결 사항은 `E/results.md`의 “보안 범위”에 남아 있습니다. 이 보고서로 해소했다고 주장하지 않습니다. 미추적 보고서는 추적 파일 검사만으로 검사되지 않는다는 점도 유지합니다. 후속 통합 시 기존 임시 index 절차로 산출물을 포함합니다. 원래 refs와 이력 입력을 줄이지 않습니다(`E/execution-inputs.md:21-22,48-51`).

이번 정적 증거로 확정한 것은 테스트의 발생 조건·동기화·상관관계 누락입니다. 수정 후 동적 통과, 모든 플러그인 생산자의 정상 동작, 후보 운영 교체 가능 여부는 미검증입니다. 남은 불확실성과 이를 푸는 최소 이벤트 기반 절차를 위에 명시했으므로 이 보고서에서 조사를 종료합니다.
