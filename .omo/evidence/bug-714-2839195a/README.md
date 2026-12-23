# 버그 714 증거 (작업 2839195a)

무중단 업데이트 중 두 엔진의 세션 번호가 겹쳐 main의 명령이 다른 세션으로 간 버그입니다. 설명은 `docs/patch-notes-next.md`의 714번에 있습니다.

## 운영 기록에서 확인한 것 (2026-12-23 KST, 이 맥)

운영 DB와 세션 내용은 읽지 않았습니다. `gateway.log`의 영수증과 세션 파일의 크기만 봤습니다.

| 시각 | 기록 | 뜻 |
| --- | --- | --- |
| 18:45:35 | 옛 엔진이 main 세션 파일에 `rpc-22`를 줌(줄 134928) | main은 옛 엔진에 있음 |
| 18:45:53 | 새 엔진이 한 작업 세션 파일에 `rpc-22`를 줌(줄 134939) | 같은 번호, 다른 세션 |
| 18:46:10 | `omo history cursor lost (main, …)` 첫 번째 | main의 읽기가 새 엔진으로 감 |
| 18:49:05 뒤 | 커서 분실 8번, 48MiB 거절 6번 | 전체 읽기가 98MB 작업 세션을 읽으려 함 |
| 18:54:58 | 게이트웨이가 다시 켜짐. main은 새 엔진에서 `rpc-325`를 받음 | 그 뒤 같은 오류 0번 |

세션 파일 크기: main 22.6MB, 새 엔진의 `rpc-22` 작업 세션 98.0MB.

## 재현: 고치기 전 실패, 고친 뒤 통과

고치기 전 코드는 `origin/dev` 925037c84의 `src`입니다. 새 시험 파일을 그 위에 얹어 같은 명령으로 돌렸습니다.

명령: `bun test test/unit/runtime-generations.test.ts test/unit/session-entries.test.ts test/unit/ledger.test.ts`

| 코드 | 통과 | 실패 |
| --- | --- | --- |
| 고치기 전(`origin/dev` 925037c84) | 59 | 10 |
| 고친 뒤(이 브랜치) | 69 | 0 |

고치기 전에 실패한 10개:

- 새 시험 7개: `bug714-the-same-host-id-on-two-generations-stays-two-sessions`, `bug714-a-listed-id-the-active-generation-already-uses-is-another-session`, `bug714-a-history-read-names-the-last-pages-leaf-and-reads-an-entry-appended-during-the-walk-once`, `bug714-a-collaboration-call-check-reads-from-the-leaf-back-to-the-last-user-message-only`, `bug 714: a lost cursor on a history over the engine's one-answer bound rebuilds in pages`, `bug 714: an entry appended while the pages of a rebuild are read is stored once, after the others`, `bug 714: a since read whose new entries are over the bound reads in pages and does not rebuild`.
- 기대값을 고친 기존 시험 3개: 가짜 엔진이 진짜 엔진처럼 `rpc-N`을 주게 바꾼 가드 2개(`promote-needs-…`, `a-down-active-generation-…`)와 읽기 인자에 `maxBytes`가 붙는 장부 시험 1개.

## 새 시험과 뮤테이션 감시

새 시험은 7개입니다. 그 가운데 가드 4개(57%)가 뮤테이션 감시입니다(`test/mutation/runtime-generations.test.ts`, `test/mutation/session-entries.test.ts`). 감시 대상에 `known`, `hostRecord`(`src/omo/generations.ts`), `readHistory`(`src/omo/session-entries.ts`), `collaborationBranch`(`src/agent/collaboration-session.ts`)를 더했습니다.

## 같은 재현에서 나오지 않은 것

가짜 엔진 재현은 main의 확장 요청이 다른 엔진으로 가는 것까지 보입니다. 진짜 엔진이 그 요청에 `Unknown extension RPC request: zgw.attachment_input`으로 답하는지는 재현하지 못했습니다. 그래서 그 오류와 `collaboration_native_unavailable`의 원인은 "모름"입니다.
