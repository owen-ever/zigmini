# 선택기 독립 판정: needs-fix

CONFIRMED: T3 구현은 전달되지 않았습니다. `src/attachments/host-selector.ts`,
`host/document-reader/main.swift`, `host/document-reader/HostSelector.swift`와
지정 단위·네이티브 시험 파일이 모두 없습니다. 생산자의 `blocked-prerequisite`
기록을 완료로 처리하지 않았습니다 (`selector-inventory.log:1-12`).

CONFIRMED: 두 지정 명령을 clean heavy test 슬롯에서 각각 한 번 실행했습니다.
둘 다 시험 파일 일치 0개로 exit 1입니다. 실제 시험 body와 native helper는
실행되지 않았습니다 (`selector-execution.log:34-57`).

## 남은 결함

- SELECTOR-F1: C1/C2 picker, descriptor-safe copy와 seal 구현이 없습니다.
- SELECTOR-F2: Q08 실제 ancestor/leaf 교체 장벽, outside bytes 0,
  immutable original SHA, 같은 operation의 원래 retry receipt가 미검증입니다.
  선택기 소스·시험이 없어 새 seed 코드 변이도 실행하지 못했습니다.
  watcher 비율은 0/0이므로 null이며 20% 충족으로 세지 않습니다.
- SELECTOR-F3: 현재 `Protocol.swift` 해시
  `a91b50b0ceb077fc6e18aa00b9744da9c02dfbe69b58e1d4431d2aa02d52d8b3`의
  독립 판정은 `needs-fix`입니다. 기존 `PROTOCOL-C11-F1`의 부분 textRange
  byte-accounting 결함이 선행 조건을 막습니다 (`protocol.json:121-154`).
  이는 selector 권한 우회를 관찰했다는 뜻이 아닙니다.

## 증거와 경계

실제 환경은 `chatgpt-subscription / gpt-6-astra`, Bun `1.4.2`입니다.
기준 HEAD는 `81416c5b95443ec17cdfd0f981e6b9312c04757b`이며 작업트리는 원래
dirty 상태였습니다. 승인 계획 SHA는
`0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`입니다.
선택기 DoneClaim, 프로토콜과 관련 fixture 등 14개 파일의 전후 해시는 같습니다.
정확한 명령·exit·hash·기준 대응·공격 유형별 미검증 사유는 `selector.json`에 있습니다.

두 실행 세션은 종료됐습니다. 소유 임시 루트와 native helper를 만들지 않아
Trash 이동은 없습니다. 생산자 소스, 공유 계약, root ledger, 다른 작업트리는
수정하지 않았습니다. 운영 접근, 모델 의미 호출, 보호 컨테이너 생성은 없습니다.

부모는 공유 프로토콜 수정·독립 승인 후 원래 T3 구현을 재개해야 합니다.
참조 접점은 `../../contract-repair/interfaces.md`, 이 검증의 접점표는
`selector.json`의 `interfaceMatrix`입니다. 해결한 소스 충돌은 없으며,
실제 selector/native/변이 수락 조건이 모두 남아 있습니다.
