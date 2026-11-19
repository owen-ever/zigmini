# Git 보안검사 가드 (작업 4e1eada5) 결정 완결 계획

목표: 게이트웨이가 띄운 main·작업 세션이 `git commit`·`git push`를 하면 그 전에 보안검사를 돌린다.
흐름: 작업 > git 커밋 시도 > PreToolUse 보안검사 > 허용 또는 거부와 원인 설명 > 거부면 확인함 카드.

## 0. 근거 (확인됨)

| 항목 | 근거 |
|---|---|
| `tool_call` 훅의 `{ block, reason }`이 도구 실행을 막고 reason을 오류 결과로 준다 | 엔진 `core/extensions/types.d.ts` ToolCallEventResult, agent-loop.js:1072-1097 |
| eval 안의 `tool.bash`도 `tool_call`을 거친다(`parentToolCallId`) | types.d.ts ToolCallEventBase |
| 확장의 `ctx.ui.select(title, options)`는 `extension_ui_request{method:"select"}`가 되고 게이트웨이가 확인함 카드(decisions.observe)로 연다. 답은 `extension_ui_response`로 확장에 돌아온다 | types.d.ts:156-160, src/hub.ts handleScopedUiRequest·onDialogResolved |
| 브리지가 OMO 자식 env를 정한다 | host/omo-bridge/bridge.ts spawnOmo |
| `GIT_CONFIG_COUNT/KEY_0=core.hooksPath/VALUE_0`는 저장소 `core.hooksPath`보다 우선한다. `commit`, `commit -a`, worktree commit, push에서 가드 훅이 돈다. `commit -a`에서는 `GIT_INDEX_FILE`이 임시 index(index.lock)이고 `diff --cached`가 실제 커밋 내용을 준다 | 이 작업의 실험(2026-11-19, 임시 저장소) |
| `git -c core.hooksPath=X`는 env 값을 이긴다. `--no-verify`는 pre-commit·pre-push를 건너뛴다 | 같은 실험 |
| 가드 훅에서 env 항목을 뺀 `git config --get core.hooksPath`로 저장소 원래 값을 얻을 수 있다 | 같은 실험 |
| scan 출력은 규칙·위치·건수만 낸다. 범위는 all·tracked·git | src/cli/scan.ts |
| 설정 스위치 "결과물 검사"가 꺼지면 `zigmini scan`은 종료 코드 4 | src/repo-security-setting.ts, src/cli/main.ts:80 |

## 1. 구성 요소와 파일 소유

| 구성 요소 | 파일 | 하는 일 |
|---|---|---|
| A. scan 범위 옵션 | src/cli/scan.ts, src/security/repo-scan.ts | `--scope staged`, `--scope range --tip <rev> (--base <rev> \| --remote <name>)`, `--progress` |
| B. 가드 핵심 | src/security/git-guard.ts (새 파일) | 대상 키 계산, 검사 실행기(진행 감시·전체 상한), 결과 캐시·일회 허가, 거부 문구 |
| C. 가드 훅 | host/git-guard/hook.ts (새 파일), 훅 셸 스크립트는 브리지가 생성 | pre-commit·pre-push. 캐시 확인 → 검사 → 거부 기록 → 저장소 원래 훅 이어 실행 |
| D. 확장 | host/omo-bridge/git-guard.ts (새 파일) | PreToolUse 우회 차단·커밋 검사·카드·main 알림, tool_result에서 훅 거부 기록 처리 |
| E. 브리지 연결 | host/omo-bridge/bridge.ts | 확장 추가, 가드 env 추가, 훅 폴더 생성 |
| F. 설정 문구 | 웹 사전·Android 사전의 `settings.outputCheck.*` | git commit·push 전 검사(git만) 설명 |
| G. 문서 | CHANGELOG.md, docs/patch-notes-next.md, docs/manual.md, docs/manual.ko.md | 기능과 의도 |

## 2. 결정 (운영자 결정 1-10의 구현 해석)

