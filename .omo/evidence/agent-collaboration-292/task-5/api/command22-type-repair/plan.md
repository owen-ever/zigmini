# Command22 타입 수리

CONFIRMED: 실제 eval은 chatgpt-subscription/gpt-6-astra다.
기존 combined/command22-verification.json 및 command22-typecheck.raw.log를 읽었다.
기존39개 관측 입력과 현재 파일의 hash가 모두 일치한다. 이전 task-5 증거29개도
수리 전 hash로 보존한다. 기존8개 진단/exit1을 RED로 사용하며 중복 실행하지 않는다.
기존 DoneClaim/source-final/raw 결과는 덮어쓰지 않는다.

## 확인한 원인과 수정 범위

1. collaboration-session.ts의 reject는 arrow 반환만 never로 표기되고 변수의
   callable type은 추론됐다. callable 변수에 명시 never 서명을 주어 실제 throw
   경로를 compiler가 좁히게 한다. 검사 조건·예외·순서는 그대로다.
2. collaboration.ts의 Buffer<ArrayBufferLike>와 Response BodyInit의 backing
   buffer 계약이 다르다. new Uint8Array(bytes)로 정확한 view bytes를 복사한다.
   buffer 전체 backing allocation을 노출하거나 cast하지 않는다.
3. api fixture execute의 기본 randomUUID() 때문에 인수가 UUID template으로
   추론됐다. 선언부 id:string을 명시한다. fixed-call/fixed-read/native-1은 유지한다.
4. 실제 설치 SDK read.d.ts:24-44 및 tools/index.d.ts:27-40에서 read operations는
   readFile/access와 선택적인 MIME detector다. writeFile/mkdir가 필요하지 않다.
   자체 NativeFileSdk 선언에서 read 옵션을 분리하고 두 read factory가 공유한다.
   write/edit 옵션의 쓰기 요구는 유지한다.
5. files guard의 공유 definition factory는 read/write의 옵션을 같은 타입으로
   받았다. kind와 옵션을 결합한 union으로 좁힌다. 실제 read/write/edit 및
   beforeWrite/readGate/abort 코드는 유지한다. 그 파일의 기존8개 사례를 실행한다.
   agent-control fixture는 선언 수정만으로 해결되면 편집하지 않는다.

예정 제품·시험 변경은 위5개 파일뿐이다. Store/types/core/common auth, list,
installed SDK, 전역 설정, owner/293/294는 수정하지 않는다. assertion·테스트 수·
기존 mutation watcher10개와 historical seed는 유지한다.

## 검증 계획

실행자는 기존 API writer다. 현재 작업트리에서 기존 runT5 wrapper를 재사용한다.
env -i에 실제 HOME/PATH/USER/LOGNAME/SHELL을 전달하고, 무거운 명령은 기존 heavy
슬롯 안 resource-observed.sh로 감싼다. 시험 HOME/ZIGMINI_HOME/ZGW_HOME/cache는
새 mktemp root로 격리한다. 각 명령은210초 alarm, 완료 monitor, 실제 PRE/POST,
exit 및 소유 root Trash 영수증을 남긴다. 설치된 고정 SDK만 읽는다.

- `bun run typecheck`: 전체 tsc --noEmit exit0, 진단0. 실제 실패 원문과 연결.
- `bun test test/unit/agent-collaboration-api.test.ts test/contract/agent-collaboration-api.contract.test.ts`:
  기존32개 통과. 실제 native proof 및 raw bytes SHA/길이, nonce/retry/grant 검증 유지.
- `bun test test/unit/agent-collaboration-extension.test.ts -t 'file boundary|read-only context'`:
  변경된 file fixture의 기존8개 read/write/edit/abort/retire 사례 통과.
- `bun run test:mutation agent-collaboration-api`: 새 random seed, 기존10 watcher,
  control exit0, assertion kill10, survivor0, ratio>=20%. 제외·약화·새 테스트 없음.

agent-control fixture와 그 runtime 입력은 type-only 선언 수정이면 기존64개 중
미영향 사례를 재사용한다. 실제 목록 endpoint의 create/list/delete/auth 경로는
collaboration bind나 artifact raw GET를 호출하지 않는다. main/Hub/list/routes/
harness 입력은 변경하지 않으므로 endpoint1 pass/17 assertions를 재사용한다.
실제 수정이 이 의존 관계를 바꾸면 영향 검사만 다시 정한다.

LSP는 workspace TypeScript7.0.2에 tsserver.js가 없어 실패했다. 설치하지 않는다.
실제 전체 tsc를 검증자가 아닌 이 writer가 수행한다. full test:all/보안검사/
list unit·mutation/커밋·운영 접근·재위임은 하지 않는다.
새 인계와 manifest 확정 뒤 편집을 멈춘다. 전체 T5/B3/공동 포트는 NOT_READY다.
