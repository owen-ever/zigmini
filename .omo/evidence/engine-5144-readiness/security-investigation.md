# 전체 원격 이력 보안검사 차단 조사 (engine 5.1.44 readiness)

- 작업 위치: `~/Developer/zigmini-engine-5144-readiness`, 브랜치 `fix/engine-5144-readiness`, HEAD `55fd077a29e5084f84123f5c6cd498918d93a984` (`git rev-parse HEAD`로 확인).
- 조사 방식: 읽기만 했습니다. 이 조사에서는 보안검사, 테스트, 네트워크 조회(`git ls-remote`), 커밋, ref 변경을 하지 않았습니다.
- 비밀 값, 비공개 목록 내용, 발견 값은 열지 않았고 이 보고서에 쓰지 않았습니다. 비공개 목록은 파일이 있는지만 확인했습니다.
- 이 보고서는 보안검사 통과를 주장하지 않습니다. 전체 원격 이력 차단은 미해결 상태입니다.

## 1. 기준 검사(보안검사)의 코드 경로

| 항목 | 위치 | 내용 |
| --- | --- | --- |
| 기본 명령 | `package.json:61` | `test:all` = `tsc --noEmit && bun test test/unit && bun test test/contract` |
| 추적 파일 검사 | `test/unit/private-strings.test.ts:20-23` | `scanTracked` + `docs/security-check.md`, `scripts/secret-rules.ts` |
| 전체 ref 검사(이력 판정 기준) | `test/unit/private-strings.test.ts:25-30` | `ZGW_PRIVATE_SCAN_GIT_DIR`가 있으면 그 git 디렉터리, 없으면 현재 저장소의 common dir를 검사합니다. 기대값은 발견 0건입니다. 출력은 처음 50개 위치와 총수만 씁니다(`:13-17`). |
| Git 객체 검사기 | `scripts/private-strings.ts:194-221` | `rev-list --objects --all`(:197)로 모든 ref에서 닿는 blob·commit·annotated tag를 읽습니다. `for-each-ref`(:203)로 ref 이름도 검사합니다. commit·tag의 author/committer/tagger 헤더는 제외합니다(:216-217). |
| 비공개 목록 입력 | `scripts/private-strings.ts:28`, `:223-227`, `:234-240` | `ZIGMINI_PRIVATE_STRINGS`를 먼저 보고, 없으면 `homedir()/.zigmini-release/private-strings`를 씁니다. 파일이 없으면 `null`을 돌려주고 목록 검사 항목은 조용히 0개가 됩니다. salted hash 목록 `scripts/private-strings.hashes.json`은 항상 씁니다. |
| 로컬 계정 이름 | `scripts/private-strings.ts:181-184` | `withUser`가 `userInfo().username`을 소문자로 추가합니다(3글자 미만은 제외). |
| 보조 CLI(판정 기준 아님) | `scripts/secret-scan.ts:98-103` | `--history`는 `git log -p --all`의 추가 줄과 메시지만 봅니다. personal 발견은 보고만 하고 실패로 세지 않습니다(`docs/security-check.md`). 이 CLI의 통과로 위 Git 객체 검사를 대신하지 않습니다. |

규칙 문서는 `docs/security-check.md`입니다. 규칙 이름(user-home-path, private-term, private-list, credential-assignment 등)은 그 표를 따릅니다.

## 2. 비공개 목록과 실행 환경 입력

확인한 사실:

- 기본 목록 파일 `~/.zigmini-release/private-strings`는 이 Mac에 있습니다(존재 여부만 확인).
- 이 조사 세션에는 `ZIGMINI_PRIVATE_STRINGS`가 설정되어 있지 않습니다.
- 증거 `~/Developer/zigmini-diagrams-78cbbf36/.omo/evidence/diagrams-180/security-environment.md`에 따르면, USER/LOGNAME 없이 실행하면 `userInfo().username`이 `unknown`이 됩니다. 그때 `withUser`가 흔한 단어 `unknown`을 비공개 항목으로 넣어 추적 파일에서 private-list 7631건이 거짓으로 나왔습니다. 부모의 USER/LOGNAME을 그대로 넘긴 재실행에서는 7631건이 사라졌습니다.

위험(코드 읽기로 추정, 실행 확인 안 함):

