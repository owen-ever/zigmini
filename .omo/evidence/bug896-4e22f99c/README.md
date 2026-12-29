# 버그 896 수정의 확인 기록 (작업 4e22f99c)

기준: origin/dev `711d277d4`에서 만든 `fix/cleanup-scan-896-4e22f99c`. 시각은 KST입니다.

## 고치기 전에 실패한 테스트

고치지 않은 소스에서 새 테스트와 바꾼 테스트를 돌린 결과입니다.

### 정리 검사 (130 통과, 22 실패)

- guard (unmutated) engine: bug896-clean-reports-an-act-that-kept-its-item-as-kept-not-failed
- guard (unmutated) collectors: bug896-act-of-one-agent-file-reads-only-that-file
- guard (unmutated) collectors: gc-collector-lists-sized-candidates-inside-the-root-off-protected-folders
- guard (unmutated) collectors: gc-collector-act-moves-paths-through-remove-and-signals-daemons
- guard (unmutated) collectors: bug896-act-asks-the-rule-again-and-touches-nothing-when-it-no-longer-holds
- an operator clean re-judges: a backup that is no longer a candidate is kept by act, a picked one goes to the trash
- an rpc daemon whose verdict changed before the act is kept and not signalled
- bug 896: a scan of db-backup reads its inputs as often for 30 candidates as for 3
- bug 896: a scan of agent-trash reads its inputs as often for 30 candidates as for 3
- bug 896: a scan of omo-version reads its inputs as often for 30 candidates as for 3
- bug 896: a scan of update-file reads its inputs as often for 30 candidates as for 3
- bug 896: a scan of temp-dir reads its inputs as often for 30 candidates as for 3
- bug 896: a scan of rpc-daemon reads its inputs as often for 30 candidates as for 3
- bug 896: a scan of agent-file-trash reads its inputs as often for 30 candidates as for 3
- bug 896: a scan of agent-drafts reads its inputs as often for 30 candidates as for 3
- bug 896: a temp folder that a process opened after the scan is not moved by act
- bug 896: an automatic scan sends no signal when the daemon took a client or went away after find
- bug 896: an automatic scan signals the pids the daemon has now, not the ones find recorded
- guard (unmutated): temp-dirs-old-unused-and-named-by-no-process
- guard (unmutated): bug896-each-rule-weighs-only-the-asked-target-and-keeps-its-ranking
- guard (unmutated): bug896-lsof-names-become-the-direct-children-in-use
- guard (unmutated): bug896-one-lsof-run-answers-for-the-folder-and-a-failed-one-answers-nothing

### 점검 명령 (86 통과, 7 실패)

- guard (unmutated): the-cleanup-candidate-count-appears-only-when-the-cleanup-hook-exists
- guard (unmutated): the-last-line-names-unchecked-cleanup-lines-unless-something-is-bad
- guard (unmutated): an-error-status-an-unreadable-answer-and-no-connection-each-give-their-own-reason
- guard (unmutated): a-timeout-is-reported-as-the-60-second-limit
- doctor reads per-role housekeeping counts from one GET /api/housekeeping?trigger=doctor
- doctor prints one info line per housekeeping role
- zigmini doctor shows the gateway's candidate count, also from an async source

### 웹 (26 통과, 4 실패)

- gc-web guard: bug 896: calls while the list request is under way send nothing and end with its answer, after one checking line
- gc-web guard: bug 896: once a list request ended the next call sends a new one, and a request with no result draws the failure line
- gc-web guard: bug 896: the waiting state reads as the checking line with no rows and no error, in the language of the page
- bug 896: however often Settings is opened, app.js has one list request under way

"bug 896: a clean reports a temp folder opened after its list was built as kept and leaves it"는 고치기 전에도 통과했습니다. 옛 `judge`가 하던 확인을 잃지 않는지 보는 테스트입니다.

## 고친 뒤

