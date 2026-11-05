# Bug295 browser fixture 독립 검토

작성일: 2026-11-05. 검토 작업: `st_01a1ac67`.

**판정: FAIL — 정리 보장에 차단 사유가 있습니다.** 최신 본문 복구와 다음 편집의 실제 저장을 검증하는 핵심 경로는 정적으로 타당합니다. 다만 증거 기록 실패 및 REPL 중단 시 소유 자원 정리가 보장되지 않아, 요청된 실행 조건을 모두 충족한다고 승인할 수 없습니다. 이 판정은 픽스처 검토이며 제품 수정 승인이나 실제 브라우저 실행 결과가 아닙니다.

```json
{
  "codeQualityStatus": "BLOCK",
  "recommendation": "REQUEST_CHANGES",
  "reportPath": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/qa-fixture-review.md",
  "blockers": [
    "H1: gateway.log/native-commands.json 기록 실패가 server.stop()을 건너뛰지 않도록 정리 순서를 보장해야 합니다.",
    "H2: Aside REPL 중단으로 내부 finally가 실행되지 않아도 외부 소유자가 해당 실행의 탭을 정리할 수 있도록 소유권 기록과 정리 경로를 마련해야 합니다."
  ]
}
```

## 발견 사항

아래 코드 참조의 기준 디렉터리는 `~/Developer/zigmini-gateway-wt/fix-draft295-be54878e`입니다.

### CRITICAL

없습니다.

### HIGH

#### H1. 증거 파일 기록 오류가 서버 정리 자체를 생략합니다

참조: `test/fixtures/agent-draft295-qa.ts:25-28`, `test/fixtures/agent-draft295-qa.ts:250-255`.

바깥 `finally`는 `gateway.log`와 `native-commands.json`을 먼저 동기 기록하고, 그 다음에야 `server.stop()`을 호출합니다. `artifact()`는 `writeFileSync()` 오류를 그대로 던집니다. 따라서 로그 기록 중 디스크 공간 부족이나 증거 디렉터리 접근 오류가 발생하면 `server.stop()`에 도달하지 않습니다. 정상 시나리오가 끝난 뒤에도 격리 gateway, harness 및 임시 루트가 남는 구체적인 실패 경로입니다.

기존 `inbox-server.ts:205-232`의 다단계 정리는 호출되었을 때만 작동합니다. 이 픽스처의 호출 전 예외는 그 보호를 받지 않습니다. 로그 보존 성공 여부와 무관하게 `server.stop()`이 실행되는 중첩 `finally` 또는 동등한 구조가 필요합니다. 증거 오류는 실패로 보존하되 자원 정리를 우회해서는 안 됩니다. 이 실행 조건의 정리 보장을 직접 깨므로 HIGH로 판정합니다.

#### H2. REPL 중단 시 외부 탭 정리 경로가 없습니다

참조: `test/fixtures/agent-draft295-qa.ts:151-180`, `test/fixtures/agent-draft295-qa.ts:194-198`, `test/fixtures/agent-draft295-qa.ts:201-216`, `test/fixtures/agent-draft295-qa.ts:250-257`; `qa-preparation.md:61`, `qa-preparation.md:86`.

탭 복원과 닫기는 긴 단일 REPL 프로그램의 `finally` 안에만 있습니다. 실행기는 Aside 프로세스 종료와 stdout/stderr 전체 수집을 기다린 후에야 transcript를 파일로 기록하며, REPL 실패 후 탭을 정리하는 외부 경로는 없습니다. 준비 보고서도 Aside 제한 또는 연결 단절로 `finally`가 실행되지 않으면 부모가 수동 정리해야 한다고 명시합니다.

이 경우 `browserPass`가 FAIL이 되는 것은 맞지만, FAIL 표시는 남은 탭을 정리하지 않습니다. `ownership.json`에도 탭 target id가 없고, 탭 id는 아직 메모리에 수집 중인 stdout에만 있을 수 있습니다. 따라서 외부 실행기까지 중단되면 소유 탭의 복구 가능한 기록도 보장되지 않습니다.

일반적인 강제 종료까지 모두 막으라는 뜻은 아닙니다. 이 실행기가 이미 인지하는 REPL 제한/실패에 대해, 생성 직후의 소유 target id를 외부에 보존하고 그 소유 탭만 정리하는 독립 경로가 필요합니다. 부모가 그 책임을 맡는다면 실제 부모 실행 절차와 지속 기록을 준비한 뒤 검토 증거에 연결해야 합니다. 현재의 수동 정리 유보는 요청된 guaranteed resource cleanup을 충족하지 않아 차단합니다. Aside 중단 동작 자체는 이번 검토에서 실행 재현하지 않았으며, 이 발견은 명시된 중단 조건에서 코드에 외부 정리 경로가 없다는 정적 판단입니다.

