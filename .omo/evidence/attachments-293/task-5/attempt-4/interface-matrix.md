# T5 attempt-4 접점과 수정 결과

모든 행의 승인 계획 SHA는 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`입니다.
기준 구현 commit은 `81416c5b95443ec17cdfd0f981e6b9312c04757b`입니다.
현재 미커밋 T5 source-set SHA는 `7038b3b9dcd7f85fa466b21a627993e14ca4b0f9b7761ef9779d944696695a8d`입니다.
각 파일 SHA와 이전 고정본 대비 차이는 `frozen-sources.json`과 `source-interface-delta.json`에 있습니다.

| 제공자 -> 소비자 | 경로/API/데이터 | 호환성, 충돌과 소유자 | 확인 사례와 남은 의존성 |
| --- | --- | --- | --- |
| 기존 builder -> T5 | `buildPatched(version, omoDir, patchDir)`; 고정 patch/manifest SHA | 호환. 기존 numeric revision 4는 새 물리 루트 내부 label뿐입니다. T5가 후보 입력만 소유합니다. 출시 manifest·compat·installer는 동일 SHA입니다. | `build.log`, `fingerprint.json`; 실제 29,692개 파일, 13개 링크, 전체 tree SHA |
| T4 준비 표현 -> T5 resolver | `DocumentRepresentation.coverage/nextCursor/payloadSha256`; `document-content.js:182-189` | E2-02 해결. 전체 준비 완료와 현재 전달 coverage를 분리합니다. normalized ready/RPC shape는 바꾸지 않았습니다. 준비 완료·실제 OCR 생성은 T4, 승인된 cursor 발급·조회는 T6입니다. | `contract-green.log` 17개 통과; `payload-probe.log` 두 페이지 원본의 첫 OCR 조각과 후속 text-only tool payload |
| T5 resolver -> 실제 공급자 어댑터 | `document-content.js:215-219`; rendered-image coverage와 실제 이미지 블록 | E2-01 해결. 0/1 이미지로 1/2 페이지를 주장하면 dispatch 전에 거절합니다. 2/2이면 실제 구독 HTTP에 이미지 2개를 전달합니다. T5 소유입니다. | `red.json`, `payloads.json`, `payload-probe.log`; 가짜 label만으로 성공시키지 않습니다. |
| T5 transcript -> 재개/교체/compaction | grant-bound reference, origin/input ID; 기존 Q18 | API 동일. 이번 resolver 변경 후보에서 실제 native queue·파일 transcript·compaction·session replacement 검사를 통과했습니다. OS process crash나 인증 secret rotation 증거로 확대하지 않습니다. | `contract-green.log`, `payloads.json`; actual runtime disposal/reopen와 provider payload만 입증 |
| 292 T4 primitive -> 293 T6 | `buildManagedCallProof/verifyManagedCall`; primitive commit `bc45299dddf0831916e558162f8c17d19d9d03f3` | 원본 provider-command13 영수증만 참조했습니다. T5는 구현·복사·실행하지 않았습니다. primitive 제공은 domain authorization 완료가 아닙니다. | T6의 live binding, nonce, grant/epoch/security-hold/release 및 cursor 검증이 남습니다. |

contract-repair의 `interfaces.md` SHA는
`4257bc6ea4293feba4e786ed8761ddf1ec075350e53872d8b3c17dfc6ffe83bf`로 이전 고정본과 같습니다.
T4/T6/Store/native source는 수정하지 않았습니다.

## 검증 범위와 제한

CONFIRMED: 기존 후보에서 E2 회귀 3개가 실패했습니다. 수정 후보에서는 계약 17개가 통과했습니다.
감시 7개와 새 seed `2819170730`의 실제 코드 변이 7개가 통과했고, 생존·동등 제외는 0개입니다.
감시 비율은 기존 포함 계약 17 + 감시 7 + mutation runner 1의 총 25개 중 28%입니다.

CONFIRMED: 전체 타입 gate는 한 번 실행했습니다. T5 진단은 없지만
`src/attachments/host-selector.ts(295,17): error TS2532: Object is possibly 'undefined'.`
때문에 exit 1입니다. 다른 lane의 파일은 수정하거나 오류를 억제하지 않았습니다.
LSP는 기존 TypeScript 7.0.2의 tsserver.js 부재로 실행할 수 없었습니다.

CONFIRMED: 긴 계약 로그는 도구가 앞부분을 버려 11-51행만 회수됐습니다.
그 실행의 pre-resource 원문과 큰 OCR 본문은 보존하지 못했습니다. 이 누락은 숨기지 않습니다.
성공한 동일 입력 검사는 반복하지 않았습니다. 다른 두 페이지 입력을 사용하는
`payload-probe.ts`에서 작은 정확한 본문과 완전한 pre/post 자원 증거를 별도로 보존했습니다.

CONFIRMED: 실제 전송은 로컬 HTTP/SDK fixture이며 모델 답변만 scripted입니다.
실제 PDFKit/Vision 품질, T6 cursor 권한 검사, 292 managed authentication, Claude SDK 내부 HTTP,
실제 모델 의미 이해는 증명하지 않았습니다. 유료/설정된 공급자 호출은 0개입니다.

소스 자체 검토: 문서 resolver는 227 pure lines입니다. 수정은 경계 검증에 한정했습니다.
기존 계약 진입점은 255 pure lines이며 새 회귀는 별도 owned helper로 분리해 import 한 줄만 추가했습니다.
커밋·merge·push·버전 예약·설치·운영 접근은 없습니다. 임시 root 3개는 소유 경로를 출력한 뒤 Trash로 옮겼습니다.
이 문서는 생산자 증거이며 독립 확인을 대신하지 않습니다.
