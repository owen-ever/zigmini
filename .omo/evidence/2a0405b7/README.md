# 작업 2a0405b7의 증거

고치기 전의 기록은 dev `a12e735cc`에서, 고친 뒤의 기록은 이 브랜치에서 만들었습니다. 날짜는 모두 2026-12-24 KST입니다.

## 버그마다의 기록

| 버그 | 고치기 전(`before/`) | 고친 뒤(`after/`) |
| --- | --- | --- |
| 756 시험의 엔진이 운영 게이트웨이를 부름 | `756-recorder.log`: 요청 2번, 실패. `756-guard-notice.log`: 실패 | `756-contract-second-run.log`: 7개 통과. `756-guard-notice.log`: 189개 통과 |
| 752 읽지 못한 뮤테이션 시험을 넘김 | `752-select-guards.log`: 5개 실패. `752-real-case.log`: 종료 코드 0 | `752-unit.log`: 28개 통과. `752-real-case.log`: 종료 코드 1. 나중에 찾은 빈틈은 `before/752-gap-guards.log`(4개 실패), `before/752-gap-own-guard.log`(1개 실패)와 `after/`의 `752-gap-*.log` |
| 753 잡지 못한 변이 3개 | `753-voice-install.log`: 16개 중 15개. 나머지 둘은 엔진 작업이 이미 고쳐 dev에서 통과 | `753-voice-install-seed.log`(같은 시드), `753-voice-install-fresh.log`(새 시드): 16개 모두 |
| 740 Docker가 쉬면 앱 빌드가 시작하지 않음 | `740-idle-docker-guards.log`: 2개 실패. `740-real-idle-docker.log`: 실제 Docker가 쉬는 순간에 옛 것과 새 것을 이어서 돌림 | `756-770-740-unit.log`: 236개 통과. `770-740-changed-lines-mutation.log`: 후보 15개 모두 |
| 729 Swift 도우미를 매번 빌드함 | `729-count-final.log`: 9개 실패. `729-swift-first.log`, `729-swift-second.log`: 두 번 모두 빌드, 약 44초 | `729-unit.log`: 68개 통과. `729-mutation.log`: 후보 9개 모두 |
| 770 개인정보 검사가 느림 | `770-private-strings.log`: Git 기록 검사 180.0초. `770-version-guards.log`: 1개 실패 | `756-770-740-unit.log`: 236개 통과. `770-scanner-suites.log`: 197개 통과 |
| 772 설치 화면 시험의 단계 수 | `candidate-repro.log` | `772-web-onboarding.log`: 브라우저 시험이 끝까지 통과 |
| 773 형식 표기만 바꾸는 변이 | `773-guards.log`: 2개 실패 | `773-unit.log`: 94개 통과. `773-candidates.log`: 26,537개 중 13개만 빠짐 |
| 774 merge-check의 판정 | `774-merge-check.log`: 13개 실패 | `774-merge-check.log`: 146개 통과. `774-real-case.log`: 종료 코드 5 |
| 775 엔진 캐시 정리 | `775-guards.log`: 4개 실패. `775-prune-race.log`: 800번 중 90번 실패 | `775-guards.log`: 38개 통과. `775-prune-race.log`: 0번 실패 |
| 776 시험 폴더를 휴지통에 쌓음 | `776-trash.log`: 4개 실패, 임시 홈의 휴지통에 폴더 3개 | `776-unit.log`: 48개 통과. `776-mutation.log`: 21개 모두 |

## 새 시험의 수

dev `a12e735cc`와 이름으로 비교해 세었습니다(22:01). 새 시험 55개 가운데 46개(84%)가 뮤테이션 감시 시험입니다. 기준은 20%입니다.

## 실패가 남아 있는 `after/`의 기록

지우지 않고 남겼습니다. 까닭은 다음과 같습니다.

