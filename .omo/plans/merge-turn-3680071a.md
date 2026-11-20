# 머지 차례·머지 예고·문서만 판정 (작업 3680071a) 계획

## 목적

같은 저장소의 같은 대상 브랜치(보통 dev)로 머지하는 작업들이 서로의 머지 때문에 전체 시험(40~50분)을 다시 돌리는 낭비를 없앱니다. main의 말로 하는 조정 대신 게이트웨이 기능으로 강제합니다.

2026-11-19 사례: 작업 A가 최종 시험 중일 때 작업 B가 먼저 코드를 머지했습니다. A는 바뀐 dev를 합쳐 시험을 처음부터 다시 돌렸습니다. 문서만 바뀐 머지 뒤에도 다시 돌렸습니다.

## 결정

| 항목 | 결정 | 이유 |
| --- | --- | --- |
| 머지 차례 수단 | 게이트웨이 API + 작업 세션 도구 `zgw_merge` | 작업 신원을 게이트웨이가 확인합니다(기존 `/internal/work` 경로). 다른 작업에 자동 예고를 보내고, 작업이 끝나면 차례를 자동으로 풉니다. 파일·PID 슬롯은 도구 호출마다 프로세스가 바뀌어서 맞지 않습니다. |
| 문서만 판정 수단 | CLI `zigmini merge-check` (저장소에서는 `bun src/cli/main.ts merge-check`) | git만 쓰는 순수 계산입니다. 어느 셸에서나 씁니다. 게이트웨이도 같은 모듈(`src/merge/classify.ts`)로 예고의 "문서만" 값을 계산합니다. |
| 대기열 저장 | 게이트웨이 설정 표(`settings`)의 키 `merge.queue` 하나에 JSON | DB 스키마 변경이 없습니다. 게이트웨이 재시작 뒤에도 남습니다. |
| 저장소 식별 | `git rev-parse --path-format=absolute --git-common-dir` 결과 | 같은 저장소의 worktree는 같은 값을 가집니다. |
| 예고 받는 작업 | 같은 저장소·같은 대상에 등록(announce)한, 끝나지 않은 다른 작업 | 등록하지 않은 작업(문서 조사 등)을 깨우지 않습니다. 공통 규칙이 작업에게 브랜치를 만들 때 등록하라고 시킵니다. |
| 예고 전달 | 작업 명령(kind `instruct`, payload `notice: "merge"`, `merge_notice` 구조 값) | 기존 명령 전달·영수증 경로를 씁니다. |
| 예고 명령과 보고 규칙 | 예고는 정보 명령입니다. 이전 command_seq의 완료 보고를 막지 않고(버그 75 규칙에서 제외), 작업 감시자는 예고를 "보고를 기다리는 최신 명령"으로 보지 않습니다. 대기 지시 알림(버그 236)도 보내지 않습니다. | 예고 때문에 작업이 닫히지 않거나 감시자가 상태 요청을 보내면 안 됩니다. |
| 시간 기준 자동 정리 | 없음 | 운영자 결정(2026-11-04): 시간으로 닫지 않습니다. 작업이 끝남(completed·failed·cancelled), release, withdraw만 항목을 지웁니다. |

## 대기열 모델

항목(작업 하나, 저장소 하나, 대상 하나): `workId, title, repo, target, branch, phase, testedSha, files, docsOnly, announcedAt, phaseAt`.

단계(phase)와 순위:

| phase | 뜻 | 순위 |
| --- | --- | --- |
| `merging` | 머지 차례를 가짐(저장소·대상마다 최대 1개) | - |
| `ready` | 최종 시험 통과, 머지만 남음 | 2 |
| `final_test` | 최종 시험 중 | 1 |
| `preparing` | 개발 중, 머지 예정 | 0 |

`claim` 규칙(순서 원칙):

1. 다른 작업이 `merging`이면 거절합니다(한 번에 하나).
2. 부르는 작업의 바뀐 파일이 문서뿐이면 승인합니다. 문서만 머지는 다른 작업의 시험을 무효로 만들지 않습니다.
3. 아니면, 부르는 작업보다 앞선 작업(순위가 더 높거나, 순위가 같고 그 단계에 먼저 들어간 작업)이 있고 그 작업이 코드를 바꾸면 거절합니다. 거절 응답에는 앞선 작업 목록과 순번을 넣습니다.
4. 그 밖에는 승인하고 단계를 `merging`으로 바꿉니다.

`preparing` 작업은 `final_test`나 `ready`가 있는 동안 코드 머지를 하지 못합니다. 그래서 작은 작업의 코드 머지가 큰 작업의 최종 시험을 무효로 만들지 않습니다. 작은 작업도 `final_test`로 등록하면 단계에 들어간 순서로 차례를 받습니다.

## 도구 `zgw_merge` (작업 세션 전용)

인자: `action`(announce, claim, release, withdraw, status), `repo`(절대 경로, 기본 세션 cwd), `target`(기본 `dev`), `branch`, `phase`, `tested_sha`, `merged_sha`, `outcome`(merged, aborted).

| action | 효과 | 다른 작업에 보내는 예고 |
| --- | --- | --- |
| announce | 항목을 만들거나 고칩니다. 바뀐 파일(`git diff --name-only <target>...<branch>`)과 문서만 값을 계산합니다. | phase가 `final_test`나 `ready`로 처음 바뀔 때 "곧 머지" 예고 |
| claim | 위 규칙으로 승인·거절 | 승인 때 "머지 시작" 예고 |
| release | outcome merged면 항목을 지웁니다. aborted면 `ready`로 돌립니다. | merged면 "머지 완료(대상 SHA, 바뀐 파일, 문서만)" 예고. 그리고 다음 차례 작업에 "차례 비었음" 예고 |
| withdraw | 항목을 지웁니다. | 차례를 갖고 있었으면 다음 차례 작업에 "차례 비었음" |
| status | 대기열을 돌려줍니다. | 없음 |