- readiness 계획(`plan.md`의 "Isolation, bounds and cleanup")은 heavy 래퍼의 자식이 격리된 HOME을 쓴다고 적습니다. 자식 HOME이 격리되면 `resolvePrivateList`의 기본 경로가 격리 HOME 아래를 가리킵니다. 그러면 목록이 없다고 판단해 목록 검사가 빠진 채 통과할 수 있습니다.
- 따라서 격리 HOME에서 실행할 때는 `ZIGMINI_PRIVATE_STRINGS`를 실제 기본 목록 경로(`$HOME/.zigmini-release/private-strings`, 부모 셸에서 `$HOME`으로 확장)로 명시해야 합니다. 경로는 증거에 `~`로 씁니다. 목록 내용은 출력하지 않습니다.
- USER/LOGNAME은 부모 값을 넘깁니다. 계정 이름을 하드코딩하거나 모르는 값을 넣지 않습니다.

## 3. 입력 구분: 전체 원격 mirror, 39-ref 릴리스 입력, 일반 clone

| 입력 | 위치 | ref 구성(이번에 `for-each-ref`/`show-ref -d`로 확인) | 판정 범위 |
| --- | --- | --- | --- |
| 전체 원격 mirror A | `~/Developer/zigmini-diagrams-history-78cbbf36.git` | 실제 ref 149개(heads 92, tags 36, `refs/pull/*` 21). `show-ref -d` 172행. `remote.origin.mirror=true`, bare. | 전체 원격 판정 입력 |
| 전체 원격 mirror B | `~/Developer/zigmini-ui-history-4848f076.git` | A와 같은 149개. 두 mirror의 `show-ref -d` 출력 shasum이 같았습니다. | 같은 입력의 사본 |
| beta.7 릴리스 입력 | `~/Developer/zigmini-release-history-52ea26a7.git` | 39개(heads 3: dev·main·release, tags 36). mirror 설정 없음. | 릴리스 범위만. 전체 원격 판정이 아닙니다. |
| 이 작업 폴더의 일반 clone | `~/Developer/zigmini-engine-5144-readiness/.git` | 131개(heads 2, remotes 93, tags 36). | 일반 clone. 전체 원격 판정이 아닙니다. |
| 23-ref 입력 | 저장소 위치 미확인 | 작업 기록 `~/Developer/zigmini-gateway/.omo/senpi-task/tasks/st_01a1683a.json`의 리뷰 문장에만 "로컬 23-ref 검사"로 나옵니다. | 전체 원격 판정이 아닙니다. 위치와 구성은 미확인입니다. |

173과 149의 관계:

- mirror A의 출처 기록 `~/Developer/zigmini-diagrams-78cbbf36/.omo/evidence/diagrams-180/remote-history-input.json`은 `git clone --mirror (no ref filters)`, `remoteBefore`/`remoteAfter`/`mirrorRefs` 각 173행, `beforeAfterUnchanged: true`, `mirrorExactlyMatchesRemote: true`를 적습니다.
- 173행에는 HEAD와 peeled tag 행이 들어 있습니다. 실제 ref는 149개입니다(173 = 149 + HEAD 1 + peeled tag 행 23으로 추정합니다. `show-ref -d` 172행 = 149 + peeled 23과 맞습니다).
- `~/Developer/zigmini-ui-184-185-4848f076/.omo/evidence/ui-184-185/security-evidence.md`는 mirror B에 대해 `git ls-remote --refs`와 mirror의 ref 목록이 모두 149개로 정확히 같았다고 적습니다. 정렬 목록 SHA-256은 `d19657cb365562008eaa7abac64e9b407bab8d83c777d45476bc01d99a0076f5`입니다.
- 이 조사는 네트워크를 쓰지 않았습니다. 그래서 지금 GitHub의 ref가 mirror와 같은지는 미확인입니다.

## 4. 14922건의 출처와 규칙별 건수

확인한 원본 증거:

1. mirror A: `security-environment.md`의 "Command 3". 같은 고정 Git 객체 테스트를 `ZGW_PRIVATE_SCAN_GIT_DIR="$HOME/Developer/zigmini-diagrams-history-78cbbf36.git"`, USER/LOGNAME 유지 조건으로 실행했습니다. 결과는 0 pass, 1 fail, 59.66초, 14922 findings입니다.
2. mirror B: `~/Developer/zigmini-ui-184-185-4848f076/.omo/evidence/ui-184-185/security-fixed.log`. 추적 파일 테스트는 통과(1 pass)했고, Git 객체 테스트는 `... 14922 findings`로 실패(1 fail)했습니다. 76.64초입니다.
3. 이전 preflight 문서 `~/Developer/zigmini-omo-check-5377caaa/.omo/evidence/omo-5144-5377caaa/security-audit.md` 3·4절은 원본 결과 파일을 찾지 못했다고 적었습니다. 이번 조사로 위 1·2가 원본임을 찾았습니다.

규칙별 건수:

