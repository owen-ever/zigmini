# Git object scope handoff

## 결과와 범위

- 작업 트리: `~/Developer/zigmini-diagrams-dev-78cbbf36`.
- 브랜치: `feat/chat-diagrams-180-integration`.
- 시작/검증 HEAD: `4097bb6ea79a824fada1b607c0edd37787314c18`.
- 검증한 scanner Git blob SHA: `48cc6075c0a63982b3d319fb50556b920fb7aa09`.
- 커밋, push, merge, 버전 변경을 하지 않았습니다.
- 부모가 함께 수정한 UI/문서 파일은 수정하지 않았습니다.

이 작업의 변경 파일은 다음 5개입니다.

1. `scripts/private-strings.ts`
2. `test/unit/private-git-scope.guards.ts` (신규)
3. `test/unit/private-git-scope.test.ts` (신규)
4. `test/mutation/private-git-scope.test.ts` (신규)
5. `.omo/evidence/diagrams-180-dev/scope-handoff.md` (이 기록)

scanner는 정확히 `refs/pull/1..19/head`와 `refs/pull/1..19/merge`만
ref 이름 검사와 순회 시작점에서 제외합니다. 정규식은
`^refs/pull/(?:[1-9]|1[0-9])/(?:head|merge)$`입니다.
나머지 ref의 직접 OID와 현재 HEAD OID를 중복 제거한 뒤
`git rev-list --objects --stdin`에 양수 시작점으로 전달합니다.
제외 OID를 음수 시작점으로 빼지 않습니다. annotated tag의 직접 OID도
전달하므로 tag 메시지를 검사합니다. 검출기, hash, private list,
allow 규칙과 기존 `scanGitObjects` signature는 바꾸지 않았습니다.

## 결정적 fixture

`private Git scope: ` 접두사 뒤의 새 테스트 이름 14개:

- `scope-old-only-head-and-merge`
- `scope-retains-refs/heads/retained`
- `scope-retains-refs/tags/retained`
- `scope-retains-refs/pull/20/head`
- `scope-retains-refs/pull/20/merge`
- `scope-retains-refs/other/retained`
- `scope-retains-refs/pull/0/head`
- `scope-retains-refs/pull/01/head`
- `scope-retains-refs/pull/19/other`
- `scope-retains-refs/pull/190/head`
- `scope-annotated-tag-message`
- `scope-detached-integrated-head`
- `scope-shared-history-and-blob`
- `scope-unborn-empty-repository`

실제 bare Git 저장소와 고정된 작성자·날짜를 사용합니다. 합성 marker는
런타임에 조립합니다. 첫 사례는 제외되는 head/merge 38개 전체와
해당 ref 이름 검사를 확인합니다. 보존 ref 사례는 commit, blob,
ref 이름 검출을 각각 확인합니다. 공유 사례는 제외 ref가 직접 가리키는
commit과 blob을 보존 branch의 부모 이력에서도 검출합니다.
detached HEAD는 보존 branch보다 한 commit 앞선 새 통합 변경입니다.
각 fixture는 `finally`에서 저장소를 제거합니다.

## 실행과 결과

작업 트리에서 실행했습니다. 실제 USER/LOGNAME과 private-list 환경을
교체하지 않았습니다. 실제 private list나 값을 읽지 않았습니다.
기존 합성 list/hash fixture는 기존 guard가 임시 파일로 생성합니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/private-git-scope.test.ts test/unit/private-strings.test.ts --test-name-pattern 'private Git scope:|private-strings guard:'
```

- exit 0, 28 pass, 0 fail, 6 filtered out, 1.74초.
- 새 scope 사례 14개와 기존 private-strings guard 14개를 한 번 실행했습니다.
- 전체 저장소/pack 검사는 선택하지 않았습니다. 부모가 최신 통합 트리에서 실행합니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun test test/mutation/private-git-scope.test.ts
```

