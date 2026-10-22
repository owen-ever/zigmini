# 엔진 완료 턴 통계 인계

## 범위와 결과

- 기준: `a547f246ff9a787bee9795b173dc2700424f7930`.
- 작업 위치: `~/Developer/zigmini-tps-4e82ccb4`.
- 설치 소스: `~/.zigmini/omo/5.1.35-zgw.4/node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/tps.js`.
- 엔진 패치와 지정된 fixture, 단위 검사, 변이 검사만 작성했습니다.
- 커밋, push, 후보 빌드, 서비스 변경, provider 호출은 하지 않았습니다.
- manifest, compat, 리비전, 공유 변이 실행기는 수정하지 않았습니다.
- 부모가 `5.1.35-zgw.6`을 compaction 전용으로 예약했다고 전달했습니다.
  `.5`/`.6` 후보는 만들거나 수정하지 않았습니다.
  이 범위의 검사에는 무번호 후보도 필요하지 않았습니다.
  TPS 리비전은 compaction dev 통합 뒤 부모가 배정합니다.

변경 파일:

1. `host/omo-check/patches/omo-5.1.35-turn-stats.patch`
2. `test/fixtures/engine/turn-stats/tps.js.txt`
3. `test/fixtures/engine/turn-stats/sources.json`
4. `test/fixtures/engine/turn-stats/evidence/seed1478934091.json`
5. `test/fixtures/engine/turn-stats/evidence/seed1870225325.json`
6. `test/fixtures/engine/turn-stats/evidence/seed51168065.json`
7. `test/unit/engine-turn-stats.guards.ts`
8. `test/unit/engine-turn-stats.test.ts`
9. `test/mutation/engine-turn-stats.test.ts`
10. `.omo/evidence/turn-stats-183/engine-handoff.md`
11. `test/fixtures/engine/turn-stats/evidence/seed1220194458.json`

## 이벤트 계약

RPC 모드에서만 기존 `pi.rpc.emit(name, data)` API를 사용합니다.
새 메시지나 UI notification을 만들지 않습니다.

```ts
// 각 agent_start에서 crypto.randomUUID()로 새 turnId를 만듭니다.
zgw.turn_started: {
  version: 1,
  turnId: string
}

// 마지막 assistant message_end 이후 agent_end 확장 핸들러에서 보냅니다.
zgw.turn_stats: {
  version: 1,
  turnId: string,
  finalMessageTimestamp: number,
  stats: {
    tokensPerSecond?: number,
    modelDurationMs?: number,
    cacheHitPercent?: number
  }
}
```

`finalMessageTimestamp`는 마지막으로 완료한 assistant 메시지의 원래 timestamp입니다.
값은 원래 메시지의 양의 정수여야 합니다. 반올림하거나 새 clock 값을 생성하지 않습니다.
`agent_end.messages`의 마지막 assistant timestamp와도 일치해야 합니다.
누락, 잘못된 타입, NaN, 무한대, 0, 음수, 소수는 이벤트를 만들지 않습니다.
`stop`과 `length`만 성공 완료로 취급합니다.

`aborted`, `willRetry`, `abortSource`, 중단된 실행 signal이 있거나 이번 실행의
완료 assistant 중 `error`/`aborted`가 있으면 성공 통계를 보내지 않습니다.
종료 시 turnId와 완료 메시지 목록을 소비합니다.
새 실행은 모든 집계와 메시지 목록을 초기화합니다.
중복 종료나 이전 실행 뒤의 고아 완료가 이전 turnId를 재사용하지 않습니다.

읽은 실제 `agent-session.js:2171-2184`는 확장 이벤트를 일반 이벤트보다 먼저
전송합니다. `agent-session.js:2692-2704`는 agent_start/agent_end 확장 호출을
await합니다. 따라서 start 이벤트는 일반 agent_start보다 먼저 나가고,
통계는 마지막 message_end 뒤, 일반 agent_end와 settle 전에 나갑니다.
단위 harness는 이 확장 경계의 순서를 검사합니다.
실제 RPC 전체 경로를 실행한 증거는 아닙니다.
부모가 알린 순서와 다른 점은 발견하지 못했습니다.
부모가 전달한 영속 식별자는 `{engineTurn: {id, sessionId, messageTimestamp}}`입니다.
여기서 `messageTimestamp`와 이번 이벤트의 `finalMessageTimestamp`는 같은 native 정수입니다.
이 작업에서는 부모의 저장 구현을 실행해서 검사하지 않았습니다.

부모 작업의 저장 envelope는 다음과 같습니다. 이 엔진 패치는 저장을 구현하지 않습니다.

```ts
message.stats.data = {
  itemId: string,
  messageSeq: positiveInteger,
  turnId: string,
  stats: { tokensPerSecond?, modelDurationMs?, cacheHitPercent? }
}
```

