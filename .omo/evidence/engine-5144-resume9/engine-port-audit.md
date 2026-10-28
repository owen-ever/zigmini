# 엔진 포트 감사 (명령 9, 읽기 전용)

## 입력

- 이전 HEAD: `55fd077a29e5084f84123f5c6cd498918d93a984`
- 보존 staged tree: `e83d227e1034d4030b46a6d43cee04cfdf8f8f9a`
- 최신 dev: `d2342c19053e191ff817da22e30bb4e34bbe28c7`
  (`~/Developer/zigmini-engine-5144-lab/latest-dev-command9`, HEAD 일치 확인)
- 실행한 명령(모두 읽기 전용, `~/Developer/zigmini-engine-5144-readiness`에서):
  - `git diff [-U2|--stat] 55fd077a e83d227e -- <대상 경로>`
  - `git diff --stat 55fd077a d2342c19 -- <같은 경로>`
  - 최신 dev worktree에서 `grep -n`, `sed -n`, `ls`

## 핵심 결론

1. 대상 파일 9개는 이전 HEAD와 최신 dev 사이에서 바뀌지 않았습니다.
   (`git diff --stat 55fd077a d2342c19 -- <대상>` 출력이 비어 있었습니다.)
   그래서 이 9개 경로에는 실제 병합 충돌이 없습니다. 삼방향 결합은 staged 바이트를 그대로 가져옵니다.
2. 최신 dev가 추가한 알림·diagram 테스트는 별도 파일이라 겹치지 않습니다.
   - `test/unit/notification-{history,server,web}.*`, `omo-check-notifications.test.ts`, `question-notifications.test.ts`
   - `test/contract/notification-{activation-native,server}.contract.test.ts`, `question-notifications.*`
   - `test/unit/diagram-web.*`, `test/contract/diagrams.contract.test.ts`
   이 파일 중 `extension_ui_request` notify를 쓰는 곳은 `test/unit/work.test.ts:474`,
   `hub.test.ts`의 단위 프레임뿐입니다. 실제 엔진 `omo-plugin.contract`의 알림 단언과는 별개입니다.
3. 필요한 변경은 아래 "필요" 항목 전부입니다. 이미 upstream인 항목은 없습니다.
   근거: 최신 dev에는 `omo-status-notify*` 파일이 없습니다(`ls`가 "No such file"), 옛 단언이 그대로 있습니다.

## 변경별 분류

### 필요 (최신 dev에 없음, 유지해야 함)

| 변경 | staged 위치 | 최신 dev 현재 상태 |
| --- | --- | --- |
| 알림 계약: 옛 "첫 notify 이벤트 탐색" 단언을, 직접 만든 확장 명령이 요청 세션에 알림을 전달하는 단언으로 교체 | `test/contract/omo-plugin.contract.test.ts` (+54/-) | `:141-144`에 옛 단언이 남아 있습니다. 하네스 전체 기록에서 첫 notify를 찾으므로 5.1.44 호스트에서 시점이 불확정입니다(추정) |
| idleMs 허용 | `test/contract/session-reload.contract.test.ts` (+11) | `:77-81`은 `memory`만 제외합니다. 최신 dev의 `src`·`test`에는 목록 행의 `idleMs` 처리가 없습니다(`idleMs`는 `hub.ts`/rotation 옵션뿐) |
| 후보 모드 모듈 해석 | `test/fixtures/engine-compaction-preservation.ts` (+14/-) | `:75` `evaluator(sources, boundaries)`에 `candidate` 인자가 없습니다 |
| 알림 델리버리 단위 가드 | `test/unit/omo-status-notify.guards.ts`, `.test.ts` (신규) | 없음 |
| 알림 변이 감시 | `test/mutation/omo-status-notify.test.ts` (신규) | 없음 |
| 엔진 핀 5.1.44 기대값 | `test/unit/engine-adapter.guards.ts:89`, `test/unit/version.guards.ts:21` | 각각 `"5.1.35"`, `"저장소 고정 엔진 5.1.35 / senpi 2026.10.16"` |
| 보안 검사 보고 형식 | `test/unit/private-strings.test.ts` `places()` (+16/-) | `:14-17`은 값 없이 `rule file:line`만 냅니다(현 상태). staged는 규칙별 개수와 파일 경로 마스킹을 추가합니다 |

### 이미 upstream

- 후보 실제 dist 읽기 모드의 기초: `ZGW_COMPACTION_SOURCE_ROOT`를 읽어 `sources`를 덮어쓰는 코드는
  최신 dev `engine-compaction-preservation.ts:148-151`에 이미 있습니다(이전 HEAD와 같은 바이트).
  staged는 그 위에 모듈 특정자 해석만 더합니다. 중복 구현이 아닙니다.
- 알림 이벤트 구독 대상 `this.handlers.onEvent(record as OmoEvent)`는
  최신 dev `src/omo/client.ts:244`에 있습니다. staged 변이 영역이 가리키는 앵커와 일치합니다.

### 비호환