- 최종 실행: exit 0, 1 pass, 0 fail.
- 테스트 이름: `private Git scope guards kill four fresh-seed source regressions`.
- fresh seed: `1055195154`. 후보 4개를 seed로 섞어 4개 모두 실행했습니다.
- 새 정상 사례 4/14개(28.57%)가 서로 다른 실제 소스 변이에서 실행되어
  변이를 죽였습니다. 자식의 `only` 선택으로 앞선 guard 실패에 가려지지 않습니다.
- 각 변이에 해당하는 원본 control도 먼저 통과했습니다.
- 변이당 5초, 반복 budget 60초, 테스트 제한 90초, monitor 제한 120초입니다.
- source copy, fixture 저장소, supervised child 임시 디렉터리를 정리합니다.

최종 실행의 실제 소스 변이는 다음 순서입니다. 모두
`scripts/private-strings.ts`의 한 줄을 임시 복사본에서 바꿨습니다.

| 순서 | 행 | 변이 | 실제 변경 | 실행·검출 guard | 결과 |
| --- | --- | --- | --- | --- | --- |
| 1 | 205 | omit-head | roots에서 `...(sourceSha ? [sourceSha] : [])` 제거 | scope-detached-integrated-head | killed, 176 ms |
| 2 | 205 | omit-tags | included에 `!ref.startsWith("refs/tags/")` 필터 추가 | scope-annotated-tag-message | killed, 142 ms |
| 3 | 215 | subtract-shared-history | rev-list 입력에 excluded OID의 `^${oid}` 추가 | scope-shared-history-and-blob | killed, 174 ms |
| 4 | 201 | retain-historical | historical 정규식 판정을 `false`로 교체 | scope-old-only-head-and-merge | killed, 483 ms |

생존 변이 0개, 동등 변이 제외 0개입니다.
재현할 때 위 명령 앞에 `ZGW_MUTATION_SEED=1055195154`를 지정합니다.

최초 변이 시도(seed `410046501`)는 shared-history 변이를 실제로 죽였으나,
harness의 `killedBy`가 `guard: reason`인데 guard 이름 전체와 동등 비교하여
exit 1이 났습니다. 기존 child 계약을 읽은 뒤 정확한 `guard: ` 접두사와
`verdict === "killed"`를 함께 검사하도록 고쳤습니다. scanner나 정상 fixture는
고치지 않았고 새 seed로 최종 실행을 통과했습니다.

`git diff --check`와 `git hash-object scripts/private-strings.ts`는 exit 0입니다.
정리 확인의 `ps` 필터는 해당 mutation child/fixture 명령을 찾지 못해 exit 1이었습니다.
LSP는 설치된 TypeScript 7.0.2에 `tsserver.js`가 없어 초기화하지 못했습니다.
별도 typecheck, 전체 suite, 실제 UI 검증은 부모 담당입니다.

## 실제 scope inventory 수집 방법

`gitObjectScope(gitDir)`를 기존 scanner 모듈에서 export했습니다.
scanner와 evidence 수집은 같은 함수의 같은 선택 로직을 사용합니다.
반환값은 `included`/`excluded`의 `{ ref, oid }` 배열,
`sourceSha`(HEAD 또는 unborn의 null), 중복 제거한 `roots`입니다.
배열 순서는 refname 정렬입니다. 객체 내용, author, private 값,
로컬 디렉터리 경로는 반환하지 않습니다.

부모는 검사 대상 Git 디렉터리를 그대로 지정하고 검사 직전에 아래처럼 수집합니다.
작업 트리에는 `.git`, mirror 검사에는 부모가 선택한 mirror 경로를 씁니다.
출력에 홈 디렉터리가 필요한 경우 `~`로 표기합니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun -e 'import { gitObjectScope } from "./scripts/private-strings.ts"; console.log(JSON.stringify(gitObjectScope(".git"), null, 2));'
```

이 명령은 수집 방법이며 이 작업에서 실제 저장소 전체 inventory를 출력하지 않았습니다.
부모는 최종 integration HEAD에서 다시 수집한 inventory와 실제 전체 gate 결과를
함께 기록해야 합니다. 별도 scanner나 제외 목록을 복제하지 않습니다.
