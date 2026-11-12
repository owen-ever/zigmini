# Command22 타입 수리 최종 인계

**CONFIRMED: 결합 타입 오류8개를 수리했고 실제 전체 typecheck는 exit0이다.
API/native32개와 변경 file fixture8개가 통과했다. 전체 T5/B3/공동 포트는 NOT_READY다.**

이 파일은 모든 실행·정리·증거 대조와 manifest 작성 뒤 **마지막으로 생성**했다.
실행 중 검증이나 소유 감시는 없다. 이 파일 이후 소스·시험·증거 편집을 멈춘다.

## 고정 입력

- 작업트리: `~/Developer/zigmini-gateway-wt/collaboration292-api-5b22e7fc`.
- 기준: `04a712d2981edb75434cdec0369a099ced67f24b`.
- 실제 실행 공급자/모델: `chatgpt-subscription` / `gpt-6-astra`.
- 새 `manifest.json` SHA256:
  `a462f989754b41836d5042afabd2b0fc0f5a1b0f2ceadbd5f569f166c546dc92`.
- manifest는 불변 `../../combined/command22-inputs.sha256`의39개 입력과
  이번5개 old/new override를 결합한다. 실행 후39개 모두 일치했고34개는 불변이다.
- 이전 task-5 증거29개의 hash가 그대로다. 원 DoneClaim/source-final,
  실패 raw/typecheck, native 결과, 이전 mutation seed, 목록 고정본을 덮어쓰지 않았다.

## 진단8개와 최소 수리

| 진단 | 원인과 수리 | 변경 파일 |
| --- | --- | --- |
| runtime unknown1개 | arrow의 반환 표기만으로는 호출 지점의 never 제어 흐름을 좁히지 못했다. reject 변수에 명시 callable never 타입을 줬다. 검사·throw·403 순서는 불변이다 | src/agent/collaboration-session.ts:23 |
| BodyInit1개 | Buffer<ArrayBufferLike>와 Response의 backing-buffer 계약이 달랐다. 정확한 bytes view를 new Uint8Array(bytes)로 복사한다. cast나 전체 backing buffer 노출은 없다 | src/agent/collaboration.ts:208 |
| UUID 추론4개 | randomUUID 기본값이 execute 인수를 UUID template으로 좁혔다. helper 선언의 id:string으로 실제 native tool-call 계약을 명시했다. fixed-read/fixed-call/native-1 및 기본 생성은 유지했다 | test/fixtures/agent-collaboration-api.ts:99 |
| read 옵션2개 | 자체 FileOptions가 read에 writeFile/mkdir까지 요구했다. 설치 SDK read.d.ts:24-44와 tools/index.d.ts:27-40을 읽고 read 옵션을 분리했다. 두 read factory가 같은 옵션을 사용하며 write/edit 요구는 유지한다 | host/omo-bridge/agent-collaboration-files.ts:14-25,152 |
| 같은 옵션 수리의 소비자 | file fixture의 kind/options를 union으로 결합해 실제 read와 write/edit를 구분했다. read/write/edit/gate/abort/retire 동작은 유지했다 | test/unit/agent-collaboration-files.guards.ts:25-66 |

`test/fixtures/agent-control.ts`는 고치지 않아도 실제 SDK 선언 수정으로 해결됐다.
native fixture, API peer/guard의 실패 callsite도 수정하지 않았다.
SDK, Store/types/file-core/common auth, list, 설정, 293/294, owner 권한을 수정하지 않았다.
기존 결함이라고 가정하지 않았으며 실제 현재 실패 소스와 compiler 결과로 원인을 확인했다.

session helper, API fixture, SDK 옵션 선언3개는 이전/이후 전체 Bun 변환 JS가 동일하다.
host 이전 소스 복원본도 먼저 원 hash와 일치했다. 제품 실행 변경은 Response bytes
복사1곳이다. file fixture factory는 실행 구조가 바뀌므로 해당8개 사례를 재실행했다.
자세한 판정은 `semantic-deltas.md`, 정확한 old/new SHA256은 `manifest.json`에 있다.

## 실패에서 성공까지

| 검사 | 실제 결과 | 증거 |
| --- | --- | --- |
| 부모의 고정 입력 typecheck | exit1,8 diagnostics/7 files | 보존된 `../../combined/command22-typecheck.raw.log` |
| 수리 후 전체 typecheck | **exit0, 진단0**, 16:50:09Z~16:50:10Z | `typecheck.raw.log`, mon_S9XJWGSQQ6NQK011 |
| API unit+실제 native contract | **32 pass/0 fail,103 assertions, exit0** | `results.json`, mon_2375P62T3C4Q69E1 |
| 변경 file fixture 기존 사례 | **8 pass/0 fail, exit0** | `results.json`, mon_0SBH1R29EAH1W1BE |
| fresh API source mutation | **seed2130533896, 생성10/탐지10/생존0/동등0**, exit0 | `mutation.json`, `mutation-assertions.log`, mon_65PYFWH120281PTJ |
| source watcher 비율 | **10/44=22.7%**, 기존10개 모두 유지 | API runner/guards 불변 |