### 2.1 적용 범위 (결정 1, 2)
- 확장 D는 task-control.ts와 같은 역할 판단을 쓴다: main(`zgw_role=main`, interactive, conv 있음) 또는 work(`zgw_role=work`, worker, workId 있음). 그 밖의 세션(등록 에이전트 포함)에서는 아무것도 하지 않는다. 등록 에이전트는 별도 권한 체계(294)를 쓰므로 이번 범위가 아니다.
- git 훅 env는 OMO 프로세스 전체에 걸린다(한 OMO 프로세스가 모든 세션을 돌림). 그래서 훅 C는 역할을 모른다. 등록 에이전트의 git도 훅을 거친다. 이것은 결정 1(게이트웨이가 띄운 세션)과 맞는다.
- 대상 명령: `commit`, `push`. 다른 git 명령과 npm 등은 대상이 아니다.

### 2.2 검사 대상 (결정 3)
- commit: index와 HEAD를 비교해 추가·수정·이름 바꿈·형식 바뀜(ACMRT, 이름 바꿈 탐지 끔)인 경로의 index blob. HEAD가 없으면 index 전체. 삭제는 보지 않는다.
- push(운영자 결정, 작업 명령 3): 올라가는 각 ref마다 `<remote sha>..<local sha>`(원격 sha가 0이면 `<local sha> --not --remotes=<remote>`)의 커밋 하나하나에 대해, 그 커밋이 바꾼 경로(ACMRT, 첫 부모 기준, 병합 커밋은 첫 부모 대비)를 그 커밋 시점의 blob으로 본다. 중간 커밋에 넣었다가 다음 커밋에서 뺀 값도 잡는다. 같은 blob oid는 한 번만 검사한다. 범위 밖의 예전 이력은 보지 않는다. 지우는 push(local sha 0)는 검사하지 않는다.
- 해석 원칙(운영자 지시): 개인정보가 원격에 올라가지 않게 한다는 목적을 막지 못하는 해석은 기본값으로 정하지 않는다.
- 검사 규칙·기준·허용 목록·저장소 hashes 파일은 기존 `scanRepository`와 같다(같은 PrivateSet, applyRepoAllow).

### 2.3 scan CLI 옵션 (A)
- `--scope staged`: 현재 `GIT_INDEX_FILE`(없으면 기본 index)을 쓴다. `--dev-ref`, `--exceptions`, `--sync-hashes`와 함께 쓰면 입력 오류(2).
- `--scope range --tip <rev> --base <rev>` 또는 `--scope range --tip <rev> --remote <name>`: 둘 중 하나만. 같은 조합 제한.
- `--progress`: stderr에 `SCAN_PROGRESS <done>/<total>`을 검사 시작 때 한 번, 파일 하나마다 한 번 쓴다. 값·경로는 쓰지 않는다.
- 종료 코드·요약 줄(`SECURITY_SCAN_SUMMARY`)은 기존과 같다.

### 2.4 대상 키와 중복 검사 방지 (결정 10)
- 키 = sha256(`v1`, 모드(commit|push), 저장소 common git dir, 정렬한 (경로, blob oid) 목록). 기준 개정은 키에 넣지 않고 캐시 항목에 적는다.
- 확장 D가 commit을 검사해 통과하면 `pass` 캐시를 쓴다. 훅 C는 같은 키의 `pass`가 있으면 다시 검사하지 않는다.
- 캐시 위치: `<runtime home>/git-guard/state/`(브리지가 env `ZGW_GIT_GUARD_STATE`로 넘김). 항목은 원자적 rename으로 쓴다. `pass` 항목은 10분 뒤 무효다. 일회 허가(`approved`)는 한 번 쓰면 지운다(원자적 rename으로 소비).

### 2.5 검사 실행기와 시간 상한 (결정 4)
- 실행기는 `zigmini scan` CLI를 자식 프로세스로 띄운다: `[process.execPath, <패키지>/src/cli/main.ts, "scan", <repo>, --scope …, --quiet, --progress]`. CLI가 설정 스위치(종료 코드 4)와 기준 개정 확인을 그대로 처리한다.
- 진행 정지 상한: 마지막 `SCAN_PROGRESS` 줄(또는 시작) 뒤 60초 동안 새 줄이 없으면 자식을 죽이고 "검사 못 함(stalled)".
- 전체 상한: 15분. 넘으면 죽이고 "검사 못 함(total_timeout)".
- 시험은 실행기 함수에 명령과 상한을 넣어 짧은 값으로 돌린다. 운영 값은 상수다(env로 바꾸지 않는다).
- 결과 분류: 0 통과, 1 발견(거부), 4 꺼짐(통과), 2·3·시간 초과·실행 실패 → 검사 못 함.

