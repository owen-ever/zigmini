# 10월 21일 이력 정리 출처 자료 수집 보고 (읽기 전용)

작성일: 2026-10-23. 대상: GitHub Support 요청 초안에 넣을 First Changed Commit 및 정리 출처 자료.
조사 범위: `~/Developer`, `~/.zgw-history-backup-20261021`, 에이전트 메모리 노트. 검색은 이름·디렉터리 기준으로 2회 수행했고, 3회차는 메모리 노트 확인과 백업 디렉터리 목록 확인에 썼습니다. 파일 내용은 공개 해시와 개수만 옮겼습니다.

## 1. 결론

- **지정한 검색 범위에서 First Changed Commit 원본 영수증을 찾지 못했습니다.** `commit-map`, `ref-map`, `first-changed-commits`, `already_ran`, `suboptimal-issues` 이름을 검색했고, 두 백업 저장소에서 `filter-repo` 디렉터리를 찾지 못했습니다. 시스템 전체에 영수증이 없다고 입증한 것은 아닙니다.
- 같은 범위에서 동등한 보존 영수증도 찾지 못했습니다. 아래 원본 세션 추가 확인에서도 요구한 출력은 발견되지 않았습니다.
- 지금 가진 "처음 발견된 문제 커밋"은 First Changed Commit이 아닙니다. 백업 저장소와 규칙 검사에서 "문제 값이 있는 커밋"은 찾을 수 있지만, filter-repo가 기록한 "처음으로 내용이 바뀐 커밋"과 같은 값이 아닙니다.
- 이력을 다시 써서 영수증을 만들지 않았습니다. 이번 조사에서 clone, fetch, 이력 수정, 스캔, 테스트는 하지 않았습니다.

## 2. 근거 자료 (경로와 해시)

| 자료 | 경로 | 날짜 | 해시 / 개수 |
|---|---|---|---|
| 태그 매핑 | `~/Developer/zigmini-gateway/.omo/evidence/repo-private-0e135ef7/tag-map.txt` | 10-21 00:41 | sha256 `3955e6d50fcc19c54d43ab6904c8dc1a0fb9263698a6a6a2c34dc104c2a80b9a`, 34행 |
| 로컬 동기화 전 상태 | `~/Developer/zigmini-gateway/.omo/evidence/repo-private-0e135ef7/local-sync-pre.json` | 10-21 00:53 | sha256 `97850be3d814c8c65b7d62c380ddd0a5ce3b1d71a4f542ae19d176be85ca75c2`, 97개 worktree 항목 (필드: path, head, branch, detached, locked, exists, dirty) |
| 정리 전 GitHub 원본 백업 | `~/.zgw-history-backup-20261021/github-orig.git` | 10-21 00:15 | heads 91, pull 19, tags 34 |
| 정리 전 로컬 원본 백업 | `~/.zgw-history-backup-20261021/local-orig.git` | 10-21 00:53 | heads 242, remotes 92, tags 34, backup-stash 3, stash 1 |
| 규칙 검사 출력 (seed별) | 같은 증거 폴더의 `*-private-strings-seed*.json`, `run1`~`run6` | 10-21 00:23~00:41 | 개별 해시는 이 보고에 넣지 않았습니다 |
| 정리 사실 노트 | 에이전트 메모리 `notes/facts/2026-10-21-history-privacy-rewrite-0e135ef7.md` | 10-21 | 아래 3절 요약 |

`tag-map.txt`는 "옛 객체 -> 새 객체" 짝만 담고 있습니다(예: 태그 `v0.2.0-beta`, 커밋 `5588bf9c -> e4526b51`). 짝의 앞쪽(옛 커밋)은 "이 태그가 가리키던 커밋"이지, "처음 바뀐 커밋"이 아닙니다.

## 3. 정리 작업 요약 (메모리 노트 기준)

- 작업 0e135ef7이 `git filter-repo`로 GitHub의 모든 head와 tag를 다시 썼습니다. 치환 규칙은 홈 경로 -> `~`, 비공개 값 -> `redacted`, 모든 author/committer/tagger -> 공개 noreply 주소입니다. 강제 push한 참조는 125개입니다.
- 원본은 위 두 백업 저장소에 있고 push한 적이 없습니다.
- 사용자가 보고서 c3e8508d(2026-10-21 00:56 KST)에서 받은 수치: 다시 쓴 head 91 / tag 34, 새로 가져온 head·tag 스캔 0건, 옛 커밋을 유지한 PR 참조 19개, 당시 완전 입력의 규칙 발견 23,764건.
- 당시 보고의 잔여 항목: `refs/pull/*` 19개(옛 커밋 포함), PR 화면·캐시, `v0.7.0-beta.5`~`beta.14`의 `zigmini-debug.apk` 자산입니다. APK 관련 내용은 과거 관찰이며 현재 존재·내용·노출 상태를 확인하지 않았습니다. PR 참조와 릴리스 자산의 제거 권한을 같게 취급하지 않습니다. 당시 지원 요청·새 저장소 선택지는 실행되지 않았습니다.

