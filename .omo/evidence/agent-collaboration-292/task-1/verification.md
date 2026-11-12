# T1 독립 검증

- **AdversarialVerify: confirmed**
- **failure_class: none**
- **normalized_failure_signature: none**
- 검증일: 2026-11-05.
- 실제 검증 모델: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6.1-sol`. 현재 프로세스 환경에서 읽었습니다.
- 범위: T1 기준선·격리 fixture·직접 시험·문서 증분입니다. 협업 제품 전체, native OMO/provider 실행, UX 전체 완료를 승인하는 판정이 아닙니다.
- 작성 파일은 이 문서 하나입니다. 구현 수정, commit/merge/push/tag/release는 하지 않았습니다.

## 기준과 검토 입력

CONFIRMED: 명령 6의 수락본을 적용했습니다. 역사적 계획의 planning-only 상태와 all-UX 선행 문구를 현재 실행 금지로 해석하지 않았습니다.

- 작업 폴더: `~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc`.
- 실제 브랜치: `feat/collaboration292-wave1-5b22e7fc`.
- 실제 `HEAD`, 로컬 `dev`, `origin/dev`: 모두 `1bffaf35f943a911d27ce7fc2e18887b58bd4f55`.
- 명령: `GIT_MASTER=1 git branch --show-current`, `GIT_MASTER=1 git rev-parse HEAD`, `GIT_MASTER=1 git rev-parse dev origin/dev`, `GIT_MASTER=1 git merge-base --is-ancestor 1bffaf35f943a911d27ce7fc2e18887b58bd4f55 HEAD`. 모두 정상 종료했습니다. 원격 서버의 당시 값은 수락 영수증과 `baseline.json`을 재사용했으며 새 fetch/push는 하지 않았습니다.
- 전체 T1 계약: 통합 폴더의 `.omo/plans/agent-collaboration-292.md:301-312`와 `.omo/ulw-execute/wave1-t1.md`.
- 참조 계획 SHA256: `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`. 실제 `shasum -a 256` 결과와 `baseline.json`이 일치했습니다.
- 상위 수락 영수증: `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc/.omo/evidence/agent-collaboration-292/task-1/upstream-receipt.json`. `required_interfaces_accepted=true`, `ux_all_complete=false`, 알려진 결함 295가 분리되어 있습니다.
- 생산자 보고 `DoneClaim.md`, `baseline.json`, `commands.json`, `cleanup.json`, 문서 보고 `docs.md`, 신규 소스 7개와 문서 diff를 읽었습니다. 최종 로그뿐 아니라 `red.log`, `typecheck-red.log`, `mutation-red.log`, `mutation-red-survivors.log`, `contract-intermediate.log`, `focused-intermediate.log`, `resource-after.log`도 확인했습니다.

## 다섯 T1 게이트

| 게이트 | 판정 | 직접 확인한 근거 |
| --- | --- | --- |
| G1. 실제 SHA·필수 capability·소비 경계 | CONFIRMED | `agent-collaboration-fixture-baseline.ts:1-35`는 40자리 SHA, 실제 기준 SHA 일치, 필수 capability 5개, 추가 소비 capability, 필드 형식을 검사합니다. rig `:56-64`는 고정 수락 커밋의 존재와 HEAD 조상 관계를 검사합니다. `baseline.json`의 SHA·비교표와 실제 Git 결과가 일치했습니다. |
| G2. 실제 WS ready·agent create201·등록 execute | CONFIRMED | `fixture.log:7`의 실제 `omo.status ready`, 생성 결과, `open_session`, `agent.applied`, 등록 도구 결과를 executable assertions와 대조했습니다. 아래 채널 확인 절에 상세 근거가 있습니다. |
| G3. 명시 engine-open reject 관찰 | CONFIRMED | contract `:34-53`, `agent-session.ts:35-39`, `fixture.log:11,14`. 제어된 거절 뒤 실제 gateway의 `session.rotated`와 `error.data.message=agent_open_failed`가 같은 대화에서 관찰되고 단언되었습니다. |
| G4. 실패 전파·PID/socket/listener/root 정리 | CONFIRMED | rig `:83-119`, contract `:55-64`, `fixture.log:9,13,16-17`, `cleanup.json`. 소켓 정리 오류가 있어도 후속 정리를 수행하고 `AggregateError`를 반환합니다. 최종 PID·포트의 독립 잔존 확인도 정상입니다. |
| G5. 실패 가능한 시험·변이·typecheck·문서 범위 | CONFIRMED | 최종 contract 3 pass/0 fail, guard 5 pass/0 fail, typecheck와 outer exit 0. 새 case의 감시 비율은 보수적으로 5/9=55.56%입니다. 실제 source mutation 12 killed/0 survivors와 과거 실패 seed의 독립 재확인을 확보했습니다. 문서는 T1 준비만 설명합니다. |

### G1: 기준선과 UX295

CONFIRMED: `GIT_MASTER=1 git diff d2c143631a0d3ec6a7e632320d535606ce01b727 HEAD -- src/agent src/hub.ts src/store.ts src/main.ts src/protocol.ts host/omo-bridge/agent-control.ts host/omo-bridge/task-control.ts web/agents.js web/app.js docs/agent-sessions-design.md`의 출력은 비어 있었습니다. `GIT_MASTER=1 git diff --exit-code HEAD -- src host web`도 0이었습니다. 기존 dirty 변경은 문서 2개와 T1 신규 파일이며 제품 `src/host/web` 변경으로 오인하지 않았습니다.

필수 capability는 `agent.files.list`, `agent.files.download`, `agent.turn.files`, `agent.definition.applied`, `agent.documentation.extension`입니다. 제공 소스 `src/agent/api.ts:106-130,230-239,340-351`, `docs/agent-sessions-design.md:296-325`, 기존 접점표와 그 경로의 무변경을 확인했습니다. 기존 per-turn listing과 outputs/source 정책은 변경하지 않았습니다.

CONFIRMED: 295는 새 에이전트 초안 저장 거절·다시 열기 결함입니다(`docs/patch-notes-next.md:307-314`). T1은 초안 PUT/reopen 경로를 호출하지 않고 정의 본문으로 등록한 에이전트를 사용합니다. `agent-collaboration-fixture.guards.ts:16-23`은 `knownGaps:[295]`, `uxAllComplete:false`를 받아도 검증된 capability는 소비할 수 있음을 확인합니다. 295 수정이나 UX 전체 완료는 요구하거나 주장하지 않았습니다.

### G2/G3: 요약 문구가 아닌 실제 채널 확인

CONFIRMED: 다음은 `fixture.log:7,11`의 캡처와 실행 단언을 대조한 결과입니다.

- Happy ready: `2026-11-05T14:45:42.360Z`, 실제 envelope `type=omo.status`, `data.status=ready`.
- agent create: 실제 `POST /api/agents` 응답은 rig `:135-141`에서 status 201이 아니면 실패합니다. 반환 agent/conv와 정의 SHA를 파싱합니다. 로그의 `create.status=201`은 출력 상수만으로 인정하지 않고 이 실행 경로와 대조했습니다.
- agent open: 캡처된 `open_session`은 `provider=fake`, `modelId=fake-1`, `kind=interactive`, `zgw_role=agent`이며 생성된 agent/conv와 일치합니다. contract `:18-25`가 요청 전에 applied 대기를 등록하고 응답·context를 단언합니다.
- applied: `2026-11-05T14:45:42.382Z`의 실제 `agent.applied` SHA는 생성 정의 SHA `24b387091f148b67a3dfe64c342d6737cda2b36129a0db96db4f4ea1643f6ed4`와 일치합니다.
- 등록 execute: `agent-collaboration-fixture-tool.ts:1-37`은 생산 `taskControl`에서 등록 callback을 수집해 실제 `execute`를 호출합니다. 생산 `host/omo-bridge/task-control.ts:186-200`이 인증 HTTP를 보내고, `src/main.ts:664-668`이 인증 후 실제 목록을 반환합니다. contract `:14-17`이 생성 대화의 링크와 결과를 단언합니다. fixture가 도구 결과나 HTTP 응답을 합성하지 않습니다.
- Reject: `rejectOpen()` 후 회전 전 `session.rotated`/`error` 대기를 등록합니다. `2026-11-05T14:45:42.845Z` 회전과 `14:45:42.846Z` 오류의 대화가 같고 `agent_open_failed`가 정확히 단언됩니다. RPC double의 `success:false/error:fixture_open_failed` 전송 구현과 캡처된 두 open 요청도 확인했습니다. RPC 거절 응답 자체의 별도 wire dump가 있는 것처럼 주장하지 않습니다.

경계: WS와 HTTP gateway는 실제 프로세스·실제 listener입니다. engine은 기존 wire-level double이며 native OMO와 provider는 실행하지 않습니다. 이는 T1 채널 검증이지 협업 도구·Store/router/API 또는 native 모델 실행의 성공 증거가 아닙니다.

## 시험·변이·종료 증거

CONFIRMED: `fixture.log:1-3,19-35`에서 300초 outer bound, contract 각 30초, contract 3개와 guard 5개의 성공, `tsc --noEmit`, 최종 종료 코드 0을 확인했습니다. 신규 파일에서 fixed sleep, 반복 성공 대기, `mock()` 사용은 없었습니다. 재사용 `question-notifications.harness.ts:278-329`는 실제 open/message/close event를 기다리며, `within`의 timer는 성공을 기다리는 sleep이 아니라 실패 deadline입니다.

`red.log:9-26`은 구현 전 모듈 부재로 실패한 증거입니다. 이것을 행동 회귀 검출 증거로 과장하지 않았습니다. 행동 회귀는 실제 코드 변이에서 guard가 실패한 증거로 확인했습니다.

- `mutation.log:9-18`: fresh seed `944819237`, 후보 16, sample 12, unmutated control 31ms/limit10000ms, killed 12, survivors 0, excluded 0, file timeout 0, 정상 종료 0.
- 감시 비율: guard 5개, contract 3개, mutation driver 1개까지 분모에 포함해 5/9=55.56%입니다. 같은 guard를 실행하는 일반 wrapper를 중복 case로 세지 않았습니다.
- `test/fixtures/mutation.ts:261-280`은 임시 사본의 실제 소스 줄을 `before`에서 `after`로 바꾸고, guard loader는 그 사본을 import합니다. 입력만 바꾸는 시험이 아닙니다. 변이 제어 실행·자식 제한·supervisor 정리는 같은 파일 `:215-246,291-304` 및 기존 `mutation-safe.ts`에 있습니다.
- `typecheck-red.log`의 overload 오류와 `mutation-red.log`의 region 초과는 보존되어 있고 최종 실행에서는 발생하지 않습니다. suppression이나 equivalent 제외로 숨기지 않았습니다.

### 과거 생존 seed의 독립 재확인

CONFIRMED: `mutation-red-survivors.log:9-11,62-71`은 seed `1824535008`에서 실제 생존 3개와 exit 1을 기록합니다. 최종 fresh sample에는 그중 SHA 형식 logical-flip이 포함되지 않았으므로 이 실패 seed만 현재 소스에서 다시 실행했습니다. 전체 gate나 이미 통과한 채널 시험은 재실행하지 않았습니다.

실행 recipe:

```sh
cd ~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc
RUN_TMP=$(mktemp -d /tmp/zgw-collab-t1-verify.XXXXXX)
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$RUN_TMP" LANG=en_US.UTF-8 \
  NODE_COMPILE_CACHE="$RUN_TMP/node" BUN_RUNTIME_TRANSPILER_CACHE_PATH="$RUN_TMP/bun" \
  XDG_CACHE_HOME="$RUN_TMP/cache" ZGW_MUTATION_TMP_BASE="$RUN_TMP" \
  ZGW_MUTATION_SEED=1824535008 \
  env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- \
  perl -e 'alarm shift; exec @ARGV' 180 bun run test:mutation agent-collaboration-fixture
