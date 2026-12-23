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
| 첫 수정(커밋 aab109ab4) | 69 | 0 |
| 둘째 수정까지(끝난 세션의 옛 번호, 가드 1개 추가) | 70 | 0 |

고치기 전에 실패한 10개:

- 새 시험 7개: `bug714-the-same-host-id-on-two-generations-stays-two-sessions`, `bug714-a-listed-id-the-active-generation-already-uses-is-another-session`, `bug714-a-history-read-names-the-last-pages-leaf-and-reads-an-entry-appended-during-the-walk-once`, `bug714-a-collaboration-call-check-reads-from-the-leaf-back-to-the-last-user-message-only`, `bug 714: a lost cursor on a history over the engine's one-answer bound rebuilds in pages`, `bug 714: an entry appended while the pages of a rebuild are read is stored once, after the others`, `bug 714: a since read whose new entries are over the bound reads in pages and does not rebuild`.
- 기대값을 고친 기존 시험 3개: 가짜 엔진이 진짜 엔진처럼 `rpc-N`을 주게 바꾼 가드 2개(`promote-needs-…`, `a-down-active-generation-…`)와 읽기 인자에 `maxBytes`가 붙는 장부 시험 1개.

## 둘째 수정: 끝난 세션의 옛 번호

작업 704112bc가 첫 수정(aab109ab4)의 빈틈을 알렸습니다. 옛 엔진의 세션이 닫히면 라우터가 그 번호를 잊었고, 새 엔진이 같은 번호를 다른 세션에 주면 옛 번호로 온 늦은 지시가 그 세션으로 갔습니다.

가드 `bug714-a-late-command-for-an-ended-session-never-reaches-the-other-generations-session`이 이것을 재현합니다. 새 가드 파일을 커밋 aab109ab4의 `src`에 얹으면 26 통과, 3 실패입니다(이 가드, 끝난 세대의 별칭 거절을 더한 가드, 기대값을 고친 기존 가드 1개). 둘째 수정 뒤에는 29개가 모두 통과합니다.

## 셋째 수정: 보내기 직전의 번호 확인과 음성 요약

작업 704112bc의 실제 호출 기록에서, 허브의 글 보내기가 기다리는 사이 세션이 닫혀도 처음 번호로 보내는 것이 확인됐습니다.

- `bug 714: a message whose session ends while its send waits is not sent to the old number; recovery sends it once`(`test/unit/ledger.test.ts`): 앞 커밋(aab109ab4)의 `src`에서는 옛 번호 `rpc-1`로 글이 나가서 실패합니다. 고친 뒤에는 옛 번호로 0번, 복구 뒤 새 번호 `rpc-2`로 정확히 1번 나갑니다. 복구를 한 번 더 불러도 다시 나가지 않습니다.
- `bug 714: a worker session that an update ended is forgotten and the summary is asked once on a fresh one`(`test/unit/speech-summary.test.ts`): 앞 커밋에서는 거절이 그대로 올라와 실패합니다.
- 글 보내기 순서를 바꾼 영향 확인: 허브·협업·보내기 방식·첨부·작업·세대 단위 시험 66개 파일 1,131개가 모두 통과했습니다.

## 새 시험과 뮤테이션 감시

새 시험은 10개입니다. 그 가운데 가드 5개(50%)가 뮤테이션 감시입니다(`test/mutation/runtime-generations.test.ts`, `test/mutation/session-entries.test.ts`). 감시 대상에 `target`, `known`(`src/omo/generations.ts`), `readHistory`(`src/omo/session-entries.ts`), `collaborationBranch`(`src/agent/collaboration-session.ts`)를 더했습니다.

## 같은 재현에서 나오지 않은 것

가짜 엔진 재현은 main의 확장 요청이 다른 엔진으로 가는 것까지 보입니다. 진짜 엔진이 그 요청에 `Unknown extension RPC request: zgw.attachment_input`으로 답하는지는 재현하지 못했습니다. 그래서 그 오류와 `collaboration_native_unavailable`의 원인은 "모름"입니다.
