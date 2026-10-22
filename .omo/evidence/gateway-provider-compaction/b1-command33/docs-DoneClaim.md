# B1 documentation phase - DoneClaim

Owner path: `~/Developer/zigmini-gateway-compaction-784504a7-notices`, branch `docs/compaction-idle-784504a7`, base `745e120`. No commit.

## Changed paths (6 files, 6 insertions, 4 deletions)

- `docs/manual.md` / `docs/manual.ko.md` (compaction paragraph): appended after the background-preparation sentence.
  - EN: "Applying a prepared summary while the session is idle doesn't ask you to wait either, so it adds no chat notice. A manual summary keeps its start and terminal notices."
  - KO: "세션이 유휴 상태일 때 준비된 요약을 적용하는 경우에도 기다리라고 안내하지 않으므로 채팅 안내를 추가하지 않습니다. 직접 실행한 요약은 시작 안내와 종료 안내를 그대로 표시합니다."
- `docs/operator.md` / `docs/operator.ko.md` ("Summary model and recovery", blocking-notice paragraph): appended after the speculative-preparation sentence.
  - EN: "Applying a prepared summary while the session is idle keeps its nonblocking origin through the start and end events, so it stores and sends no user-wait notice. Manual and actual blocking summaries keep their start and terminal notices and the per-request duplicate protection."
  - KO: same meaning (비차단 출처 유지, 사용자 대기 안내 저장·전송 없음, 직접 실행·실제 차단 요약의 시작·종료 안내와 요청별 중복 방지 유지).
- `docs/patch-notes-next.md` existing bug 177: one new bullet "B1 교정(명령 33, 진행 중)" before "B1 근거". It states the intended correction, allocation of `5.1.35-zgw.7`, preservation of `.6`, the first `REJECT` review and earlier evidence, no passing `.7` build/runtime/live/full record yet, `.6` live evidence reusable only within source-equivalence scope and not relabeled as `.7` execution, status 수정·검증 중, no dev integration. Existing bullets unchanged.
- `CHANGELOG.md` `## Unreleased`: one new top entry for the doc update with the same boundaries.

Unchanged: cross-provider selection, failure preservation, settings precedence text; no other bug numbers, patch README/manifest, source, tests or versions.

## Verification

- `git --no-pager diff --check` in owner path: exit 0, no output.
- `git status --short`: only the six files above plus this untracked handoff directory.
- Semantic parity: EN/KO pairs checked by reading; the same three claims (idle apply no wait notice, nonblocking origin for operator, manual/blocking notices and dedupe kept).
- Pure prose: no tests or heavy commands run.

## Boundaries

The docs describe the corrected target behavior. They do not claim the engine fix, `.7` package, runtime, live provider, full test or mutation checks passed. Those belong to the parent and other owners. No owned runtime resources were created.