### 2.6 PreToolUse 처리 (D)
- 대상 도구: `bash`(중첩 포함). `eval`은 코드 글에서 우회 패턴만 본다(검사는 훅 C가 함). `write`·`edit`·`apply_patch` 계열은 가드 폴더 경로만 본다.
- 명령 해석: `;`, `&&`, `||`, `|`, 줄바꿈으로 나눈 각 조각에서 앞의 env 대입·`env`·`command`·`sudo`·`exec`·`nohup`·`time`을 건너뛰고 `git`을 찾는다. `git` 전역 옵션(`-C <dir>`, `-c <k=v>`, `--git-dir`, `--work-tree`, `--no-pager`, `--config-env` 등)을 읽고 하위 명령을 정한다. 따옴표는 셸 규칙대로 푼다. `bash -c '<글>'`, `sh -c`, `$( )` 안의 글은 같은 규칙을 한 번 더 적용한다.
- 우회 차단(결정 9), 거부 reason은 `GIT_GUARD_BYPASS <규칙>`:
  1. commit·push의 `--no-verify`, commit의 `-n`(짧은 옵션 묶음 안 포함).
  2. `-c core.hooksPath…`, `--config-env=core.hooksPath…` (대소문자 무시).
  3. `git config --global|--system|--file …`가 `core.hooksPath`를 쓰거나 지움. 저장소 범위(`--local`, `--worktree`, 범위 없음)의 변경은 허용한다. 실험에서 env 값이 저장소 값보다 우선함을 확인했으므로 저장소 값 변경은 가드를 끄지 못하고, 가드 훅이 이어 실행할 원래 훅만 바꾼다. 이 저장소의 AGENTS.md는 worktree마다 `git config core.hooksPath .githooks`를 하라고 하므로 이를 막으면 정상 작업이 깨진다. 전역 범위도 env보다 낮지만, 사용자 전역 설정을 바꾸지 않는다는 결정 8을 지키려고 막는다. (main 후보 1)
  4. 명령 글에 `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_`, `GIT_CONFIG_VALUE_`, `GIT_CONFIG_PARAMETERS`가 있음, 또는 `env -i`.
  5. 가드 훅 폴더나 상태 폴더 경로(절대·`~`·`$HOME` 형태)와 쓰기 동작(rm, mv, cp, ln, chmod, chown, trash, tee, >, >>, sed -i, perl -i, truncate, touch, rmdir, install)이 같은 조각에 있음. write·edit 도구가 그 폴더 안을 가리킴.
  - eval 코드 글에는 1·2·4와, 가드 폴더 경로 언급을 적용한다.
- commit 검사: 다음일 때만 확장이 직접 검사한다. 그 밖(경로 지정, `-o`, `-i`, `--interactive`, `-p`, `--patch`, `--amend` 외의 알 수 없는 옵션)은 훅 C에 맡긴다.
  - `git commit` + 안전 옵션(`-m`, `-F`, `--file`, `-s`, `--signoff`, `-q`, `-v`, `--amend`, `--no-edit`, `--allow-empty`, `--author`, `--date`, `-S`, `--cleanup`, `-a`, `--all`).
  - `-a`/`--all`: 임시 index 사본에 `git add -u`를 해 실제 커밋 내용을 만든다(사본은 끝에 지운다).
  - 대상 저장소는 `-C`와 앞 조각의 `cd <dir>`로 정한다. 정하지 못하면 훅 C에 맡긴다.
- push: 확장은 우회 차단만 한다. 정확한 push 범위는 pre-push 표준 입력에서만 알 수 있으므로 검사는 훅 C가 한다(원격 접속이 필요한 dry-run을 쓰지 않음).