부모는 원래 conversation envelope와 등록된 엔진 session을 사용해야 합니다.
`message.final`의 정확한 itemId/sourceSeq에만 연결해야 합니다.
잘못되거나 없는 대상은 최신 답변에 연결하면 안 됩니다.
중복 저장 방지, gateway 간 격리, UI 한 줄 표시는 부모와 앱 작업의 책임입니다.
UI는 TPS tok/s, 모델 처리 초, 캐시 적중률을 소수점 한 자리로 표시합니다.
통계는 모델 본문, 복사, 참조, export, notification payload에 넣으면 안 됩니다.

## 계산 의미

- TPS 원래 코드를 변경하지 않았습니다. text/thinking/toolcall delta를 셉니다.
- 일반 출력은 첫 delta부터 마지막 delta까지 측정합니다.
- 숨겨진 reasoning은 기존 조건대로 assistant message_start부터 측정합니다.
- 500ms 미만의 합산 생성 구간은 TPS를 생략합니다. 정확히 500ms는 허용합니다.
- 여러 모델 응답의 출력 token과 생성 구간을 합산합니다.
- `modelDurationMs`는 기존 monotonic assistant 타이머의 합입니다.
  도구 실행 사이의 시간, 전체 턴 wall time, gateway 추정치는 사용하지 않습니다.
- 출력 usage가 없는 실행이나 유효한 양수 output이 전혀 없는 실행은 행을 만들지 않습니다.
- 비스트리밍 응답은 TPS를 만들지 않습니다. 모델 처리 시간과 알려진 캐시는 보낼 수 있습니다.
- 캐시 비율은 `sum(cacheRead) / sum(input + cacheRead + cacheWrite) * 100`입니다.
- 모든 완료 assistant의 input/cacheRead/cacheWrite가 유한한 0 이상 값이어야 합니다.
  누락 또는 잘못된 값은 캐시 비율을 생략합니다. 알 수 없는 값을 0%로 만들지 않습니다.
- 분모 0과 집계 overflow는 캐시 비율을 생략합니다.
- 유효한 측정 0%와 100%는 보존합니다. 속도와 시간은 유한한 양수만 전송합니다.
- 모든 stats 필드가 없으면 `zgw.turn_stats` 이벤트도 없습니다.
- 기존 `hasUI`, TUI 모드, output gating과 notification formatter는 그대로입니다.
  단위 검사는 원본과 같은 결과인지 비교하고 TUI footer 소스가 동일한지도 확인합니다.

## 바이트와 SHA-256

원래 설치 소스는 마지막 LF가 없습니다. 저장소의 텍스트 fixture는 마지막 LF가
하나 있습니다. 로더는 그 LF 하나만 제거하여 원본 바이트를 복원합니다.
원본 설치 파일의 실제 `shasum -a 256` 결과와 복원 결과가 일치합니다.
기존 `src/engine/apply-patch.ts`로 정확히 적용한 결과도 검증했습니다.

| 대상 | SHA-256 |
| --- | --- |
| 설치 원본 TPS / 복원한 원본 | `c1a22d2520e84f136aa91a770eb49bd42cfbcce57864bfa263e491f45bb08f65` |
| 패치 적용 TPS | `44ebd9e55a8a969e49c7dda272d4e1b6d8a483e5e08d5a68eb8da5a949692ee9` |
| 패치 파일 | `24dc2e82ae7184e55ed2de2e135ed44e2058bbf1522fe9b4ce7ded2bb83df5ff` |
| LF 포함 fixture | `a5e53d0f0d1f995c7d801926c38f114cb03471c5dffab745d8106524da9152d1` |
| sources.json | `334425733d6263fcff6adc4a96e673a7ff548670e3150011c5163c35403e1b3b` |
| 단위 guards | `b204826e84a43d928679b52f3fa5809e0090d4bdca89ca55fc709f977d2f9445` |
| 단위 test | `6adde604a148dea8abf060746bdd45510a860cd897e20dd87a92fa13c915971f` |
| 변이 test | `cb9cf8781587079f6365615a1c6c2faebec2a31414615344082950b890361b91` |

읽은 설치 API 근거:

| 설치 패키지 내 경로 | SHA-256 |
| --- | --- |
| dist/core/extensions/runner.js | `5bbc9de01f7ec0f4d52ade362c9acba8a27d14ecaef4af06593b04451ce9ebe3` |
| dist/core/extensions/types.d.ts | `5a646947a3573698bf956cec3395cfc362903fa100ba0920d80e6095add54148` |
| dist/core/agent-session.js | `8843671f6eff07ceaeb7d90cca3617321fe926efd8e1d48941075f9e6e36d761` |
| dist/core/agent-abort-provenance.js | `995a3d07efad07ad36e9952feca57bb17536e821fd3756d5cbba6a100d97dcac` |

## 실제 검사

모든 heavy 명령은 `ZIGMINI_HOME`과 `ZGW_HOME`을 해제하고 기존 heavy wrapper를
사용했습니다. monitor 종료 이벤트로 완료를 받았습니다. sleep 기반 동기화는 없습니다.
모델, provider, 실제 서비스나 DB는 사용하지 않았습니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- \
  bun test test/unit/engine-turn-stats.test.ts
