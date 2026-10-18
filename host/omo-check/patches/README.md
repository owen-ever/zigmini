# Gateway OMO patches

## OMO 5.1.30 revision 2: required-question migration

The manifest's optional positive integer `revision` defaults to 1. Revision 1
keeps `<version>-zgw`; later builds use `<version>-zgw.<revision>`. Revision 2
adds `omo-5.1.30-required-question-handoff.patch` after the resume patch and
installs as `5.1.30-zgw.2`, without replacing the revision 1 directory.
The updater reads this revision from the target package's manifest.

- `close_session { interruptRequiredQuestions: true }` records
  `ask-user:interrupted` and detaches every live required question before
  teardown. Absent/false, user/agent aborts, optional questions and permissions
  keep their previous behavior.
- Native SIGUSR1 handoff parks a session waiting only on required questions.
  Streaming model output, other running tools, queued messages, compaction,
  session work, optional questions and pending permission/UI requests still
  block parking. Handoff now emits `session_parked` for a reopenable path,
  rather than `session_closed { reason: "handoff_parked" }`. The interrupted
  question is restored from the same file.
- `get_protocol_info` advertises `close_session_interrupt_required_questions`
  and `handoff_park_required_questions`. The migration contract fails when
  either is missing: `test/contract/required-question-handoff.contract.test.ts`.
- On both reissue paths, `requestId` equals the preserved `toolCallId`.
  The frame's `id` is a new UI-routing UUID. Responses must use that new `id`,
  not the durable `toolCallId`.

The sections below describe earlier builds and their historical deployment
procedures. Their in-place replacement instructions do not apply to revision 2.

## OMO 5.1.30 required-question resume patch (bugs 32 and 69, work 250f8b1a)

`omo-5.1.30-gateway-port.manifest.json` now applies a second patch,
`omo-5.1.30-required-question-resume.patch`, after the combined port. It
changes four files (31 manifest entries in total):

- `ask-user/resume.js`: a resume record now carries `settlesDurably: true`.
  Such a record no longer ends the question, so an unanswered required
  question is asked again after every restart, not only the first (bug 32).
  A record without the flag (written before this patch) still ends the
  question, because a cancellation of that question left no other record. A
  call that has an `ask-user:interrupted` record is resumed even though its
  abort result exists (bug 69).
- `ask-user/tool.js`: a resumed question records every outcome, a silent
  cancellation included, as `ask-user:settlement`. Answered, cancelled and
  timed-out questions are therefore never asked again.
- `modes/rpc/multi-session-host.js` and `modes/rpc/session-command-router.js`:
  the host's SIGTERM/SIGHUP handler marks the host as stopping. A session
  closed after that writes `ask-user:interrupted` for each live required
  question and detaches it before its binding drops the UI request and the
  session is aborted, so the shutdown neither settles nor hides it. A user or agent abort and an explicit `close_session` write no
  such record and keep today's behavior (bug 69). Only the in-process session
  registry, the default of the socket host the bridge starts, is patched.

Tests: `test/contract/required-question-restart.contract.test.ts` (SIGKILL
and SIGTERM restarts) and `test/contract/required-question-resume-guards.contract.test.ts`
(mutation guards; `bun run test:mutation` runs
`test/mutation/required-question-resume.test.ts` against `ZGW_OMO_BIN`).
These tests fail on an OMO built from the previous manifest, including the
production `5.1.30-zgw` until it is rebuilt. Until then run local
`bun run test:all` with `ZGW_OMO_BIN` set to a candidate built from this
manifest; CI builds that candidate itself.

### Deploy steps (not run in work 250f8b1a)

The production `~/.zigmini-gateway/omo/5.1.30-zgw` was built from the previous
manifest; `buildPatched` refuses to reuse it. `omo/current` keeps pointing at
`5.1.30-zgw`, so `compat.json` and the link do not change.

1. Merge the change to `main` through the dev→main PR (CI `unit`,
   `contract`, `android`). In the main checkout run `git pull --ff-only origin main`.
2. Stage and test the new build in an isolated home:
   `stage=$(mktemp -d); mkdir -p "$stage/omo"; cp -ac ~/.zigmini-gateway/omo/5.1.30 "$stage/omo/5.1.30"; ZGW_HOME="$stage" ./check-omo.sh 5.1.30`
   (no `--accept`). It must end with `통과`.
3. Swap the directories:
   `mv ~/.zigmini-gateway/omo/5.1.30-zgw ~/.zigmini-gateway/omo/.prior-<release>-5.1.30-zgw && mv "$stage/omo/5.1.30-zgw" ~/.zigmini-gateway/omo/5.1.30-zgw`.