새 native 실행은 실제 등록 도구→HTTP202→Store queued, 원11 bytes SHA 일치,
recipient raw GET200, peer question/task 구분, owner interleave403, abort 및 late bind를
다시 확인했다. 실제 SDK/HTTP/Store를 쓰고 추론만 localhost scripted provider다.
T6 dispatch나 B3 owner 수락을 합성하지 않았다.

변이 control은 모두 exit0이다. 모든 kill은 expected/received assertion 차이이며
import/compiler/crash/timeout을 kill로 세지 않았다. 이전 seed는 보존했고 동일 seed와
고정 소스로 재현할 수 있다. 새 테스트를 추가하거나 assertion을 제거·약화하지 않았다.

## 재사용한 증거

- 기존 control/extension64개 중 변경 file guard8개만 재실행했다.
  나머지56개는 타입 소거 후 실행 코드가 같고 control fixture도 불변이므로 재사용했다.
- 강화 목록 endpoint의 **1 pass/17 assertions**를 보존·재사용했다.
  main/Hub/AgentApi/list/harness/package/config는 불변이다. 바뀐 제품 실행 hunk는
  artifact raw GET에만 있고, 목록의 생성·삭제·list·bearer·method 경로에는 없다.
- 목록 unit/mutation을 반복하지 않았다. 부모 검증자는 같은 입력의 typecheck를
  다시 실행하지 않고 이 새 통과 증거와 manifest를 감사할 수 있다.
- full test:all과 최종 보안검사는 요청대로 실행하지 않았다.

## 자원과 종료

기존 clean env/heavy/resource wrapper를 사용했다. 실제 USER/LOGNAME을 유지하고
시험 HOME/런타임/cache를 격리했다. 실제 PRE/POST disk, pressure, memory/swap,
fseventsd와 개별 Bun 값은 `resources.log` 및 `typecheck.raw.log`에 있다.

첫 typecheck 감시는 공유 슬롯 대기 중260초 deadline으로 종료됐다. RESOURCE_PRE나
tsc 실행이 없었으므로 compiler 실패/성공으로 세지 않았다. 그 root의 열린 파일 없음
(lsof exit1)과 Trash0를 기록한 뒤, 슬롯 대기 감시만3600초로 분리하여 실제 tsc를
한 번 실행했다. 작업 alarm210초와 시험 timeout은 바꾸지 않았다.

네 완료 실행 root와 native/file/mutation fixture root는 기존 finally 및 Trash 절차로
정리했다. API 서버·Store·소유 native process를 종료했다. 기존 mutation supervisor는
자기 wrapper를 정리했다. 정확한 경로와 exit는 `cleanup.json`에 있다.
다른 작업의 프로세스·root·node_modules 링크를 건드리지 않았다.
재위임·커밋·설치·전역 설정·login/reset·유료 API·운영 접근은 없다.

## 구조 검토와 남은 경계

기존 책임과 SDK execute 계약을 유지했다. 입력 경계의 정확한 타입과 관련된 옵션만
바꿨고 cast/any/suppression/새 fallback은 없다. kind 분기는 기존 read/write/edit를
모두 유지한다. helper 인수와 factory의 두 필드는 실제 같은 계약에 속한다.
불필요한 추상화·제품 로그·부정형 boolean·장식적 재조회·문구 고정 시험을 추가하지 않았다.
기존 큰 bridge 파일의 SIZE_OK 범위 안에서 타입6줄을 추가했고 무관한 refactor는 없다.
LSP는 tsserver.js/biome 부재로 불가했지만 설치하지 않고 실제 tsc와 JSON 검증을 사용했다.

**이번에 닫은 것은 Command22의 타입 오류와 그 영향 검증이다.**
B3의 실제 owner principal/read-release, 293 metadata preflight 및
collaboration_artifact reader, 294 공동 authority/outcome/release,
T6 typed dispatch, T7 owner ingress, T8 durable intent는 계속 OPEN이다.
293 제공 tip `18eaaecd97844607e78dd10550636e10c6f8bb6c`는 available-but-unintegrated이며
추가 import가 없다. 접점의 이전 근거는 `../interfaces.md`, `../provider-command22.md`다.
전체 T5를 완료 처리하거나 dev에 병합하지 않는다.

인계 묶음: 이 문서, manifest.json, results.json, typecheck.raw.log,
mutation.json, mutation-assertions.log, resources.log, cleanup.json,
semantic-deltas.md, plan.md. 이 문서를 마지막으로 고정하고 편집을 종료한다.
