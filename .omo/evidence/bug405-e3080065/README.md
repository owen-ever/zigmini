# 버그 405 수정 증거 (작업 e3080065)

모든 시험은 heavy test 슬롯(`bun run heavy test -- …`)과 깨끗한 환경(`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG`)에서 돌렸습니다. 원본 로그는 커밋하지 않았습니다(`~/Documents/zigmini-output/tmp/bug405-e3080065/`).

## 1. 고치기 전 (확인됨, 2026-11-26 KST)

- 트리: origin/dev `07d0de4d`의 깨끗한 임시 worktree. 실행 전 `git status --short`에는 새 검사 스크립트 사본 `?? scripts/tree-check.ts` 한 줄만 있었습니다.
- 명령: `bun scripts/tree-check.ts sh -c 'bun test ./test/contract/agent-collaboration-read-engine.contract.test.ts && bun test ./test/contract/attachment-flow.contract.test.ts -t "Q01 holds"'`
- 결과:
  - 두 시험은 통과했습니다(`F3 … 1 pass`, `Q01 holds on a real isolated gateway 1 pass`).
  - 새 검사는 종료 코드 1로 실패하고 두 경로를 출력했습니다.
    - `TREE_CHECK changed .omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl before=clean after=.M`
    - `TREE_CHECK changed .omo/evidence/attachments-293/runtime/model-logs/host-selector-1PQnU2-ocr.json before=clean after=??`
    - `TREE_CHECK result changed=2`
  - 실행 뒤 `git status --short`: ` M …/gaps/read/f3-receipts.jsonl`, `?? .omo/evidence/attachments-293/runtime/model-logs/`.

## 2. 고친 뒤 (확인됨, 같은 명령과 순서)

- 트리: 이 작업 worktree(커밋 전 변경 13개 경로).
- 결과: 두 시험 통과, `TREE_CHECK result clean`, 종료 코드 0. 실행 전과 뒤의 `git status --short`가 같습니다.
- 새 단위 시험: `bun test ./test/unit/tree-check.test.ts ./test/unit/test-split.test.ts` 13 pass, 0 fail.

## 3. QA 모드 (확인됨)

- 명령: 위 두 시험을 `ZGW_TEST_EVIDENCE_DIR=<임시 QA 폴더>`로 돌림(저장소 검사로 감쌈).
- 결과: 두 시험 통과, `TREE_CHECK result clean`, 종료 코드 0.
- QA 폴더에 `f3-receipts.jsonl`(5줄, 첫 줄 `step: peer_read_held`)과 `model-logs/host-selector-<임의 6자>-ocr.json`이 생겼습니다. 두 파일에 홈 절대경로는 0건입니다.
- 첫 QA 실행은 증거로 쓰지 않았습니다. 실행 도중 이 README를 같은 worktree에 써서, 검사가 이 파일을 `before=clean after=??`로 잡고 종료 코드 1을 냈기 때문입니다. 검사가 시험 밖의 변경도 잡는다는 뜻이며, 같은 명령을 한 번 다시 돌린 결과가 위 내용입니다.

## 4. 뮤테이션 (확인됨)

- 명령: heavy mutation 슬롯 안에서 `bun test ./test/mutation/tree-check.test.ts`(새 무작위 시드). `bun run test:mutation`은 옛 공용 잠금을 잡아서(버그 446) 쓰지 않았습니다.
- 결과: 시드 `1615607914`, 후보 38개 중 16개, 16개 모두 잡힘, 살아남은 변이 0, 제외 목록 없음.
- 증거: `.omo/evidence/mutation/2026-11-25T225241.548Z-tree-check-seed1615607914.json`.
- 새 시험 7개 중 6개가 뮤테이션 감시 시험입니다(기준 20% 이상).

## 5. 이어받기 (작업 665a4559)

- 작업 e3080065는 08:06 KST에 Git 보안검사 질문을 기다리다 멈췄습니다. 작업 665a4559가 같은 브랜치와 worktree를 이어받았습니다.
- 커밋되지 않은 merge(be3494b7, CHANGELOG 충돌 해결: 두 줄 모두 유지)를 검토해 그대로 커밋했고, 최신 origin/dev(3f3cff00)를 합쳤습니다.
- 위 1~4의 증거는 같은 코드(`scripts/tree-check.ts`, 두 시험 파일과 픽스처는 dev 머지로 바뀌지 않음)에서 만든 것이라 다시 만들지 않았습니다.
- e3080065의 첫 test:all(c9122a11)은 unit 공유 묶음의 `engine-compaction-original-claude`가 공용 시험 엔진 캐시 문제(버그 449)로 실패했습니다. 같은 실행에서 `TREE_CHECK result clean`이었습니다.