- `756-contract-first-run.log`(3개 실패): 새 시험의 확인 문장 하나가 틀렸고, 하네스가 준 거절하는 포트 때문에 git 보안검사가 시험의 커밋 둘을 막았습니다. 둘 다 고친 뒤의 기록이 `756-contract-second-run.log`입니다.
- `770-private-strings.log`(1개 실패): 새 감시 시험이 틀렸습니다. 검사 대상이 아닌 내부망 주소를 썼습니다. 19:24에 시험을 고쳤습니다. 검사 코드(`src/security/repo-scan.ts`)는 19:18 뒤로 바뀌지 않았고, 같은 시험이 `756-770-740-unit.log`에서 통과했습니다.
- `772-web-onboarding-run1-stop-refused.log`: 다섯 단계는 통과했고 마지막 정리가 거절됐습니다. 까닭은 버그 777이고 `772-stop-refusal-probe.log`에 있습니다.
- `775-mutation-survivor.log`, `775-mutation-prune-all-survivor.log`: 변이 하나가 살아남아 코드를 고쳤습니다. 고친 뒤의 기록은 `775-mutation.log`와 `775-mutation-prune-all.log`입니다.
- `mutation-51.log`(51개 중 4개 실패): `document-native-build`, `security-scan-cli`, `private-git-scope`, `mutation-select`입니다. 원인을 고친 뒤 그 시험만 새 시드로 다시 돌렸고 모두 통과했습니다. 고른 까닭과 거둔 실행은 `mutation-selection.log`에 있습니다.
  - `document-native-build`: `729-mutation.log`, 시드 1090882427, 후보 9개 모두 잡음.
  - `security-scan-cli`: `security-scan-cli-reveal.log`, 시드 471325850과 168504060, 33개와 32개 모두 잡음. 살아남았던 변이도 들어 있습니다.
  - `private-git-scope`: `752-gap-mutation.log`, 시드 368866467, 13개 모두 잡음.
  - `mutation-select`: `752-gap-mutation.log`, 시드 172700057, 16개 모두 잡음. 752의 빈틈을 고치며 바뀐 `scan-memory`와 첨부 시험 4개도 같은 기록에 있습니다.
- `752-gap-own-mutation-first.log`(5개 중 1개 실패): 살아남은 변이는 없습니다. 새 감시 시험 하나가 단위 시험에서는 우연히 통과하고 뮤테이션의 사본에서 실패했습니다. 시험을 고친 뒤의 기록이 `752-gap-own-mutation.log`입니다(시드 1642149276, 16개 모두 잡음). 같은 실행의 나머지 4개(`document-package`, `attachment-contract`, `agent-collaboration-artifacts`, `scheduled-runs`)는 통과했습니다.

이 브랜치의 변경과 닿는 뮤테이션 시험은 55개이고 모두 통과했습니다. 하나씩의 시드는 `mutation-51.log`, `729-mutation.log`, `security-scan-cli-reveal.log`, `752-gap-mutation.log`, `752-gap-own-mutation-first.log`, `752-gap-own-mutation.log`에 있습니다.

## 작업 bbd9b2eb와 합친 뒤

커밋하지 않고 bbd9b2eb의 커밋 `e93a6da92`를 작업트리에 더해 시험했습니다. 겹친 파일은 `harness.ts`, `CHANGELOG.md`, 패치 예정 노트 3개입니다. 기록은 모두 `after/`에 있습니다.