### MEDIUM

#### M1. 실패 주입의 시작 조건이 한국어 안내 문구에 결합되어 있습니다

참조: `test/fixtures/agent-draft295-qa.ts:109-113`, `test/fixtures/agent-draft295-qa.ts:123`.

대기 observer는 상태 문구에 `기다리는`이 포함되어야 거절을 방출합니다. 기능이 같은 상태에서 안내 문구만 바뀌어도 held PUT을 거절하지 못해 타임아웃 경로로 흘러갑니다. 다음 행동 안내 검사도 특정 어휘 목록에 의존합니다. 이는 거짓 성공보다는 불필요한 실패를 만드는 유지보수 문제입니다.

실패 주입 순서는 실제 상태 영역의 전환과 held request/editor 상태 등 구조적 관측에 연결하고, 사용자 문구의 의미는 저장한 화면과 수동 검토에서 확인하는 편이 적절합니다. 전체 문구 고정 검사는 아니지만, 성공을 결정하는 이벤트가 prose에 결합되어 있다는 점에서 요청된 overfit/slop 관점의 MEDIUM 사항입니다.

### LOW

별도 발견 사항은 없습니다.

## 요청된 검증 항목 대조

여기서 '정적 충족'은 실행 PASS가 아니라 코드 경로가 해당 검증을 수행한다는 뜻입니다.

| 항목 | 판단과 근거 |
| --- | --- |
| 실제 PUT 전달 전 실패 주입 | 정적 충족. `agent-draft295-qa.ts:87`에서 정확한 origin/path의 첫 armed PUT은 원래 fetch를 호출하지 않고 pending Promise로 보류됩니다. `:99`에서 실제 drop/input 전에 armed를 켭니다. |
| 서버의 옛 데이터와 최신 editor 상태 구별 | 정적 충족. `:184-190`에서 OLD DRAFT BODY/old.txt 3 bytes를 PUT 후 GET 대조합니다. `:103-106`에서 held payload의 NEW UNSAVED BODY/new.txt 8 bytes와 원래 fetch로 읽은 옛 서버 데이터를 각각 확인합니다. |
| 실제 제품 UI로 닫기/재열기 | 정적 충족. `:88-114`는 실제 버튼 locator를 사용합니다. 제품 `web/app.js:5114-5128`의 close는 flush, editor 제거와 dialog 숨김을 수행하고, `:6344-6346`이 실제 버튼에 연결됩니다. load 버튼은 `web/app.js:5282`에서 openDraft로 이어집니다. 픽스처는 내부 saver나 appFunctions를 호출하지 않습니다. |
| 거절된 저장을 성공으로 오인하지 않음 | 핵심 경로는 정적 충족. `:109-123`은 pending reopen 중 rejection, editor 부재, stale GET 부재, 최신 본문/파일 및 draft 전용 warn 영역을 요구합니다. `:135-143`은 다음 실제 PUT의 200과 동일 영역의 warn → ok 전환을 별도로 확인합니다. 전체 체크/PNG 누락도 `:217-220`에서 실패합니다. M1의 문구 결합은 남아 있습니다. |
| 다음 편집이 실제 API/storage 사용 | 정적 충족. `:133-143`은 복구한 본문에 NEXT EDIT를 덧붙이고 실제 fetch를 전달합니다. `:224-230`의 별도 curl GET은 전체 source와 파일 metadata를 대조합니다. 제품 `src/agent/api.ts:319-337`은 draft JSON 파일을 실제 읽고 씁니다. 브라우저 wrapper의 가짜 응답만으로 이 검사를 통과할 수 없습니다. |
| 두 너비의 스크린샷 | 준비 코드 충족, 실행 증거 없음. `:245-246`이 1440×900 및 390×844를 실행하고 `:201-220`은 viewport별 PNG 7장과 크기 비율을 필수로 요구합니다. 실제 화면의 가림/배치는 부모의 PNG 육안 검토가 필요합니다. |
| 결정적인 이벤트 순서 | 핵심 경로 정적 충족. `:70`의 observer를 동작 전에 등록합니다. `:99`의 파일/input은 한 renderer task이고, `:109-114`는 대기 mutation의 Promise callback에서 즉시 rejection을 발생시킵니다. 다음 REPL 왕복이나 고정 sleep에 기대지 않습니다. 단, M1 때문에 문구 변경 시 이 순서의 시작 신호를 잃습니다. |
| 소유 자원 정리 | FAIL. 정상 경로는 fetch/viewport 복원, owned 두 탭 닫기, 서버 stop과 Trash를 수행하지만 H1/H2에서 정리 보장이 깨집니다. |

