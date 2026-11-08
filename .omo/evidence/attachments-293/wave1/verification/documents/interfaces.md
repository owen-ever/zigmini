# 문서 검증 접점표

공통 승인 계획 SHA256: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
구현 commit은 없으며 HEAD는 `81416c5b95443ec17cdfd0f981e6b9312c04757b`입니다.

| 제공자 -> 소비자 | 정확한 구현 SHA256 | 경로/API/데이터 | 호환 판정 및 수정 소유자 | 검증 사례/남은 의존성 |
| --- | --- | --- | --- | --- |
| T4 text -> T6 | 9f4e53bebfd0e69ede98794da2151b19bf49c5d2928d77a632aa17087d661923 | prepareText/readPreparedText; bytes, digest, scalar cursor | UTF text 부분 확인; T4 수정 소유 | focused.log, probe.log; legacy decode 미구현, 외부 권한/CAS는 T6 |
| shared protocol -> T4 native | b3147a71f3e8748f19a93ffeeb06f1e982cdd7686b1cf1a0ec3f272c0a0b18a5 | Protocol.swift request/frame/continuation | 현재 hash confirmed 미제공; contract-repair 소유 | 기존 판정은 a91b50b0ceb077fc6e18aa00b9744da9c02dfbe69b58e1d4431d2aa02d52d8b3 대상; 부모가 조율 |
| T4 native -> T6/T10 | 없음(ENOENT) | document-reader.ts, DocumentRead.swift; PDF/legacy/OCR | 미구현; T4 소유 | Q03/Q09/Q13/Q14 미충족; 제품 격리와 packaging은 T4/T10 |
| T4 표현 -> 292/294 | prepare.ts의 위 SHA만 존재 | scoped document 표현 재사용 | 결합 승인 아님; 각 원래 lane 소유 | managed grant/정책/transfer는 미검증; 별도 authority를 만들지 않음 |

해결한 소스 충돌은 0건입니다. 검증자는 producer source를 수정하지 않았습니다.