- `join-types.log`: 형식 검사 통과.
- `join-list.log`: 뮤테이션 시험 463개 가운데 읽지 못한 시험 0개. 합친 뒤 필요한 시험은 57개입니다. 54개는 앞서 통과했고, 합치면서 바뀐 파일을 감시하지 않습니다.
- `join-mutation.log`: 나머지 3개. `harness-stop`, `harness-mcp-isolation`, `owned-processes`가 새 시드에서 변이 20개를 모두 잡았습니다.
- `join-contract.log`: 엔진을 끄는 코드와 756의 계약 시험 9개 통과.
- `join-parked-first.log`: 잠긴 기능의 시험(`test:parked`). 트리 `cdcc8c1ce`에서 195개 통과, 2개 실패. 둘 다 `agent-tool-aside-hold.contract.test.ts`이고 원인이 같습니다. 이 시험이 게이트웨이의 탭을 8700으로 적어 두었는데, 756을 고친 뒤 엔진은 시험용 게이트웨이의 포트를 받습니다. 시험이 그 포트를 쓰게 고쳤고(22:52), 보호할 탭을 정하는 제품 코드는 dev와 같습니다. 둘째 실패의 기록에 보이는 코드 줄은 고친 뒤의 글입니다. bun이 오류를 적을 때 파일을 다시 읽기 때문이고, 실제로 돈 것은 고치기 전의 코드입니다. 고친 뒤의 기록은 `join-parked-aside-fixed.log`입니다.
- `join-test-all-first.txt`: 첫 전수 테스트(23:00~23:58). 트리 `6e4e486a4`에서 8,897개 통과, 1개 실패, 12개 건너뜀. 작업트리 검사는 깨끗했습니다. 실패는 `init-deep-work.contract.test.ts` 하나입니다. 원인은 이 묶음의 변경이 아닙니다. 재현은 `before/init-deep-turn-end-dev.log`이고, 이 묶음의 변경이 없는 dev `a12e735cc`에서 돌렸습니다(`before/init-deep-turn-end.sh`). 차례 중에 답하면 3번 모두, 원래 시험은 12번 중 2번 실패했고, 차례가 끝난 뒤에 답하면 12번 모두 통과했습니다. 차례 중에 답한 실행의 `inbox_socket_closed`는 비교용 시험이 기다림 하나를 남기고 끝난 탓이고, 판정은 `ran`입니다.
- `join-init-deep-fixed.log`: 고친 Init-deep 시험 둘. 3개 통과.
- `join-test-all-second.txt`: 두 번째 전수 테스트(00:05~00:20). 트리 `2acfa1c4b`. 단위 시험에서 8,329개 통과, 1개 실패(버그 786)로 멈춰 계약 시험은 돌지 않았습니다. 재현은 `before/786-fake-git-*.log`이고 dev의 코드에서 돌렸습니다. `786-fake-git-first-run.log`와 `786-fake-git-repeat.log`에서 원래 시험은 80번 중 1번 실패했고, 고친 시험은 80번 모두 통과했습니다. `786-fake-git-lines.log`에서 적힌 줄은 원래 4줄, 고친 뒤 8줄입니다(60번씩).
- `join-test-all-third.txt`: 세 번째 전수 테스트(00:28에 시작). 트리 `9804d72ec`에서 통과. 8898개 통과, 실패 0개, 건너뜀 12개. 작업트리 검사 깨끗함.
- `join-list-third.log`, `join-heavy-slot-mutation.log`: 786을 고친 뒤 전수 테스트보다 먼저 돌린 대상 확인과 `heavy-slot` 뮤테이션(새 시드 1392417308, 16개 모두 잡음).
- `729-swift.log`: 264줄의 session_id 칸에 있던 영어 단어 하나를 `<left-out>`으로 가렸습니다. 다른 곳은 바꾸지 않았습니다. 까닭은 `guard-notes.md`에 있습니다.
- `android-build-test.log`: 합치기 전(22:28)의 Android 시험. core 250개와 앱 913개에서 실패 0. 합치면서 Android 쪽은 바뀌지 않았습니다.

## 고치지 않고 적기만 한 것

- 771: `before/candidate-heavy-cancel-monitor.log`
- 777: `after/772-stop-refusal-probe.log`
- 778: `before/778-unknown-targets.log`
- 784: `before/init-deep-turn-end-dev.log`
- 779: 작업 7a5c98a4가 찾았습니다. 이 폴더에는 기록이 없습니다.
