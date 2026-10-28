# 버그 200·201 계약 수정과 이벤트 전달 감시 테스트

## 구현 결과와 확인 범위

2026-10-23에 `~/Developer/zigmini-engine-5144-readiness`의
`fix/engine-5144-readiness` 브랜치에서 작업했습니다. 편집 전에 cwd와
`git status --short --branch`를 확인했습니다. `AGENTS.md`, `plan.md`,
`status-investigation.md`, TypeScript 지침과 기존 mutation fixture를 읽었습니다.

허용된 계약 파일 두 개, guard/unit/mutation 파일 세 개와 이 보고서만 작성했습니다.
다른 작업자가 수정한 문서·compat·보안검사·후보 파일은 수정하지 않았습니다.
공유 checkout, preflight, 기존 lab과 설치 엔진을 수정하지 않았습니다.
제품 소스, 버전, versionCode를 변경하지 않았습니다.

`git diff --check`는 종료 코드 0이었습니다. 계약 diff와 새 파일 세 개를 읽어
검토했습니다. LSP는 TypeScript 7.0.2 설치에 `tsserver.js`가 없어서
초기화하지 못했습니다. LSP 오류가 없다는 주장은 하지 않습니다.
타입검사는 그래프 검증자 담당입니다. 런타임·mutation·전체 검사는 리드
담당이므로 실행하지 않았습니다. 테스트 통과나 후보 준비 완료를 주장하지 않습니다.

## 수정의 인과 관계

- 버그 200: 기존 배열의 우연한 notify 검색을 제거했습니다. 테스트 소유 확장의
  `/zgw-notify-probe` 명령이 인수 토큰으로 `ctx.ui.notify(args, "warning")`를
  호출합니다. 별도 하네스와 세션을 사용합니다. 이벤트 경계, 세션, 메서드,
  토큰을 지정한 구독을 명령보다 먼저 등록합니다. 이벤트와 명령 응답을 함께
  기다립니다. 기존 메시지 문자열 검사와 허용 레벨 검사를 유지했습니다.
  정확한 토큰·세션·warning·비어 있지 않은 id·handled 응답과 fake-provider
  요청 수 불변 검사를 추가했습니다. 특정 플러그인의 자동 시작 알림이나
  Hub의 notice 변환을 검증했다고 해석하지 않습니다.
- 버그 201: preflight의 정당화된 `idleMs` 검증만 이식했습니다. 필드가 있으면
  number, finite, 0 이상이어야 합니다. 이미 제외한 memory와 변하는 idleMs 값만
  registry 비교에서 제외합니다. 세션, 모델, thinkingSelection, 이력, goal,
  설정, 인증, protocol과 실행 중 peer의 모든 기존 보존 단언을 유지했습니다.
- 감시 테스트: 실제 `OmoClient`를 임의 포트의 loopback WebSocket에 연결합니다.
  실제 `get_protocol_info`와 `set_client_info` handshake를 마친 뒤 fixture 명령으로
  notify를 보냅니다. 미리 등록한 callback에서 전체 이벤트와 단일 전달,
  명령 응답 및 handshake 순서를 검사합니다.

고정 sleep이나 polling을 추가하지 않았습니다. 성공은 이벤트와 RPC 응답으로
결정합니다. 1초 guard 상한, 10초 계약 이벤트 상한과 15초 계약 명령 상한은
실패 제한이지 성공 대기 시간이 아닙니다. UUID는 상관 토큰입니다.
문구 snapshot이나 테스트 소스 문자열 고정 검사는 없습니다.

알림 확장은 notify만 호출합니다. 등록 명령은 handled 응답으로 끝나야 하며
fake-provider 요청 수가 증가하면 실패합니다. 하네스는 기존 로컬 fake 모델과
격리 설정을 사용합니다. guard는 엔진이나 제공자를 실행하지 않습니다.
실행 명령은 제공자 키와 운영 RPC 환경을 자식에게 전달하지 않습니다.