실패 복구 직후 최신 파일의 이름은 UI에서, 크기 8 bytes는 held/다음 PUT 및 독립 GET에서 확인합니다. 실제 File bytes 복구를 검증한다고 해석해서는 안 됩니다. 이미 실패가 끝난 뒤 다시 여는 별도 경로와 기존 B1–B6는 이 픽스처의 승인 범위가 아닙니다.

## 증거와 범위

직접 읽은 핵심 산출물은 `test/fixtures/agent-draft295-qa.ts` 전체, `.omo/evidence/bug295-be54878e/qa-preparation.md`, 같은 폴더의 `plan.md`입니다. `test/fixtures/inbox-server.ts`, 관련 `test/contract/harness.ts`, 기존 `agent-ux-qa.ts`, 제품 `web/app.js`, `web/agents.js`, `src/agent/api.ts`의 관련 경로도 대조했습니다.

`git status --short`, `git diff --stat`, 관련 web 파일의 실제 diff를 읽었습니다. 새 픽스처는 untracked라 일반 `git diff -- <fixture>`에는 나오지 않았으며, 파일 전체를 신규 변경으로 검토했습니다. 부모가 작성 중인 다른 제품/문서/시험 변경은 수정하거나 전체 승인하지 않았습니다.

브라우저, 서버, 모델, full tests는 요청대로 실행하지 않았습니다. 준비 보고서의 tsc 종료 코드 0 주장에 대응하는 독립 실행 transcript는 이번 입력에서 확인하지 못했으므로 재검증된 결과로 취급하지 않았습니다. 문자열 안의 브라우저 프로그램이 실제 Aside에서 동작한다는 주장도 하지 않습니다. 현재 browser 실행 산출물이 없는 것은 준비 단계의 명시된 상태이며, 준비 보고서나 픽스처 자체의 누락은 아닙니다.

## Skill 관점 검사

`remove-ai-slops`와 `programming`은 이 세션의 제공 skill 목록에 없고 skill 로딩 도구도 없습니다. 허용된 작업 트리에서 SKILL.md를 찾지 못했습니다. 따라서 해당 skill을 직접 로드했다고 주장하지 않으며, 요청문에 명시된 기준을 적용한 관점 검사를 수행했습니다.

- 테스트/픽스처: 삭제 여부만 확인하는 시험, 동어반복, 구현 상수만 되풀이하는 검증은 발견하지 못했습니다. 실패 주입 뒤 실제 UI와 독립 API readback을 함께 검증하므로 회귀가 실제로 검사를 깨뜨릴 수 있습니다. M1은 prose 의존에 따른 과적합/유지보수 위반입니다.
- 제품 diff: 이번 픽스처와 연결된 saver 결과 전달 및 reopen 분기의 작은 변경을 읽었습니다. 요청과 무관한 데이터 추출/정규화, 새 파서, 불필요한 추상화 또는 새 untyped escape hatch는 이 diff에서 발견하지 못했습니다. 이는 제품 전체 승인이나 별도 회귀 시험 검토가 아닙니다.
- 픽스처의 HTTP/PNG/로그 parsing은 실행 증거를 저장하고 판정하기 위한 경계 처리로, 불필요한 제품 복잡성으로 보지 않았습니다. 핵심 slop 위험은 M1이며 자원 정리의 구체적 실패는 H1/H2로 별도 분류했습니다.

## 남은 전제와 수정 후 승인 기준

`qa-preparation.md:63-65`는 openTab의 background/창 배치 및 emulate 지원이 문서로 확정되지 않았다고 설명합니다. `agent-draft295-qa.ts:74`의 active target 비교만으로 OS focus 불변을 입증할 수 없으며, `:159-162`의 같은 크기 비교도 같은 창임을 입증하지는 않습니다. 이 불확실성을 실제 위반으로 단정하지는 않지만, 부모는 실행 전에 지원되는 background 동작과 정상 reference의 창 조건을 확인해야 합니다. 사용자 창/포커스를 바꿔서 이 전제를 맞추어서는 안 됩니다.

H1/H2를 고치거나 부모가 실제로 보장하는 외부 정리 절차와 소유권 기록을 연결한 뒤, 부모 실행에서 각 너비의 핵심 CHECK, 독립 GET, PNG 육안 확인, 소유 탭 소멸과 서버/루트 정리 증거를 함께 확인해야 합니다. M1은 상태 기반 신호로 바꾸는 것을 권고합니다.

이 검토는 지정된 보고서 파일만 생성했습니다. 이 세션에는 JS eval/currentAttemptDir 도구가 없으므로 작업별 명시 deliverable 경로를 사용했습니다. 사용자 요청의 apply_patch 도구도 제공되지 않았으며, 상위 지시가 모든 파일 작성을 write로 제한하므로 보고서는 write로 작성했습니다. 생산 코드 수정, 커밋, 병합, 다른 작업 트리 변경, 운영 서비스/DB 접근은 하지 않았습니다.
