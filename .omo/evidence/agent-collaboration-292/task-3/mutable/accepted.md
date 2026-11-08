# T3 mutable 로컬 확정 인계

CONFIRMED, 2026-11-08. 독립 승인된 소스·시험은 변경하지 않았다.
상태는 로컬 구성요소 승인이다. 전체 T3/T4 수락은 false다.
실제 커밋과 보안검사 결과는 커밋 뒤 미스테이징 `finalization.json`에 기록한다.

## 현재 고정본

- 기준: `06a07dfdd83c15c9cac6e3d85d670daf3b4dcee7`.
- 브랜치: `feat/collaboration292-mutable-core-5b22e7fc`.
- 최종 소스·시험: `attempt-b1/inputs.json`의 변경 후 해시와 보존 입력.
- 현재 DoneClaim: `attempt-b1/DoneClaim.md`. 독립 승인 추가 영수증: `reviews.md`.
- 기존 `DoneClaim.md`, `inputs.json`, `interfaces.md`는 거절 시점 고정본이다.
  그 과거 상태를 현재 완료로 읽지 않는다. B1 수리 전후와 실패는 그대로 보존한다.
- 이번 실제 eval: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6.1-sol`.
  별도 모델/API 호출, 계정·pin·기본값 변경, 재위임은 없다.

## 정확한 API 인계

`readWithIdentity(parts)`는 `{bytes, identity}`를 반환한다.
소비자는 `dev/ino/size/mtimeNs/ctimeNs/ancestry` 전체를 보존한다.
`write({segments, bytes, expectedIdentity?, beforeMutation})`는 void다.
stale edit는 `file_changed` 409다. `beforeMutation`은 첫 mkdir/create/truncate
이전에 동기적으로 한 번 호출하며 거절 오류는 원 객체로 전파한다.
생성자 root stat와 chain 등록 전 ancestor stat 실패에서 취득 fd를 닫는다.
기존 immutable publish/read/trash와 Darwin/Linux ABI는 유지한다.
공개 endpoint/schema/version은 바꾸지 않는다.

마지막 검사와 syscall 사이 비협조 외부 writer에 대한 OS CAS는 아니다.
진행 중 I/O 실패 또는 syscall 뒤 취소의 rollback을 보장하지 않는다.
등록 SDK queue, 실제 writer/snapshot 직렬화, freeze/drain과 전체 acceptance는
T4·부모 담당이다. 이 인계로 그 수락을 대신하지 않는다.

## 재사용한 증거

`attempt-b1/execution.md`의 직접35, 기존76(합계111), 타입0, Ubuntu B1 4건과
`execution.md`의 기존 Ubuntu31을 재사용한다.
최종 mutation은 seed318590292, assertion kill11, survivor0, 감시11/36이다.
기존 소스·시험을 재실행하지 않았다. 원시 발췌는 `raw/`,
원본 전체 위치·해시·정확한 선택 구간은 `source-map.json`이다.
소유 root8개와 이전11개·dependency 링크 정리 근거도 보존한다.

## 접점표

각 행의 P는 계획 `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a`,
B는 경계 `9364bd28e5474ff16a13313695bbbf2f7e01d92421399fd55666eb99abb0ac18`,
C는 소비 계약 `33df13e4f5f0e90b9696a830df78d269bc37e1716b23ceded29a0187d24cc3c2`,
I는 core `080c706386bf13e6ad375bb4c0e8416082a4270300dcecd253512227a789c8ad`다.

| 계획·구현 | 제공자 -> 소비자 | 경로/API/데이터 | 호환·충돌·수정 소유자 | 검증·남은 의존성 |
| --- | --- | --- | --- | --- |
| P/B/C/I, base06a07df | T3 mutable -> T4 native writer | file-core readWithIdentity/write, bytes와 전체 identity | 계약 호환. B1 fd 오류 소유권은 생산자가 해결 | 직접35, Ubuntu4+이전31, 변이11. 실제 registered writer 연결은 T4 담당 |
| P/B/C/I, base06a07df | T3 core -> artifacts/API/snapshot 소비자 | 기존 read/publish/trash, immutable bytes | 기존 계약 유지. 다른 작업 파일 수정 없음 | 기존76. snapshot/freeze/drain 통합과 fullT3/fullT4는 부모·T4 담당 |