작업이 끝나면(보고로 completed·failed·cancelled) 게이트웨이가 그 작업의 항목을 지우고, 차례를 갖고 있었으면 다음 작업에 알립니다.

main 표시: `zgw_work_list` 결과에 `merge_queue`(저장소·대상별 순서, 단계, 차례 보유 작업)를 넣습니다. 웹 화면 표시는 이번 범위에 넣지 않습니다(후속 후보로 노트에 적음).

## 문서만 판정 `zigmini merge-check`

`zigmini merge-check --tested <sha> [--branch HEAD] [--target origin/dev] [--repo .]`

1. `git merge-tree --write-tree <branch> <target>`로 머지할 트리를 만듭니다(충돌이면 종료 코드 3).
2. 시험한 커밋의 트리와 머지할 트리의 바뀐 파일을 구합니다.
3. 바뀐 파일을 분류합니다.

문서의 범위:

- 저장소 최상위의 `*.md`(README, CHANGELOG, AGENTS.md 등)
- `docs/` 아래 모든 파일
- `.omo/` 아래 모든 파일(계획, 노트, 증거)
- `android/`·`host/` 아래의 `*.md`

문서가 아닌 것: `src/`, `web/`, `assets/`, `test/`, `scripts/` 아래 파일(`.md` 포함, 실행 중 읽거나 시험이 읽음), 그 밖의 모든 파일.

출력: 한 줄 `MERGE_CHECK_SUMMARY {"verdict":"same|docs_only|code|conflict","files":N,"code":[...]}`. 종료 코드: 0 다시 시험 필요 없음(same, docs_only), 1 코드 바뀜(다시 시험), 2 인자·git 오류, 3 충돌. docs_only여도 dev 머지 전 `zigmini scan`은 그대로 합니다(문서에도 개인정보가 들어갈 수 있음).

## 공통 규칙

`assets/agent/gateway-rules.md`에 규칙 20을 더합니다: 작업 세션은 브랜치를 만들 때 `zgw_merge announce`(preparing), 최종 시험을 시작할 때 announce(final_test, tested_sha), 머지 직전 claim, 머지·push 뒤 release를 부릅니다. 예고를 받으면 아직 최종 시험 전일 때 그 브랜치를 미리 합칩니다. 대상이 움직이면 `merge-check`로 판정하고 종료 코드 0이면 다시 시험하지 않습니다. 적용 시점: 운영 배포 뒤 새 세션부터.

## 바뀌는 파일

- 새 파일: `src/merge/classify.ts`(분류·merge-check), `src/merge/queue.ts`(대기열·규칙·예고 문구), `src/cli/merge-check.ts`
- 고침: `src/work.ts`(operation `merge`, 정보 명령 제외, 작업 끝 정리, list에 대기열), `src/store.ts`(버그 75 제외 규칙), `src/work-watch.ts`(감시자 제외), `host/omo-bridge/task-control.ts`(도구), `src/agent/tool-catalog.ts`(카탈로그 행), `src/cli/main.ts`, `src/cli/messages.ts`(도움말), `assets/agent/gateway-rules.md`
- 문서: `docs/operator.md`·`.ko.md`, `docs/manual.md`·`.ko.md`, `CHANGELOG.md`, `docs/patch-notes-next.md`

## 검증

| 범주 | 대상 | 명령 | 통과 기준 |
| --- | --- | --- | --- |
| 재현(고치기 전 실패) | 사례: A final_test 중 B 코드 claim, A 재시험 | `bun test test/unit/merge-turn.test.ts` | 구현 전 실패(모듈 없음·규칙 없음), 구현 뒤 통과 |
| 문서만 | B가 문서만 머지 → A의 merge-check 0 | 같은 파일, 실제 임시 git 저장소 | 종료 코드 0, verdict docs_only |
| 라우터 통합 | announce·claim·release, 예고 명령, 작업 끝 정리, 보고 제외 | `test/unit/merge-turn.test.ts`(WorkRouter + 가짜 OMO, 기존 work.test.ts 방식) | 통과 |
| 뮤테이션 감시 | 새 시험의 20% 이상 | `test/mutation/merge-turn.test.ts`, `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation -- merge-turn` 형식(scripts/mutation-run.ts 사용법을 따름), 새 무작위 시드 | 살아남은 변이 0, 결과 `.omo/evidence/merge-turn-3680071a/` |
| 전체 | 앞 작업이 들어간 dev를 합친 트리 | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` 1번 | 실패 0 |
| 보안검사 | worktree | `~/.bun/bin/zigmini scan <worktree>` | didScan true, total 0 |

정리: 시험의 임시 git 저장소는 OS 임시 폴더에 만들고 시험이 지웁니다. 운영 홈(~/.zigmini) 변화 없음을 시험 전후로 확인합니다.

## dev 머지 순서

90f218a9 → 9bce158b → 4e1eada5·d554746c → 이 작업. 최종 test:all은 앞 작업이 들어간 dev를 합친 트리에서 1번만 돌립니다. 그 뒤 dev가 문서만 바뀌면 `merge-check`로 확인하고 다시 시험하지 않습니다.

## 검토

plan-reviewer는 이 세션에서 plan 워크플로를 쓰지 않아 부를 수 없습니다(plan-gated). 직접 검토했습니다: 시간 기준 정리 없음, 운영 DB·운영 게이트웨이 사용 없음, 스키마 변경 없음, 예고 명령이 작업 완료·감시자를 막지 않음을 확인했습니다.