수치 구분: 위 23,764건과 19개는 10-21 당시 값입니다. 오늘 권위 있는 입력(149 refs / 173 rows / 겹치는 규칙 적중 14,922건), beta.7의 39 ref 검사와 서로 같은 값이 아닙니다. 이 보고에서 환산하지 않았습니다.

## 4. 원래 영향받은 PR 번호

리드가 기존 허가 범위의 읽기 전용 명령으로 확인했습니다. 백업 `github-orig.git`의 `refs/pull/*` 19개는 PR 1~19의 head입니다.
`git --git-dir=<github-orig.git> for-each-ref --format='%(refname)' refs/pull`
이 번호 추출에 추가 사용자 허가는 필요하지 않습니다. 새 원격 조회나 변경은 하지 않았습니다.

## 5. 재구성에 쓸 수 있는 자료 (First Changed Commit 아님)

- 백업 `github-orig.git`(정리 전)과 현재 GitHub(정리 후)를 비교하면, 참조별로 "옛 팁 -> 새 팁"과 문제 값이 처음 나타나는 커밋을 계산할 수 있습니다. 이것은 "처음 관찰된 문제 커밋"이며 filter-repo의 First Changed Commit 정의와 동일하다고 주장하면 안 됩니다.
- GitHub 공식 문서는 filter-repo 실행 출력의 `NOTE: First Changed Commit(s)` 값을 요구합니다. 특정 메타데이터 파일이 반드시 생성됐다고 가정하지 않습니다. 이번 검색에서는 해당 출력이나 동등한 영수증을 회수하지 못했습니다.

## 6. 지원 요청 선행 조건과 누락 항목

있는 것:
- 정리 전 원본 백업 2개, 태그 매핑, 정리 작업 원문·요약, 원래 PR 번호 1~19와 현재 캡처 입력의 귀속 증거입니다.
- APK 범위(beta.5~14)는 과거 보고에만 있으며 현재 상태의 증거가 아닙니다.

없는 것:
1. First Changed Commit(s)의 원본 출력 또는 동등한 영수증은 지정 범위에서 회수하지 못했습니다.
2. 포크, 캐시 화면, 과거 debug APK 및 LFS 고아 객체의 현재 상태는 확인하지 않았습니다.
3. 초기 수집의 `docs/security-check.md` 부재 판단은 잘못된 위치의 결과입니다. 현재 격리 checkout의 같은 경로에 문서가 있으며 리드가 이미 읽었습니다.
4. 초기 수집에서는 원문을 못 찾았으나, 리드가 아래의 원래 작업 세션에서 완료 보고를 회수했습니다.

## 7. main에 필요한 최소 증거 (구체적 지원 요청용)

1. 영향 저장소 식별과 정리 완료 사실: 2026-10-21 전체 head/tag 재작성 + 강제 push 125 refs (본 보고 3절).
2. 남은 PR 참조: 기존 백업과 현재 캡처 입력에서 확인한 PR 1~19입니다.
3. 요청 유형 결정: 노트 기준 "지원 요청 또는 새 저장소"는 사용자 결정 사항이며 아직 정해지지 않았습니다.
4. First Changed Commit(s): 원본 출력을 회수하지 못했다고 적습니다. 기존 문제 커밋 해시는 별도 도달성 증거로만 제시하고, 필수 출력의 대체 여부는 GitHub에 문의할 사항으로 남깁니다. 이력을 다시 쓰거나 가짜 영수증을 만들지 않았습니다.
5. 오늘의 149 refs / 173 rows / 14,922건은 별도 입력이므로 10-21 수치와 같은 표에 섞지 않고 날짜를 붙여 따로 적어야 합니다.

## 8. 정리

- 완료: 증거 폴더, 백업 저장소, 메모리 노트에서 정리 출처를 확인했습니다.
- 미회수: First Changed Commit(s) 원본 출력.
- 다음 행동: 위 한계를 명시한 로컬 지원 요청 초안을 main에 전달합니다. 외부 전송은 별도 허가를 받아야 합니다.

## 9. 리드의 원본 세션 추가 확인

- 원본 세션: `~/.zigmini-gateway/omo-agent/sessions/zgw-work-23a80b01b6ad7e6f0399ea83d33e58637078bb3aef5749d471a8b6ffd1cd9c7f.jsonl`.
- 원문 SHA-256: `36baf25050adaaba6f6402ad13773742a872599f1c55541a078793db2da9caaf`.
- 작업 `0e135ef7-15a1-4938-b93c-52b5f33b418f`의 직접 명령 연결과 824개 기록을 확인했습니다.
- 완료 보고 event `643b633b`는 `2026-10-20T15:56:09.741Z`, 즉 2026-10-21 00:56:09 KST입니다.
  완료 보고에는 force_push, verify_github, remaining_on_github, backup, cleanup 등의 항목이 있습니다.
- 원문에 `NOTE: First Changed Commit(s)` 또는 `first-changed-commits` 출력이 없습니다.
  확인한 실제 filter-repo 호출 기록에는 `--sensitive-data-removal` 플래그가 없습니다.
  이것을 근거로 새 메타데이터를 만들어 내거나 첫 문제 커밋을 First Changed Commit이라고 바꾸지 않습니다.
- 민감 값이 들어갈 수 있는 원본 세션 본문과 치환 규칙은 보고서에 복사하지 않았습니다.