- 확인된 비호환 없음.
- 아직 확인하지 못한 지점(리드 판단 필요):
  - 최신 dev `engine-compaction-preservation.ts`는 `evaluator(`를 두 곳(`:215`, `:431`)에서 호출합니다.
    staged diff는 첫 호출(`:215` 쪽)에만 `candidate`를 넘깁니다. 두 번째 호출은 기본값(undefined)이라
    후보 모드가 필요 없는 경로라면 정상입니다. 필요한 경로인지는 실행 전에 알 수 없습니다.
  - `scripts/mutation-run.ts`와 `package.json`에서 `omo-status-notify`를 직접 가리키는 줄을 찾지 못했습니다.
    계획 문서는 `bun run test:mutation ... omo-status-notify`를 쓰므로, 이름 기반 자동 발견인지
    등록 목록이 따로 있는지는 이 단계에서 읽지 못했습니다.

## 보존해야 할 단언

- 알림 계약(`omo-plugin.contract.test.ts` staged `:140-188` 부근):
  - `receipt.disposition === "handled"`
  - `notify.sessionId === open.sessionId`, `notify.id`는 비어 있지 않은 문자열
  - `notify.message === token`(무작위 UUID), `notifyType === "warning"`
  - `fixture.fakeModelRequests().length`가 호출 전과 같음(모델 요청 없음)
- 단위 가드: 이벤트 전체 프레임 `deepStrictEqual`, 명령 순서
  `["get_protocol_info","set_client_info","fixture_notify"]`, 상태 `ready`, 제한시간 1000 ms.
- idleMs: 있으면 숫자·유한·0 이상. 레지스트리 비교에서 `memory`와 함께 제외.
- 핀: `pinnedVersion() === "5.1.44"`, 버전 보고에 `5.1.44 / senpi 2026.10.21-3` 포함.

## 이벤트 구독 순서

- 계약 테스트: `startHarness({ extensions:[probe] })` → `open_session` → `mark = events.length`
  → `waitForEvent(...)`를 **먼저** 만들고 → `prompt`와 `Promise.all`로 함께 대기 → `within(..., 15_000)`.
  `events.indexOf(event) >= mark`로 이전 이벤트를 배제합니다.
- 단위 가드: `OmoClient` 생성 시 `onStatus`/`onEvent`를 먼저 등록 → `start()` → ready 대기
  → 그 뒤에 `fixture_notify` 명령. 고정 sleep은 없고, 타이머는 상한 용도입니다.
- 변이: `event-suppression`(`if (false) this.handlers.onEvent(...)`), 후보 2개, 표본 1개,
  `ZGW_MUTATION_SEED` 또는 무작위 시드.

## 후보 fixture 의존

- 계약 테스트가 쓰는 하네스 심볼이 최신 dev `test/contract/harness.ts`에 모두 있습니다:
  `within`(`:89`), `waitForEvent`(`:28`, `:349`), `fakeModelRequests`(`:29`, `:363`),
  `extensions` 옵션(`:59`, `:175`). 새 하네스 변경은 필요 없습니다.
- 변이 테스트는 `../fixtures/mutation.ts`의 `enumerateMutants`, `runControl`, `runMutant`,
  `sampleMutants`, `GuardSpec`, `MutationRegion`을 씁니다. 같은 파일을 최신 dev가 수정했는지는
  이 단계에서 diff하지 않았습니다. 이 파일은 `scripts/private-strings.ts`의 `tildeHome`을 가져옵니다
  (`mutation.ts:4`). 개인정보 보고 형식 변경과 같은 모듈이라 함께 확인해야 합니다.
- 보안 보고 변경은 `scripts/private-strings.ts`의 `tildeHome`(`:62`), `findPrivate`(`:97`),
  `withUser`(`:181`), `resolvePrivateList`(`:240`), `loadPrivateSet`(`:250`)에 의존합니다. 모두 최신 dev에 있습니다.
- 후보 모드 실행 입력: `ZGW_COMPACTION_SOURCE_ROOT`(후보 루트), `ZGW_COMPACTION_IDLE_BASELINE=1`(계획 문서).
  `sourceIdentity`(`:68`)에 후보 모듈 입력 sha256이 추가됩니다.

## 영향받는 기존 테스트

- `test/contract/omo-plugin.contract.test.ts`, `session-reload.contract.test.ts` (계약, 실제 엔진 필요)
- `test/unit/engine-adapter.test.ts`, `version.test.ts` 계열(가드가 핀 값을 단언)
- `test/unit/engine-compaction-preservation*.test.ts`, `test/mutation/engine-compaction-{intent,preservation,package}.test.ts`
  (fixture `evaluator` 변경의 소비자)
- `test/unit/private-strings.test.ts`(`places()` 출력 형식)
- 엔진 핀을 단언하는 다른 테스트가 더 있는지는 이번 범위에서 전수 조사하지 않았습니다.

## 실제 충돌

- 코드·테스트 경로: 없음(위 결론 1).
- 문서 경로: 계획 문서가 확인한 다섯 개(CHANGELOG, operator 양언어, patch-notes-next, security-check)만 겹칩니다.
  이 보고서의 범위 밖입니다.

## 리드에게 알림

- 실제 모호함은 위 "아직 확인하지 못한 지점" 두 건뿐이며, 코드를 실행하지 않고는 해소되지 않습니다.
- 구현을 새로 제안하지 않았습니다. 제품 파일, Git 상태, 네트워크, 테스트는 건드리지 않았습니다.