계약의 finally는 기존 `harness.stop()`으로 세션과 소유 프로세스를 회수한 뒤
전용 확장 폴더를 제거합니다. 하네스 시작 실패 시 하네스 자체 정리를 재사용합니다.
guard의 finally는 타이머를 해제하고 client를 stop한 뒤 loopback 서버를 종료합니다.
mutation은 기존 child supervisor, 소스 복사와 소유 프로세스 정리를 재사용합니다.

## 감시 비율과 변이 식별자

새 행동 케이스는 guard 1개입니다. 이 케이스를 mutation sentinel로 지정했습니다.
다시 작성한 알림 계약 1개와 수정한 reload 계약 1개까지 보수적으로 세면
행동 케이스 3개 중 1개(33.3%)입니다. mutation 실행기 테스트 1개까지 분모에
포함해도 4개 중 1개(25%)로 20% 이상입니다. 일반 unit 실행과 mutation 실행은
같은 guard를 재사용하며 서로 다른 감시 케이스로 중복 계산하지 않습니다.

- Guard: `omo-client-delivers-correlated-notify-over-websocket`
- Guard module: `test/unit/omo-status-notify.guards.ts`
- 실제 대상: `src/omo/client.ts`의 `this.handlers.onEvent(record as OmoEvent);`
- 범위: 위 한 행만, 후보 2개 중 seeded sample 1개
- 후보: statement-deletion, event-suppression(`if (false)`로 callback 차단)
- 제외 변이: 없음
- 입력 복사: `src/omo`만. `load(src)`가 원본이 아니라 복사 트리의 client를 import합니다.
- 기존 실행기: `enumerateMutants`, `sampleMutants`, `runControl`, `runMutant`
- 상한: mutant 10초, control은 정상 통과와 1초 이내 완료 필수,
  suite 30초, 파일 60초, 전체 runner 120초
- 리드가 실행 시 새 seed를 선택합니다. seed, 후보, before/after, control,
  검출 guard, 생존 결과를 JSON으로 저장합니다. 생존 변이가 있으면 실패합니다.

정적 검토 시 Git blob 식별자입니다. 실행 시 리드는 최종 입력과 다시 대조합니다.

| 파일 | Git blob |
| --- | --- |
| `src/omo/client.ts` | `55eb3bf21698cbbc7d5e70b9af00c116905bc011` |
| `test/contract/omo-plugin.contract.test.ts` | `be7c87fa962f76596a17fa20acc6f914daacf421` |
| `test/contract/session-reload.contract.test.ts` | `59b38752c43a06ab5b4c6cfa9241b7e99f447114` |
| `test/unit/omo-status-notify.guards.ts` | `c61712175c990dd56a6a783cafd35cb115b09200` |
| `test/unit/omo-status-notify.test.ts` | `1259e334458e55bfb4a0a8aac7467a5cdd35b9ed` |
| `test/mutation/omo-status-notify.test.ts` | `3e22b18707ea3b0e419d209011c0e1019005696d` |

## 리드 실행 명령

아래 명령은 실행하지 않았습니다. 리드는 plan.md의 사전 자원 확인과
monitor 등록을 적용하고 모든 heavy 명령을 순차 실행합니다.
기존 의존성이 준비되어 있어야 합니다. 환경에 실제 USER와 LOGNAME을 유지합니다.
wrapper는 실제 홈에서 공유 슬롯을 잡고 자식만 격리합니다.
전체 명령의 30분 상한은 리드의 monitor에서 적용합니다.

그래프 검증자는 같은 트리에서 `bun run typecheck`를 실행합니다.
기준과 후보 계약 및 guard 실행 명령입니다.

