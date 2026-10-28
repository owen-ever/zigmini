# 보안 범위 감사 — 명령 9 (읽기 전용)

기준: 최신 dev `d2342c19053e191ff817da22e30bb4e34bbe28c7`
(읽은 곳: `~/Developer/zigmini-engine-5144-lab/latest-dev-command9`).
소유 소스: `~/Developer/zigmini-engine-5144-readiness`, 이전 HEAD `55fd077a`, staged tree `e83d227e`.
이 문서에는 비공개 목록 값, USER 값, 객체 내용을 쓰지 않았습니다. 제품·Git 상태, 테스트는 건드리지 않았습니다.

## 1. 커밋된 bug205 게이트

- 구현: `scripts/private-strings.ts`
  - `gitObjectScope(gitDir)` :193. 선택 로직은 :197(`for-each-ref --sort=refname`)과 :201(제외 정규식)입니다.
  - 순회 시작점 `roots`: :205. 보존 ref OID와 HEAD(`sourceSha`)의 합집합입니다.
  - `scanGitObjects` :211. `git rev-list --objects --stdin`에 `roots`만 넘깁니다(:215).
  - commit/tag의 author·committer·tagger 헤더 줄만 제외합니다(:233).
- 문서: `docs/security-check.md` "Git 객체 검사 범위" :16-25, "최소 환경과 통합 전 검사" :27-31. `AGENTS.md` :14에 같은 규칙이 있습니다.
- 가드: `test/unit/private-git-scope.test.ts`:5 → `test/unit/private-git-scope.guards.ts`
  (제외 ref :34, 보존 ref :35-36, scope 검증 :43-89).

## 2. 정확한 포함·제외 시작점

| 구분 | 내용 | 근거 |
| --- | --- | --- |
| 제외 | `refs/pull/1..19/head`, `refs/pull/1..19/merge`만 | `private-strings.ts`:201, `security-check.md`:20 |
| 정규식 | `^refs/pull/(?:[1-9]\|1[0-9])/(?:head\|merge)$` | 같은 곳 |
| 포함 | 위를 뺀 모든 ref: branch, tag(annotated 메시지 포함), PR 20 이후, `pull/0`·`01`·`190`·`19/other`, 기타 namespace | `security-check.md`:21, guards:35-36 |
| HEAD | `rev-parse --revs-only HEAD`를 `roots`에 추가합니다. detached HEAD도 포함하고, unborn이면 null입니다. | `private-strings.ts`:205, guards:75-76, :89 |
| 공유 객체 | 제외 OID를 빼지 않습니다. 양수 시작점만 넘기므로, 제외 ref와 공유하는 객체도 보존 시작점에서 닿으면 검사합니다. | `security-check.md`:22, guards:80 |
| ref 이름 검사 | 포함 ref 이름만 검사합니다. 제외 ref 이름은 검사하지 않습니다. | `private-strings.ts` `scanGitObjects` 안 `refs = scope.included` |

변경 금지 경계: 검출기, 등록 해시, 비공개 목록, `scripts/secret-scan.allow.json`, 제외 범위 확대, ref 삭제, 이력 재작성
(`security-check.md`:23,24; `AGENTS.md`:14).
과거 PR 1~19 전용 객체의 14922건은 실패 기록입니다(`security-check.md`:24). 통과·해소로 바꾸지 않습니다.
GitHub 지원 요청은 계속 보류입니다.

## 3. 정식 명령과 필수 입력

게이트는 `test/unit/private-strings.test.ts`의 두 테스트입니다. 둘 다 `bun run test:all`에 들어 있습니다(`package.json`:61).

- 추적 파일 전부(증거 포함): test :20-23 (`scanTracked`).
- Git 객체: test :25-30. `ZGW_PRIVATE_SCAN_GIT_DIR`이 있으면 그 Git 디렉터리를, 없으면 이 저장소의 git-common-dir을 씁니다.
- 제출 파일(pack·APK 소스): test :40-45.

실행 형태 (기존 커밋 계획 `.omo/evidence/notification-repair-2d405bc1/integration-plan-command5.md`:99-106에서 가져옴; 경로는 그 문서대로):

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i \
  HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" \
  ZIGMINI_PRIVATE_STRINGS="$HOME/.zigmini-release/private-strings" \
  ZGW_OMO_BIN="<후보 omo 경로>" \
  ZGW_PRIVATE_SCAN_GIT_DIR="<검사할 mirror 또는 .git 경로>" \
  bun run test:all