- 고정 테스트는 처음 50개 탐지 항목만 출력합니다. 그래서 이 조사 당시 보존된 증거에는 14922건 전체의 규칙별 분포가 없었습니다.
- `security-fixed.log`에 보인 처음 50개만 집계했습니다: private-list 26, private-term 16, user-home-path 8. 객체 종류는 blob 32, commit 18입니다. 이 50개는 표본이고 전체 비율을 뜻하지 않습니다.
- 정정(작업 명령 2): 14922는 중복될 수 있는 규칙별 탐지의 합계입니다. 고유 위치 수나 고유 비밀 수가 아닙니다. 같은 행의 홈 경로 하나가 private-term 1건, private-list 2건, user-home-path 1건으로 합계 4건을 만들 수 있습니다. 원본 로그와 탐지 건수는 바꾸지 않았습니다.
- 실행 환경이 원인일 가능성: mirror A 실행은 USER/LOGNAME을 유지했습니다. 그래도 14922건이 나왔으므로 `unknown` 거짓 양성으로는 설명되지 않습니다. mirror B 실행의 환경 변수는 로그에 없어 미확인입니다. 두 실행의 총수는 같습니다.
- 다른 입력의 별도 결과(합치지 않습니다):
  - 첫 diagrams 일반 clone: 복사된 옛 원격 추적 ref `refs/remotes/origin/docs/shared-writing-d7b6cc2e`의 blob 1개에서 credential-assignment 4건(`security-environment.md`). 이 ref는 GitHub에 없습니다.
  - preflight 130-ref clone: Git 객체 검사 통과. 보조 CLI `--history`는 커밋 1261개에서 user-home-path 77건을 보고했지만 정책상 종료 코드 0입니다(`security-final.md`). 그 격리 환경에는 비공개 목록이 없었습니다.
  - ui 제출 파일 CLI: 기준선 파일 24개에서 user-home-path 74건(`security-evidence.md`). 이는 현재 트리 문제이며 이력 14922와 다른 입력입니다.

## 5. 권장 검사 명령(기존 명령만, 입력 축소 없음)

전제 조건:

1. heavy 테스트 실행 허가가 있어야 합니다. 이 조사 지시는 heavy 테스트를 금지했으므로 실행하지 않았습니다.
2. 입력은 기존 mirror A를 씁니다. 실행 전 `git --git-dir ~/Developer/zigmini-diagrams-history-78cbbf36.git for-each-ref | wc -l`이 149인지 확인합니다.
3. 원격과의 일치를 새로 주장하려면 `git ls-remote` 비교가 필요합니다. 이는 네트워크 읽기이며 지금 원격 상태를 확인하는 선행 단계입니다.

명령(부모 셸에서 실행. 경로는 셸이 확장하며 증거에는 `~`로 씁니다):

```sh
cd ~/Developer/zigmini-engine-5144-readiness
env -u ZIGMINI_HOME -u ZGW_HOME -u CI -u ZGW_HEAVY_SLOTS -u ZGW_HEAVY_SLOT \
  USER="$USER" LOGNAME="$LOGNAME" \
  ZIGMINI_PRIVATE_STRINGS="$HOME/.zigmini-release/private-strings" \
  ZGW_PRIVATE_SCAN_GIT_DIR="$HOME/Developer/zigmini-diagrams-history-78cbbf36.git" \
  bun run heavy test -- \
  bun test test/unit/private-strings.test.ts -t "every file git tracks|every commit, tag"
```

- 통과 기준: 두 테스트 모두 pass, 발견 0건, 종료 코드 0.
- 상한: 테스트 자체 제한은 300초입니다(`private-strings.test.ts:30`). 이전 실행은 60~66초였습니다. 전체 명령 상한은 30분입니다.
- `ZIGMINI_PRIVATE_STRINGS`를 명시하는 이유는 2절의 격리 HOME 위험 때문입니다. 실제 HOME에서 실행하면 기본 경로와 같은 파일입니다. 이 값은 목록 입력을 바꾸지도 줄이지도 않습니다.
- 마지막 판정은 `bun run test:all` 전체 실행입니다. 이때도 위 세 환경 변수를 같게 둡니다.
- 정리: 이 명령은 파일을 만들지 않습니다. 로그만 작업 증거 폴더에 저장합니다. heavy 슬롯은 래퍼가 반환합니다.

규칙별 전체 분포에 대해:

- 고정 테스트는 50개만 출력합니다. 전체 분포를 얻는 기존 명령은 없습니다.
- `secret-scan.ts --history --out <파일>`은 범위가 다르므로(추가 줄·메시지만, personal 미실패) 분포의 대체 근거로 쓰지 않습니다. 참고 자료로만 쓸 수 있습니다.
- `scanGitObjects`를 직접 부르는 임시 스크립트는 사용자 경계("일회용 스크립트 금지")와 충돌할 수 있습니다. 쓰려면 먼저 사용자 결정이 필요합니다.

