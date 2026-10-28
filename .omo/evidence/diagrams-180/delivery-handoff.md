# Diagram delivery handoff

## 결과

- 기준: `origin/dev` `55fd077a29e5084f84123f5c6cd498918d93a984`.
- 작업 트리: `~/Developer/zigmini-diagrams-78cbbf36`, `feat/chat-diagrams-180`.
- `test/contract/diagrams.contract.test.ts`: **18 pass, 0 fail, 110 assertions**, 8.87초.
- 같은 실행에서 `bun run typecheck`도 종료 코드 0입니다.
- 고정 `scripts/secret-scan.ts --pack .omo/evidence/diagrams-180/delivery-scan-files.txt`:
  새 소스·증거 9개, secret 0, personal 0, skipped 0, 종료 코드 0입니다.
- 테스트와 QA CLI의 gateway/native 정리가 모두 통과했습니다.
  heavy 실행 전후 여유 디스크는 46GiB였습니다. fseventsd CPU는 0.8%/1.5%,
  가장 큰 Bun RSS는 약 2.21GiB/1.76GiB였습니다. 다른 작업의 프로세스는 건드리지 않았습니다.
- 운영 전송 코드, 엔진, 의존성, 버전은 변경하지 않았습니다.
- 브라우저와 Android의 실제 그림·선택·복사 UI 검사는 부모 작업 담당입니다.
  이 계약은 실제 HTTP/WS 전송, 원문과 인증 경계를 검사합니다.

## 파일과 확인한 경계

- `test/fixtures/diagram-data.ts`: flow, branching/merge/disconnected root, malformed,
  unfinished, unsupported version, cyclic, hostile plain labels, mixed text/code/table/local image.
- `test/fixtures/diagram-model.ts`: loopback OpenAI-compatible SSE provider.
  첫 조각을 보낸 뒤 명시적 release까지 나머지 본문과 종료 프레임을 보내지 않습니다.
  Promise 신호를 사용합니다. 고정 sleep이나 폴링은 없습니다.
- `test/fixtures/diagram-server.ts`: 기존 `startInboxServer`를 사용하는 재사용 QA 서버.
- `test/fixtures/diagram-delivery-guards.ts`, `diagram-mutation.ts`: 실제 참조 소스에 대한 로컬 변이 검사.
- `test/contract/diagrams.contract.test.ts`: native assistant 원문 -> 실제 bridge/RPC ->
  gateway -> web WS와 등록된 app WS의 같은 메시지 식별자와 원문을 비교합니다.
  모든 8개 원문을 history, 재접속, gateway 재시작 뒤 다시 비교합니다.
  hostile 원문 참조가 native provider 입력과 저장 이력에 그대로 남는지도 확인합니다.
- 미등록 app의 HTTP/WS/이미지 접근, 다른 대화 참조, 별도 gateway에서의 device credential
  재사용을 거부합니다. 동시에 살아 있는 별도 gateway의 이력에는 diagram 원문이 없습니다.
  두 gateway의 DB와 native home도 다릅니다.
- 별도 CLI 사례가 readiness URL, fixture 목록, Origin 거부, SIGTERM 종료 코드 0,
  `DIAGRAM_QA_CLEANED`, 하위 프로세스 파이프 종료를 확인했습니다.
- 성공 응답은 DB에 미리 넣거나 RPC로 주입하지 않습니다. 다른 대화의 거부용 메시지와
  local PNG만 gateway 시작 전에 준비합니다.

## 계약 재실행

```sh
cd ~/Developer/zigmini-diagrams-78cbbf36
env -u ZIGMINI_HOME -u ZGW_HOME \
  ZGW_OMO_BIN=/tmp/zgw-tps-4e82ccb4/omo/5.1.35-zgw.8/node_modules/.bin/omo \
  bun run heavy test -- bun test test/contract/diagrams.contract.test.ts
```

명시적 `.8` 실경로와 upstream CLI 버전 `5.1.35`를 모두 확인합니다.
CLI는 패치 접미사를 출력하지 않습니다. 엔진을 수정하거나 교체하지 않습니다.
각 gateway는 임시 home, DB, 모델 설정과 loopback provider만 사용합니다.
실제 provider나 유료 API를 호출하지 않습니다.