```sh
cd ~/Developer/zigmini-engine-5144-readiness
for ENGINE in \
  "$HOME/.zigmini/omo/5.1.35-zgw.8/node_modules/.bin/omo" \
  "$HOME/Developer/zigmini-omo-check-5377caaa-lab/engine/omo/5.1.44-zgw/node_modules/.bin/omo"
do
  RUN="$(mktemp -d /tmp/zgw-notify.XXXXXX)"
  mkdir -p "$RUN/home" "$RUN/gateway" "$RUN/tmp"
  env -u ZIGMINI_HOME -u ZGW_HOME -u CI -u ZGW_HEAVY_SLOTS -u ZGW_HEAVY_SLOT \
    bun run heavy test -- /bin/sh -c '
      exec env -i PATH="/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
        USER="$USER" LOGNAME="$LOGNAME" HOME="$1/home" \
        ZGW_HOME="$1/gateway" ZIGMINI_HOME="$1/gateway" TMPDIR="$1/tmp" \
        OMO_MEMORY_HOME="$1/memory" ZGW_OMO_BIN="$2" \
        ZGW_HEAVY_SLOT="$ZGW_HEAVY_SLOT" DO_NOT_TRACK=1 LANG=en_US.UTF-8 \
        bun test test/unit/omo-status-notify.test.ts \
          test/contract/omo-plugin.contract.test.ts test/contract/session-reload.contract.test.ts
    ' sh "$RUN" "$ENGINE"
  RESULT=$?
  printf 'notification-contract exit=%s\n' "$RESULT"
  [ "$RESULT" -eq 0 ] || break
  rmdir "$RUN/home" "$RUN/gateway" "$RUN/tmp" "$RUN"
done
```

실패 시 RUN과 하네스의 소유 정보는 보존하고 기존 owner-aware 정리를 적용합니다.
성공 후에도 RUN에 잔여물이 있으면 rmdir가 삭제하지 않습니다.
다른 작업 폴더는 정리하지 않습니다. 통과 기준은 각 명령 종료 0과 teardown 완료입니다.
원본 전체 검사의 실패 결과는 이 실행 결과로 덮어쓰지 않습니다.

mutation 명령입니다. 시드는 실행 직전에 선택하며 같은 숫자로 재현할 수 있습니다.

```sh
cd ~/Developer/zigmini-engine-5144-readiness
REPO="$PWD"
RUN="$(mktemp -d /tmp/zgw-notify-mut.XXXXXX)"
SEED="$(od -An -N4 -tu4 /dev/urandom | tr -d '[:space:]')"
mkdir -p "$RUN/home" "$RUN/gateway" "$RUN/tmp"
env -u ZIGMINI_HOME -u ZGW_HOME -u CI -u ZGW_HEAVY_SLOTS -u ZGW_HEAVY_SLOT \
  bun run heavy mutation -- /bin/sh -c '
    exec env -i PATH="/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
      USER="$USER" LOGNAME="$LOGNAME" HOME="$1/home" \
      ZGW_HOME="$1/gateway" ZIGMINI_HOME="$1/gateway" TMPDIR="$1/tmp" \
      ZGW_HEAVY_SLOT="$ZGW_HEAVY_SLOT" ZGW_HEAVY_LOCK="$1/mutation.lock" \
      ZGW_MUTATION_SEED="$2" ZGW_MUTATION_FILE_S=60 ZGW_MUTATION_TOTAL_S=120 \
      ZGW_MUTATION_MUTANT_MS=10000 \
      ZGW_MUTATION_EVIDENCE_DIR="$3/.omo/evidence/engine-5144-readiness/notification-mutation" \
      DO_NOT_TRACK=1 LANG=en_US.UTF-8 bun run test:mutation omo-status-notify
  ' sh "$RUN" "$SEED" "$REPO"
RESULT=$?
printf 'notification-mutation exit=%s seed=%s\n' "$RESULT" "$SEED"
```

mutation 성공 기준은 control 통과·시간 상한 준수, 생존 변이 0,
runner 종료 0입니다. 리드는 기존 owner-aware 정리로 RUN의 소유 프로세스 종료를
확인한 후 해당 실행의 임시 폴더만 제거합니다. JSON 증거는 유지합니다.
최종 통합의 `test:all`, 전체 보안검사와 독립 검토는 리드가 소유하며
이 좁은 구현 보고서의 정적 결과로 대체하지 않습니다.
