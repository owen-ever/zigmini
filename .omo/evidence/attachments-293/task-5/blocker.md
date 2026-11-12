# T5 후보 식별자 승인 경계

상태: **BLOCKED, 구현 완료 아님**. 날짜: 2026-11-06.
실제 실행 환경: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`.
작업트리: `~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3`.

## 확인한 사실

- CONFIRMED: `src/engine/compat.json:2-4`의 기준은 OMO `5.1.51`, senpi `2026.10.27-1`, thread schema `10`이다.
- CONFIRMED: `host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json:3-10`은 revision `4`와 후보 `5.1.51-zgw.4`를 지정한다. manifest SHA256은 `317ce1e220ea1d89a95c9bfd948c858d29491658e04667a2676e839edfd4f8f9`이다.
- CONFIRMED: `src/engine/install.ts:101-106`은 `omoDir`로 격리 루트를 받는다. 그러나 출력의 마지막 경로 요소는 `engineBuildId(version, manifest.revision)`으로만 정한다. manifest의 `candidate` 문자열은 여기서 사용하지 않는다.
- CONFIRMED: `src/engine/build-id.ts:2-9`는 양의 정수 revision만 허용한다. revision 1은 `<version>-zgw`, 나머지는 `<version>-zgw.<revision>`이다. 별도의 미출하 후보 ID 인수는 없다.
- CONFIRMED: `host/omo-check/check.ts:193-196`도 같은 빌더를 호출한다. 이 경로에는 다른 후보 이름을 지정하는 기능이 없다.
- CONFIRMED: `src/engine/install.ts:107-129`는 기존 대상이 있으면 patched hash를 검증하고, 없으면 stock 검증, 복사, 순서대로 패치 적용, 최종 hash 검증 후 대상으로 rename한다. 기존 후보 hash 검사를 우회하지 않았다.
- CONFIRMED: 읽기 전용 eval에서 실제 `engineBuildId("5.1.51", 4)`는 `5.1.51-zgw.4`를 반환했다. 문자열 revision `attachments-293-task-5`는 `engine_revision_invalid`를 발생시켰다. 이 확인은 빌드·계약 시험·네이티브 RPC 시험이 아니다.

## 멈춘 이유와 필요한 결정

현재 지시는 엔진 버전/revision 예약을 금지하고, 빌더에 더 넓은 변경이 필요하면 보고하도록 정한다. 기존 불변 후보 이름에 다른 바이트를 배정하지 않는 원칙도 유지해야 한다. 빌더는 물리적 격리는 지원하지만, 이 두 조건을 함께 만족하는 별도 미출하 후보 식별자는 지원하지 않는다.

새 숫자 revision을 임의로 선택하지 않았다. `5.1.51-zgw.4`라는 기존 식별자에 문서 패치 바이트를 다시 배정하지 않았다. manifest의 표시용 `candidate` 문자열만 바꾸거나, 빌더 바깥에서 복사·rename하는 우회도 하지 않았다.

부모 작업의 결정이 필요한 최소 변경은 **기존 release revision과 분리된 명시적 격리 후보 식별자 지원**이다. 검토 대상은 `src/engine/install.ts`의 출력 대상 선택과 `src/engine/build-id.ts`의 식별자 계약, 관련 기존 빌더 시험이다. 이 파일들은 T5의 허용 쓰기 경로 밖이다. 대안은 별도 승인된 새 엔진 revision이지만, 이번 작업에서는 번호를 선택하거나 예약하지 않는다.

이 차단은 파일시스템 쓰기 불가나 기존 빌더 결함 주장이 아니다. 허용된 출력 식별자에 관한 승인 경계이다. 부모 작업이 기존 revision 이름의 별도 격리 재사용을 명시적으로 허용한다면 이 판단을 다시 적용할 수 있으나, 그 허용을 현재 지시에서 추정하지 않았다.

## 완료한 읽기와 미검증 범위

CONFIRMED: 전체 실행 계획, wave1 규칙, 작업트리 AGENTS, 지정 Bun 스킬, TypeScript 규칙을 읽었다. 현행 compat/manifest/빌더, 기존 `agent-control-native.contract.test.ts`, `maintenance-native.contract.test.ts`, `test/contract/harness.ts`, T1 `attachment-contract.test.ts` 및 동결 문서 wire 계약을 읽었다. T1의 스키마 시험을 실제 엔진 수락 증거로 취급하지 않았다.

현재 primary 문서는 OpenAI File inputs와 Anthropic PDF support, 공식 Anthropic TypeScript SDK의 `DocumentBlockParam`을 조회했다. 이는 문서 조사이며 실제 공급자 입력 성공 증거가 아니다.

- `https://developers.openai.com/api/docs/guides/file-inputs`
- `https://platform.claude.com/docs/en/build-with-claude/pdf-support`
- `https://github.com/anthropics/anthropic-sdk-typescript/blob/main/src/resources/messages/messages.ts`