### 2.7 거부·검사 못 함 처리 (결정 5, 7)
- 카드: 확장이 `ctx.ui.select(title, options)`를 부른다. 제목 첫 줄 `Git 보안검사: 커밋 거부`(또는 `push 거부`, `검사 못 함`), 나머지 줄에 저장소 이름(마지막 폴더 이름), 규칙별 건수, 위치 최대 10개(scan이 가린 위치 그대로). 값은 넣지 않는다. 선택지: 발견이면 `고친 뒤 다시 시도`, `이번만 그대로 진행`. 검사 못 함이면 `다시 시도`, `이번만 그대로 진행`.
- 작업 세션: 확장이 카드 답을 기다린다(작업 세션의 필수 질문과 같다). `이번만 그대로 진행`이면 PreToolUse 경로는 허용하고 같은 키의 일회 허가를 써서 훅 C가 통과시킨다. 그 밖의 답·취소는 거부한다.
- main 세션: main은 질문 때문에 멈추지 않는다. 확장은 바로 거부하고, 카드는 기다리지 않고 연다. 답이 `이번만 그대로 진행`이면 같은 키의 일회 허가를 쓰고 `pi.sendMessage({customType:"zgw.git_guard", …}, { triggerTurn: true, deliverAs: "followUp" })`로 main에 "사용자가 이번만 진행을 허가함, 같은 명령을 다시 실행" 안내를 넣는다(types.d.ts:750-752에 API 있음 확인).
- 모델에게 주는 reason: `GIT_GUARD_BLOCKED <commit|push> key=<12자리>` + 카드와 같은 내용 + 할 일(값을 고치고 다시 시도, 또는 사용자 답 대기).
- 검사 못 함 알림(결정 5): 작업 세션이면 `/internal/work`의 기존 보고 경로로 kind=progress 보고를 보내 main에 알린다(요약: `git 보안검사 못 함: <원인 코드>`). main 세션이면 reason이 곧 main 알림이다.
- 훅 C가 거부하면(push, 직접 검사하지 않은 commit, eval의 Bun.$): 훅은 stderr에 같은 문구를 쓰고 종료 코드 1로 git을 멈춘다. 그리고 거부 기록을 `state/denials/<키>.json`에 쓴다. 확장은 bash·eval의 `tool_result`에서, 그 호출 시작 뒤 생긴 거부 기록을 rename으로 가져와 같은 카드 처리를 한다. 작업 세션에서 `이번만 그대로 진행`이면 일회 허가를 쓰고 결과 글 끝에 "사용자가 이번만 진행을 허가했습니다. 같은 명령을 다시 실행하세요."를 붙인다.

### 2.8 세션 전용 git 훅 (결정 8)
- 브리지는 시작 때 `<runtime home>/git-guard/hooks/pre-commit`, `pre-push`를 쓴다(0755). 내용: `exec "<bun>" "<패키지>/host/git-guard/hook.ts" <훅 이름> "$@"`. 패키지 경로와 bun 경로는 브리지 시작 때 값이다.
- OMO 자식 env에 다음을 더한다. 부모 env에 이미 `GIT_CONFIG_COUNT=N`이 있으면 우리 항목은 N번에 넣고 COUNT를 N+1로 한다. `ZGW_GIT_GUARD_BASE_COUNT=N`을 함께 넘긴다.
  - `GIT_CONFIG_KEY_N=core.hooksPath`, `GIT_CONFIG_VALUE_N=<훅 폴더>`, `ZGW_GIT_GUARD_STATE=<상태 폴더>`.
- 훅 C의 원래 훅 이어 실행: env의 COUNT를 BASE_COUNT로 되돌리고 N번 항목을 뺀 env로 `git config --get core.hooksPath`를 읽는다. 값이 있으면 작업 트리 최상위 기준으로 푼다. 없으면 `git rev-parse --git-common-dir`의 `hooks`. 그 폴더의 같은 이름 훅이 실행 가능하면 같은 인자로 실행하고(pre-push는 읽은 표준 입력을 그대로 넘김), 그 종료 코드를 따른다. 원래 훅도 줄인 env로 실행한다.
- 사용자 전역 git 설정과 저장소 설정 파일은 바꾸지 않는다.
- 운영 영향: 이 변경은 다음 운영 배포 뒤 브리지가 다시 뜰 때부터 적용된다.