```

실제 감시 `mon_VVC6CN3RXA6694H1`, 실행 `bash_5`, runner PID `73553`. completion event와 전체 raw 출력에서 아래 결과를 확인했습니다. 원래의 실패 로그는 덮어쓰지 않았습니다.

| 변이 위치·연산 | 실제 결과 |
| --- | --- |
| baseline:27 record 검사 negation-removal | killed / 정상 manifest 수락 guard |
| baseline:29 SHA 불일치 검사 statement-deletion | killed / 다른 SHA 거절 guard |
| baseline:32 필수 capability 검사 statement-deletion | killed / 필수 capability 누락 거절 guard |
| baseline:33 소비 capability 검사 statement-deletion | killed / 미검증 소비 거절 guard |
| baseline:30 strings 검사 negation-removal | killed / 정상 manifest 수락 guard |
| baseline:29 SHA 비교 equality-flip | killed / 정상 manifest 수락 guard |
| baseline:33 소비 검사 negation-removal | killed / 정상 manifest 수락 guard |
| baseline:30 knownGaps 검사 negation-removal | killed / 정상 manifest 수락 guard |
| baseline:28 SHA 형식 `||` → `&&` | killed / malformed manifest 거절 guard |
| baseline:30 필드 검사 statement-deletion | killed / malformed manifest 거절 guard |
| baseline:28 SHA 형식 검사 statement-deletion | killed / malformed manifest 거절 guard |
| baseline:32 필수 검사 negation-removal | killed / 정상 manifest 수락 guard |

직접 결과:

```text
MUTATION_SEED seed=1824535008 sample=12 candidates=16 excluded=0
MUTATION_CONTROL ms=31 limit=10000
survivors=[]
1 pass / 0 fail
MUTATION_RUN files=1 passed=1 failed=0 timedOut=0 notRun=0 seconds=1
VERIFY_TEST_EXIT=0
```

이 seed는 실패 재현을 닫는 용도입니다. 새 무작위 seed 요구의 근거는 기존 `944819237` 실행이며, 고정 seed 실행으로 대체하지 않았습니다.

## 적대적 검증

| 분류 | 판정·근거 |
| --- | --- |
| stale_state | CONFIRMED: 다른 SHA, 필수 capability 누락, 미검증 추가 소비, malformed SHA를 실제 guard가 거절합니다. 관련 source 검사 삭제·반전 변이가 실패했습니다. UX295 존재를 dependency failure로 잘못 처리하지 않습니다. |
| dirty_worktree | CONFIRMED: `git status --short`와 실제 diff를 검사했습니다. 문서·미추적 T1 소스·setup symlink를 숨기지 않았고, HEAD만으로 이 변경들이 커밋됐다고 판단하지 않았습니다. 제품 경로 diff는 비어 있습니다. |
| misleading_success_output | CONFIRMED: `CONFIRMED` 문구나 pass 출력 하나가 아니라 원시 envelope, 실제 create status 검사, 등록 callback의 인증 HTTP, negative assertion, outer exit를 대조했습니다. 과거 실패 로그와 첫 모듈 부재 red의 한계를 그대로 인정했습니다. |
| cancel/teardown | CONFIRMED: socket close 오류 주입 후 gateway/RPC/포트/Trash까지 진행하고 AggregateError가 호출자에게 전달됩니다. contract `:55-64`, `fixture.log:16-17`. 협업 요청 cancel API는 T1에 없으므로 그 제품 동작의 성공은 주장하지 않습니다. |
| flaky/hung-command | CONFIRMED(소스·완료 증거): 이벤트 대기를 trigger 전에 등록하고 cursor로 과거 이벤트를 배제합니다. startup/process/socket 대기는 bounded이며 outer alarm도 있습니다. 최종 채널·독립 변이 실행은 timeout 없이 끝났습니다. 강제 hang/SIGKILL 후 native child 복구를 별도로 실행한 증거는 없으며 그 시나리오를 완료로 세지 않았습니다. |
| partial_cleanup_failure | CONFIRMED: 오류를 수집한 뒤 나머지 단계를 실행하고 최종적으로 reject합니다. 성공 문구로 cleanup 오류를 삼키지 않습니다. |
| 권한 위조·artifact 경합·중복 협업·재시작 복구 | 해당 없음: T1은 새 협업 admission/identity/artifact/activation을 구현하지 않습니다. Q-03~Q-16 등 후속 제품 시험을 현재 smoke 성공으로 대체하지 않았습니다. |
| UI·브라우저·Android·실제 provider 장애 | 해당 없음: 제품 UI/Android 변경과 native/provider 실행이 없습니다. 브라우저·유료 모델·운영 서비스는 사용하지 않았습니다. |

과거 실패의 정규화 서명은 `harness/module_missing`, `harness/TS2345_registration_callback`, `harness/mutation_region_out_of_bounds`, `harness/manifest_guard_survivor(seed=1824535008,count=3)`입니다. 이들은 보존된 과거 실패이며 현재 failure_class는 none입니다. 별도 제품 결함 `product/UX295_draft_save_reject_reopen`는 알려진 범위 밖 의존성이지 T1 신규 실패가 아닙니다.

## 정리 영수증

CONFIRMED: 최종 실행의 nonempty receipt를 코드와 대조했습니다(`fixture.log:9,13,16`, `cleanup.json`).

| 최종 case | gateway/tool PID | trusted/LAN/RPC 포트 | 결과 |
| --- | --- | --- | --- |
| happy | 68220 / 68221 | 59036 / 59037 / 59038 | PID exited, WS CLOSED, listener closed, scan remaining=[], rootTrashed=true |
| open reject | 68230 / 없음 | 59050 / 59051 / 59052 | 동일 |
| cleanup rejection | 68239 / 없음 | 59063 / 59064 / 59065 | 동일, 호출자에는 AggregateError 전달 |

rig `:87-116`은 각 자식 exit를 기다리고, `owned-processes.py --stop`은 정확한 소유 root·자손만 검사합니다. 이 helper는 macOS kqueue의 NOTE_EXIT를 signal 전에 등록하며 sleep/poll로 성공을 추측하지 않습니다. `closedPort`는 실제 연결의 ECONNREFUSED를 요구합니다. 최종 네 PID에 대한 독립 `ps -p`는 `NO_RECORDED_PIDS`, 아홉 포트의 `lsof -nP -iTCP:<port> -sTCP:LISTEN`은 모두 `NO_LISTENER`였습니다. 재사용 포트를 종료하거나 다른 프로세스를 건드리지 않았습니다.

중간 실행도 `contract-intermediate.log:9,13,16`과 `focused-intermediate.log:9,13,16`에 별도 nonempty 정리 영수증이 있습니다. 초기 green 실행의 원시 로그는 제공되지 않았으므로 그 개별 PID를 복원했다고 주장하지 않습니다. 최종 수락 근거로는 현재 소스의 `fixture.log`를 사용했습니다. 생산자의 외부 cache root 9개는 `commands.json`과 `cleanup.json`에 정확한 목록·Finder Trash 명령·`TRASHED_OWNED_CACHE_ROOTS=9`, exit0이 있습니다.

독립 변이 실행의 자체 정리:

```text
VERIFY_OWNED_ROOT=/tmp/zgw-collab-t1-verify.AgIDwf
VERIFY_TEST_EXIT=0
VERIFY_TRASH_ROOT=/tmp/zgw-collab-t1-verify.AgIDwf
VERIFY_TRASH_EXIT=0
watcher completed (exit code 0)
VERIFY_MUTATION_RUNNER_EXITED
VERIFY_ROOT_ABSENT
```

해당 root만 Finder로 휴지통에 옮겼습니다. mutation supervisor가 자체 자식을 정리하는 기존 경로를 사용했고, runner PID 73553의 종료도 별도로 확인했습니다. 이 실행에는 gateway·provider·네트워크 listener가 없습니다. 새로 남은 자체 PID/포트/root는 없습니다.

실행 전 pressure level1, memory free70%, swap used7498.75MiB, disk free108GiB, fseventsd PID56958이었습니다. 종료 후 pressure level1, swap used7498.75MiB, disk free108GiB였습니다. 하나의 heavy mutation만 실행했고 180초 process bound와 240초 monitor deadline 안에서 끝났습니다. 생산 DB/data를 읽지 않았으며 운영 디렉터리 전체의 전후 동일성 검사도 수행한 것처럼 주장하지 않습니다.

## 재사용 증거·문서·남은 의존성

CONFIRMED: 상위 영수증의 다음 committed blob을 실제 `git ls-tree HEAD`와 대조했습니다. 기준 제품 트리는 그대로이므로 기존 전체 gate를 재실행하지 않았습니다. 이 결과를 새 T1 파일 전체의 별도 보안검사 통과로 확대하지 않았습니다.

| 기존 파일 (`.omo/evidence/agent-ux-ae654616/`) | 실제 blob / 확인 결과 |
| --- | --- |
| `final-gate-test-all.txt` | `0cb0f14f814c174b03a5a25ee07e4eed88841651`; `:5206-5207` failed=none, EXIT=0 |
| `contract-real-engine.txt` | `b807385233a51ce3a644bf23163d70f28fd1c3d5`; 마지막 TEST_SPLIT failed=none |
| `security-scan.txt` | `80def4715c7a59e7aceb58cba4921dddcb305e72`; 최종 total0, freshness verified |
| `mutation-ratio.txt` | `f8e3011538bc0660a8ed34ac3acb346701837e8e`; 상위 UX 감시 비율 80/170 |
| `interface-matrix.md` | `0ed8053bcab823c03513992c3b05ed28653e03b8`; 제공 계약·확장 의존성 구분 |

CONFIRMED: 실제 `CHANGELOG.md:6`의 추가 문장은 준비·시험 작업이며 협업 제품은 여전히 진행 중이라고 설명합니다. `docs/patch-notes-next.md:316-323`도 Store/router/API·도구·identity가 미구현이라고 명시합니다. `docs.md`와 일치하며 allUX 또는 협업 제품 전체 완료 주장은 없습니다.

현재 검증한 신규 source blob 식별자는 다음과 같습니다. 커밋 SHA가 아니라 읽은 파일 내용의 Git blob hash입니다.

| 파일 | blob hash |
| --- | --- |
| `test/fixtures/agent-collaboration-fixture-baseline.ts` | `e31490bc0a50c76d634995a30996378a82f5e2b1` |
| `test/fixtures/agent-collaboration-rig.ts` | `4558196e4842139d61ba10abd29f5a467fdc6a76` |
| `test/fixtures/agent-collaboration-fixture-tool.ts` | `c60fae5aa114e0521b6a99aa7d2e3ffcf1c6d36a` |
| `test/contract/agent-collaboration-fixture.contract.test.ts` | `70bc61ee8b6711aa9c42f63bbcb0095b530f33ab` |
| `test/unit/agent-collaboration-fixture.guards.ts` | `ba40b18c49347d95666e15dd23d0b28357f106f0` |
| `test/unit/agent-collaboration-fixture.test.ts` | `c89800b3c7b3df041d975133da75c66380578f6a` |
| `test/mutation/agent-collaboration-fixture.test.ts` | `89f9889d2964d63d2fc6edc49ffa4defb0a33e8e` |

접점표는 `baseline.json`의 `comparison`입니다. 수락 영수증의 상대 계획은 293 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`, 294 `9c9f264c45f6337d98af19a852164b9a2d15bd1ab847133064d6dbaba66b06aa`입니다. 이 검증에서 두 상대 계획의 새 API를 소비하거나 상호 결합 완료를 판정하지 않았습니다. T1에서 해결해야 할 제품 계약 충돌은 없습니다. 292 X1 outputs-only 정책, artifact/grant/identity, Store/router/API, native provider 시나리오는 후속 작업입니다. 295/T18도 미해결로 남아 있습니다.