## 부모 작업의 실제 클라이언트 QA

```sh
cd ~/Developer/zigmini-diagrams-78cbbf36
env -u ZIGMINI_HOME -u ZGW_HOME \
  ZGW_OMO_BIN=/tmp/zgw-tps-4e82ccb4/omo/5.1.35-zgw.8/node_modules/.bin/omo \
  ZGW_DIAGRAM_CONTROL_PORT=19080 \
  bun run heavy test -- bun test/fixtures/diagram-server.ts
```

서버는 `DIAGRAM_QA_READY`와 JSON을 한 줄로 출력합니다.
JSON의 `webUrl`, `appUrl`, `controlUrl`은 모두 loopback입니다.
control port는 `0`(OS 배정, 기본값) 또는 `19080`~`19099`만 허용합니다.
기존 앱 등록 화면은 격리된 app 주소를 사용합니다.
소유 emulator 연결은 부모의 기존 enrollment/capture harness를 사용합니다.
실제 폰 설정이나 설치를 바꾸지 않습니다. 등록 credential은 출력하거나 증거에 저장하지 않습니다.

아래 `CONTROL`에는 readiness의 `controlUrl`을 사용합니다.
제어는 loopback HTTP에서만 허용합니다. Origin이 있는 요청은 403입니다.
`/fixtures`는 원문 비교에 쓸 전체 목록입니다. 이 목록 자체는 응답을 seed하지 않습니다.

```sh
CONTROL=http://127.0.0.1:19080
curl --fail --max-time 10 "$CONTROL/fixtures"
curl --fail --max-time 10 -H 'Content-Type: application/json' \
  -d '{"id":"qa-flow","fixture":"flow"}' "$CONTROL/arm"
```

1. `webUrl`의 실제 대화 입력란에서 `DIAGRAM flow`를 보냅니다.
2. 연결된 웹과 앱에서 미완성 fence가 원문으로 남는지 확인합니다.
3. 다음 entered 신호를 받습니다. 신호는 부분 SSE가 provider에서 전송되었음을 뜻합니다.
   실제 클라이언트의 부분 메시지 도착도 별도로 확인합니다.
4. release를 보낸 뒤 완성 그림, source foldout, 선택과 복사를 확인합니다.

```sh
curl --fail --max-time 65 "$CONTROL/entered/qa-flow"
curl --fail --max-time 10 -H 'Content-Type: application/json' \
  -d '{}' "$CONTROL/release/qa-flow"
```

나머지 fixture도 고유한 `id`로 arm하고 `DIAGRAM <fixture>`를 실제 입력란에서 보냅니다.
사용 가능한 이름은 `flow`, `branching`, `malformed`, `unfinished`, `unsupported`,
`cyclic`, `hostile`, `mixed`입니다. `unfinished`는 release 뒤에도 미완성 원문입니다.
`mixed`의 이미지는 기존 `/api/media/diagram-pixel.png` 경로의 local PNG입니다.
diagram 필드의 HTML, Markdown, URL 모양은 모두 비실행 plain text입니다.

참조 QA는 원래 답변을 실제 UI에서 선택합니다. 다음과 같이 응답을 arm한 뒤
참조와 함께 `DIAGRAM reference`를 보냅니다. entered/explicit release 절차는 같습니다.

```sh
curl --fail --max-time 10 -H 'Content-Type: application/json' \
  -d '{"id":"qa-reference","fixture":"flow","prompt":"DIAGRAM reference"}' "$CONTROL/arm"
curl --fail --max-time 10 "$CONTROL/captures"
```

`/captures`는 임시 메모리의 synthetic provider 입력입니다.
참조 snapshot의 `text`를 `/fixtures`의 원문과 비교할 수 있습니다.
`GET /state`는 각 gate의 상태입니다. 같은 gate id는 재사용하지 않습니다.
arm은 가장 최근 user 입력에 지정 prompt가 있는 실제 요청만 소비합니다.
별도 auxiliary 요청은 arm을 소비하지 않습니다.
arm하지 않은 engine 요청에는 합성 `DIAGRAM_FIXTURE_IDLE`만 응답합니다.
기존 lifecycle에서 별도 assistant 항목이 발생해도 대상 그림의 원문과 혼합하지 않습니다.

