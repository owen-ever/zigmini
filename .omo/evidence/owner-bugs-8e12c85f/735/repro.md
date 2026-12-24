# 버그 735 재현 (커밋 a12e735cc, OMO 5.1.188 / senpi 2026.12.23-4, 2026-12-24 KST)

## 1. 판정
- 증상 A, 멀쩡한 슬롯 b 브리지를 "브리지 포트 닫힘"으로 읽음: REPRODUCED
- 증상 B, `--fix`가 멀쩡한 브리지를 `kickstart -k`로 다시 켬: REPRODUCED (가짜 launchctl)
- 추가로 찾음 C, 고친 뒤에도 "이상"이 남고 종료 코드 1: REPRODUCED
- 추가로 찾음 D, 빠지는 중인 슬롯 a가 듣고 있으면 죽은 활성 슬롯 b를 "정상"으로 읽음: REPRODUCED

## 2. 일어나는 순서
1. 업데이트 뒤 슬롯 기록의 활성 슬롯은 b입니다. b 브리지는 포트 18191에서 듣습니다.
2. 브리지 에이전트 검사는 활성 슬롯 라벨(`…bridge-b`)을 봅니다. 그래서 "정상"입니다.
3. 포트 검사는 설정 포트 18190(슬롯 a)을 봅니다. 그래서 "닫힘"입니다. (before.txt:51)
4. `fixTargets`가 `bridge.port` 이상을 보고 브리지를 고릅니다.
5. `fixOne`은 활성 라벨에 `kickstart -k`를 보냅니다. pid가 2에서 1000으로 바뀝니다. (before.txt:103)
6. 다시 켠 뒤에도 18190을 봅니다. "이상"이 남습니다. (before.txt:140)

시험의 포트 번호(18190, 18191)는 가짜 설정값입니다.

## 3. 원인
- `src/cli/doctor.ts:160-161`: 포트를 `ctx.paths.ports.bridge`에서만 읽습니다. 슬롯 기록을 보지 않습니다. 확인됨(재현)
- `src/cli/doctor.ts:241`: `bridge.port` 이상이면 브리지를 고칠 대상으로 고릅니다. 확인됨(재현)
- `src/cli/doctor.ts:254,262`: 다시 켜는 대상은 활성 슬롯 라벨입니다. 확인됨(재현)
- `src/runtime/paths.ts:142`: 설정 포트는 이 프로세스의 환경(`ZGW_RUNTIME_SLOT`, `ZGW_OMO_PORT`)을 따릅니다. 활성 슬롯을 따르지 않습니다. 확인됨(코드)
- `src/cli/launchd.ts:98-113`: `bridgeAgents`는 슬롯 기록을 읽고 활성 기록을 맨 앞에 둡니다. 확인됨(코드)
- 실제 맥에서 다시 켜기가 하던 작업을 끊는 정도: 확인하지 않았습니다. `-k`가 도는 프로세스를 끝낸다는 것만 확인됨(코드)
- 업데이트를 홀수 번 하면 활성 슬롯이 b라는 것: 추정

## 4. 엔진 올림의 영향
- 없습니다. 이 경로는 게이트웨이 CLI 코드이고 시험은 엔진을 띄우지 않습니다. 확인됨(코드)
- 버그 글의 기준 `4b36e55ee` 뒤로 `doctor.ts`는 바뀌지 않았습니다. 확인됨(코드)

## 5. 권하는 고침
- `src/cli/doctor.ts`의 `collect` 한 줄만 바꿉니다:
  `const bridgePort = bridgeAgents(deps, ctx)[0]?.record?.port ?? ctx.paths.ports.bridge;`
- import에 `bridgeAgents`(`./launchd.ts`)를 더합니다.
- 에이전트 검사와 포트 검사가 같은 기록을 읽게 됩니다. 기록이 없거나 깨졌으면 지금처럼 동작합니다.
- 이 고침은 적용해 보지 않았습니다. 추정(시험 통과 여부)
- 약해지면 안 되는 것: 죽었거나 듣지 않는 활성 브리지를 찾는 것, 그 슬롯만 다시 켜는 것, 남의 plist 거부, 슬롯 기록 없는 설치.
- 고칠 때 새 시험 파일에 그 줄을 덮는 `MUTATION_REGIONS`를 더합니다. 지금은 없습니다.
- 윈도우 doctor는 이 트리에 없습니다. `feat/windows-700`(aa5179525)의 `src/cli/doctor-windows.ts:45-51`은 `activeRecord(registry).port`를 씁니다. 그 브랜치의 `doctor.ts:176`은 `windows?.bridgePort ?? ctx.paths.ports.bridge`라서 합칠 때 같은 줄이 겹칩니다. 합친 줄은 `windows?.bridgePort ?? (위 식)`입니다. 확인됨(코드)

### 버린 대안
- 두 포트 중 하나라도 열리면 정상: 증상 D가 남습니다.
- 슬롯 기록이 있으면 포트 검사를 뺌: 듣지 않는 브리지를 놓칩니다.
- 슬롯 글자로 포트를 계산(`slotBridgePort`): 기록에 실제 포트가 있습니다. 설정이 바뀌면 어긋납니다.
- `readRegistry`로 파일을 직접 읽기: 깨진 파일에서 던집니다. `DoctorDeps`도 건너뜁니다.

## 6. 작업 7a5c98a4와 겹침
- 없습니다. 지시에 적힌 hub.ts, 엔진 파일, RPC prompt를 건드리지 않습니다.

## 7. 확인하지 못한 것
- 실제 설치에서의 `zigmini doctor`(금지). 실제 launchd도 쓰지 않았습니다.
- 뮤테이션 시험은 돌리지 않았습니다(재현 단계, 바뀐 제품 줄 없음).

## 시험
- 명령: `bun test ./test/unit/doctor-active-slot.test.ts` (헤비슬롯). 4 통과, 4 실패.
- 실패 4개: before.txt:51, 103, 140, 173.
- 통과 4개: 슬롯 a, 기록 없음, 멈춘 슬롯 b 다시 켜기, 듣지 않는 슬롯 b 다시 켜기.
- 멈춘 b를 다시 켜는 것은 지금도 맞는 슬롯입니다. 다시 켠 뒤의 보고만 틀립니다(C).
- `bun run typecheck`: 새 파일의 오류 없음. 종료 1은 다른 작업의 새 파일 `test/engine-source/person-stop-kept.guards.ts(29)` 오류입니다.
