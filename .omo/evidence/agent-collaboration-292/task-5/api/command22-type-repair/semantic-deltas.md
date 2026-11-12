# 수리의 실행 영향과 증거 재사용

CONFIRMED: 실제 수정은5개 파일이다. 수리 전39개 관측 입력과 비교했고 다른
입력 변경은 없다. 이전 task-5 증거29개를 보존한다.

| 파일 | 수리 | 실제 실행 영향 |
| --- | --- | --- |
| src/agent/collaboration-session.ts:23 | reject 변수 자체에 `(code:string)=>never` 명시 | 타입 전용. 조건/throw/403/실행 순서 변경 없음 |
| test/fixtures/agent-collaboration-api.ts:99 | execute의 id:string 선언 | 타입 전용. randomUUID 기본값과 임의 native ID 전달이 그대로다 |
| host/omo-bridge/agent-collaboration-files.ts:14-25,152 | read 전용 옵션을 두 factory와 helper가 공유 | 타입 전용. read는 access/readFile 및 선택적 MIME detector, write/edit는 기존 쓰기 옵션 유지 |
| src/agent/collaboration.ts:208 | new Uint8Array(bytes)로 Response body 생성 | 실제 할당/복사 변경. grant를 읽은 bytes view만 복사하며 byte offset 밖 backing buffer를 보내지 않음 |
| test/unit/agent-collaboration-files.guards.ts:25-66 | kind와 options를 결합한 union | fixture 실행 구조 변경. 같은 read/write/edit 호출·gate·abort 순서를 유지하며 기존8개 회귀를 재실행 |

타입 전용3개 파일의 이전/이후 전체 소스를 Bun1.4.2 Transpiler(ts, target=bun)로
각각 변환하여 JS 문자열이 완전히 같음을 확인했다. host 파일의 이전 전체 소스는
정확한 타입 hunk의 역변환으로 복원했고, 먼저 이전 고정 SHA256과 일치를 확인했다.
나머지2개는 편집 전 읽은 원문을 사용했다. 새 SDK 동작을 추정한 주장이 아니다.

## 기존 control fixture

`test/fixtures/agent-control.ts`는 편집하지 않았다. 원 SHA256은
`b8bc86a9b88f7790b9dcccc94ad9f50b436be6d9a2bf79ae619352b358d45edb`.
그 createReadOnlyTools가 넘기는 실제 읽기 옵션을 SDK 선언이 이제 정확히 받는다.
fake read/write/edit 정의, 실제 edit replacement, file writes, shutdown은 그대로다.
따라서 기존64개 control/extension 성공 중 변경된 files guard8개만 새로 실행한다.
나머지56개는 이전 source/runtime 증거를 재사용하며 같은64개 전체를 반복하지 않는다.

## 목록 endpoint

기존 `combined/command22-verification.json`의 endpoint1 pass/0 fail,
17 assertions를 재사용한다. 실제 contract 소스를 읽었다.
대상 호출은 /api/agents 생성·삭제와 /internal/agent-list 목록·bearer·method 검사다.
이번 변경은 constructor/startup/list 라우팅에 실행되는 hunk가 아니다:

- main.ts/Hub/AgentApi/list 모듈과 endpoint/harness/package/config는 불변이다.
- session 및 host SDK 타입 수정의 출력 JS는 동일하다.
- 유일한 제품 실행 변경은 artifact raw GET의 Response bytes 복사다.
- API unit fixture와 file guard는 목록 endpoint에 import되지 않는다.

따라서 목록 endpoint를 다시 실행하지 않는다. 목록 unit/mutation도 수행하지 않는다.
타입 검사는 전체 tree에 대해 새로 수행하며, 이후 결합 검증자는 이 동일 입력의
통과 증거를 감사한다. B3 owner와 293/294 공동 포트는 이번 수리로 해결되지 않는다.