```sh
curl --fail --max-time 65 -H 'Content-Type: application/json' -d '{}' "$CONTROL/restart"
curl --fail --max-time 10 -H 'Content-Type: application/json' -d '{}' "$CONTROL/release-all"
```

`/restart`는 같은 DB/native host를 둔 채 gateway만 재시작합니다.
실제 클라이언트를 다시 연결하고 source와 reference를 확인합니다.
`/release-all`은 실패 시 gate를 취소하는 정리용입니다. 성공 검증은 개별 `/release/<id>`를 씁니다.
`SIGINT`/`SIGTERM` 또는 `POST /shutdown`으로 서버를 종료합니다.
30분 자동 종료 상한도 있습니다. 종료 시 gate, gateway, bridge, native 자식과 임시 경로를 정리하고
`DIAGRAM_QA_CLEANED`를 출력합니다. 로그에 이 문구가 있어도 종료 코드가 0인지 함께 확인합니다.
부모 작업이 연 브라우저 탭과 emulator는 부모가 정리합니다.

## 변이 검사

최초 인계는 새 계약 18개 중 4개(22.2%)가 실제 변이에 참여한다고 기록했지만,
독립 검토 M20은 첫 실패 종료 때문에 실제 참여가 3/18개였음을 확인했습니다.
최초 seed와 REJECT는 보존합니다. 부모가 도식 전용 실행만 고쳐 공통 실행기의
기존 `only` 선택자로 4개 가드를 각각 실행하게 했습니다. 새 시드 `2127636664`의
변이 4개에서 가드 16회 실행과 고유 사례 4개(22.2%)를 확인했습니다.
`delivery-mutation-m20.json`이 보정된 근거입니다. 입력 무작위화가 아닙니다.
4개 변이, 변이당 10초, 전체 실행 예산 60초입니다.
unmutated control이 먼저 통과해야 하며 survivor가 하나라도 있으면 실패합니다.
기본 테스트나 CI에는 변이를 추가하지 않았습니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME \
  bun run heavy mutation -- bun test/fixtures/diagram-mutation.ts
```

기본 seed는 실행마다 새로 생성하고 stdout에 seed, 대상 행, before/after, verdict를 출력합니다.
재현 시 같은 명령에 `ZGW_MUTATION_SEED=<출력된 seed>`를 지정합니다.
최종 seed와 변이 결과는 `delivery-mutation.md`에 기록합니다.

## 첫 실패와 수정

- 첫 타입 검사에서 BlobPart의 typed-array buffer 타입 불일치를 확인했습니다.
  SSE encoder 반환 타입을 명시해 수정했습니다.
- 첫 엔진 검사에서 CLI의 upstream 버전과 `.8` 패치 식별자를 혼동했습니다.
  실경로와 CLI 버전을 분리했습니다.
- 초기 전송 검사는 한 대화의 서로 다른 assistant 항목을 합쳐 비교했습니다.
  관측된 별도 `DIAGRAM_FIXTURE_IDLE` 항목 때문에 실패했습니다.
  각 실제 `itemId`의 부분/완성 원문을 비교하고 그 final 순번 뒤의 완료 이벤트를 기다리도록 수정했습니다.
  기존 source 보존·앱 동일성·native 원문 assertion은 유지합니다.
- local 이미지의 최초 경로가 `/media`여서 404였습니다. 기존 `/api/media` 경로로 수정했습니다.
- LSP는 기존 TypeScript 7 패키지의 `tsserver.js` 부재로 시작하지 못합니다.
  저장소의 실제 `bun run typecheck`로 검사했습니다. LSP 설정이나 의존성은 바꾸지 않았습니다.
- 범위 밖 bugs 184/185/168/166, 운영 배포, 엔진 교체와 실제 클라이언트 시각 검사는 수행하지 않았습니다.
