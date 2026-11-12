# T1 문서 기록 근거

CONFIRMED: 2026-11-05에 T1의 fixture·시험 증분만 기록했습니다. 에이전트 협업 제품 기능은 아직 구현 중이며, T1에서 구현했다고 주장하지 않습니다.

## 변경

- `CHANGELOG.md`의 `Unreleased`에 기준선 검증과 격리 fixture의 목적, 사용자 영향(후속 협업 작업을 위한 준비), 호환성 변경 없음을 기록했습니다.
- `docs/patch-notes-next.md`에 improvement 292를 추가했습니다. 별도 canonical worktree에서도 292번 항목을 찾지 못해, 기존 상세 문구를 복원할 수 없었습니다. 새 번호는 예약하지 않았고 292를 그대로 사용했습니다.
- 버그 295는 기존 항목과 상태를 그대로 두었으며 수정하지 않았습니다. 버전 번호도 바꾸지 않았습니다.

## 근거

- `baseline.json`: 상태 `CONFIRMED`, T1 기준 SHA `1bffaf35f943a911d27ce7fc2e18887b58bd4f55`, 비교된 제품 경로 변경 없음, 알려진 미해결 항목 295.
- `fixture.log`: contract 3개와 unit 5개 통과, typecheck 실행 성공. Happy 경로에서 WS ready 및 agent 생성과 실제 등록 callback 실행을 확인했고, 명시 open 거절 오류도 관찰했습니다.
- `cleanup.json`: 모든 fixture gateway/tool process 종료, listener/socket 정리, 소유 임시 root 휴지통 이동을 확인했습니다.
- `commands.json` 및 `upstream-receipt.json`: 기존 전체 gate 및 보안 검사 증거를 재사용했습니다. 이 문서 작업에서 test:all을 재실행하지 않았습니다.

T1의 실제 변경은 시험 fixture와 그 검증입니다. Store/router/API 또는 협업 도구 구현, native OMO/provider 실행, 버그 295 수정은 포함되지 않습니다. 문서 변경은 prose-only이며 검증은 읽기와 diff 대조로 제한합니다.