## 6. 정리 작업의 허가 구분

현재 허가 상태(`plan.md`의 "Authorization boundaries"): 로컬 격리 브랜치, 범위 안의 되돌릴 수 있는 수정, 파괴적이지 않은 로컬 검사만 허가되어 있습니다. 커밋, dev 통합·push, 이력 재작성, ref 삭제, credential 교체, PR, CI, 태그, 발행은 허가되어 있지 않습니다. 10월 21일 이력 정리 허가와 이전 릴리스 예외는 이번 작업에 적용되지 않습니다.

| 작업 | 되돌릴 수 있는지 | 필요한 허가 |
| --- | --- | --- |
| 기존 mirror에 대한 고정 검사 재실행 | 읽기만 함 | heavy 테스트 실행 허가 |
| `git ls-remote`로 원격 ref 재확인 | 읽기만 함(네트워크) | 이번 조사 범위 밖. 다음 검사 작업에서 허용 여부를 정해야 함 |
| 현재 트리의 user-home-path 등 수정(이력 아님) | 되돌릴 수 있음 | 범위 안 로컬 수정은 허가됨. 커밋·dev 통합은 새 허가 필요. 이 수정만으로 이력 14922건은 해결되지 않습니다. |
| 스캐너 오탐 수정(예: bug 202), 규칙·허용 목록 변경 | 코드 변경 | 별도 사용자 허가 필요. 검사 약화로 보일 수 있으므로 원인·영향 보고 뒤 결정. |
| 원격 브랜치 삭제(92 heads 중 불필요한 것) | 되돌리기 어려움 | 새 필수 inbox 허가 |
| 이력 재작성(filter-repo 등)과 `main`·`dev` 강제 push | 되돌릴 수 없음 | 새 필수 inbox 허가. 현재 `.githooks/pre-push`와 AGENTS.md 규칙이 막습니다. |
| 태그 36개 재작성·이동 | 되돌릴 수 없음 | 릴리스 규칙("이미 배정한 번호·태그는 고치지 않음")과 충돌합니다. 사용자의 명시적 예외 결정이 필요합니다. |
| `refs/pull/*` 21개 | 사용자가 push로 지울 수 없음(GitHub 관리 ref, 추정) | 지원 요청 또는 저장소 재생성 같은 결정이 필요합니다. 새 필수 inbox 허가 |
| credential 교체(실제 비밀로 확인될 때) | 외부 상태 변경 | 새 필수 inbox 허가 |
| GitHub release·asset·PR·issue·comment 정리 | 되돌릴 수 없음 | 새 필수 inbox 허가. force-push로 지울 수 없는 표면은 처리 방법도 사용자가 정합니다. |
| 로컬 mirror·옛 clone 삭제 | 증거 손실 | 보존 대상입니다. 삭제하지 않습니다. |

이번 조사에서는 현재 증거·소스 수정에 대한 별도 허가 문서를 찾지 못했습니다. diagrams 작업의 "Command 4"는 로컬 기능 리뷰만 허가했고, 원격 삭제·이력 재작성·규칙 완화는 허가하지 않았다고 적습니다.

## 7. 확인한 사실과 미확인 사항

확인한 사실:

- 전체 원격 판정 입력은 mirror A(=B)이며 실제 ref는 149개입니다.
- 그 입력에서 고정 Git 객체 테스트가 14922건으로 실패했습니다. 원본 증거는 4절의 두 파일입니다.
- 39-ref 릴리스 입력, 130·131-ref 일반 clone, 23-ref 입력의 통과는 전체 원격 판정이 아닙니다.
- 기본 비공개 목록 파일은 존재합니다.

미확인 사항:

- 14922건의 규칙별 전체 분포와 실제 비밀인지 여부.
- 지금 GitHub ref가 mirror와 같은지(네트워크 미사용).
- mirror B 실행 때 USER/LOGNAME과 비공개 목록이 적용되었는지.
- mirror A·B 실행 때 실제로 비공개 목록이 로드되었는지(로그에 기록 없음. private-list 표본 발견은 로드되었음을 시사합니다).
- 23-ref 입력의 저장소 위치.
- heavy 래퍼의 자식 HOME이 실제로 격리되는지(2절 위험은 계획 문구에 근거한 추정).

결론: 전체 원격 이력 보안검사는 해결되지 않았습니다. 이 작업은 dev 통합 준비 완료를 주장할 수 없습니다.