- 합친 트리에서 `tsc --noEmit` 통과, 관련 테스트 30개 파일 658 통과, 0 실패(2026-12-29 23:44).
- 격리된 게이트웨이의 측정: `doctor-after.jsonl`, `web-after.jsonl`. 홈, 포트(19835), launchd 접두사, Bun 폴더, `$TMPDIR`을 운영과 나눴습니다. 8일 지난 폴더 44개를 두었습니다.
- 고치기 전의 값은 작업 350aeeff가 같은 방법으로 잰 값입니다: 폴더 44개에서 doctor 60.1초, 두 줄 빠짐. 폴더 20개에서 웹의 "정리" 30.6초.
- "결과를 받지 못하는 경우"는 `lsof`를 멈춰 두는 껍데기와 게이트웨이 강제 종료로 만들었습니다.
- 격리된 게이트웨이에는 launchd 서비스, 브리지, 엔진이 없어서 doctor의 마지막 줄은 "이상: ..."입니다. "이상은 없지만 확인하지 못한 항목이 있습니다: ..."는 단위 테스트(`the-last-line-names-unchecked-cleanup-lines-unless-something-is-bad`)로만 확인했습니다.

## 뮤테이션 테스트

`bun run heavy mutation --clean-env -- bun run test:mutation`(인자 없음, 바뀐 줄을 감시하는 시험 17개 파일, 새 무작위 시드). 기준 줄 5,060곳을 모두 찾았습니다.

- **첫 실행(2026-12-30 00:22, 커밋 `4f360a45f`): 실패.** 16개 파일은 통과했고 `gc.test.ts`(시드 80495058)가 실패했습니다. 살아남은 변이가 아니라, 변이를 넣지 않은 기준 실행이 새 테스트 하나에서 실패했습니다. 그 테스트는 `process.env.PATH`를 바꿔 가짜 `lsof`를 쓰게 했는데, `bun test` 밖에서는 바꾼 값이 자식 프로세스에 전해지지 않습니다(작은 스크립트로 재현). `openIn`이 `lsof` 실행을 인자로 받게 고쳤습니다. 제품의 동작은 같습니다.
- **두 번째 실행(2026-12-30 00:35): 통과.** 17개 파일 통과, 실패 0, 살아남은 변이 0. 자세한 기록은 `../mutation/2026-12-29T1535*`, `../mutation/2026-12-29T1536*`입니다(파일 이름의 시각은 UTC).

| 시험 파일 | 시드 | 잡은 변이 |
| --- | --- | --- |
| `access-restart.test.ts` | 275841385 | 20/20 |
| `agent-collaboration-f3.test.ts` | 645446912 | 모두(시험의 자체 형식) |
| `agent-collaboration-notice.test.ts` | 2960534700 | 5/5 |
| `bridge-plist-sync.test.ts` | 190826024 | 20/20 |
| `cli-access.test.ts` | 497677792 | 20/20 |
| `cli-doctor.test.ts` | 1989011783 | 20/20 |
| `default-font-web.test.ts` | 1501720470 | 20/20 |
| `doctor-active-slot.test.ts` | 1564399126 | 6/6 |
| `gc-web.test.ts` | 1076727311 | 16/16 |
| `gc.test.ts` | 29950686 | 20/20 |
| `housekeeping-auto-clean.test.ts` | 1803627752 | 20/20 |
| `housekeeping-collectors.test.ts` | 1589182195 | 20/20 |
| `housekeeping-engine.test.ts` | 419168399 | 20/20 |
| `onboarding-server.test.ts` | 634016046 | 24/24 |
| `settings-text.test.ts` | 1491003462 | 8/8 |
| `setup-wizard.test.ts` | 432196481 | 24/24 |
| `voice-install.test.ts` | 1632313580 | 16/16 |

새 테스트 25개 가운데 12개(48%)가 뮤테이션 감시 테스트입니다.
