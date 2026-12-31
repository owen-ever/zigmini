# 버그 961의 증거 (작업 cc737d8a)

업데이트가 끝난 뒤에도 앱 위쪽에 "업데이트 중"이 남는 버그입니다. 기록은 `docs/patch-notes-next.md`의 961번에 있습니다. 시각은 따로 적지 않으면 한국 시간입니다.

## 운영에서 본 것 (읽기만 함, 2026-12-31 07:32)

- `~/.zigmini/update/state.json`: `phase: done`, `ok: true`, `rolledBack: false`, 끝난 시각 07:15:22. `request.json`: `origin: web`.
- 업데이트 로그: 07:15:09 restart, 07:15:22 PROMOTED와 결과. 앱 화면은 07:29에 "다시 시작하는 중"이었습니다.
- `gateway.log`에는 줄마다 시각이 없어, 폰이 다시 연결된 시각은 알 수 없습니다.

## 고치기 전에 실패함

- `android-before.txt`: 앱의 재현 테스트 2건. 실패한 글이 운영자의 화면과 같습니다.
- `web-before.txt`: 웹의 실제 모듈로 두 경우를 재현했습니다.

## 고친 뒤

| 확인 | 결과 |
|---|---|
| 타입 검사, 관련 단위 테스트 17개 파일 | 304건 통과 |
| `test/contract/update-client-state.contract.test.ts` (실제 게이트웨이) | 1건 통과 |
| `./android/build.sh test` | 앱 1,461건, 핵심 298건, 실패 0 |
| 격리 업데이트 `scripts/fresh-install-check.ts` (`isolated-update-steps.txt`) | 20단계 통과, 음성 1단계 건너뜀. 업데이트 성공과 자동 되돌림을 모두 돌림 |
| 그동안 폰처럼 연결한 두 클라이언트 (`isolated-update-trace.json`, `phone-watch.ts`) | 성공과 되돌림의 결과를 끝까지 받음 |
| 그동안 연 실제 웹 화면 (`isolated-update-web-line.json`, `web-watch.ts`) | 단계, 완료, 되돌린 이유가 차례로 보임 |
| 같은 순서를 실제 앱 코드에 넣음 (`app-replay.txt`) | 끝난 뒤 돌아온 폰의 줄은 상태를 읽자 사라지고, 되돌림은 이유를 보임 |
| 시험 게이트웨이의 웹 화면 (`web-qa.txt`, `web-qa.ts`) | 6건 통과: 언어 바꾸기, 소식이 끊긴 업데이트, 다시 이어짐, 완료 |

웹 화면은 작업이 띄운 헤드리스 Chrome으로 보았습니다. 헤비슬롯 안에서 언제 시작할지 모르는 격리 게이트웨이를 0.15초마다 읽어야 했고, 시험 게이트웨이의 자료가 운영자의 브라우저에 남지 않아야 했기 때문입니다.

## 뮤테이션

새로 쓴 테스트는 19건입니다(앱 14, 게이트웨이 2, 웹 2, 계약 1). 그 가운데 6건이 변이를 감시합니다(32%): 웹 2건, 게이트웨이 2건, 앱 2건.

| 대상 | 시드 | 결과 |
|---|---|---|
| 바뀐 줄을 감시하는 6개 파일 (`bun run test:mutation`) | 파일마다 새 시드, `.omo/evidence/mutation/2026-12-31T0003*` | 6개 통과 |
| `web/update.js` 다시 | 248425095 | 16/16 |
| `src/update/state.ts`, `web/update.js`의 바뀐 줄 전부 (`changed-mutants.ts`) | 모두 돌려 시드 없음 | 14/14, 동등 1개 제외 |
| 앱 `GatewayUpdateKt` 전부 | 1600162817228 | 99/99 |
| 앱 `VersionNoticeKt`의 `updateLineOf`, `updateIdOf` 전부 | 1599754130561 | 35/35 |

처음 돌린 바뀐 줄 검사에서는 11개 가운데 1개(`let newest = 0`을 1로)가 살아남았습니다. 이 값은 자기에게서 읽은 값과 같은지만 비교하므로 처음 값을 볼 수 있는 호출자가 없습니다. `test/mutation/update-web.test.ts`의 제외 목록에 이유와 함께 적었습니다.

`AppModel.kt`에서 바뀐 줄은 변이 도구의 대상이 아닙니다. 그 줄은 `GatewayUpdateRowTest` 8건과 `GatewayUpdateTest`가 확인합니다.