```

- 최종 결과: exit 0, **58 pass / 0 fail**, 56ms.
- 출력, reasoning, 도구 반복, 비스트리밍, 499/500ms 경계, usage 누락/잘못된 값,
  cache 경계와 overflow, 잘못된 timestamp, 실패/중단/재시도, reset/replay,
  고아 완료, TUI gating을 검사했습니다.
- 부모의 정수 timestamp 요구 후 소수 timestamp 거부와 실제 정수 timestamp
  무변환 전달 사례를 추가했습니다. 이전 56개 통과는 정수 요구 전 결과입니다.
- 첫 실행은 fixture LF 정규화 때문에 해시 검사가 실패했습니다.
  원본 바이트 복원으로 수정했으며 기대 해시를 바꾸어 통과시키지 않았습니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- \
  bun test test/mutation/engine-turn-stats.test.ts
```

- 최종 결과: exit 0, **1 pass / 0 fail**, 1288ms.
- seed `1220194458`, 후보 24개 중 실제 소스 변이 16개, **16 killed / 0 survived**.
- control 41ms, mutant별 한도 2000ms, suite 내부 한도 60초, test 한도 90초입니다.
- 기존 `enumerateMutants`, `sampleMutants`, `runControl`, `runMutant`를 사용합니다.
  실행되는 패치 소스 한 줄을 바꾸며, assertion이나 입력값만 바꾸는 검사가 아닙니다.
- 57개 behavior guard 전체를 각 변이에 실행합니다.
  새 단위 사례 58개 중 변이 감시 대상으로 지정한 사례는 57개(**98.3%**)입니다.
  실제 실행한 소스 변이도 16개입니다. 입력 무작위화 사례를 이 수에 넣지 않았습니다.
- 최종 JSON에는 패치 SHA-256, seed, 각 변이와 실제 판정이 있습니다.
- 초기 seed `1478934091`의 15/16 결과에는 동등 변이가 하나 있었습니다.
  비음수의 유한 usage에서 유한한 캐시 몫은 항상 0..100이므로 최종 percentage
  범위 조건의 논리 연산 변경은 동등합니다. guards에 그 근거를 적고 후보에서 제외했습니다.
- 초기 seed `1870225325`의 15/16 결과는 turnId reset을 바꾼 변이를 놓쳤습니다.
  이후 고아 완료 guard를 추가했습니다. 초기 두 JSON은 수정 전 실패 증거로 보존합니다.
  최종 무작위 표본이 모든 후보를 검사했다고 주장하지 않습니다.
- seed `51168065`의 16/16 통과 JSON은 정수 요구 전 패치의 증거입니다.
  최종 판정에는 정수 요구 후의 seed `1220194458`과 새 패치 SHA-256을 사용합니다.

부모가 hub assertion 타입을 고친 뒤 현재 트리에서 타입 검사를 다시 실행했습니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run typecheck
```

최종 결과는 exit 1입니다. 엔진 소유 파일의 진단은 0개입니다.
이전에 지적한 optional usage, tuple destructuring, ES 대상의 Array.findLast 오류는
현재 guards에서 각각 `number | undefined`, `as const`, reverse/find로 수정되어 있습니다.
현재 전체 트리의 오류 4개는 이 작업 범위 밖입니다.

- `test/contract/turn-stats.contract.test.ts:50:30`: TS2769, overload 불일치.
- `test/fixtures/rotation-monitor-model.ts:2:7`: TS2451, `chunk` 재선언.
- `test/fixtures/turn-stats-model.ts:9:10`: TS2451, `chunk` 재선언.
- `test/fixtures/turn-stats-model.ts:36:85`: TS2554, 인수 2개 대신 3개.

위 파일은 수정하지 않았습니다. 정수 요구 전에는 부모의 `hub.test.ts:249` 오류로
실패했지만, 현재 검사에서는 그 오류가 없습니다. 전체 타입 검사 통과를 주장하지 않습니다.
LSP는 설치된 TypeScript 7.0.2에 tsserver.js가 없어 시작하지 못했습니다.
의존성은 설치하지 않았습니다.
`git diff --check`는 exit 0입니다.

heavy 실행 전후 `vm_stat`, `df -h .`를 확인했습니다.
디스크 여유는 전후 45GiB였습니다. 이 작업이 띄운 지속 서비스나 후보 프로세스는 없습니다.
공유 변이 실행기가 임시 mutant tree와 자식 프로세스를 정리합니다.
재현 증거 JSON과 지정된 fixture만 남겼습니다.

## 남은 통합 검사

부모가 compaction 변경과 patch stack을 합친 뒤 후보 바이트/manifest 해시를 관리해야 합니다.
이 작업은 후보 빌드나 실제 RPC/bridge/gateway 계약 검사를 하지 않았습니다.
영속화와 UI/Android 표시, gateway 간 격리, copy/export/notification 분리,
전체 `test:all`, 고정 보안 검사, 독립 검토는 부모 작업에 남아 있습니다.
기존 보안 scanner나 개인 목록은 읽거나 수정하지 않았습니다.