4. Run `host/omo-bridge/restart.sh` (`--force` only with the user's permission).
   This restart still runs the old OMO's shutdown, so a required question
   that is live at that moment is lost once more; ask again after it.
5. Check `bun -e "import { buildPatched } from './host/omo-check/check.ts'; console.log(buildPatched('5.1.30'))"`
   prints `5.1.30-zgw` (it verifies every manifest hash of the installed
   directory), `omo --version` (`omo 5.1.30`, senpi `2026.10.11`) and
   `/api/health` `"omo":"ready"`. Remove `$stage`.

Rollback: swap the directories back (`.prior-<release>-5.1.30-zgw` to
`5.1.30-zgw`) and run `host/omo-bridge/restart.sh`. No gateway container
change is needed for this item.

## OMO 5.1.30 gateway port (prepared for 0.7.0-beta.12, 2026-10-12)

Work `db50d778` prepares OMO 5.1.30 / senpi 2026.10.11 on `dev`. Production
stays on `5.1.19-zgw` until the beta.12 release work has deploy permission.
The check-only verdict and port come from work `d9cb9f59`
(`.omo/evidence/omo-5130-d9cb9f59/`).

- `omo-5.1.30-gateway-port.manifest.json` lists 27 files with original and
  patched SHA-256. `buildPatched("5.1.30")` applies one combined patch,
  `omo-5.1.30-gateway-port.patch`. It carries the same four concerns as the
  5.1.19 set (task7, shared-auth, question-permission, required-question).
  They were ported together, and several files carry more than one concern, so
  the port is not split per concern. The 5.1.19 patches stay for rollback.
- Required questions: `waitForAnswer: true` still never times out and has no
  hard cap (`ask-user/pending.js`, `schema.js`, dialog timers). Upstream's new
  `required` flag does not replace it. `required-question.contract.test.ts`
  covers this behavior.
- Onboarding: 5.1.30 has no startup `omo-onboarding:bootstrap` turn. When
  onboarding is not complete, the first prompt of an interactive session with a
  UI gets an `omo-onboarding:context` message. The plugin claims
  `<agent dir>/omo-senpi/omo-native/onboarding-completed` with an exclusive
  create (`wx`). When the file exists, the claim fails and nothing is injected.
  Production `~/.omo/agent/omo-senpi/omo-native/onboarding-completed` exists
  (read-only check, 2026-10-12), so main and work sessions get no onboarding
  context. No fix is needed. The release step below only checks that the marker
  exists. The contract fixtures select the onboarding wait by version
  (`test/fixtures/onboarding.ts`).
- `compat.json`: dev keeps OMO 5.1.19 / senpi 2026.10.10, as in beta.9. dev CI
  installs the production version, so a dev bump would turn dev CI red until
  the switch. The release PR bumps it to 5.1.30 / 2026.10.11 and runs the
  candidate CI.

### beta.12 release steps (not run in work db50d778)

1. In the release commit on `dev`, set `test/contract/compat.json` to
   `{"omo": "5.1.30", "senpi": "2026.10.11"}`. Open the release PR and require
   CI `unit`, `contract` and `android` to pass on the 5.1.30 candidate.
2. Merge the PR on GitHub with a merge commit. In the main checkout, run
   `git pull --ff-only origin main` and deploy gateway changes with `./deploy.sh`.
3. On `main`, run `./check-omo.sh 5.1.30 --accept`. It builds `5.1.30-zgw`,
   tests it, points `omo/current` at it and rewrites `compat.json`. Check that
   the resulting diff only touches what that command wrote.
4. Onboarding check: confirm that
   `~/.omo/agent/omo-senpi/omo-native/onboarding-completed` exists. If it is
   missing, stop and ask the user before restarting. Do not create it without
   permission.
5. Run `host/omo-bridge/restart.sh`. Use `--force` only if the user permits
   interrupting running turns.
6. Check `~/.zigmini-gateway/omo/current/node_modules/.bin/omo --version`
   (`omo 5.1.30`, senpi `2026.10.11`) and `/api/health` `"omo":"ready"`.

Rollback: `ln -sfn 5.1.19-zgw ~/.zigmini-gateway/omo/current`, then
`host/omo-bridge/restart.sh` and the same version and health checks. The
fixture change passes on 5.1.19-zgw too. Revert `compat.json` to 5.1.19 in a
follow-up PR only if 5.1.19 is kept.

## beta.10 release boundary (2026-10-08)

Release work `f81f93f2` keeps OMO `5.1.19` / senpi `2026.10.10` and the
`5.1.19-zgw` name, but rebuilds it. `omo-5.1.19-gateway-port.manifest.json`
now applies four patches (task7, shared-auth, question-permission and
`omo-5.1.19-required-question.patch`) to 27 files; the required-question patch
touches five of them. The build copies the stock 5.1.19 package and applies the
patches. It isn't an upstream upgrade or a compile.

The live `~/.zigmini-gateway/omo/5.1.19-zgw` directory was built from the old
23-file manifest, so it can't be reused. Activation steps:

1. Stage the new build in an isolated path with `buildPatched("5.1.19")` and
   check every manifest hash.
2. Run the candidate `bun run test:all` with `ZGW_OMO_BIN` set to the staged build.
3. Keep the prior installation for rollback.
4. After the release PR CI passes and the merge is deployed, replace the
   installation and restart the bridge with the existing
   `host/omo-bridge/restart.sh`.

These steps are planned. Actual results belong to the beta.10 release report.
`com.zigmini.omo-check` stays disabled and unregistered. No account, model or
compaction setting changes are part of this release.

## beta.9 release boundary (2026-10-06)

Work `95306d41` releases the previously prepared `5.1.19-zgw` candidate.
The release commit sets `compat.json` to OMO `5.1.19` / senpi `2026.10.10`;
candidate `test:all` and patched-candidate PR CI are required before activation.
The historical check-only results below remain unchanged, including their
one failed version test. They are not evidence that activation already happened.
Live version, restart, CI and resume evidence belong to the beta.9 release report.

The verification-only scheduler code ships in beta.9, but
`com.zigmini.omo-check` remains disabled and unregistered. The dev-only boundary
below records work `14bc7a50`'s original authorization; work `95306d41` adds
gateway deployment, not plist replacement or reservation activation.
Item 28 is documentation only. No account, model or compaction setting changes
are part of this release.

## 임시 OMO 검증 전용 절차

2026-10-06 사용자 결정(work `02e31b40`). work `ee398023`의 방식을
앞으로 새벽 04:00 버전 검증이 필요할 때도 사용합니다. 목표는 최신 OMO의
**교체 가능 여부와 필요한 패치 검증**입니다. 검증 완료는 운영 교체 완료가
아닙니다. 실제 교체는 아래의 별도 승인 절차로 분리합니다.

### 예약 상태와 기존 자동 교체의 차이

#### 최신 버전 변경 때만 검증

2026-10-06 사용자 추가 지시(work `14bc7a50`, command 2·3):
**매일 04:00 KST에는 최신 출시 버전만 조회합니다. 이전 검증 대상과 같으면
검증과 알림 없이 종료합니다. 최신 버전이 변경된 경우에만 후보와 패치를
검증합니다. 운영 OMO는 자동 교체하지 않습니다.**

- 비교 기준은 운영 `omo/current`가 아니라 **마지막으로 검증을 시도한 최신
  버전**입니다. 성공 여부와 무관하게 시도 버전을 보존합니다.
- 최초 기준은 ee398023의 기존 검증 증거가 있는 `5.1.19`입니다.
  아래 "ee398023 기준 사례"의 후보·패치·검사 결과를 재사용합니다.
  첫 예약 조회가 `5.1.19`이면 다시 검증하지 않습니다.
- 같은 버전이면 후보 빌드, 패치 포팅, 테스트, 새 작업 생성과 사용자 알림을
  모두 생략합니다. 같은 버전의 실패 또는 컨펌 대기는 기존 작업에서 처리합니다.
  예약이 매일 새 작업이나 자동 재실행을 만들지 않습니다.
- 최신 버전 조회 실패는 버전 변경이 아닙니다. 이전 시도 버전을 유지하고
  후보 검증을 시작하지 않습니다.
- 새 버전은 조회 시 한 번 고정합니다. 중복 예약은 같은 검증을 동시에
  시작하지 않습니다. 아래 전체 검증 순서와 변경 경계를 적용합니다.
- 04:00 진행 상황은 기록과 작업 상태에만 남깁니다. 성공은 조용히 끝냅니다.
  사용자 컨펌이나 조치가 필요한 문제만 07:00 KST 이후 기존 보고 경로로
  알립니다. 일반 `/api/notify`의 시간 정책은 바꾸지 않습니다.

#### 안전한 예약 재개 조건

- 2026-10-06 work `788baa8c`에서 `com.zigmini.omo-check`를
  `disable` + `bootout`했습니다. work `14bc7a50` command 4의 최신 허가는
  **예약 전용 위임·무알림 계약의 구현·검사·dev 머지/push까지**입니다.
  main 반영·배포, plist 교체·enable·bootstrap과 예약 활성화는 하지 않습니다.
  예약은 disabled·미등록 상태로 유지하며, 코드는 운영 배포 대기입니다.
- 기존 [check.ts](../check.ts)의 `--nightly`는 검증 전용이 아닙니다.
  테스트를 통과하면 `applyVersion`이 유지보수 잠금을 얻고 `pin`으로
  `omo/current`와 `src/engine/compat.json`을 바꿉니다. 이어서
  `restartAndVerify`가 운영 native OMO를 재시작하고 확인합니다.
  실패 시 이전 버전 복구를 시도하며, 확인되지 않은 상태는 보류로 남깁니다.
- `--accept`도 같은 유지보수 경로에서 `current`와 `compat.json`을
  바꿉니다. 다만 native 재시작은 하지 않습니다. 옵션 없는 일반 실행만
  설치·후보 빌드·검증·결과 기록에서 끝납니다.
- 기존 `--install-nightly`는 `latest --nightly`를 04:00에 실행하는
  launchd 작업을 등록합니다. 임시 절차와 충돌하므로 기존 예약을 그대로
  재활성화하면 안 됩니다. work `14bc7a50`의 자동화 구현 허가는 운영 교체,
  브리지 재시작 또는 무관한 게이트웨이 제품 코드·테스트 변경 허가가 아닙니다.
  실제 영속 활성화에는 별도 main 반영과 게이트웨이 배포가 필요합니다.
  아래 운영 반영 단계를 별도로 허가받습니다.

#### 검증 전용 실행·상태·보고 경로

- 호스트 엔트리는 `bun host/omo-check/scheduler.ts`입니다. 인자를 받지 않으며
  후보 설치·테스트나 운영 변경 명령을 직접 실행하지 않습니다.
  기존 `check.ts latest --nightly`와는 별도 엔트리입니다.
- 엔트리는 기존 토큰으로 `GET /internal/omo-check`의 마지막 시도 버전을 읽고
  npm 최신을 한 번 조회합니다. 다를 때만 고정한 `{version, checkedAt}`을
  같은 경로에 POST합니다. 조회 실패나 잘못된 응답은 실패 종료하며,
  전달 응답이 불명확한 POST를 자동 재전송하지 않습니다.
- `src/omo-check.ts`가 trusted listener·Bearer 인증을 확인합니다. 요청자는
  버전과 조회 시각만 보낼 수 있습니다. 임의 명령·cwd·실행 옵션을 받지 않습니다.
  main 세션을 가장하지 않고 고정된 `main` 대화 소유의 기존 WorkItem을 만듭니다.
  호스트 저장소 경로는 `ZGW_OMO_CHECK_CWD`로 지정합니다. 미설정이면 시작을 거절합니다.
- 게이트웨이 자신의 Store 트랜잭션이 `omo-check.last-attempted-version`,
  `omo-check.work.<work ID>`와 일반 작업/명령을 함께 기록합니다.
  초기값은 ee398023의 `5.1.19`입니다. `omo-check:<버전>` requestKey로
  중복과 이미 시도한 버전으로의 되돌림도 재실행하지 않습니다.
  예약은 운영 DB를 별도 프로세스로 열지 않습니다.
- WorkRouter가 보존되는 native worker에 `ZGW_WORK_COMMAND`를 전달합니다.
  `src/omo-check-instructions.ts`의 고정 지시가 아래 전체 절차를 위임합니다.
  담당자는 그 작업의 OMO입니다. 패치별 판단·포팅, 비교 검사, 정리,
  증거 보존과 최종 보고까지 수행합니다. 모델의 판단 작업을 순정 후보 시험으로
  대체하지 않습니다. 후속 사용자 컨펌은 같은 작업의 확인함으로 받습니다.
- 보고의 `details`는 `verdict`(`가능`/`조건부 가능`/`불가`),
  `requiresUserAction`, 버전·소스 SHA·후보 경로·패치 근거·검사 결과·남은 조건·
  정리 내역·운영 미변경 근거를 포함합니다. 진행과 정상 성공은 기록만 보존합니다.
  실패·질문·조건부 결과와 불완전한 완료 보고는 07시 이후 기존 main 보고 경로로
  전달합니다. `waiting`은 `requiresUserAction:true`일 때 전달합니다.
- 이 작업에 속한 질문·권한 카드의 능동 전달도 07시까지 보류합니다.
  기존 확인함에는 durable 결정 상태를 보존합니다. 일반 작업 보고, 일반 질문과
  `/api/notify`는 이 정책을 적용하지 않습니다.
- 예약 worker의 native `notify`도 main 채팅으로 직접 전달하지 않습니다.
  일반 상태 알림은 작업 기록에만 남깁니다. native error는 명령 수신이나 작업
  완료 상태를 바꾸지 않는 runtime alert로 기록해 같은 07시 보고 경로로 보냅니다.

#### npm 구조에서의 역할 (npm 배포 계획 Todo 13)

- `check-omo.sh`와 `host/omo-check/check.ts`는 **개발자 명령**입니다. checkout에서만 쓰며 `bin`에 없고, 패키지에서 `test/`가 빠지므로 설치자는 실행할 수 없습니다. 설치자 쪽 확인은 `src/engine/`의 어댑터 `smoke`(Todo 8)입니다.
- 엔진 고정 버전은 zigmini 릴리스가 정합니다. `--accept`는 통과한 후보로 `src/engine/compat.json`을 씁니다. 그 값이 다음 릴리스에 담기고, 설치기 `src/engine/install.ts`가 설치 때 그 버전을 설치합니다. 이 맥의 `omo/current` 교체는 지금처럼 별도 승인 절차입니다.
- 후보 설치 폴더와 패키지 이름은 `src/engine/omo-ai.ts`(`omoAi.installDir`, `ENGINE_PACKAGE`)가, 홈과 로그 경로는 `src/runtime/paths.ts`가 정합니다. 시험은 `ZIGMINI_HOME`(또는 `ZGW_HOME`)을 임시 폴더로 바꿔 운영 홈과 분리합니다.
- 테스트 실행은 무거운 명령 슬롯 `omo-check`를 얻습니다(Todo 1, `host/heavy-slot.ts`).
- 테스트 묶음이 실패하면 체크 JSON(`omo/checks/*.json`)에 실패 시각의 `processes`(`ps -axo pid,ppid,rss,etime,command` 중 bun·omo 프로세스, 메모리 큰 순서 최대 50개, 비밀 값 인자는 가림)와 `slots`(슬롯 폴더, 우회 여부, 쥔 슬롯과 PID)를 남깁니다. 버그 58의 동시 부하 추정은 이 두 값으로 확인합니다.
- 예약 `com.zigmini.omo-check`는 disabled·미등록을 유지합니다.

구현 전 검사 계획과 조사 근거는
[`docs/omo-check-scheduler-plan.md`](../../../docs/omo-check-scheduler-plan.md)에 있습니다.
위 경로는 dev 코드의 동작이며 운영에는 아직 없습니다.

#### 별도 허가가 필요한 운영 반영

1. 검증된 변경을 기존 main PR/CI 절차로 반영합니다. 게이트웨이 API·보고 정책
   변경은 main 체크아웃의 `./deploy.sh`로 배포합니다. 릴리스 범위·번호는 별도 결정합니다.
2. main의 `host/omo-check/scheduler.ts`와 관련 모듈이 영속 경로에 있는지 확인합니다.
   `renderSchedulerPlist`로 검증 전용 plist를 준비합니다. worktree 경로는 쓰지 않습니다.
3. macOS 현지 시간대가 KST인지 확인합니다. calendar는 Hour 4 / Minute 0이고
   RunAtLoad·KeepAlive가 없습니다. 렌더 함수는 서비스나 파일을 바꾸지 않습니다.
4. 별도 활성화 허가 뒤에만 보존 plist를 교체하고 enable+bootstrap합니다.
   정확한 ProgramArguments와 enabled·등록 상태를 확인합니다.

이 작업에서는 위 단계를 실행하지 않습니다. 전체 beta.9 배포, 운영 OMO 교체와
브리지 재시작도 포함하지 않습니다.

### 검증 순서와 변경 경계

1. 시작 시 `npm view omo-ai@latest version`으로 최신 버전을 확인하고
   해당 검증의 대상으로 고정합니다. 조회 시각, 정확한 OMO/senpi 버전,
   운영 `omo/current` 대상과 실행 파일 경로, 기준 소스의 브랜치·커밋 SHA를
   기록합니다. 도중에 `latest`가 바뀌어도 대상을 바꾸지 않습니다.
2. 기존 `~/.zigmini-gateway/omo/checks/*.json`,
   `~/.zigmini-gateway/logs/omo-check.log`, `omo/blocked`의 실패를 읽습니다.
   게이트웨이 전용 패치별로 상류 반영 여부, 유지·수정·제거 필요성과 근거를
   기록합니다. 패치가 적용된다는 사실만으로 상류 미반영을 판단하지 않습니다.
3. 필요한 OMO 패치를 운영과 분리된 후보에 포팅합니다. 순정 설치와 운영
   디렉터리는 수정하지 않습니다. 버전별 패치와 매니페스트의 원본·결과 SHA-256을
   확인하고 기존 `buildPatched`로 `~/.zigmini-gateway/omo/<버전>-zgw`를
   만듭니다. `omo/current`는 바꾸지 않습니다.
4. 게이트웨이 제품 코드 또는 게이트웨이 테스트 수정이 필요하면 **적용 전에**
   원인·영향·변경 파일과 범위를 보고하고 사용자 컨펌을 받습니다.
   후보용 OMO 패치·매니페스트 포팅과 게이트웨이 코드·테스트 수정은 별개입니다.
   `check.ts` 등 자동화 수정도 컨펌 대상이며, work `14bc7a50`에서는
   검증 전용 예약 자동화 범위만 명시적으로 허가받았습니다. `ee398023`에서 승인한
   `src/work.ts`와 session-reload 테스트 두 건은 미래 작업의 포괄 허가가 아닙니다.
5. 고정한 버전으로 `./check-omo.sh <버전>`을 실행합니다.
   `--accept`, `--nightly`, `--install-nightly`는 붙이지 않습니다.
   현재 `check.ts`는 `senpi-rpc`, `omo-plugin`, `provider-accounts`
   계약 테스트와 단위 테스트를 실행합니다. 타입 검사와 전체 계약 테스트는
   이 검사에 포함되지 않으므로 다음 비교 결과와 구분합니다.
6. **같은 소스 트리**에서 운영 버전과 후보를 각각
   `ZGW_OMO_BIN=<각 버전의 절대 실행 파일 경로> bun run test:all`로 비교합니다.
   소스 SHA, 실행 명령, 런타임, 패치·매니페스트 해시, 환경과 로그 경로를
   결과에 묶습니다. 컨펌한 코드 수정으로 입력이 바뀌면 영향을 받는 비교를
   새 소스 기준으로 수행합니다. 같은 입력으로 이미 얻은 증거는 재사용합니다.
7. 기존 [계약 테스트 harness](../../../test/contract/harness.ts)와
   [fake-model](../../../test/fixtures/fake-model.ts)을 사용합니다.
   테스트의 HOME·agent·session·DB·포트는 운영과 분리합니다.
   운영 계정·인증 설정 변경과 유료 모델 호출은 제외합니다.
   운영 배포, 브리지/OMO 재시작, launchd 활성화도 사전 검증에 포함하지 않습니다.
8. 테스트 소유 프로세스와 임시 환경만 정리합니다. 후보 설치, 원본 설치,
   로그, 체크 결과 JSON과 검증 산출물은 보존합니다.
   운영 프로세스나 다른 작업의 자원을 정리하지 않습니다.

### 판정과 최종 보고

실패를 예상했다는 이유로 통과로 바꾸거나 테스트를 약화하지 않습니다.
`compat.json`이 운영 버전을 가리켜 후보의 `versions` 테스트만 실패한 경우도
그 실행은 실패입니다. 사전 검증을 통과시키려고 `compat.json`을 바꾸지 않습니다.
후보 버전 반영은 별도 컨펌한 릴리스 변경으로 처리합니다.

| 판정 | 근거 |
| --- | --- |
| 교체 가능 | 정한 검증과 후보 버전 기준 CI를 모두 통과했고 미검증 조건이 없음. 실제 교체는 별도 사용자 승인 필요 |
| 조건부 교체 가능 | 남은 조건과 실패 원인을 특정했으나 후보 CI 또는 일부 검증이 남음. 조건을 통과하기 전 교체하지 않음 |
| 교체 불가 | 미해결 기능 회귀, 필요한 패치 누락 또는 원인이 확인되지 않은 실패로 호환성을 입증하지 못함 |

최종 보고에는 다음을 모두 적습니다.

- 판정, 운영 기준 버전과 후보 버전, 기준 소스 SHA와 후보 절대 경로.
- 패치별 상류 반영 여부, 유지·포팅·제거 상태와 코드·해시·시험 근거.
- `check.ts`와 두 버전의 `test:all` 결과(통과/실패 수·종료 코드),
  재사용한 증거, 남은 조건과 미검증 항목.
- 릴리스 PR에서 `compat.json`을 후보 버전으로 반영하고 **후보 기준 CI**를
  통과시켜야 하는지 여부. 운영 버전을 설치한 dev CI는 후보 CI의 증거가 아닙니다.
- 별도 승인 후 교체·복구 절차, 예약 상태, 운영 미변경 여부와 정리한 테스트 자원.

### ee398023 기준 사례

2026-10-05의 후보는 `5.1.19-zgw`(senpi `2026.10.10`),
운영 기준은 `5.1.10-zgw`(senpi `2026.10.1-3`)입니다.
후보 경로는 `~/.zigmini-gateway/omo/5.1.19-zgw`입니다.
기능 커밋 `ccdd08d`, 비교 검사 커밋 `efef70a`, dev 머지
`763fcd5229e3097796f9d1c3b768640bd632b74b`를 구분합니다.
`efef70a`와 dev 머지는 같은 Git 트리
`d0e536c24907e9237f885eda3a5472f69d08b49b`입니다.

| 검사 | 단위 통과/실패 | 계약 통과/실패 | 실행 결과 |
| --- | --- | --- | --- |
| 후보 `check.ts 5.1.19` (앞선 검사) | 588/0 | 선택 계약 29/0 | 통과 |
| `efef70a` 운영 기준 `test:all` | 594/0 | 전체 계약 68/0 | 종료 코드 0 |
| 같은 트리 후보 `test:all` | 594/0 | 전체 계약 67/1 | 종료 코드 1 |

후보 실패는 `versions.contract.test.ts` 한 건입니다. `compat.json`은
OMO `5.1.10` / senpi `2026.10.1-3`인데 후보는 `5.1.19` /
`2026.10.10`이므로 불일치했습니다. 판정은 **조건부 교체 가능**입니다.
[dev CI 37324089788](https://github.com/redacted/zigmini-gateway/actions/runs/37324089788)는
성공했으나 `compat.json`의 `5.1.10-zgw` 기준입니다.
릴리스 PR에서 후보 버전 기준 CI를 통과시켜야 합니다.

근거 파일(호스트 로컬, 재실행하지 않고 보존):

- `~/.zigmini-gateway/omo/checks/2026-10-05T14-06-25-055Z-5.1.19-zgw.json`.
- `~/Developer/zigmini-gateway-wt/omo-5119-ee398023/.omo/evidence/omo-5119-ee398023/`의
  `run-final.sh`, `final-status.txt`, `final-test-all-default.log`,
  `final-test-all-5.1.19-zgw.log`.
- 패치별 근거는 아래 "OMO 5.1.19 gateway port" 절과
  [버전별 매니페스트](omo-5.1.19-gateway-port.manifest.json)에 있습니다.
  shared-auth와 question-permission은 유지했고 task7은 새 버전에 포팅했습니다.

### 별도 승인 후 교체와 복구

이 절은 사전 검증에서 실행하지 않습니다. 사용자 교체 승인과 남은 검증 조건의
충족을 먼저 확인합니다. 저장소의 [업데이트 절차](../../../docs/operator.md#업데이트-절차)와
버전·릴리스 규칙을 따릅니다.

1. 릴리스 변경에서 후보의 `compat.json`과 필요한 게이트웨이 변경을 반영합니다.
   후보 기준 릴리스 PR의 필수 CI를 통과시킨 뒤 승인된 PR을 GitHub에서
   merge commit으로 머지합니다. main 체크아웃은 `git pull --ff-only`로 갱신합니다.
2. 필요한 게이트웨이 변경은 main에서 `./deploy.sh`로 배포하고 헬스를 확인합니다.
   [미해결 과제](../../../docs/open-issues.md)의 Opus 재시작·압축 문제를 확인합니다.
3. main에서 `./check-omo.sh <고정 버전> --accept`로 후보를 다시 검사하고
   운영 링크를 바꿉니다. 이 명령은 `compat.json`도 다시 씁니다.
   결과 diff를 확인하고 해당 명령이 만든 차이만 처리합니다.
   다른 변경을 일괄 되돌리지 않습니다.
4. `host/omo-bridge/restart.sh`로 브리지와 OMO를 교체합니다.
   바쁘면 스크립트가 거부합니다. 진행 중 턴을 끊는 `--force`는 그 중단까지
   사용자가 허가했을 때만 사용합니다. 실행 버전과 `/api/health`의
   `"omo":"ready"`를 확인한 뒤 운영 교체 완료로 보고합니다.
5. 복구가 필요하면 보존한 이전 설치를 `current` 대상으로 되돌리고
   같은 브리지 재시작·버전·헬스 확인을 수행합니다. ee398023의 복구 대상은
   `5.1.10-zgw`이며, 링크 복구 명령은
   `ln -sfn 5.1.10-zgw ~/.zigmini-gateway/omo/current`입니다.
   해당 게이트웨이 변경은 이전 버전 비교 검사도 통과했습니다.
   후속 후보에서는 그 호환성과 `compat.json` 복구 필요성도 따로 보고합니다.

예약 재개는 운영 교체 승인과도 별개입니다. 현재 재개 허가와 배치 조건은
위 "안전한 예약 재개 조건"을 따릅니다.

## Production build through beta.8 (historical baseline)

- The gateway runs `~/.zigmini-gateway/omo/current` -> `5.1.10-zgw`. Production
  startup does not set `ZGW_OMO_BIN`; the bridge resolves `omo/current`.
  `ZGW_OMO_BIN` is for tests only.
- `buildPatched` in `host/omo-check/check.ts` builds `5.1.10-zgw`:
  1. Copy the untouched stock install `~/.zigmini-gateway/omo/5.1.10` to
     `5.1.10-zgw.partial`.
  2. Check every original hash in `omo-5.1.10-gateway-port.manifest.json`.
  3. From `node_modules`, run `git apply --check`, then apply the patches
     listed in the manifest.
  4. Check every patched hash, then rename the copy to `5.1.10-zgw`.
  A failed build leaves no directory. The stock install is never modified.
- `check.ts` does this automatically for any version that has
  `omo-<version>-gateway-port.manifest.json`, then tests the `-zgw` build.
  A version without a manifest is tested as stock. Pinning requires
  `--accept` or `--nightly`; neither is part of the temporary check-only flow above.
- Build by hand from the repository root:
  `bun -e 'import { buildPatched } from "./host/omo-check/check.ts"; console.log(buildPatched("5.1.10"))'`
- The 2026-10-04 build is byte-identical to the earlier staged copy
  `zigmini-gateway-artifacts/omo-5.1.10-gateway-port` (`diff -r` is empty).

The sections below record why each patch exists.

## OMO 5.0.1 shared-auth correction (history; not in production)

`senpi-2026.9.27-shared-auth.patch` targets `@code-yeongyu/senpi`
2026.9.27 inside the gateway's OMO 5.0.1 **task7 staged runtime**. It is an
offline dependency patch, not a bridge extension, account alias, private auth
copy, or change to the user's credentials.

## Cause and correction

`AuthStorage.create()` reuses the process's shared file read state. On a matching
revision its constructor returns before populating its separate `data = {}`
snapshot. Native account commands use that empty synchronous snapshot, while
model authentication uses the populated asynchronous read state. Thus model
requests can work while `/gpt-account` reports no accounts.

The patch makes synchronous storage access use the same read state as async
credential resolution. Synchronous writes invalidate its file revision.
Account enumeration first refreshes metadata through `list()`, so external CLI
changes are visible without resolving API-key commands or exposing credentials.
The normal account implementation still validates IDs and atomically changes
only the requested pin.

## Exact tested artifact

The runtime used by the live native process was:

```text
~/Developer/zigmini-gateway-artifacts/confirmation-inbox-integration/
  .omo/runtime/omo-5.0.1-task7
```

Its `node_modules/omo-ai/bin/lib/package-paths.js` deliberately selects
`dist/cli.js`, **not** `dist/bundle/cli.js`. Relative RPC workers also load the
unbundled graph. The stock `~/.zigmini-gateway/omo/current` link pointed at
5.0.1 but was not the active executable override. Do not patch that unused copy
and claim activation.

SHA-256 under `node_modules/@code-yeongyu/senpi`:

| File | Original | Patched |
| --- | --- | --- |
| `dist/core/auth-storage.js` | `4c27638123474a1331e35ac8d1c2a068c11db20b6258f0898516c584bd8dfbb7` | `33fd2b866540625979033a685ff7512e21fb52aa940a5a1780d78ce40da94824` |
| `dist/core/credential-accounts.js` | `50b990a46fbc175efb6446034140f9590a028a3044f2547b9986604808340cf2` | `bc42d034cd9b8290cae07b331881e647257a893adfd4750bb3f833714c9bb468` |

The patch's forward check passes against the original; its reverse check
passes against the tested candidate. No live package was modified.

## Integration and later activation

1. Merge the verified feature commit into current `dev`, then run
   `ZGW_OMO_BIN=<candidate>/node_modules/.bin/omo bun run test:all` there.
   Promote verified `dev` to `main` under the repository's normal policy.
2. Stage a new package-only copy of the **active task7 runtime**, preserving its
   existing gateway patches. Never overwrite the loaded runtime directory.
   Check the original hashes above. From the staged
   `node_modules/@code-yeongyu/senpi` directory, check and apply this patch:

   ```sh
   git apply --check /absolute/main/host/omo-check/patches/senpi-2026.9.27-shared-auth.patch
   git apply /absolute/main/host/omo-check/patches/senpi-2026.9.27-shared-auth.patch
   ```

   Check the patched hashes. Keep the tested unbundled launcher selection.
   A stock bundled package requires the equivalent upstream TypeScript fix
   and a rebuilt bundle; this two-file patch alone does not fix that bundle.
3. Run the complete contract suite with `ZGW_OMO_BIN` pointing explicitly at
   the staged executable. The runtime acceptance gate now includes
   `provider-accounts.contract.test.ts`, so an uncorrected candidate cannot
   silently pass the old account-blind acceptance check.
4. Activation is a separate, currently unauthorized operation owned by main
   orchestration. Use its guarded native maintenance procedure only after
   real quiescence. Restore the same conversation/session paths, Goal/history,
   Astra/high selection and peer sessions. Do not use `stop.sh`, a blind kill,
   or restart voice services. Deploy gateway code only through `deploy.sh`
   from the main checkout if a gateway replacement is needed.
5. A session-only extension reload cannot replace a cached core AuthStorage
   module. A guarded native replacement is required. Afterwards verify
   `/gpt-account` metadata without pinning anything merely to test it.

No push, merge, release, deployment, pin change, or native activation was
performed for this fix.

## Selection scope

`/gpt-account pin <id>` changes the provider's pin in shared global
`~/.omo/agent/auth.json`. It is **not session-local**. Other gateway sessions
and CLI processes using that file see the preference on subsequent account
resolution. The existing pool prefers an available pinned account over
session affinity; a blocked pin can still fall back according to pool policy.
An in-flight request is not interrupted by this metadata change.

Before any real production switch, explain that global impact and confirm the
desired existing ID. The isolated tests use synthetic credentials only; they
do not switch the user's account, log in, log out, reorder credentials, or
create/delete real accounts.


## OMO 5.1.10 gateway port (in production since 2026-10-04)

The patches were first staged on a `cp -a` copy of the stock
`~/.zigmini-gateway/omo/5.1.10` install. This is OMO 5.1.10 / senpi
2026.10.1-3. Production now runs the `5.1.10-zgw` build described above.

- `omo-5.1.10-task7.patch` ports all 15 task7 senpi/dependency files
  plus launcher selection. RPC state projection moved into
  `rpc-session-state.js`; continuation fencing lives in the new
  `_continueAgentAfterCurrentRun` admission helper. pi dependencies are
  hoisted in this prefix, not nested below senpi.
- `omo-5.1.10-shared-auth.patch` uses a shared synchronous getter/setter,
  invalidates revisions on writes, refreshes account enumeration with
  `list()`, and preserves loaded/busy-read bookkeeping.
- `omo-5.1.10-question-permission.patch` restores task7's preset-based
  question-tool authorization. Stock 5.1.10 bypasses permission checks for
  `ask_user`, `request_user_input`, and `ask_user_question`. The existing
  read-only question contracts wait for that authorization before answering
  the question. The fix removes only those exemptions, leaving all other
  new internal-tool policy intact. It does not grant permissions or weaken tests.

All patches apply **from the new prefix's node_modules root**, with standard
context and no fuzzy or zero-context flags. Check all original hashes against
`omo-5.1.10-gateway-port.manifest.json` before applying, then all patched hashes.
Never apply these patches inside a reference or loaded runtime.

`buildPatched` performs exactly these checks; do not apply the patches by hand.

The launcher always selects `dist/cli.js`. Unbundled RPC worker URLs remain
relative to `session-worker-client.js` and resolve to `session-worker.js`,
which imports the same patched graph. Bundles and source maps are deliberately
unchanged; debugging maps therefore do not describe the port's added lines.
Generated task7 Python caches and its convenience worker shell wrapper are not
package changes and are not copied.

`test/contract/compat.json` on `main` records OMO 5.1.10 / senpi 2026.10.1-3.

Production switched to this build with an ordinary bridge restart after `dev`
passed `bun run test:all` with it. The separate account-cutover path was removed
on 2026-10-04.

SHA-256 for every changed file (paths below are relative to node_modules):

| File | Original | Patched |
| --- | --- | --- |
| `@code-yeongyu/senpi/dist/core/agent-session.d.ts` | `f65188fdc14c304ef0740e4432547b512949b631c8bb94941e87a3e31faaf575` | `a683e054b452eaa4ef846f60814d17132ba97150f3cb11f51e3961086e01787a` |
| `@code-yeongyu/senpi/dist/core/agent-session.js` | `f558b54146a98c63b831023abca0bfa0f29f85b2fa09641cd5b6871152aa1d1b` | `e7c1459867832ac199f93a7881c3ff7c0f51de9fc7eadec64dc6f94db0fc59db` |
| `@code-yeongyu/senpi/dist/core/auth-storage.js` | `fc7de500c5cc5a0e25811c599ae969e5984aacb51549082e9309b3c8cce562b3` | `7d62b779dc67a86e925317cd5ff2aec56a62d977559e652373b32cc49b282b71` |
| `@code-yeongyu/senpi/dist/core/credential-accounts.js` | `50b990a46fbc175efb6446034140f9590a028a3044f2547b9986604808340cf2` | `30e8dd21ed90902cf97f6d266ecca46834d36a28630f38b19fe3338268535f0d` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/events.d.ts` | `8fb12fba44abc0066360248855951833eca3684b0d340579db3409afe8a2c767` | `33b3c3f0257ffa9c1fb2158e533b59a3fab21e4dbfd10779e94f4f25d3589b10` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/events.js` | `0cb3728dc72f402fe22c3a5d6bfd2b0d04c6f19e5b34a4bbba5bfd30036df76d` | `481473e54efa40db7026b8f7e746da3bd83fd576c86567cab2c9c182c2f4c6d2` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/index.js` | `57ae490fddda45e2f7c08da571099833df098147908e7249f0a93469c6f4ee4d` | `130f2abaad5549c11d05759ee8e0c47d781736d89f4077bacc4f50ae9b2d153b` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/internal-tools.js` | `55e3bf1812cb479ea837fec6cf64b7c259c286ac33a3f9157b5f1c0720786728` | `e896a42e849d4ae162ee701e80defbf57dbd5ee0e55166589bd81a0c4fbe532b` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/prompt.js` | `11831dcdd2db49018d84796ae48d43e3d449aa975941778f44eded8ab54f824f` | `002810a6356d107fa8fec9ee8b3e593f312188ef5cc31fa95af7cf95d5693da9` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/service.js` | `15a0771182bd9fd80c3e20b00c8fd9795814d2556b5fbcf0a462823bfa4afd28` | `24571076a4a54266eb0a5905baf54f8f143b243ebfa75b7c1b1a2e854d905acf` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/types.d.ts` | `24c8767ff56e8134c8578a78e5363b850c44a02e90ac36080787aa343f43d4b5` | `3f0c0876cf8a3fe64e92ddf30f9aabd761573ee8bfc16a25a17fed55ce10c3ba` |
| `@code-yeongyu/senpi/dist/core/extensions/types.d.ts` | `1d7142683ed9636c2add09e57d7511aa287d478331f5c4b65686186e09d444d7` | `de1e102a2c089de1301c7774d94745af09d0e706f0b1e3672317a5aec843a1ad` |
| `@code-yeongyu/senpi/dist/modes/rpc/connection-handler.js` | `39bc9c952b48ebe2903848acd62e117cde5da1d5ecb85f661211c31093c5ec2d` | `8baa2cf4139841e9dab09b2aa259c4c871d9da37df2ccbdd0cbe853efe8cc522` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-input-validation.js` | `1f40000b46a453957d56e3143c0b0c7274084c726795f4abc980287c8007c20f` | `6f273100ff7088593fd247b2e392ced3ee5d8dc52915942128fe0861e7edf3ed` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-session-state.js` | `270dfd11183a92adc6118c3cce1ccb0a774d37588d4b2b285b6003a9a4a2c360` | `93698fbc411792eee407bf3c4f071a9d850443afff311a74dd0f11c5a7932054` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-types.d.ts` | `efbbf500e99762ec80f9997918b8503e8eab744b68c76a054e933e73ac74f450` | `1786bc153211ca5992e8112b6da530d340a227a8073e0ed57e5b65c8c5654958` |
| `@earendil-works/pi-agent-core/dist/agent.d.ts` | `af6ade5767e8e4ee03e02f61a411e49908116308e43c2f9c88dc6951d2e83dae` | `2455a29e9012a1dc2b4a961cd903c2e3926539fc8a3727a15e6ce9d88c27b080` |
| `@earendil-works/pi-agent-core/dist/agent.js` | `f121bd1f4ed2ceadffa4c3b6ff8a3dca91e38f8e9a671eb2eddc96f7fc2291cd` | `e95efadcc2a0db8fb84a80c6318423b81a7487138044f017958e6f0a889a5a79` |
| `@earendil-works/pi-ai/dist/types.d.ts` | `9aadf90d4d891205c300497683b2421dc5c49def76b462017ece06056e5ef0ef` | `601ad2f2fa99857198a4fb7f9eb88166c3e59cefef26dbebb1df962487ef0391` |
| `omo-ai/bin/lib/package-paths.js` | `da57bd6016ab85a0f65f53cde53ca3b2e8606e2efc515bcb592d637c24401e67` | `5b04c53e97e45832793963762f2af6dfedff00fe28e46a8a87061d64cfd3afb9` |

## OMO 5.1.19 gateway port (0.7.0-beta.9)

Stock `~/.zigmini-gateway/omo/5.1.19` is OMO 5.1.19 / senpi 2026.10.10.
`buildPatched("5.1.19")` builds `5.1.19-zgw` from it with
`omo-5.1.19-gateway-port.manifest.json` (23 files in beta.9, 27 files from
beta.10 with `omo-5.1.19-required-question.patch`; original and patched
SHA-256 for each). The beta.9 switch activates this build only after release
verification and owner checkpoints; `5.1.10-zgw` is retained for rollback.

Why the nightly check blocked 5.1.17: no 5.1.17 manifest existed, so the check
tested the stock install. Stock 5.1.17 and stock 5.1.19 both fail the same four
contract tests: the three `provider-accounts` shared-auth tests and the
`ask_user_question` replay to a new connection.

- `omo-5.1.19-shared-auth.patch`: same content as the 5.1.10 patch; it applies
  unchanged. Still required: stock 5.1.19 fails the three shared-auth tests.
- `omo-5.1.19-question-permission.patch`: same content as the 5.1.10 patch.
  Still required: stock `internal-tools.js` still exempts `ask_user`,
  `request_user_input` and `ask_user_question` from permission checks.
- `omo-5.1.19-task7.patch`: the 5.1.10 patch fails on nine files. The port
  starts from the 5.1.12 port (`feat/omo-5112-rollout-09740f57`, `912c484`),
  which also maps `clientInputId` into upstream `clientMessageIdentity`.
  On 5.1.19 that port fails six hunks; they were moved by hand:
  - `connection-handler.js`: `select` and `input` keep upstream
    `dialogCall(opts)` (`toolCallId`) and add `nativePermission` / `required`.
  - `permission-system/prompt.js`: the dialog options keep the upstream
    tool-call identity and add `nativePermission`; the feedback input is
    `required: false`; a feedback denial returns its `choice`.
  - `permission-system/service.js`: reply and cascade replies carry
    `correlationId` and `source`; `permission-system/index.js` imports
    `randomUUID`.
  - `rpc-session-state.js` / `rpc-types.d.ts`: `clientInputIdentity`,
    `atomicQueuedResume` and `queueEpoch` next to upstream
    `pendingModelSwitch`.
  Still required: senpi 2026.10.10 has no `resume_queued_input`, `queueEpoch`,
  `atomicQueuedResume`, `clientInputIdentity` or `nativePermission`
  correlation, and the gateway uses all of them (`src/hub.ts`, `src/work.ts`,
  `src/decisions.ts`, `host/omo-bridge/bridge.ts`). Upstream
  `clientMessageId` and permission `toolCallId` are different contracts.

The launcher still selects `dist/cli.js`, as for 5.1.10.

Two gateway changes ship with this port; both also pass with 5.1.10-zgw:

- `src/work.ts`: senpi 2026.10.6 (#2567) publishes `agent_settled` with
  `reason: "session_closed"` before it seals a session closed or parked
  mid-turn. The work router no longer reconciles on that event; it read the
  closing session and got `get_entries: unknown_session`.
- `test/contract/session-reload.contract.test.ts`: senpi 2026.10.5 (#1960)
  adds `memory` heap sizes to `list_sessions` rows. The test compares the rows
  without that field.

The beta.9 release commit sets `test/contract/compat.json` to 5.1.19.
Before production switches, local tests must explicitly select the candidate
with `ZGW_OMO_BIN`; the `versions` contract test compares it with `compat.json`.