아직 문서 패치·manifest 변경·실제 엔진 계약 시험·후보 빌드는 없다. 따라서 candidate source/build SHA256은 `null`이다. 아래 항목을 통과했다고 주장하지 않는다.

- 네이티브 managed RPC, user normalization, 영속 queue와 transcript의 문서 보존.
- 공개 API의 native PDF outbound payload와 구독 text/image, text-only OCR 표현.
- grant-bound blob reference 재해석, 철회/소실 typed label, input ID와 provenance 보존.
- 완전 직렬화한 request/base64/history/context 한도, 불확실 consumed 요청의 재전송 방지.
- Q18 재시작·cold seed·compaction·공급자 변경·rotation·replay.
- 잘못된 MIME/authority/옛 RPC/capability 거절 및 실제 코드 변이 감시.

`bun test test/contract/attachment-engine.contract.test.ts`는 실행하지 않았다. 해당 시험 파일은 아직 없으며 승인된 후보 식별자 결정 전이다. 새 시험을 추가하지 않았으므로 20% 변이 비율을 달성했다고 주장하지 않는다. 인증과 grant를 가짜 성공으로 대체하지 않았다.

증거 JSON 작성 뒤 자동 LSP 진단은 `Command not found: biome`으로 실행되지 않았다. 이 증거 작성만을 위해 의존성이나 전역 도구를 설치하지 않았다.

## 접점과 정리

참조 계획 SHA256: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
참조 receipt: `~/Developer/zigmini-gateway-wt/exec-attachments-441e6fd3/.omo/evidence/attachments-293/preparation/interface-matrix.md`.
292의 참조 구현 `2d2afe7982f4a0330c55122601ca2008baeae889`는 이번 작업에서 import하거나 실행하지 않았다. managed-call 최초 구현과 인증 통합 증거는 계속 292 T4 소유이다. 294는 design-only이다.

| 참조 계획 / 구현 | 제공자 / 소비자 | 경로·계약 | 호환·충돌·소유자 | 검증 |
| --- | --- | --- | --- | --- |
| 293 승인 계획 / 후보 없음 | engine builder / T5 | `src/engine/install.ts`, `src/engine/build-id.ts`, 미출하 후보 식별자 | 승인 경계 차단. 부모 작업이 변경 범위를 결정한다. | 실제 build ID 함수만 확인, 후보 미빌드 |
| 293 승인 계획 / T1 동결 wire | T1 / T5·T6 | DocumentContent, documentReference, documentRpc, documentHistory | 스키마는 읽었고 수정하지 않았다. 구현 호환은 미검증이다. | 실제 RPC·queue·adapter 시험 미실행 |
| 292 계획 `d1f4fca9afe86c98703d4deb0826aecc22c9679651b5a3189f7de56f8ad2a73a` / runtime 구현 미확인 | 292 T4 / T5·T6 | `src/agent/managed-call.ts`, `host/omo-bridge/managed-call.ts` | 첫 구현은 292 T4. 별도 HMAC·인증 helper를 만들지 않았다. | J06/J07 인증 통합 미검증 |

생성한 프로세스·서버·임시 실행 홈·컨테이너는 없다. Trash 정리 대상도 없다. 운영 홈/DB/설정은 열지 않았고, 운영 전후 파일 동등성은 측정하지 않았다. 소스·manifest·버전·다른 작업의 파일은 변경하지 않았다. 이번 작성물은 이 보고서와 `done-claim.json`뿐이며 독립 확인 전이다.
