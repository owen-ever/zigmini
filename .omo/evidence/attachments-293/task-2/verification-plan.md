# T2 verification plan

Status: in progress; no independent confirmation.

- Runtime: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`.
- Scope: only the assigned Store/types, unit/guards/mutation, store fixtures and this evidence directory.
- Baseline: all 10 `wave1/baseline.json` files match their frozen SHA256.
- Reference: 292 commit `2d2afe7982f4a0330c55122601ca2008baeae889`; its `task-2/verification.md` and `finalization.json` are read-only. Current Store SHA256 `f49e3ae750c956be45383a48ce4d15a251758a5df62e9b860efc450aafdca6e0` matches the confirmed Store. Types SHA256 `4d27722d16394c2d94663b75c8ddac643ebf4d12dfb1ad1b413b3ec78b9085d2`.
- Execution plan: `~/Developer/zigmini-gateway-wt/exec-attachments-441e6fd3/.omo/plans/local-file-attachment-57e12875.md`, approved source SHA256 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
- Required unit command: clean environment, heavy test slot, bounded `bun test test/unit/attachment-store.test.ts`. Deterministic initial red precedes source implementation.
- Runtime proof: actual isolated Store/SQLite rows/events; same request and ordered-payload conflicts; message data/images/references retained; real-original hash checks; rollback at message/pending/grant/submission boundaries; independent writer barriers; closed/reopened database and crash boundaries; stale job/epoch/revocation/tombstone and malformed inputs.
- Mutation: separate clean heavy mutation command; bounded fresh-seed actual source mutations; unmutated control and at least 20% observed surveillance cases; survivors fail.
- Types: language server cannot initialize because installed TypeScript 7.0.2 has no `tsserver.js`. Use the existing `bun run typecheck`; no package or editor configuration changes.
- Existing behavior: preserve `acceptMainUser` and pending intent semantics. Existing tests were read first. Their `rmSync` cleanup conflicts with this task's Trash-only constraint, so the new real Store tests cover full message/pending, close/reopen and migration preservation without editing or skipping those legacy test files.
- Resource handling: tests own ordinary temp roots, close all SQLite connections, stop/reap writer children and move exact owned roots to macOS Trash. Commands capture memory/disk before/after. No production home enumeration or claim of production equality.
- Boundaries: no fake 292/294 success adapter, no lifecycle counter, no managed-call implementation. Mandatory synchronous eligibility providers run on this Store connection. Runtime authentication, physical selection/preparation and later integrations remain their respective tasks.

## 실제 검증에서 바뀐 범위

- 승인 후 원본 손상 시 preparation/discard를 다시 열 수 있는 결함, extra DTO 필드, direct re-selection, bound preparation 불변성은 `boundary-red.log`와 `boundary2-red.log`에서 먼저 실패했습니다. 원인 수정 뒤 같은 실제 Store 시험이 통과했습니다.
- 인코딩 선택을 재시작 뒤 복원할 수 없는 저장 누락은 `encoding-red.log`에서 재현했습니다. 선택 인코딩을 durable column에 보존하고 현재 worker descriptor로 반환합니다.
- `src/hub.ts:897-898`은 non-agent 대화도 새 conversation ID로 만듭니다. recipient ID와 conversation ID를 같다고 요구한 오류는 `main-scope-red.log`에서 재현했습니다. 현재 원장 provider가 recipient ID를 검증하며 두 ID를 합치지 않습니다.
- 초기 `red.log`의 홈 경로는 apply_patch로 `~` 처리했습니다. 실패 내용·개수·종료 코드는 바꾸지 않았습니다. 두 초기 tail-based 감시는 종료/정리했고 이후 감시는 유한 sentinel 명령으로 완료했습니다.
- 최종 실행은 `accepted-unit.log`와 `accepted-mutation.log`입니다. 전체 타입 검사의 고정 T1 오류 및 조기 attachmentStatus DTO 모순은 `interface-matrix.md`의 정확한 의존성으로 남겼습니다.
