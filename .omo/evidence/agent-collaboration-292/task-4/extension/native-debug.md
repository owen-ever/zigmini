# 실제 writer 수락 정지 조사

2026-11-08. Bun1.4.2, 지원 SDK, 격리 scripted provider만 사용했다.
13:22:24Z 시작한 native command는 자식 상한90초에서 exit143이었다.
원인 확정 전 상태를 완료로 처리하지 않는다. root Trash exit0, 원문 bash_4 보존.

가설:

1. SDK 내부에서 fixture provider assertion이 error message로 바뀌고 settle 대기가
   남는다. 구별 증거: 정확한 phase와 별도 fatal promise를 부모 실행에 전달한다.
2. 실제 writer/snapshot 또는 read-helper barrier가 도달하지 않는다.
   구별 증거: 각 pre-registered gate에 이름 있는 bounded await를 둔다.
3. 새로운 실제 입력이 pending UI/permission 또는 stale active-tool 상태에서 멈춘다.
   구별 증거: role/round/native step과 마지막 toolResult frame을 기록한다.

수정 범위는 test fixture의 실패 전파와 이름 있는 signal timeout이다.
제품 코드를 추측으로 바꾸거나 시간 상한을 늘리지 않는다.
새 임시 서버/디버거를 띄우지 않는다. 정상 수락 뒤에도 bounded failure propagation은
시험의 무한 대기를 막으므로 유지하고, 임시 phase console trace는 제거한다.

관측 결과: 실제 write, multi-edit, legacy prepare edit, read가 모두 반환했고
path/foreign-lock probe도 반환했다. `expect(read).rejects.toThrow()` 뒤의
helper-entered 관찰로 넘어가지 않았다. Bun의 matcher는 Matchers를 반환하는
동기 경로다. 보류된 Promise에 matcher를 먼저 붙여 abort/release 실행을 막았다.
fixture의 두 사전 등록 거절 검사를 비차단 `node:assert/strict.rejects` Promise로
바꾸고 기존 barrier의 abort/release 뒤 await하도록 수정했다.
제품 정책이나 시간 상한은 바꾸지 않았다. 임시 phase trace는 제거했다.
