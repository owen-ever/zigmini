# T5 접점과 검증 경계

참조 승인 계획 SHA256:
`0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
기준 구현 commit: `81416c5b95443ec17cdfd0f981e6b9312c04757b`.
이번 구현 commit은 없습니다. 정확한 소스 식별자는 `frozen-sources.json`,
후보 식별자는 `done-claim.json`의 manifest 및 전체 트리 SHA256입니다.
이 문서는 생산자 인계이며 독립 승인 영수증이 아닙니다.

| 제공자 / 소비자 | 경로·API·이벤트·데이터 | 호환·충돌·수정 소유자 | 검증 사례와 남은 의존성 |
| --- | --- | --- | --- |
| 기존 builder / T5 | `buildPatched(version, omoDir, patchDir)`, baseline revision 4 | 두 경로를 명시한 물리적 격리입니다. released manifest·patches·compat·installer는 변경하지 않았습니다. | 고정 original/patched hash 검사와 후보 전체 트리 fingerprint. 배포 등록은 하지 않았습니다. |
| T1·contract-repair / T5 | `documentContent`, `documentReference`, `documentRpc`, `documentHistory`, ready owner metadata | 공유 fixture를 수정하지 않았습니다. contract-repair의 초기 상태·native cursor 변경과 분리했습니다. `contract-repair/interfaces.md`는 ready/document shape의 동일성을 보고합니다. | 실제 native RPC 검증, durable queue, transcript, input ID, 명시적 capability. 초기 상태 DTO는 T5 입력이 아닙니다. |
| T4 / T5·T6 | 원본 SHA, 준비 표현 SHA, content/coverage/cursor | **충돌 해결:** T4 `representationSha256`은 준비 텍스트의 정확한 바이트 SHA입니다. T5는 이를 보존하며 자체 JSON 검사를 `payloadSha256`으로 분리했습니다. 변경 소유자는 T5이고 공유 native schema는 바꾸지 않았습니다. | 충돌을 기존 후보에서 실패로 재현했습니다. 별도 계약 시험이 reader digest 보존을 검사합니다. T6가 native scalar cursor를 권한에 결합한 opaque cursor로 변환해야 합니다. |
| T6·292 T4 / native session | `AgentSession.setDocumentResolver`, 현재 session/input ID, 원래 input ID, grant reference | SDK의 trusted resolver 연결 접점입니다. T5는 HMAC·nonce·managed session 발급 또는 Gateway 등록 코드를 만들지 않았습니다. | callback 요청 상관관계와 unavailable/revoked 처리만 증명합니다. T6 등록, 실제 grant/read-release 재검사와 292 managed-call 인증은 아직 결합하지 않았습니다. |
| native RPC·queue / transcript·compaction | grant-bound reference, owner metadata, client input IDs, checkpoint `documentHistory` | base64는 입장 시 검사 후 영속 기록에서 제거합니다. 원래 메시지 출처를 checkpoint에 남깁니다. | 실제 CLI runtime과 RPC handler, 영속 파일 재개, queued input 소비, 중복 재전송 거절, 실제 compaction 뒤 재개, 새 native session ID로 `append_session_entry` replay, 회수 label. 인증 secret 회전의 증거는 아닙니다. |
| 실제 provider adapters / loopback HTTP fixture | OpenAI `input_file`, Anthropic `document`, ChatGPT page `input_image`, OCR `input_text` | public route와 subscription route를 구분합니다. PDF를 image MIME으로 보내지 않습니다. | 실제 HTTP body와 해시·바이트 수를 기록합니다. model 응답만 scripted이며 유료·설정된 provider 호출은 0건입니다. 실제 model 이해는 미검증입니다. |
| Claude subscription adapter / SDK fixture | 실제 SDK query의 text/image prompt, cold seed | document-marked page images는 기존 8-image elision을 적용하지 않습니다. 요청을 다시 구성하고 같은 document query를 중복 dispatch하지 않습니다. | 실제 adapter와 prompt 변환을 실행하고 SDK 응답만 scripted로 제공합니다. SDK 내부 HTTP framing 또는 실제 계정 인증의 증거가 아닙니다. |
| T5 / 292·294 | 292 참조 구현 `2d2afe7982f4a0330c55122601ca2008baeae889`; 문서 출처와 grant ID | 292 managed-call 최초 구현 소유권을 유지합니다. 294 구현을 추가하지 않았습니다. | J06/J07 인증·권한 결합과 최종 Gateway 채널 시험은 후속 소유자의 검증입니다. 이 후보 통과로 완료 처리하지 않습니다. |

## 분리한 증거

- native runtime: 실제 파일·queue·RPC·compaction·재개입니다.
- provider payload: loopback HTTP 또는 명시한 SDK prompt 경계입니다.
- page/OCR: 준비된 합성 표현을 engine 입력으로 사용한 변환 시험입니다.
  PDFKit·Vision의 생성 품질과 실제 스캔 인식은 T4 증거가 필요합니다.
- typed revoke/unavailable: trusted resolver 응답에 대한 engine 처리입니다.
  실제 Gateway Store의 회수 선형화나 292 인증 성공을 뜻하지 않습니다.

`run.ts`의 TS4104는 mutable argv 복사로 고쳤습니다. contract-repair는 이
파일을 수정하지 않았고 그 이후의 T5 타입 검사 결과를 재사용합니다.
이 문서의 참조 hash·명령·자원·정리 영수증은 같은 폴더의 JSON에 연결합니다.