### 2.9 설정 스위치 (결정 6)
- 스위치 파일과 API는 그대로다. 꺼짐이면 CLI가 4를 내고 가드는 통과시킨다.
- 문구: 웹·Android 사전의 `settings.outputCheck.summary/detail`을 "게이트웨이 세션의 git commit·push 전에 보안검사를 합니다(git만). 끄면 검사하지 않고 통과합니다. zigmini scan도 멈춥니다." 뜻으로 영·한 모두 고친다.

## 3. 시험 계획

| 범주 | 대상 | 명령 | 통과 기준 |
|---|---|---|---|
| 재현 시험(고치기 전 실패) | 실제 git 명령: 발견 commit 거부, 깨끗한 commit 허용, push 거부, 꺼짐 통과, 검사 못 함(기준 없음 3), 진행 정지·전체 상한, 우회 1-5, 원래 훅 이어 실행, 중복 검사 없음, 일회 허가 소비 | `bun test test/unit/git-guard*.test.ts` | 구현 전 실패(모듈 없음 포함)를 기록하고 구현 뒤 전부 통과 |
| scan 옵션 | staged·range·progress, 조합 오류 | 같은 시험 파일 | 통과 |
| 뮤테이션 감시 | 새 시험의 20% 이상, 대상 git-guard.ts·hook.ts·확장·scan 변경 | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation`(새 시드) | 살아남은 변이 0, 증거 `.omo/evidence/git-guard-4e1eada5/` |
| 끝에서 끝 | 격리 홈·격리 포트 게이트웨이와 브리지, 실제 엔진 세션 | 기존 contract 시험 틀(test/contract) 또는 격리 실행 스크립트 | 개인정보 든 파일 commit → 거부 + 확인함 카드, 깨끗한 commit 통과 |
| 전체 | 최신 origin/dev 합친 트리 | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` | 실패 0 |
| Android | 사전 문구만 바꾸면 | `bun run heavy android -- ./android/build.sh test` | 통과 |
| 보안검사 | worktree | `~/.bun/bin/zigmini scan <worktree>` | didScan true, total 0 |

- 시험은 모두 임시 홈·임시 저장소·`GIT_CONFIG_GLOBAL=/dev/null`로 돌린다. 운영 홈 `~/.zigmini`(heavy 슬롯 폴더 제외)에 새 파일이 생기지 않는지 전후로 확인한다.
- 정리: 시험 게이트웨이·브리지·엔진 프로세스를 끄고 임시 폴더는 `/usr/bin/trash`로 옮긴다.

## 4. 단계 (mass-ulw)

| 단계 | 하위 작업 | 파일 | 병렬 |
|---|---|---|---|
| 1 | A scan 옵션 + 시험 | src/cli/scan.ts, src/security/repo-scan.ts, test/unit/security-scan-scope.test.ts | F와 병렬 |
| 1 | F 설정 문구 | 웹·Android 사전 | A와 병렬 |
| 2 | B·C·D·E 가드 + 재현 시험 | 새 파일들, bridge.ts | 단독(orchestrator 직접) |
| 3 | 뮤테이션·끝에서 끝·test:all | 증거 | 순서대로 |
| 4 | G 문서, dev 머지 | 문서 | 단독 |

## 5. main에 알릴 해석(결정으로 정한 기본값)
0. 결정 9의 `git config core.hooksPath` 변경 차단은 전역·시스템·파일 범위만 막고 저장소 범위는 허용한다(2.6 규칙 3). 저장소 범위를 막으면 worktree 설정 절차가 깨지고, 막지 않아도 가드는 꺼지지 않는다(실험 확인).
0-1. 작업 세션에서는 plan-reviewer가 ulw-plan 요청이 있는 세션에서만 열려 쓸 수 없었다. 자체 검토로 대신했다.
1. (작업 명령 3으로 바뀜) push는 커밋마다 바꾼 파일을 그 커밋 시점 내용으로 본다(2.2).
2. main 세션은 카드 답을 기다리지 않고 바로 거부한다(2.7).
3. 등록 에이전트 세션은 PreToolUse 대상이 아니지만, 같은 OMO 프로세스라 git 훅은 거친다(2.1).
4. push 검사는 훅이 한다(2.6). 사용자에게 보이는 거부·카드는 같다.