```

필수 입력(`security-check.md`:29, `private-strings.ts`:181,240):
- 실제 `USER`와 `LOGNAME`. `withUser`가 `userInfo().username`을 검사어로 추가합니다. 대체 이름은 증거로 쓰지 못합니다.
- 실제 비공개 목록 경로: `ZIGMINI_PRIVATE_STRINGS`, 없으면 `~/.zigmini-release/private-strings`. 목록이 없으면 `resolvePrivateList`가 null을 반환하고 `private-list` 검사가 조용히 빠집니다. 그런 실행은 증거로 쓰지 않습니다.
- 목록 값은 읽거나 출력하지 않습니다. 경로 존재만 확인합니다.
- 통합 전에는 증거를 포함한 제안 파일 전부와 실제 보존 ref를 검사하고, 발견 0이어야 합니다(`security-check.md`:31).

## 4. gitObjectScope 증거를 내는 기존 방법

기존 커밋된 방법이 있습니다(새 스크립트 불필요).
`.omo/evidence/diagrams-180-dev/scope-handoff.md`:109-121:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun -e 'import { gitObjectScope } from "./scripts/private-strings.ts"; console.log(JSON.stringify(gitObjectScope(".git"), null, 2));'
```

- mirror를 검사하면 `.git` 대신 그 mirror 경로를 씁니다. 출력은 `{included, excluded, sourceSha, roots}`입니다(refname 순서, 객체 내용 없음).
- 검사 직전, 그리고 이후 모든 소스·증거 커밋 뒤에 다시 기록합니다. 홈 경로는 `~`로 바꿉니다.
- 계획서(`plan.md`)의 "새 원격 입력 mirror를 별도로 만들고 기존 149-ref mirror는 그대로"와 맞습니다.
  단 `ZGW_PRIVATE_SCAN_GIT_DIR`로 새 mirror를 가리켜야 하며, 이 mirror에는 제출할 준비 브랜치(HEAD 포함)가 들어 있어야 합니다.

## 5. 소유 소스의 test 보고 변경이 새 정책을 유지하는가

소유 staged 변경 `test/unit/private-strings.test.ts`는 `places()` 한 함수만 바꿉니다(+14 −2).
- 바꾼 것: 규칙별 건수를 `SECURITY_FINDING_COUNTS`로 출력하고, 파일명에서 비공개 값을 `<redacted>`로 가리고, `~` 치환을 합니다.
- 건드리지 않은 것: `gitObjectScope`, 제외 정규식, 시작점, 두 테스트의 입력(`scanTracked`, `scanGitObjects`), `ZGW_PRIVATE_SCAN_GIT_DIR`.
  이 변경은 보고만 바꾸고 범위는 바꾸지 않습니다. 그러므로 새 정책 경계는 유지됩니다.
- 주의 1: 소유 소스의 이전 HEAD와 staged tree에는 `gitObjectScope`가 없습니다(두 객체 모두 grep 0건). 최신 dev의 `scripts/private-strings.ts`와
  `private-git-scope.*`를 그대로 가져와야 합니다. 이 파일들은 수정하지 않습니다.
- 주의 2: 최신 dev의 `places()`는 :14-17의 원형입니다. 소유 변경을 이식하면 이 함수만 겹칩니다. 결합 뒤 `places()`가 개수(`hits.length`)와 위치만 내고
  값을 내지 않는지 확인하면 됩니다. 새 변경은 실패 시 `findPrivate`로 다시 읽으므로 목록 파일을 한 번 더 읽습니다(값은 출력하지 않음).
- 주의 3: 보고 변경은 "발견 0이어야 통과"라는 판정(`expect(...).toEqual([])`)을 바꾸지 않습니다.

## 6. 작업 규칙 요약

1. 보안 코드·문서·허용 목록·해시는 최신 dev 바이트를 보존합니다. 소유 변경은 `places()` 보고만 이식합니다.
2. 과거 14922건(소유 증거 `.omo/evidence/engine-5144-readiness/security-history-*`)은 실패 기록으로 남기고, 새 검사 결과와 따로 표기합니다.
3. 새 mirror에서 `gitObjectScope`를 기록한 뒤 위 정식 명령을 실행합니다. 최종 HEAD가 바뀌면 같은 입력으로 다시 기록합니다.

## 모호한 점

- 계획서의 "새 원격 입력 mirror"의 정확한 경로와 refspec은 이 문서에서 확정하지 않았습니다. 리드가 정합니다.
- `docs/security-check.md`는 소유 staged 변경과 겹치는 문서입니다. 결합 시 :16-31의 Git 객체 절을 최신 dev 문구 그대로 유지해야 합니다.
