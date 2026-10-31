# security-scan-unification - Work Plan

## TL;DR (For humans)

**Who this is for and what changes for them:** 저장소를 관리하는 소유자와, 저장소마다 머지 전 검사를 돌리는 작업 세션입니다. 지금은 "보내면 안 되는 값" 목록을 세 곳에서 따로 관리하고 프로젝트마다 검사 코드를 따로 적었습니다. 바꾸면 값은 설정창 한 곳에만 넣고, 네 프로젝트가 같은 명령 하나로 검사합니다.

**What you'll get:** 게이트웨이가 보안 기준 하나를 소유합니다. 게이트웨이가 그 기준을 권한 600 파일로 내보냅니다. 새 명령 `zigmini scan <저장소>`가 그 파일로 어느 프로젝트든(TypeScript, Python 모두) 검사합니다. 설정창에서 값마다 "전송만 허용"과 "저장소도 허용"을 구분합니다. 다른 맥에 설치해도 그 맥의 홈 경로와 계정 이름으로 같은 검사가 돕니다.

**Why this approach:** 탐지 규칙은 이미 공유 상태입니다. 그래서 규칙을 건드리지 않고 기준 데이터와 실행 경로만 하나로 모읍니다. 기준이 없거나 낡으면 통과가 아니라 실패로 처리합니다. 지금은 목록 파일이 없으면 검사가 조용히 약해집니다.

**What it will NOT do:** 탐지 규칙, 심각도, 해시 salt, Git 객체 검사 범위를 바꾸지 않습니다. 보안 확인함의 보류·전송·기억 동작을 바꾸지 않습니다. 어느 저장소의 이력도 재작성하지 않습니다.

**Effort:** XL
**Risk:** Medium - 운영 DB 스키마를 바꾸는 단계가 있고, 세 프로젝트 전환 때 과거 이력 발견이 머지를 막을 수 있습니다.
**Decisions to sanity-check:** 해시 목록은 게이트웨이 저장소에만 둡니다. `zigmini scan`이 운영 게이트웨이에 개정 번호만 읽기 전용으로 묻습니다. 전환할 때 저장소별 예외 파일을 지원합니다. 설계 문서의 "얇은 재내보내기 파일 유지"는 쓰지 않습니다(아래 D1).

Your next move: 승인했으므로 다음은 plan-reviewer 고정밀 검토입니다. 실행은 별도 작업에서 mass-ulw로 시작합니다. 상세 내용은 아래에 있습니다.

---

> TL;DR (machine): XL / Medium risk. Gateway owns one security baseline, exports it to a 600-mode file, and ships `zigmini scan` so four repositories share one check. 28 implementation todos in 5 phases, 6 final verifiers. No product code is edited by this plan document itself.

## Scope

출처 문서: [`docs/security-scan-unification-design.md`](../../docs/security-scan-unification-design.md) (개선 232, 작업 dea9a3ff). 이 계획서는 그 설계를 파일 단위 실행 계획으로 바꿉니다. 기준 커밋은 `origin/docs/security-scan-unification` = `fa2da106`이고 그 부모는 `origin/dev` = `e6261c74`입니다.

두 기능의 이름은 끝까지 구분합니다. **보안 확인함**은 게이트웨이 런타임 기능입니다(보낸 메시지를 보류하고 묻습니다). **저장소 보안검사**는 개발 검사입니다(dev 머지 전 파일과 Git 객체를 검사합니다).

### Affected user and ideal state

**Affected user:** (U1) 저장소 소유자. 지금은 개인 문자열을 릴리스 맥의 평문 파일에, 등록 해시를 저장소 파일에, 설치별 허용 값을 운영 DB에 따로 넣습니다. 바꾸면 설정창 한 곳에 넣습니다. (U2) 두 번째 맥. 지금은 같은 검사를 쓸 방법이 없습니다. 바꾸면 설치 뒤 기준만 넣으면 됩니다. (U3) 작업 세션(에이전트). 지금은 프로젝트마다 다른 명령과 다른 범위로 검사합니다. 바꾸면 같은 명령 하나를 부릅니다. (U4) 보안 확인함을 쓰는 사람. 지금처럼 보류·전송·기억이 그대로 돌아야 합니다. (U5) 공개 저장소를 보는 사람. 평문 개인 값이 커밋에 없어야 합니다.

| Row | Statement | Reason |
| --- | --- | --- |
| IS-1 | U1이 개인 문자열을 설정창에서 한 번 넣으면 모든 검사가 그 값을 씁니다 | 같은 기준을 두 곳에서 관리하지 않습니다 |
| IS-2 | 저장소에는 규칙 JSON, 엔진 코드, salted 해시 목록만 커밋됩니다 | 저장소가 공개될 수 있습니다 |
| IS-3 | U2가 `zigmini setup` 뒤 기준을 넣으면 그 맥의 홈 경로와 계정 이름이 자동으로 기준에 들어갑니다 | 검사가 맥 한 대에 묶이지 않습니다 |
| IS-4 | U3이 네 저장소에서 같은 명령, 같은 규칙, 같은 범위(작업 브랜치 + dev), 같은 종료 코드를 씁니다 | 언어와 무관한 검사 하나 |
| IS-5 | 기준이 없거나 낡으면 U3은 종료 코드 3을 받습니다. 0을 받지 않습니다 | 약해진 검사는 없는 검사보다 나쁩니다 |
| IS-6 | U4의 보류·전송·기억 동작과 기존 API 경로가 그대로입니다. 전송 허용이 저장소 허용을 자동으로 주지 않습니다 | 두 허용의 결과가 다릅니다 |
| IS-7 | U1이 값마다 "전송만 허용"과 "저장소도 허용"을 보고 바꿀 수 있습니다 | 사용자 결정 1 (2026-10-30) |
| IS-8 | 게이트웨이가 꺼져 있어도 저장소 검사가 돌고, 검사는 운영 DB를 열지 않습니다 | DB 접근 금지 규칙, 사용자 결정 3 |
| IS-9 | 전환이 어느 프로젝트의 탐지 강도도 낮추지 않고, 그 프로젝트가 의도적으로 예외로 둔 과거 발견으로 머지를 막지 않습니다 | 세 프로젝트의 지금 이력 범위가 서로 다릅니다 |
| IS-10 | U1이 운영에 영향을 주는 단계를 각각 따로 허가합니다 | 허가 규칙 |
| GAP-1 | 기준 데이터가 세 곳에 있습니다: `scripts/private-strings.hashes.json`, 릴리스 맥의 평문 파일(`scripts/private-strings.ts:244-252`), 운영 DB `security_allowed_values`(`src/store.ts:645-651`) | 따로 자랐습니다 |
| GAP-2 | 설치된 패키지에 저장소 검사 실행기가 없습니다. `package.json:8-33`은 `src/`를 담고 `scripts/private-strings.ts`·`scripts/dex-strings.ts`·`scripts/private-strings.hashes.json`은 담지 않습니다 | 패키지 파일 경계 |
| GAP-3 | `zigmini scan` 명령이 없습니다. 게이트웨이 검사는 `bun test test/unit` 안에서만 돕니다 | CLI 표면이 없습니다 |
| GAP-4 | 세 프로젝트가 규칙을 각자 적었습니다: 지그미니 253행 TS, 레이더 194행 Python, 블로그 177행 TS | 독립 구현 |
| GAP-5 | 허용 항목에 범위 칸이 없어 설정창이 전송 허용만 줄 수 있습니다(`src/security-allow.ts:22`) | 설계에 없었습니다 |
| GAP-6 | 평문 목록이 맥 한 대에 묶여 있고, 목록이 없으면 릴리스가 막힙니다(`scripts/release-pack.ts:177`, `scripts/release-publish.ts:152`) | 릴리스 맥 전용 경로 |
| GAP-7 | **지금 검사는 조용히 약해집니다.** `resolvePrivateList()`가 파일이 없으면 `null`을 돌려주고 `loadPrivateSet(null)`이 `terms: []`를 만듭니다(`scripts/private-strings.ts:244-260`). `test/unit/private-strings.test.ts:33,41`이 그 경로를 그대로 부르므로, 평문 기준 없이도 검사가 통과합니다 | 실패로 처리하는 분기가 없습니다 |
| GAP-8 | 두 번째 맥에 같은 검사를 줄 경로가 없습니다 | 내보내기·가져오기가 없습니다 |

### Must have

1. 게이트웨이가 보안 기준 하나를 소유합니다: 평문 용어, 실행 시 계산하는 자동 항목(홈 경로·계정 이름), 값마다 범위를 가진 허용 목록, 정수 개정 번호.
2. 게이트웨이가 기준을 `~/.zigmini/secrets/security-baseline.json`으로 내보냅니다. 권한 600, 폴더 700, 같은 폴더 임시 파일 + 이름 바꾸기로 원자적 교체.
3. `zigmini scan [<저장소>]`가 그 파일로 검사합니다. 운영 DB를 열지 않습니다. 게이트웨이 프로세스를 켜지 않습니다.
4. 기준 읽기 순서와 종료 코드가 명세대로 동작합니다. 기준 없음·낡음은 3, 사용법·입력·출력 오류는 2, 발견은 1, 깨끗하면 0.
5. 허용 항목에 범위가 생깁니다. 기본은 `["transport"]`입니다. `"repo"`는 설정창의 명시적 동작으로만 붙습니다.
6. `zigmini security import-baseline`이 기존 릴리스 평문 목록을 가져옵니다. HTTP로만 씁니다. 건수만 보고합니다.
7. 설정창(웹)에서 기준 용어를 보고 넣고 지웁니다. 자동 항목을 읽기 전용으로 봅니다. 값마다 저장소 허용을 켜고 끕니다. Android에서는 목록 보기와 삭제만 합니다.
8. 블로그 → 지그미니 → 레이더 순서로 전환합니다. 각 프로젝트에서 두 검사를 같은 커밋에 돌려 **두 번 연속** 결과가 같은 것을 확인한 뒤에 기존 검사를 지웁니다. 공통 엔진이 잡지 못하는 기존 규칙과, 새 명령이 읽지 않는 입력 범위(예: 블로그의 미추적 파일)는 지우지 않고 그 프로젝트의 고유 검사로 남깁니다(규칙·입력 보존 표).
9. 새 시험의 20% 이상을 변이 감시 시험으로 둡니다. 실행마다 새 무작위 시드를 씁니다. `bun run test:mutation`으로 따로 돌립니다. 시드·변이·살아남은 변이를 `.omo/evidence/security-scan-unification/`에 남깁니다. CI에는 넣지 않습니다.
10. 사용자 문서, 에이전트 규칙, `CHANGELOG.md`, `docs/patch-notes-next.md` 232번을 같은 단계에서 갱신합니다.

### Must NOT have (guardrails, anti-slop, scope boundaries)

- 탐지 규칙 내용, 심각도, `HASH_SALT`, 기존 등록 해시, `scripts/secret-scan.allow.json`의 기존 허용 항목을 바꾸지 않습니다.
- Git 객체 검사 범위를 바꾸지 않습니다. `SCOPE_REF = ^refs/(?:heads/dev|remotes/origin/dev|tags/.+)$` 그대로입니다.
- 보안 확인함의 보류·전송·기억 동작, 기존 API 경로, 런타임 규칙 `user-home-path`를 바꾸지 않습니다. 기준의 `terms`를 보안 확인함의 탐지에 넣지 않습니다(D4).
- 운영 게이트웨이의 상태를 바꾸는 호출을 하지 않습니다. 운영 DB(`~/.zigmini/data/gateway.sqlite`)를 어떤 도구로도 열지 않습니다. 서비스를 멈추거나 다시 띄우지 않습니다.
- 어느 저장소에서도 이력 재작성, force push, ref 삭제를 하지 않습니다.
- npm 발행, dev→main PR 머지, 운영 업데이트, 레이더 NAS 배포, 블로그 배포, 폰 APK 설치를 하지 않습니다. 각각 사용자 허가가 필요합니다.
- CI에 변이 작업을 넣지 않습니다. dev push에서 CI를 돌리지 않습니다.
- 평문 개인 값을 저장소 파일, 커밋 메시지, 보고, 증거, 로그에 쓰지 않습니다. 홈 폴더는 `~`로 씁니다.
- 일회용 스크립트로 보안검사를 대신하지 않습니다. 검사는 저장소의 시험에 둡니다.
- 블로그의 이력서 금지어 검사(`scripts/content-checks.ts:30-32,56-58`)처럼 개인정보 검사가 아닌 프로젝트 고유 규칙은 지우지 않습니다.

### 사용자 결정 (다시 묻지 않습니다)

2026-10-30 확인함 질문:
1. 허용 목록은 값마다 저장소 허용을 따로 고릅니다. 기본은 전송만 허용입니다.
2. 저장소에는 해시 목록 파일만 둡니다. 평문 값은 커밋하지 않습니다.
3. 게이트웨이가 꺼져 있으면 내보낸 기준 파일로 검사합니다. 파일이 없으면 검사를 실패로 처리합니다.
4. 새 명령과 기존 프로젝트별 검사를 한동안 병행하고, 결과가 같은 것을 확인한 다음 기존 검사를 지웁니다.

2026-10-31 확인함 질문:
5. **해시 목록 파일은 게이트웨이 저장소에만 둡니다.** 지그미니·레이더·블로그에는 넣지 않습니다. 그 세 저장소의 검사는 기준 파일이 있어야 돕니다. 근거: 세 프로젝트의 CI는 이 검사를 돌리지 않고(각 `.github/workflows/`), 해시 파일은 기준 파일이 없을 때만 쓰이며, 블로그 저장소는 공개입니다.
6. **`zigmini scan`의 개정 확인을 작업 세션에도 허용합니다.** 허용 범위는 `GET /api/settings/security-check/baseline/revision` 하나입니다. 상태를 바꾸지 않습니다. 이 경로를 설치 규칙과 저장소 `AGENTS.md`에 적습니다.
7. **전환할 때 저장소별 예외 파일을 지원합니다.** 지그미니의 기존 `scripts/private-scan.baseline.json`(객체 514개)을 그대로 읽습니다. 새 객체는 반드시 깨끗해야 합니다. 이력을 바꾸지 않습니다.

검사 범위는 모든 프로젝트에서 "작업 브랜치 + dev"입니다(전역 규칙 2026-10-30).

### 설계 문서와 달라지는 점 (D)

| id | 설계 문서 | 이 계획 | 근거 |
| --- | --- | --- | --- |
| D1 | §4.2-2: `scripts/private-strings.ts`를 얇은 재내보내기 파일로 남깁니다 | 옛 파일을 지우고 호출 지점 전부를 재지정합니다. 재내보내기 파일을 두지 않습니다 | 저장소 밖 소비자가 없습니다(지그미니·레이더·블로그는 각자 구현). 변이 실행기가 `SCRIPT_FILE` 경로의 파일을 복사해 한 줄을 바꾸므로(`test/mutation/private-strings.test.ts:26-31`, `test/unit/private-strings.guards.ts:14`), guard가 재내보내기 파일을 가리키면 변이가 아무 동작도 바꾸지 않고 통과합니다 |
| D2 | §4.2-1: 엔진을 `src/security/`로 옮깁니다 | 실행기(`private-strings.ts`, `dex-strings.ts`)만 옮깁니다. `scripts/secret-rules.ts`와 규칙 JSON 2개는 그대로 둡니다 | 규칙 세 파일은 이미 패키지에 들어갑니다(`package.json:24-26`). 옮기면 시험 15곳의 경로 목록과 `scripts/secret-scan.allow.json`의 자기 경로 129행을 함께 고쳐야 하고 기능 이득이 없습니다 |
| D3 | §10: 5단계를 차례로 진행합니다 | 1단계에 기준 파일 계약(`src/security/baseline.ts`)을 함께 넣어 2단계와 3단계를 병렬로 돌립니다 | 2단계는 쓰는 쪽, 3단계는 읽는 쪽입니다. 계약이 먼저 있으면 3단계가 2단계 배포를 기다리지 않습니다 |
| D4 | §4.1: 기준에 `terms`를 둡니다 | `terms`는 저장소 보안검사만 씁니다. 보안 확인함의 탐지에 넣지 않습니다 | 소유자 이름이 용어에 들어가면 이름을 쓴 모든 메시지가 보류됩니다. 설계 §4.2-3도 보안 확인함은 규칙만 쓴다고 적었습니다 |
| D5 | §4.4: `--sync-hashes`가 해시 파일을 갱신합니다 | 기본은 추가 전용(기존 해시와 합집합)입니다. 제거는 `--prune`이 필요합니다 | `test/unit/private-strings.test.ts:47`이 해시 10개 이상을 단언합니다. 제외 술어가 기존 항목을 지우면 그 시험이 깨집니다 |
| D6 | - | 런타임 규칙 `user-home-path`와 저장소 검사의 `HOME_PATH`가 범위가 다른 것(`/home/...` 포함 여부, `NON_PERSONAL_HOMES` 적용 여부; `scripts/private-strings.ts:23,49,54`)은 바꾸지 않습니다 | 보안 확인함 동작 변경은 이 작업 범위 밖입니다. 위험 항목과 패치 예정 노트로 넘깁니다 |
| D7 | §4.1: 허용 범위에 `["repo"]`만 두는 값도 적습니다 | `["repo"]`만 든 입력은 거부합니다. 범위는 `["transport"]` 또는 `["transport","repo"]`뿐입니다 | 허용 목록은 보안 확인함에서 기억한 값에서 출발합니다(전송 허용이 먼저 있음). 저장소 허용만 있는 값은 화면에서 만들 경로가 없습니다 |
| D8 | §6: `--sync-hashes`는 2글자 미만과 추측하기 쉬운 값을 뺍니다 | 정규화 길이 8글자 미만, ASCII 글자만으로 된 10글자 미만, 자동 항목, 루프백, 공개 GitHub 값을 뺍니다 | 공개될 수 있는 salted 해시는 짧은 값일수록 사전 공격에 약합니다. 설계의 "추측하기 쉬운 값"을 시험할 수 있는 기준으로 바꿉니다 |

## Verification strategy
> Zero human intervention - all verification is agent-executed.
- Test decision: tests-after, 같은 todo 안에서 구현과 시험을 함께 끝냅니다. 틀은 `bun:test`(단위·계약)와 `scripts/mutation-run.ts`(변이)입니다. 새 시험의 20% 이상을 변이 감시 guard로 둡니다. 변이는 실행마다 새 무작위 시드를 만들고 살아남은 변이를 실패로 처리합니다. 동등 변이는 사유와 함께 `EQUIVALENT` 목록에 적습니다.
- Evidence: `.omo/evidence/security-scan-unification/task-<N>.<ext>` (ulw-loop를 쓰지 않으므로 `attemptDir`가 아니라 이 경로를 씁니다). 변이 영수증은 각 변이 시험 파일이 씁니다(`test/mutation/private-strings.test.ts:57-60`). `ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-scan-unification`로 실행해 그 폴더에 모으고, 실행기가 만드는 이름(`<ISO>-<묶음>-seed<seed>.json`)을 그대로 씁니다.
- 무거운 명령은 공용 슬롯으로만 돕니다: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- <명령>`(종류 `test`, 상한 2), 변이는 `... bun run heavy mutation -- bun run test:mutation`(상한 1), Android는 `... bun run heavy android -- ./android/build.sh test`(상한 1). 전체 동시 상한은 2입니다.
- 모든 QA는 격리 홈에서 돕니다: `ZIGMINI_HOME`을 임시 폴더로 두고, 포트는 18640-18660 대역을 씁니다(`scripts/fresh-install-check.ts:25-31`의 기존 격리 방식). 운영 홈 `~/.zigmini`에는 `heavy-slots` 폴더만 씁니다.
- 끝났을 때(성공·실패·중단 모두) 임시 게이트웨이·브리지·OMO 자식 프로세스와 임시 폴더를 지웁니다. 코드 변경과 증거는 지우지 않습니다.

## Execution strategy

실행은 **mass-ulw 스킬**로 합니다. 단계를 먼저 정하고, 서로 기다릴 필요가 없는 하위 작업만 병렬로 돌립니다. 같은 파일을 고치는 하위 작업은 같은 단계에서 함께 돌리지 않습니다. 병렬 하위 작업은 각자 worktree를 씁니다.

작업(게이트웨이 work) 분리:
- **작업 A**(이 계획의 1~4단계, todo 1-23, 27, 28): 게이트웨이 저장소 한 곳입니다. mass-ulw로 한 작업에서 돌립니다. 단계마다 단위 브랜치를 만들고 `dev`에 따로 머지합니다.
- **작업 B, C, D**(todo 24, 25, 26): 블로그, 지그미니, 레이더는 각각 별도 저장소이고 별도 작업입니다. 작업 A의 3단계가 npm에 발행되고 설치된 뒤에 시작합니다. 그 발행과 업데이트는 사용자 허가가 필요합니다.

### Parallel execution waves

| Wave | Todos | 단위 브랜치 | 비고 |
| --- | --- | --- | --- |
| 1 | 1 → 6 → 2 → 3 → 4 → 5 → 7 | `feat/security-engine-move` | 같은 파일을 쪼개므로 **순서대로** 합니다. 병렬로 돌리지 않습니다 |
| 2a | 8 → 9 → 10 → 11 → 12 | `feat/security-baseline-store` | 쓰는 쪽. 2b와 파일이 겹치지 않아 병렬 가능 |
| 2b | 13 → 14 → 15 → 28 → 16 → 17 → 18 → 19 | `feat/security-scan-cli` | 읽는 쪽. 2a와 병렬. 각자 worktree. 18은 2a(todo 11)가 dev에 머지된 뒤 최신 dev를 머지하고 합니다 |
| 3 | 20 → 21 → 22 (웹, 순서대로) ∥ 23 (Android) → 27 | `feat/security-baseline-ui`, `docs/security-scan-unification-docs` | 20·21은 같은 파일(`web/index.html`, `web/security-inbox.js`, `test/unit/security-web.test.ts`)을 고치므로 순서대로 합니다. 23은 Android 파일만 고쳐 웹 줄과 병렬입니다. 27은 20·21·23 뒤, 22와 병렬 |
| 4 | 24 → 25 → 26 | 각 프로젝트의 `feat/…` | 별도 작업. 프로젝트 사이에 의존은 없지만 영향 범위를 좁히려고 한 번에 하나만 합니다 |
| F | F1-F6 | - | 작업 A의 모든 todo 뒤에 돕니다. 작업 B·C·D는 각자 F-wave를 둡니다 |

### 단계 게이트 (단계마다 dev 머지 전)

단계 게이트는 todo 7(1단계), 12(2a), 19(2b), 22·23(3단계 화면), 27(문서)의 **마지막 완료 기준**입니다. 순서:
1. 단위 브랜치에 최신 `origin/dev`를 머지합니다. 2b는 2a가 먼저 머지된 dev를 받습니다.
2. `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`을 통과시킵니다. 이 명령이 커밋할 모든 파일(증거 포함)의 보안검사를 함께 합니다. 발견은 0건이어야 합니다.
3. Android를 바꾼 단계(23)는 `... bun run heavy android -- ./android/build.sh test`를 통과시킵니다.
4. 그 단계가 건드린 변이 묶음(부록 B)을 새 무작위 시드로 돌립니다: `ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-scan-unification env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation <묶음...>`. 살아남은 변이는 0이어야 합니다.
5. `CHANGELOG.md`의 `## Unreleased`에 그 단계의 한 줄을 적어 커밋합니다.
6. `dev`에 머지하고 `dev`를 push합니다.

F5와 F6은 작업 A 끝에서 이 게이트를 한 번 더 돌리는 마지막 반복입니다.

작업 B·C·D는 각 저장소의 `AGENTS.md` 게이트(예: 지그미니의 typecheck·lint·test·build)를 따릅니다. 기본 체크아웃을 바꾸지 않고 `origin/dev`에서 만든 새 worktree에서 일합니다. 그 저장소의 `dev` push는 전역 규칙의 기본 절차입니다.

### Dependency matrix

| Todo | Depends on | Blocks | Can parallelize with |
| --- | --- | --- | --- |
| 1 | - | 2,4,6,19 | - |
| 2 | 1,6 | 3,4,14,19 | - |
| 3 | 2 | 4 | - |
| 4 | 1,2,3 | 5,7,12 | - |
| 5 | 4 | 7,F6 | - |
| 6 | 1 | 2,9,14,15 | - |
| 7 | 4,5 | 8,13 | - |
| 8 | 7 | 9 | 13 |
| 9 | 6,8 | 10,11,19 | 13,14 |
| 10 | 9 | 11,20,21,23,27 | 14,15 |
| 11 | 9,10 | 12,18 | 14,15 |
| 12 | 4,11 | - | 16,17 |
| 13 | 7 | 14,15,16,17,18 | 8,9 |
| 14 | 2,6,13 | 28,16,17,19 | 9,10 |
| 15 | 6,13 | 16 | 10,11 |
| 16 | 13,14,15,28 | 18,19,27 | 12 |
| 17 | 13,14 | 18 | 11,12 |
| 18 | 11,13,16,17 | 19,27 | 12 |
| 28 | 14 | 16,19 | 15,17 |
| 19 | 1,2,9,14,16,18,28 | 24,25,26,27 | - |
| 20 | 10 | 21,22,27 | 23 |
| 21 | 10,20 | 22,27 | 23 |
| 22 | 20,21 | - | 23,27 |
| 23 | 10 | 27 | 20,21,22 |
| 24 | 19, npm 발행·설치(사용자 허가) | - | - |
| 25 | 19, npm 발행·설치(사용자 허가) | - | - |
| 26 | 19, npm 발행·설치(사용자 허가) | - | - |
| 27 | 10,16,18,19,20,21,23 | F1 | 22 |
| F1-F6 | 1-23,27,28 | - | 서로 병렬 |

## Todos
> Implementation + Test = ONE todo. Never separate.
<!-- APPEND TASK BATCHES BELOW THIS LINE WITH edit/apply_patch - never rewrite the headers above. -->

### 1단계 - 엔진 이동과 기준 파일 계약 (브랜치 `feat/security-engine-move`)

- [ ] 1. 용어 일치 모듈 `src/security/terms.ts` 분리
  What to do / Must NOT do: `scripts/private-strings.ts`에서 I/O가 없는 부분만 새 파일로 옮깁니다. 옮기는 것: `HASH_SALT`(26), `PATTERNS`(38), `HOME_PATH`(49), `LOOPBACK`(51), `NON_PERSONAL_HOMES`(54), `homePaths`(57), `tildeHome`(62), `hashTerm`(66), `candidates`(71), `PUBLIC_ACCOUNT`(95), `findPrivate`(97). 정규화 함수 `normalizeTerm(value) = value.normalize("NFC").toLowerCase()` 하나를 새로 만들고 `hashTerm`이 그 함수를 부르게 합니다(지금은 66행에서 직접 합니다). `withUser`(181)의 계산을 `machineTerms({ home, user }) → { terms, home }`로 옮깁니다. 이 함수가 이 맥 자동 항목의 유일한 주인입니다. 규칙: `user`는 소문자로 바꿔 용어로 넣고, 3글자 미만이면 넣지 않습니다(기존 계약). `home`은 **용어로 넣지 않습니다**. 홈 경로는 `HOME_PATH` 규칙이 잡으므로(`scripts/private-strings.ts:49,104`), 용어로도 넣으면 같은 발견이 두 번 나오고 병행 비교가 맞지 않습니다. `home`은 보고의 `tildeHome` 바꾸기에만 씁니다. 어느 기준 원천(기준 파일, 옛 평문 목록, CI의 해시 전용)이든 계정 이름 용어를 더합니다(지금 `withUser`와 같음). 이 todo에서는 `scripts/private-strings.ts`가 옮긴 것들을 `src/security/terms.ts`에서 가져와 다시 내보냅니다(임시. todo 4에서 옛 파일과 함께 지웁니다). 그래서 이 todo 끝에도 저장소가 컴파일됩니다. 정규식 문자열, 제외 집합의 원소, salt 값을 바꾸지 않습니다. `node:fs`, `node:child_process`, `store.ts`를 import하지 않습니다.
  Closes: GAP-2
  Parallelization: Wave 1 | Blocked by: - | Blocks: 2,4,6,19
  References (executor has NO interview context - be exhaustive): `scripts/private-strings.ts:1-110`(옮길 구간), 특히 `:23`(`EXPOSURE_RULES`가 `user-home-path` 규칙을 빼는 곳), `:26-28`, `:38-54`, `:57-108`. 규칙 엔진은 그대로 `scripts/secret-rules.ts`에서 가져옵니다(D2). 기존 guard 사례: `test/unit/private-strings.guards.ts:1-60`(`TERM`, `LISTED`, `HOME` 합성 값과 `MUTATION_REGIONS` 16개 anchor).
  Acceptance criteria (agent-executable): `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run typecheck`가 종료 코드 0입니다. `bun test test/unit/private-strings.test.ts`가 통과합니다. `grep -n "node:fs\|node:child_process" src/security/terms.ts`가 아무것도 찾지 못합니다. `hashTerm`의 출력이 이동 전과 같습니다. 기준값 시험을 새로 둡니다: `hashTerm("zorblax") === "35b3895e822db693b1b4900e15314915170774716bcddd3473d265f00198512b"`(2026-10-31에 `origin/dev`의 salt와 정규화로 계산한 값; `zorblax`는 `test/unit/private-strings.guards.ts`의 합성 `TERM`). `machineTerms` 단위 시험: 3글자 계정 이름은 용어가 되고 2글자는 안 됩니다. `home`은 어떤 경우에도 `terms`에 들어가지 않습니다.
  QA scenarios (name the exact tool + invocation): happy - `bun test test/unit/private-strings.test.ts`로 기존 guard 전부 통과. failure - `normalizeTerm`을 거치지 않은 대문자 용어가 해시 비교에서 걸리지 않는 사례를 새 guard로 추가하고, 그 guard가 정규화를 뺀 변이를 잡는 것을 확인합니다. Evidence `.omo/evidence/security-scan-unification/task-1.json`
  Recommended task executor category: deep-low
  Commit: Y | `refactor(security): split the term matcher into src/security/terms.ts`

- [ ] 2. 저장소 검사 실행기 `src/security/repo-scan.ts`로 이동과 기준 원천 계약 변경
  What to do / Must NOT do: `scripts/private-strings.ts`의 나머지(`PrivateSet:30`, `PrivateHit:35`, `PrivateFinding:36`, `binaryStrings:110`, `ZipEntry:122`, `zipEntries:125`, `isBinary:151`, `isZip:157`, `scanBytes:162`, `scanPrivateFiles:176`, `scanTracked:187`, `SCOPE_REF:194`, `gitObjectScope:197`, `scanGitObjects:215`, `loadPrivateSet:254`)를 새 파일로 옮기고 `src/security/terms.ts`에서 가져옵니다. **계약 변경 하나만 합니다**: `loadPrivateSet`이 `string | null`을 받는 대신 이미 결정된 기준 원천(`BaselineSource`, todo 6)을 받습니다. `null` 분기(GAP-7의 조용한 약화)를 지웁니다. `withUser`는 옮기지 않고 지웁니다. 호출 지점은 todo 1의 `machineTerms`를 씁니다. 해시 파일 기본값은 검사 대상 저장소의 `scripts/private-strings.hashes.json`입니다. 파일이 **아예 없을 때(ENOENT)만** 해시 비교를 건너뛰고 나머지를 검사합니다(사용자 결정 5). 읽기 실패와 형식 오류는 기존대로 `private_scan_hashes_invalid`(종료 코드 2)입니다(`scripts/private-strings.ts:256-257`). 결과에 `hashes: "absent" | <개수>`를 담아 보고가 그 사실을 적게 합니다. 게이트웨이 저장소에서는 해시 파일 없음도 실패입니다(todo 19). 저장소별 예외 파일 지원을 더합니다: 객체 OID 목록을 받아 `scanGitObjects`가 그 OID를 건너뜁니다. 형식은 지그미니 `origin/dev`의 `scripts/private-scan.baseline.json`과 같습니다: `{ "description": "<사유>", "objects": ["<40자리 소문자 16진 OID>", ...] }`(2026-10-31 확인: 항목은 40자 16진 문자열 514개). OID가 `^[0-9a-f]{40}$`가 아니거나 형식이 틀리면 입력 오류(종료 코드 2)입니다. 예외는 Git 객체 검사에만 적용하고 추적 파일 검사에는 적용하지 않습니다(사용자 결정 7). `SCOPE_REF` 정규식, `gitObjectScope`의 포함·제외 판정, `scanTracked`의 심볼릭 링크 제외를 바꾸지 않습니다. `src/store.ts`를 import하지 않습니다. `src/security-allow.ts`에서는 순수 함수 `canonicalSecurityValue` 하나만 가져옵니다(보안 확인함과 같은 값 경계를 쓰기 위해서입니다). 발견 위치 보존: `PrivateHit`에 선택 칸 `occurrences: { start, end, token }[]`(그 발견이 나타낸 **모든 출현**의 파일 본문 기준 위치와 원문 토큰)를 더합니다. 아래에서 `tokens`는 이 배열의 `token` 목록을 뜻합니다. `private-list` 발견은 지금처럼 같은 용어의 여러 출현을 발견 하나로 합치고 `value`에 등록 용어를 담습니다(`scripts/private-strings.ts:100-102`; 건수 유지). 그 대신 `tokens`에는 본문에서 그 용어가 나오는 모든 위치마다, 일치 위치를 앞뒤로 `[A-Za-z0-9\uac00-\ud7a3._%+@-]`(한글 음절 포함; `candidates()`의 분리 규칙 `scripts/private-strings.ts:74`과 같은 범위에 `%`·`+`를 더함) 문자가 이어지는 데까지 넓힌 원문을 하나씩 담습니다. `private-term` 발견도 같은 규칙입니다: `candidates()`는 원문에서 부분 후보를 만들고 `Set`으로 중복을 합치므로(`scripts/private-strings.ts:71-85,100`), 해시에 등록된 `zorblax`는 원문 `zorblax-extra` 안에서도 후보가 됩니다. 그래서 `private-term` 발견의 `tokens`에는 그 후보를 만든 **모든 출현**마다, 후보가 나온 위치를 앞뒤로 `[A-Za-z0-9\uac00-\ud7a3._%+@-]`(한글 음절 포함; `candidates()`의 분리 규칙 `scripts/private-strings.ts:74`과 같은 범위에 `%`·`+`를 더함) 문자가 이어지는 데까지 넓힌 원문 토큰을 담습니다. 발견 건수(후보마다 하나)는 바꾸지 않습니다. **모든 위치는 원문(파일 본문) 좌표로 통일합니다.** 탐지는 지금처럼 `PUBLIC_ACCOUNT`를 공백 하나로 바꾼 본문에서 합니다(`scripts/private-strings.ts:99`; 탐지 결과를 바꾸지 않기 위해 치환 방식은 그대로 둡니다). 이 치환은 길이를 줄이므로, 치환할 때 "마스킹 본문 위치 → 원문 위치" 대응표를 함께 만들고, `private-list`·`private-term` 출현의 `start`·`end`를 그 표로 원문 위치로 바꿔 `occurrences`에 담습니다. `token`은 원문에서 그 위치를 넓혀 얻되, 공개 계정 구간은 경계로 취급해 토큰에 넣지 않습니다. 규칙 엔진 발견은 원래 원문에서 계산하므로 그대로 씁니다. 그래서 todo 28이 비교하는 모든 범위가 같은 좌표계입니다. 규칙 엔진(`scanLine`) 발견은 일치마다 따로 나오므로 `tokens`는 하나이고, 그 출현의 `start`·`end`는 아래 값의 위치이고, 그 값은 **보안 확인함이 기억할 때 저장하는 값과 같은 경계**입니다: 캡처 그룹의 위치(`start`·`end`, 정규식에 `d` 플래그를 붙여 `match.indices[group]`에서 얻음)를 파일 전체 본문 기준 위치로 바꾼 뒤 `canonicalSecurityValue(파일 본문, ruleId, start, end)`를 부른 결과입니다(`src/security-check.ts:130-143`이 같은 함수로 `canonicalValue`를 만들고, `src/store.ts:733-739`가 그 값을 저장합니다). `credential-assignment`·`device-serial`처럼 값만 캡처하는 규칙도 이 경계를 씁니다. `PATTERNS`(MAC·NAS·폰 모델)와 `user-home-path` 발견의 `tokens`는 `[match[0]]`입니다(보안 확인함에 없는 종류라 기억 값과 비교될 일이 없고, `user-home-path`는 todo 28에서 지우지 않습니다). 탐지 결과(어떤 발견이 나오는지와 건수)는 바꾸지 않습니다. 이 칸은 todo 28의 허용 판정에만 씁니다.
  Closes: GAP-2, GAP-7, IS-9
  Parallelization: Wave 1 | Blocked by: 1,6 | Blocks: 3,4,14,19
  References: `scripts/private-strings.ts:110-260`, 특히 `:187-193`(`scanTracked`), `:194-214`(범위), `:215-243`(`git cat-file --batch` 파서와 identity 헤더 제외), `:254-260`(해시 파일 검증과 `terms` 조립). 예외 파일 형식: 지그미니 `scripts/private-scan.baseline.json`(키 `description`, `objects` 514개)과 그 사용처 `scripts/private-scan.ts:29-32,242`. 변이 동등 사례 5개가 이 구간을 가리킵니다: `test/mutation/private-strings.test.ts:15-20`.
  Acceptance criteria: 새 단위 시험 파일 `test/unit/repo-scan.test.ts`가 통과합니다. 저장소 전체 `typecheck`와 기존 시험은 호출 지점을 고치는 todo 4에서 확인합니다. 새 단위 시험: 예외 OID 목록에 든 객체의 발견이 빠지고, 목록에 없는 같은 내용의 새 객체는 걸립니다. 해시 파일이 없는 합성 저장소에서 해시 비교만 건너뛰고 홈 경로 발견은 그대로 보고합니다. 해시 파일이 형식 오류이면 `private_scan_hashes_invalid`로 실패합니다(건너뛰지 않음).
  QA scenarios: happy - 합성 저장소(`mkdtemp`)에 홈 경로 한 줄을 커밋하고 `scanGitObjects`가 1건을 보고. failure - 같은 객체 OID를 예외 목록에 넣으면 0건이 되고, 내용을 한 글자 바꾼 새 커밋은 다시 1건이 됩니다. 변이 guard: 예외 판정을 뒤집는 변이와 `SCOPE_REF` 판정을 뒤집는 변이가 잡혀야 합니다. Evidence `.omo/evidence/security-scan-unification/task-2.json`
  Recommended task executor category: deep-low
  Commit: N | todo 4의 커밋에 함께 넣습니다. 호출 지점을 고치기 전에는 `typecheck`가 깨지므로 따로 커밋하지 않습니다(실패 상태 커밋 금지).

- [ ] 3. DEX 문자열 추출기를 `src/security/dex-strings.ts`로 이동
  What to do / Must NOT do: `git mv scripts/dex-strings.ts src/security/dex-strings.ts`로 옮깁니다. 파서 동작, 지원 헤더 버전(035·037·038·039·040), 손상·잘림·미지원 버전을 입력 오류로 실패시키는 정책, Kotlin 접근자 메타데이터 예외 판정을 바꾸지 않습니다. import 경로만 고칩니다. 고칠 곳: `src/security/repo-scan.ts`의 import, `test/unit/private-dex.test.ts`, `test/unit/mutation-runner.guards.ts:49-50`의 `COPY`, `test/mutation/private-strings.test.ts:31`·`private-git-scope.test.ts:56`·`secret-scan.test.ts:27`의 보조 파일 복사 목록.
  Closes: GAP-2
  Parallelization: Wave 1 | Blocked by: 2 | Blocks: 4
  References: `scripts/dex-strings.ts` 전체, 소비자 `scripts/private-strings.ts`(바이너리 경로)와 `test/unit/private-dex.test.ts`, `test/fixtures/private-dex.ts`(`makeDex`), 정책 문서 `docs/security-check.md:10-12`.
  Acceptance criteria: `bun run typecheck` 0. `bun test test/unit/private-dex.test.ts` 통과. `git log --follow --oneline src/security/dex-strings.ts`가 이동 전 이력을 보여 줍니다.
  QA scenarios: happy - `makeDex`로 만든 정상 DEX에서 문자열을 읽습니다. failure - 문자열 개수를 0으로 바꾼 손상 DEX가 입력 오류로 실패합니다(기존 계약). Evidence `.omo/evidence/security-scan-unification/task-3.json`
  Recommended task executor category: quick
  Commit: Y | `refactor(security): move the DEX string reader to src/security/`

- [ ] 4. 옛 경로 삭제와 호출 지점 재지정 (재내보내기 파일 없음)
  What to do / Must NOT do: `scripts/private-strings.ts`와 `scripts/dex-strings.ts`를 지우고, 아래 호출 지점 전부를 새 경로로 고칩니다. 얇은 재내보내기 파일을 만들지 않습니다(D1). 고칠 곳: `scripts/secret-scan.ts:9`, `scripts/release-pack.ts:15`, `scripts/release-publish.ts:13`, `scripts/fresh-install-check.ts:18`(`tildeHome`), `test/unit/private-strings.test.ts:7`, `test/unit/private-strings.guards.ts`(`Modules` 타입과 `SCRIPT_FILE`), `test/unit/private-git-scope.guards.ts`, `test/unit/private-dex.guards.ts`, `test/unit/secret-scan.guards.ts`, `test/unit/mutation-runner.guards.ts:49-50`(`COPY` 목록의 `scripts/private-strings.ts`·`scripts/dex-strings.ts`), `test/mutation/secret-scan.test.ts:27`(복사 목록), `test/mutation/private-strings.test.ts:31`, `test/mutation/private-git-scope.test.ts:56`. `scripts/private-strings.hashes.json`은 그대로 `scripts/`에 둡니다(저장소 자료이고 패키지 코드가 아닙니다). **계약 변경에 맞춘 호출 지점 수정**(todo 2의 `loadPrivateSet(source)`): `loadPrivateSet(resolvePrivateList())`를 부르는 `test/unit/private-strings.test.ts:19,33,41,53`, `scripts/secret-scan.ts:9`, `scripts/release-publish.ts:13`, `scripts/release-pack.ts`의 목록 경로 주입은 todo 6의 `resolveBaselineSource(...)`와 `readBaseline(...)`을 씁니다. `loadPrivateSet(null)`인 `test/unit/private-strings.test.ts:49,69`는 `hashOnlySource()`를 씁니다. 이 todo에서는 시험의 단언을 바꾸지 않습니다(원천 단언은 todo 19, 릴리스 판정은 todo 12). 고치기 전에 `lsp_find_references`로 `loadPrivateSet`, `resolvePrivateList`, `withUser`, `tildeHome`의 참조를 다시 모아 이 목록과 대조합니다. `docs/security-check.md:18`의 옛 경로도 이 todo에서 고칩니다. todo 1·2·3과 이 todo를 한 커밋으로 만듭니다(todo 1·3은 단독으로도 컴파일되므로 따로 커밋해도 됩니다).
  Closes: GAP-2
  Parallelization: Wave 1 | Blocked by: 1,2,3 | Blocks: 5,7,12
  References: 위 경로들. 패키지 경계 `package.json:8-33`. `scripts/secret-rules.ts`와 규칙 JSON 2개는 움직이지 않습니다(D2).
  Acceptance criteria: `grep -rn "scripts/private-strings\.ts\|scripts/dex-strings\.ts" src scripts host web android docs/security-check.md test --exclude-dir=mutation`이 비어 있습니다(설계 문서·패치 노트·`.omo/evidence`의 과거 기록은 대상이 아닙니다. `test/mutation/`의 동등 변이 키는 todo 5가 고치고 그 todo에서 확인합니다). `grep -rn "loadPrivateSet(null" src test scripts`가 비어 있습니다. `bun run typecheck` 0. `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`이 통과합니다.
  QA scenarios: happy - `bun run test:all` 전체 통과(단위 + 계약 + tsc). failure - 일부러 한 호출 지점을 옛 경로로 되돌리면 `typecheck`가 실패합니다. Evidence `.omo/evidence/security-scan-unification/task-4.log`
  Recommended task executor category: deep-low
  Commit: Y | `refactor(security): point every caller at src/security and delete the old scripts paths`

- [ ] 5. 변이 감시 경로와 동등 변이 키 재지정
  What to do / Must NOT do: `test/unit/private-strings.guards.ts:14`의 `SCRIPT_FILE`을 `src/security/repo-scan.ts`로 바꾸고, `MUTATION_REGIONS`의 16개 anchor를 두 새 파일(`terms.ts`, `repo-scan.ts`)로 나눕니다. `test/mutation/private-strings.test.ts:15-20`의 동등 변이 키 5개의 경로 접두사를 새 경로로 고칩니다(사유 문장은 그대로). `runScriptMutant`(`:23-36`)가 임시 폴더에 쓰는 파일 이름과 복사하는 보조 파일 경로를 새 구조에 맞게 고칩니다(규칙 세 파일은 여전히 `scripts/`에서 복사). `test/mutation/private-git-scope.test.ts`, `test/mutation/private-dex.test.ts`, `test/mutation/secret-scan.test.ts`에도 같은 재지정을 합니다. 변이 수(`ZGW_MUTATION_COUNT`, `test/mutation/private-strings.test.ts:40`), 시간 상한(`ZGW_MUTATION_FILE_S`·`ZGW_MUTATION_TOTAL_S`, `scripts/mutation-run.ts:22-23`), 시드 방식(실행마다 새 무작위, `:39`)을 바꾸지 않습니다. 임시 폴더는 저장소 구조를 그대로 흉내 냅니다(`src/security/`와 `scripts/`). 새 모듈이 `../../scripts/secret-rules.ts`를 import하기 때문입니다(`test/fixtures/mutation.ts:211`의 `src`·`root` 전달 방식). 동등 변이 키의 `#<번호>`가 구간이 두 파일로 나뉘며 바뀌면, 같은 줄 내용을 기준으로 새 번호를 적습니다. 동등 변이 목록에 새 항목을 사유 없이 넣지 않습니다.
  Closes: GAP-2
  Parallelization: Wave 1 | Blocked by: 4 | Blocks: 7,F6
  References: `test/unit/private-strings.guards.ts:14-24`, `test/mutation/private-strings.test.ts:1-60`, `test/mutation/private-git-scope.test.ts:50-60`, `test/mutation/secret-scan.test.ts:16-30`, `test/fixtures/mutation.ts:262-275`(`runMutant`의 `copy`와 `dependencies`), `test/unit/mutation-runner.guards.ts:45-55`.
  Acceptance criteria: `ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-scan-unification env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation private-strings private-git-scope private-dex secret-scan`이 통과하고, 각 묶음에서 만든 변이 수가 0이 아니며 살아남은 변이가 0입니다. 영수증 JSON에 시드와 변이 목록이 있습니다. `grep -rn "scripts/private-strings\.ts\|scripts/dex-strings\.ts" test/mutation`이 비어 있습니다.
  QA scenarios: happy - 새 시드로 네 묶음 실행, 살아남은 변이 0. failure - `ZGW_MUTATION_SEED`로 같은 시드를 다시 돌리면 같은 변이와 같은 결과가 나옵니다(재현). 또한 `SCRIPT_FILE`을 존재하지 않는 경로로 두면 실행이 실패합니다(조용한 통과가 아님). Evidence: 변이 시험 파일이 `.omo/evidence/security-scan-unification/`에 쓰는 `<ISO>-<묶음>-seed<seed>.json`(이름은 실행기가 정합니다)
  Recommended task executor category: deep-low
  Commit: Y | `test(security): re-point the mutation guards at src/security`

- [ ] 6. 기준 파일 계약 모듈 `src/security/baseline.ts`
  What to do / Must NOT do: 쓰는 쪽과 읽는 쪽이 함께 쓰는 순수 계약만 만듭니다. 내용: `SCHEMA_VERSION`(정수 1), `BaselineFile` 타입(`schemaVersion`, `baselineId`, `revision`, `terms`, `home`, `user`, `allow`, `exportedAt`, `gatewayVersion`), `parseBaseline(text) → Result`, `resolveBaselineSource({ baselineFlag, env, paths }) → Source`(선택만, 검증은 하지 않음. 인자 해석은 todo 13이 하고 `--baseline` 값만 넘깁니다. 기본 경로는 `runtimePaths(env).secrets`입니다), `readBaseline(source) → { ok, file } | { error: "missing"|"unreadable"|"invalid"|"unsupported"|"empty"|"insecure" }`, `writeBaselineAtomic(path, file)`(같은 폴더 임시 파일을 `open`에서 바로 mode 0600으로 만들고, `fsync` 뒤 `rename`. 폴더는 0700으로 만듭니다). `baselineId`는 설치마다 한 번 만드는 불투명 문자열입니다(개정 번호만으로는 다른 설치의 파일을 구분할 수 없습니다). 저장은 todo 9가 맡습니다. 호환 원천 두 개도 내보냅니다: `legacyListSource(path)`(옛 평문 목록, 기존 `parseList` 형식), `hashOnlySource()`(용어 없이 해시와 일반 규칙만. CI 선언 변수가 있을 때와 해시 전용 단위 시험에서만 씁니다, todo 19). 선택(어느 원천을 쓸지)과 검증(그 원천이 쓸 수 있는지)을 분리합니다. 평문 값을 로그나 오류 메시지에 넣지 않습니다. `node:crypto`와 `node:fs`만 씁니다. store와 HTTP를 모르게 합니다.
  Closes: GAP-7, GAP-8, IS-5
  Parallelization: Wave 1 | Blocked by: 1 | Blocks: 2,9,14,15
  References: 경로는 `src/runtime/paths.ts:98,114`의 `secrets` 폴더를 씁니다. 시험용 덮어쓰기 변수 이름은 `ZGW_SECURITY_BASELINE_FILE`이고 기존 변수 이름 방식(`ZGW_SECURITY_CHECK_FILE`, `src/runtime/paths.ts:112`)과 같습니다. 원자적 교체의 기존 사례는 `src/store.ts`의 DB 권한 처리(600)와 `MessageGuard`의 설정 파일 쓰기입니다.
  Acceptance criteria: `bun run typecheck` 0. 새 단위 시험이 `readBaseline`의 오류 종류 여섯 가지를 각각 단언합니다. `writeBaselineAtomic` 뒤 `statSync(path).mode & 0o777 === 0o600`이고 폴더는 `0o700`입니다. 임시 파일이 남지 않습니다. 쓰는 도중 죽어도 옛 파일이 그대로 있습니다(임시 파일에만 쓴 상태를 흉내 내어 확인).
  QA scenarios: happy - 기준을 쓰고 다시 읽어 같은 내용을 얻습니다. failure - 권한 0644 파일은 `insecure`, 빈 JSON은 `invalid`, `schemaVersion: 2`는 `unsupported`, 용어 0개는 `empty`를 돌려줍니다. 각 사례가 종료 코드 결정으로 이어지는지는 todo 14에서 확인합니다. 변이 guard: 권한 비교와 schema 비교를 바꾸는 변이를 잡습니다. Evidence `.omo/evidence/security-scan-unification/task-6.json`
  Recommended task executor category: deep-high
  Commit: Y | `feat(security): add the baseline file contract (src/security/baseline.ts)`

- [ ] 7. 패키지 모양과 보안검사 문서의 경로 갱신
  What to do / Must NOT do: `scripts/package-shape.ts`의 `FORBIDDEN_BASENAMES`에 `security-baseline.json`을 더합니다(`private-strings`는 이미 있습니다). `REQUIRED_FILES`에 `src/security/repo-scan.ts`를 더합니다. `docs/security-check.md`의 `scripts/private-strings.ts` 언급(18행 등)을 새 경로로 고칩니다. `test/unit/private-strings.test.ts:34`가 내용까지 검사하는 파일 목록(`docs/security-check.md`, `scripts/secret-rules.ts`)에 `src/security/terms.ts`, `src/security/repo-scan.ts`, `src/security/baseline.ts`를 더합니다. 규칙 문서의 탐지 항목 표(35-70행)는 바꾸지 않습니다.
  Closes: GAP-2
  Parallelization: Wave 1 | Blocked by: 4,5 | Blocks: 8,13
  References: `scripts/package-shape.ts:6-10`(`REQUIRED_FILES`)와 `:14-18`(`FORBIDDEN_BASENAMES`, `private-strings`가 이미 있는 목록), `docs/security-check.md:16-33`, `test/unit/private-strings.test.ts:32-35,82-88`.
  Acceptance criteria: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` 통과. `bun test test/unit/private-strings.test.ts`의 패키지 모양 시험이 통과합니다. `npm pack --dry-run --json --ignore-scripts` 결과에 `src/security/`의 세 파일이 있고 `security-baseline.json`이 없습니다.
  QA scenarios: happy - 패키지 파일 목록에 새 모듈이 있고 금지 파일이 없습니다. failure - 금지 목록에 `security-baseline.json`을 넣기 전 상태로 되돌리고 그 이름의 파일을 만들면 시험이 실패합니다. Evidence `.omo/evidence/security-scan-unification/task-7.log`
  Recommended task executor category: quick
  Commit: Y | `chore(security): keep the baseline file out of the package and scan the new modules`

### 2단계 - 게이트웨이 기준 저장·내보내기·가져오기 (브랜치 `feat/security-baseline-store`)

- [ ] 8. 기준 용어 테이블과 허용 범위 저장
  What to do / Must NOT do: `src/store.ts`에 `CREATE TABLE IF NOT EXISTS security_baseline_terms (id TEXT PRIMARY KEY, value TEXT COLLATE BINARY NOT NULL UNIQUE, data TEXT NOT NULL)`을 더합니다. 기존 `security_allow_revision`을 기준 개정에도 함께 씁니다(두 번째 개정 수단을 만들지 않습니다). 기존 `security_allowed_values`의 `data` JSON에 `scopes` 칸을 더합니다. 스키마는 바꾸지 않습니다. 읽을 때 `scopes`가 없으면 `["transport"]`로 읽습니다. 메서드: `securityBaselineTerms()`, `addSecurityBaselineTerm(value)`, `removeSecurityBaselineTerm(id)`, `setSecurityAllowScopes(id, scopes)`. 모든 쓰기는 개정을 1 올립니다. 저장 전에 앞뒤 공백을 지우고 `normalizeTerm`(NFC + 소문자)을 적용한 값을 저장하고 그 값으로 UNIQUE를 판정합니다. 일치는 소문자 본문에서 `includes`로 하므로(`scripts/private-strings.ts:101-102`) 대문자로 저장한 용어는 영원히 걸리지 않기 때문입니다. 거부: 빈 값, 3글자 미만 값(계정 이름의 기존 3글자 기준과 같음; 1글자 용어는 모든 파일을 걸리게 합니다), 루프백 값(`src/security/terms.ts`의 `LOOPBACK` 판정 재사용). 거부 사유 코드는 `empty`·`too_short`·`loopback`입니다(부록 A). 기존 `security_allowed_values`, `security_holds`, `decisions` 테이블의 구조와 기존 행을 바꾸지 않습니다. 운영 DB를 직접 열지 않습니다(이 todo는 코드와 격리 DB 시험만 합니다).
  Closes: GAP-1, GAP-5
  Parallelization: Wave 2a | Blocked by: 7 | Blocks: 9
  References: `src/store.ts`의 생성자 끝 블록(`security_allowed_values`·`security_allow_revision`·`security_holds` 생성)과 `securityAllowedValues()`, `src/security-allow.ts:22-30`(`AllowedValue` 타입), 마이그레이션 방식은 `src/cli/migrate.ts`.
  Acceptance criteria: `bun run typecheck` 0. 새 단위 시험이 격리 임시 DB에서 테이블 생성, 중복 값 거부(UNIQUE), 루프백 거부, 개정 증가, `scopes` 없는 기존 행을 `["transport"]`로 읽는 것을 단언합니다. 기존 `test/unit/security-check.backend.test.ts`가 그대로 통과합니다.
  QA scenarios: happy - 용어 2개를 넣고 개정이 2 오르는 것을 확인. failure - 같은 값을 두 번 넣으면 거부되고 개정이 오르지 않습니다. `scopes: ["repo"]`만 든 입력은 거부합니다(전송 허용 없이 저장소 허용만 두지 않습니다, D7). 대문자로 넣은 값이 소문자로 저장되고, 대소문자만 다른 값은 중복으로 거부됩니다. 변이 guard: 개정 증가 조건과 기본 `scopes` 판정을 바꾸는 변이를 잡습니다. Evidence `.omo/evidence/security-scan-unification/task-8.json`
  Recommended task executor category: deep-low
  Commit: Y | `feat(security): store baseline terms and per-value allow scopes`

- [ ] 9. 기준 투영과 내보내기 (`src/security-baseline.ts`)
  What to do / Must NOT do: DB의 용어·허용 값을 `BaselineFile`로 투영하고 `writeBaselineAtomic`으로 내보냅니다. 자동 항목(`home`, `user`)은 내보낼 때 계산합니다(기본 `homedir()`와 `userInfo().username`). 시험이 합성 값을 넣을 수 있게 `deps.home`·`deps.user`를 주입받습니다. DB에 저장하지 않습니다. 계산은 todo 1의 `machineTerms`를 씁니다(3글자 미만 계정 이름 제외, `home`은 용어가 아님). `baselineId`는 첫 내보내기 때 `crypto.randomUUID()`로 만들어 기존 `settings` 테이블 키 `security.baselineId`에 저장합니다(`src/store.ts:508`, `getSetting`:1259, `setSetting`:1263). **누출 방지**: 자동 항목(홈 경로·계정 이름)과 같은 값을 가진 허용 항목에서는 `"repo"`를 빼고 내보냅니다. 내보내기 시점(전부): 새 기준 API 쓰기(todo 10), 기존 보안 확인함의 기억 경로(`src/security-check.ts:378-385` → `src/store.ts:733-743`), 기존 허용 값 삭제(`src/store.ts:764-769`), 게이트웨이 시작. 각 쓰기가 DB에 확정된 뒤 같은 흐름에서 동기적으로 파일을 씁니다. **파일 쓰기가 실패해도 응답은 바꾸지 않습니다**(보안 확인함의 기존 응답 무변경, IS-6). 대신 `/api/health`의 `security.exportError`에 오류 코드를 남기고 로그에 한 줄 씁니다(값 없음). 그러면 파일 개정이 서비스 개정보다 낮아지므로 `zigmini scan`의 개정 확인(todo 15)이 종료 코드 3으로 막습니다(실패 쪽으로 닫힘). 다음 성공한 내보내기가 `exportError`를 비웁니다. 시작 때 실패해도 게이트웨이는 뜹니다. 경로는 자기 `ZIGMINI_HOME`에서 가져옵니다(다른 홈의 파일을 덮어쓰지 않습니다). 평문 값을 로그에 쓰지 않습니다(건수와 개정만).
  Closes: GAP-1, GAP-8, IS-3
  Parallelization: Wave 2a | Blocked by: 6,8 | Blocks: 10,11,19
  References: `src/security/baseline.ts`(todo 6), `src/runtime/paths.ts:88-128`, `src/store.ts`(todo 8의 메서드), 기존 이벤트 발행 방식 `src/main.ts:153-163`.
  Acceptance criteria: `bun run typecheck` 0. 격리 홈 단위 시험: 용어를 넣으면 파일이 생기고 권한이 600, 폴더가 700입니다. 개정이 DB 개정과 같습니다. 자동 항목과 같은 허용 값에서 `"repo"`가 빠집니다. 파일 쓰기 실패를 흉내 내면(폴더를 읽기 전용으로) 쓰기 응답은 그대로이고 `exportError`가 채워집니다. 주입한 합성 계정 이름이 파일의 `user`와 용어 계산에 쓰입니다(IS-3). `settings`의 `security.baselineId`가 두 번째 내보내기에서 바뀌지 않습니다. 임시 파일이 남지 않습니다.
  QA scenarios: happy - 용어 추가 → 파일의 `revision`과 `terms` 개수가 맞습니다. failure - 홈 경로를 전송 허용 + 저장소 허용으로 넣어도 내보낸 파일에는 저장소 허용이 없습니다(누출 방지). 변이 guard: 누출 방지 조건과 개정 복사를 바꾸는 변이를 잡습니다. Evidence `.omo/evidence/security-scan-unification/task-9.json`
  Recommended task executor category: deep-high
  Commit: Y | `feat(security): project the baseline to a 600-mode file on every change`

- [ ] 10. 기준 API와 개정 엔드포인트
  What to do / Must NOT do: `GET/POST/DELETE /api/settings/security-check/baseline`(용어 목록·추가·삭제)과 `GET /api/settings/security-check/baseline/revision`(개정만)을 더합니다. 기존 `allowed-values` 경로에 `PATCH`를 더해 `scopes`를 바꿉니다. 개정 불일치는 기존 방식대로 409로 답합니다. `/api/health`의 응답에 `security: { baselineRevision, baselineId, exportError }`를 더합니다(기존 칸은 바꾸지 않습니다). `revision` 응답은 `{ revision: <정수>, baselineId: <문자열> }`만 담습니다. 용어 값 자체는 `GET /baseline`만 돌려주고 `revision` 응답에는 넣지 않습니다. 기존 `/api/settings/security-check`(켜기·끄기)와 `/api/security-check/held`의 동작과 응답을 바꾸지 않습니다. **요청·응답 JSON, 오류 코드, 신뢰 포트 규칙은 아래 "계약 부록 A"를 그대로 따릅니다.** 모든 소비자(todo 11, 15, 20, 21, 23)는 같은 부록을 읽습니다.
  Closes: GAP-5, IS-7
  Parallelization: Wave 2a | Blocked by: 9 | Blocks: 11,20,21,23,27
  References: `src/security-check.ts:55`(`SECURITY_CHECK_PATH`), `:541-542`(`allowed-values` 경로와 409 처리), `src/main.ts:668-676`(기존 등록), `:743-760`(`/api/health` 응답).
  Acceptance criteria: `bun run typecheck` 0. 새 계약 시험 `test/contract/security-baseline.contract.test.ts`가 `test/contract/harness.ts`의 격리 게이트웨이(`ZIGMINI_HOME`·`ZGW_HOME`·`ZGW_PORT`·`ZGW_LAN_PORT` 격리)에서 부록 A의 경로를 모두 호출하고 응답 모양을 단언하며, 포트별 규칙도 단언합니다: 앱 포트에서 기기 인증이 있는 DELETE는 200, 기기 인증이 없는 DELETE는 앱 포트 게이트가 거부, 앱 포트의 POST·PATCH는 403. 그리고 개정 충돌 409와 `/api/health`의 새 칸을 단언합니다. `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:contract` 통과.
  QA scenarios: happy - 용어 추가 뒤 `revision`이 오르고 `/api/health`의 개정이 같습니다. failure - 낡은 개정으로 `PATCH`하면 409이고 값이 바뀌지 않습니다. `revision` 응답에 용어 값이 없습니다(`JSON.stringify(response)`에 용어가 없음을 단언). Evidence `.omo/evidence/security-scan-unification/task-10.json`
  Recommended task executor category: deep-low
  Commit: Y | `feat(security): add the baseline API and the revision endpoint`

- [ ] 11. `zigmini security import-baseline` 명령
  What to do / Must NOT do: `zigmini security import-baseline [--from <파일>] [--dry-run]`을 새 파일 `src/cli/security-import.ts`(`parseImportArgs`/`runImport(options, deps)`/`systemImportDeps()`)에 만듭니다. 읽는 파일은 `--from` → `ZIGMINI_PRIVATE_STRINGS` → `~/.zigmini-release/private-strings` 순서입니다. 형식은 기존 `parseList`와 같습니다(한 줄 한 값, 빈 줄과 `#` 주석 제외, 소문자). 중복은 무시하고, 루프백 값은 거부합니다. **운영 DB를 직접 열지 않습니다.** 돌고 있는 게이트웨이의 `POST /api/settings/security-check/baseline`으로만 씁니다. 게이트웨이가 답하지 않으면 종료 코드 2로 "게이트웨이가 켜져 있어야 가져올 수 있습니다"를 출력합니다. `--direct-db` 같은 우회 경로를 만들지 않습니다. 주소는 `http://127.0.0.1:${runtimePaths(env).ports.web}`입니다(포트는 `ZGW_PORT`, `src/runtime/paths.ts:130`). 모든 QA는 `ZGW_PORT`를 18640-18660의 격리 포트로 둡니다. 빼먹으면 운영 8700을 부릅니다. `src/cli/main.ts`와 `src/cli/messages.ts`(en·ko 도움말 한 줄)에 `security` 명령 등록을 이 todo에서 합니다. todo 18은 `scan`만 등록합니다. 보고는 건수만 합니다(읽은 줄, 새로 넣은 값, 중복, 거부). 값을 출력하지 않습니다. 원본 파일을 지우지 않습니다. 가져온 사실을 적은 표시 파일(`runtimePaths(env).secrets/baseline-imported`, 기본 `~/.zigmini/secrets/baseline-imported`, 권한 600, 내용 `{"importedAt":"<ISO>","count":<n>,"source":"<~로 쓴 경로>"}`)을 남깁니다.
  Closes: GAP-6, IS-1
  Parallelization: Wave 2a | Blocked by: 9,10 | Blocks: 12,18
  References: `scripts/private-strings.ts:244-252`의 기존 해석 방식(이동 뒤 `src/security/terms.ts`·`repo-scan.ts`), CLI 등록 방식 `src/cli/main.ts:59-120`, 기존 CLI→게이트웨이 HTTP 사용 사례 `src/cli/pair.ts`와 `src/update/cli.ts`.
  Acceptance criteria: `bun run typecheck` 0. 격리 게이트웨이 계약 시험: 합성 목록 파일(값은 실행 시 조립)을 가져오면 건수가 맞고, `--dry-run`은 아무것도 쓰지 않습니다. 게이트웨이를 끈 상태에서는 종료 코드 2입니다. 새 실행 경로가 운영 DB를 열지 않습니다: `grep -n "gateway.sqlite\|bun:sqlite\|Store" src/cli/security-import.ts src/cli/scan.ts src/security/*.ts`가 비어 있습니다(기존 `src/cli/migrate.ts`의 DB 경로는 대상이 아니며 바꾸지 않습니다). 단위 시험이 `runImport`에 기록용 `deps.fetch`·`deps.readFile`을 주입하고, 읽은 파일이 목록 파일 하나뿐이며 쓰기는 `POST /api/settings/security-check/baseline` 요청뿐인 것을 단언합니다. 시험은 `test/contract/harness.ts`로 격리 게이트웨이를 띄우고, 끝나면(실패해도) 하네스 정리와 `python3 test/fixtures/owned-processes.py <격리 루트> --stop`(격리 루트는 첫 인자로 꼭 넘깁니다. 도구는 이름이 `zgw-contract-` 또는 `zgw-inbox-server-`로 시작하는 루트만 받습니다, `test/fixtures/owned-processes.py:109-111`)으로 남은 프로세스를 정리합니다.
  QA scenarios: happy - 3줄(중복 1줄 포함) 목록 → "읽음 3, 새로 2, 중복 1". failure - 루프백 값이 든 목록은 그 줄을 거부하고 건수에 적습니다. 출력에 값이 없습니다(`toContain` 반대 단언). Evidence `.omo/evidence/security-scan-unification/task-11.json`
  Recommended task executor category: deep-low
  Commit: Y | `feat(cli): import the release private list into the gateway baseline`

- [ ] 12. 릴리스 스크립트의 기준 읽기 순서 교체
  What to do / Must NOT do: `scripts/release-pack.ts:177`의 `private_list_missing`과 `scripts/release-publish.ts:152`의 같은 판정을 새 읽기 순서(기준 파일 → 옛 평문 목록)로 바꿉니다. 메시지에 게이트웨이 기준 파일 경로를 더합니다(홈은 `~`로 씁니다). 옛 평문 목록만 있을 때도 통과시키되 한 줄 경고를 출력합니다. 릴리스 검사의 나머지 실패 정책(`secret_scan_failed`, 버전 일치, APK 검사)을 바꾸지 않습니다.
  Closes: GAP-6
  Parallelization: Wave 2a | Blocked by: 4,11 | Blocks: -
  References: `scripts/release-pack.ts:165-195`, `scripts/release-publish.ts:140-165`, 새 계약 `src/security/baseline.ts`.
  Acceptance criteria: `bun run typecheck` 0. 단위 시험: 기준 파일만 있을 때 통과, 옛 목록만 있을 때 통과 + 경고 1줄, 둘 다 없을 때 `private_list_missing`으로 실패. 기존 릴리스 시험이 통과합니다. 시험은 `scripts/release-pack.ts`의 `Exec` 주입 지점(`:32`)으로 사전 검사만 돌리고 npm login·이름 확인을 실제로 부르지 않습니다. 마지막 완료 기준: 2a 단계 게이트("단계 게이트" 절)를 통과하고 dev에 머지합니다.
  QA scenarios: happy - 기준 파일이 있는 격리 홈에서 `release-pack`의 사전 검사가 통과합니다. failure - 두 원천을 모두 없애면 실패하고 메시지에 두 경로가 모두 나옵니다. Evidence `.omo/evidence/security-scan-unification/task-12.log`
  Recommended task executor category: deep-low
  Commit: Y | `fix(release): read the private baseline from the gateway file first`

### 3단계 - `zigmini scan` 명령 (브랜치 `feat/security-scan-cli`)

- [ ] 13. `src/cli/scan.ts` 인자 계약과 실행 순서
  What to do / Must NOT do: `parseScanArgs`와 `runScan(options, deps)`를 기존 CLI 방식(`src/cli/migrate.ts`, `src/cli/doctor.ts`)대로 만듭니다. 명령: `zigmini scan [<저장소 경로>] [--scope all|tracked|git] [--dev-ref <ref>] [--git-dir <경로>] [--baseline <파일>] [--json] [--out <파일>] [--sync-hashes] [--prune] [--exceptions <파일>] [--quiet] [--help]`. 실행 순서를 고정합니다: (1) 인자 해석과 조합 검증 → (2) 저장소·ref·출력 대상 검증 → (3) 기준 선택과 검증 → (4) 개정 확인 → (5) 검사 또는 해시 동기화 → (6) 보고 출력. 종료 코드: 0 발견 없음, 1 발견 있음, 2 사용법·입력·출력 오류(검사를 끝내지 못한 경우 포함), 3 기준 없음·낡음(검사를 시작하지 못함). 조합 규칙(모두 종료 코드 2): `--sync-hashes`와 명시한 `--scope`를 함께 쓰기, `--sync-hashes`와 `--dev-ref`, `--scope tracked`와 `--dev-ref`, 같은 옵션을 두 번 쓰기, 옵션 값 누락, 모르는 옵션, 저장소 피연산자 2개 이상, `--git-dir`가 가리키는 저장소와 위치 인자가 다름, `--out` 대상이 이미 있음(심볼릭 링크 포함, 덮어쓰기 플래그 없음), `--out`이 기준 파일·해시 파일·Git 자료를 가리킴, `--prune`을 `--sync-hashes` 없이 쓰기, `--exceptions`와 `--scope tracked`, `--exceptions`와 `--sync-hashes`. `--help`·`-h`는 다른 인자와 관계없이 사용법을 출력하고 0입니다. `--exceptions <파일>`은 항상 명시해야 하며 자동으로 찾지 않습니다(형식은 todo 2; 형식 오류·잘못된 OID는 2). HEAD 선택: `zigmini scan <경로>`는 그 작업 트리의 HEAD(`git -C <경로> rev-parse HEAD`)와 공통 Git 폴더의 객체를 씁니다. 그래서 linked worktree에서도 작업 브랜치 커밋을 검사합니다(todo 19도 같은 선택). 출력 문구는 `resolveLanguage`(`src/cli/main.ts:54`)로 en·ko를 고르고, 시험은 문구가 아니라 종료 코드와 요약 JSON 칸을 단언합니다. bare 저장소는 `--scope git`만 허용합니다. `--json`과 `--quiet`를 함께 쓰는 것은 허용하고 요약만 출력합니다. `--dev-ref`는 범위를 바꾸는 플래그가 아니라 **확인용**입니다: `dev`, `refs/heads/dev`, `origin/dev`, `refs/remotes/origin/dev`만 받고, 그 ref가 없으면 종료 코드 2이며, 검사 범위는 그대로 HEAD + 로컬 `dev` + `origin/dev` + 모든 태그입니다. 임의 브랜치·PR ref·OID·리비전 식을 받지 않습니다.
  Closes: GAP-3, IS-4
  Parallelization: Wave 2b | Blocked by: 7 | Blocks: 14,15,16,17,18
  References: 기존 CLI 틀 `src/cli/migrate.ts`(`parseMigrateArgs`/`runMigrate`/`systemMigrateDeps`), `src/cli/doctor.ts`, 종료 코드 상수 `src/cli/migrate.ts`(`EXIT_USAGE`), 범위 정책 `src/security/repo-scan.ts`의 `SCOPE_REF`와 `docs/security-check.md:16-27`.
  Acceptance criteria: `bun run typecheck` 0. 표 기반 단위 시험이 위 조합 전부를 한 사례씩 단언합니다. 잘못된 조합은 기준을 읽기 전에 2를 돌려줍니다(기준이 없는 환경에서도 2가 나와야 하며 3이 아닙니다).
  QA scenarios: happy - `--scope all` 기본값과 각 플래그의 정상 조합이 해석됩니다. failure - 위 금지 조합 각각이 2이고, 메시지에 어떤 조합이 문제인지 적습니다. 변이 guard: 조합 판정과 종료 코드 우선순위를 바꾸는 변이를 잡습니다. Evidence `.omo/evidence/security-scan-unification/task-13.json`. 시험 파일: `test/unit/security-scan-cli.test.ts`(guard는 부록 B)
  Recommended task executor category: deep-high
  Commit: Y | `feat(cli): add the zigmini scan argument contract and exit codes`

- [ ] 14. 기준 선택과 검증 절차
  What to do / Must NOT do: 읽기 순서를 **선택**과 **검증**으로 나눕니다. 선택: `--baseline` → `ZGW_SECURITY_BASELINE_FILE` → `runtimePaths(env).secrets/security-baseline.json`(기본 `~/.zigmini/secrets/security-baseline.json`, 있을 때) → `ZIGMINI_PRIVATE_STRINGS` 또는 `~/.zigmini-release/private-strings`(있을 때, 한 줄 경고) → 없음은 종료 코드 3. 명시한 원천(`--baseline`, 환경 변수)이 가리키는 파일이 없으면 아래 순서로 내려가지 않고 종료 코드 3입니다. 검증 결과별 종료 코드: 읽을 수 없음·일반 파일이 아님·심볼릭 링크·권한이 600이 아님·소유자가 다름·JSON 형식 오류·schema 버전 미지원·용어 항목이 잘못됨 → 2. 파일이 아예 없음·용어가 0개 → 3. 경로 검사 뒤가 아니라 **연 파일 설명자**를 검증합니다. 빈 환경 변수 값은 설정 오류(2)로 다룹니다. 옛 평문 목록을 쓸 때 경고는 `--quiet`에서도 출력합니다. 통과로 넘기는 분기를 만들지 않습니다. 옛 평문 목록에는 600·소유자·심볼릭 링크 검사를 적용하지 않습니다(지금 동작 유지). 어느 원천이든 `machineTerms`의 계정 이름 용어를 더합니다(지금 `withUser`와 같음).
  Closes: GAP-7, IS-5, IS-8
  Parallelization: Wave 2b | Blocked by: 2,6,13 | Blocks: 28,16,17,19
  References: `src/security/baseline.ts`(todo 6의 `Result`), 기존 해석 방식 `scripts/private-strings.ts:244-252`(이동 뒤 경로), 기존 환경 변수 처리 `src/runtime/paths.ts:88-100`.
  Acceptance criteria: `bun run typecheck` 0. 표 기반 단위 시험이 선택 4단계와 검증 8가지를 각각 단언합니다. `--baseline <없는 파일>`은 3이고, 기본 경로의 유효한 파일로 내려가지 않습니다. 권한 0644와 0400 모두 2입니다. 용어 0개는 3입니다.
  QA scenarios: happy - 유효한 기준 파일로 검사를 시작합니다. failure - 각 오류 종류가 정해진 코드를 내고 stderr가 비어 있지 않습니다. 변이 guard(20% 대상): 원천 순서, 권한 비교, 코드 2/3 분기를 바꾸는 변이를 잡습니다. Evidence `.omo/evidence/security-scan-unification/task-14.json`
  Recommended task executor category: deep-high
  Commit: Y | `feat(cli): resolve and validate the scan baseline without silent downgrades`

- [ ] 15. 개정 확인 (1초 예산)
  What to do / Must NOT do: 게이트웨이가 닿으면 `GET /api/settings/security-check/baseline/revision`을 한 번 부릅니다. 예산 1,000ms는 **연결·헤더·본문·JSON 해석·검증까지 전부**를 포함하고 단조 시계로 잽니다. 재시도·리디렉트·두 번째 요청을 하지 않습니다. 연결 전·후를 구분해야 하므로 `fetch`가 아니라 `node:http` 요청과 socket의 `connect` 이벤트를 씁니다. 주소는 `http://127.0.0.1:${runtimePaths(env).ports.web}`(포트는 `ZGW_PORT`, `src/runtime/paths.ts:130`)이고 인증 없이 부릅니다. 모든 QA는 `ZGW_PORT`를 격리 포트나 닫힌 포트로 둡니다(빼먹으면 운영 8700을 부릅니다). HTTP 200, JSON, 본문 4,096바이트 이하만 받습니다. 예산 경계는 엄격 비교입니다(정확히 1,000ms는 실패). 늦게 온 응답이 이미 정한 결과를 뒤집지 못합니다. 분류: 연결 거부·호스트 도달 불가·연결 전 예산 만료 → 확인하지 않고 그대로 검사(`freshness: unchecked_offline`). 응답이 유효하고 개정이 같음 → 검사(`verified`). 서비스 개정이 더 큼 → 3(기준이 낡음). 파일 개정이 더 큼 또는 `baselineId`가 다름 → 3(기준 불일치). HTTP 오류·빈 응답·형식 오류·본문 초과·연결 후 예산 만료 → 3. 옛 평문 목록은 개정이 없으므로 게이트웨이가 답하는 상태에서는 3입니다(오프라인에서는 경고와 함께 통과). 시계와 전송을 주입해 시험합니다. 시험에서 `sleep`이나 실제 시간 대기를 쓰지 않습니다. 운영 게이트웨이에 다른 경로를 부르지 않습니다(사용자 결정 6). 종료 코드 3의 `freshness` 값: 서비스 개정이 더 큼 `stale`, 파일 개정이 더 큼 또는 `baselineId` 다름 `mismatch`, 응답 오류·형식 오류·연결 후 만료 `probe_failed`, 옛 목록인데 게이트웨이가 답함 `legacy_unverifiable`. `unchecked_offline`은 사람이 읽는 요약에도 출력합니다.
  Closes: IS-5
  Parallelization: Wave 2b | Blocked by: 6,13 | Blocks: 16
  References: `src/security/baseline.ts`의 `baselineId`·`revision`, 포트는 `src/runtime/paths.ts`의 `ports.web`, 기존 CLI의 fetch 사용 `src/update/cli.ts`.
  Acceptance criteria: `bun run typecheck` 0. 주입한 시계로 999.999ms 성공과 1,000ms 실패를 단언합니다. 분류 행렬의 모든 줄을 표 기반 시험으로 단언합니다. 늦은 응답이 결과를 바꾸지 않습니다. 시험 파일에 `sleep`·`setTimeout` 대기가 없습니다(`grep`으로 확인).
  QA scenarios: happy - 개정이 같으면 검사가 진행됩니다. failure - 서비스 개정이 더 크면 3이고 요약에 `freshness: stale`이 나옵니다. 서비스가 500을 주면 3입니다(오프라인과 다르게 다룹니다). 변이 guard(20% 대상): 비교 연산자, 엄격 경계, 오프라인 예외 범위를 바꾸는 변이를 잡습니다. Evidence `.omo/evidence/security-scan-unification/task-15.json`
  Recommended task executor category: deep-high
  Commit: Y | `feat(cli): check the baseline revision against the running gateway within one second`

- [ ] 28. 저장소 허용(`"repo"`) 적용
  What to do / Must NOT do: 기준 파일의 `allow` 중 `scopes`에 `"repo"`가 있는 값으로 저장소 검사 발견을 지웁니다. 위치: `src/security/repo-scan.ts`의 `applyRepoAllow(findings, allow, machine) → { kept, allowedRepo }`. `src/cli/scan.ts`(검사 뒤, 보고 전)와 todo 19의 저장소 시험이 같은 함수를 부릅니다. 일치 규칙(파일 하나 단위): (1) **허용 범위 모으기**: 그 파일의 출현 중 `normalizeTerm(token) === normalizeTerm(allow.value)`인 저장소 허용 값이 있는 출현의 `[start,end)`를 허용 범위로 모읍니다. 규칙 엔진 발견의 토큰은 보안 확인함이 기억하는 전체 값이므로(`src/security-allow.ts:68-99`의 `canonicalSecurityValue`), 예를 들어 비밀번호 이름에 값 `zorblax/suffix`를 따옴표로 대입한 합성 줄(실행 시 조립)에서 `zorblax/suffix`를 저장소 허용하면 그 위치 범위가 허용 범위가 됩니다. (2) **출현 판정**: 출현의 `[start,end)`가 어떤 허용 범위 안에 완전히 들어가면 그 출현은 허용됩니다. 그래서 같은 위치를 용어(`private-list`)·해시(`private-term`) 규칙이 겹쳐 잡은 `zorblax` 출현도, 기억된 전체 값의 범위 안에 있으면 허용됩니다. 범위 밖에 있는 같은 용어의 다른 출현은 허용되지 않습니다. (3) **발견 판정**: 발견의 출현 **전부**가 허용될 때만 그 발견을 지웁니다. 하나라도 남으면 발견을 그대로 둡니다(집계된 발견 하나가 허용하지 않은 출현을 함께 숨기지 않게). `canonicalSecurityValue`는 문자열만 돌려주므로, 그 문자열이 `[start,end)`를 덮는 본문 위치를 찾아 범위로 씁니다(본문의 부분 문자열이고 그 위치를 반드시 포함합니다). `hit.value`를 쓰지 않습니다. 용어 발견의 `value`는 원문이 아니라 등록 용어이므로(`scripts/private-strings.ts:102`), `value`로 비교하면 용어 `zorblax`와 허용 값 `zorblax`일 때 원문 `zorblax-extra`의 발견까지 지워집니다. 부분 문자열·접두사·줄 단위 일치를 쓰지 않습니다. 모든 발견 종류(`private-term`, `private-list`, `PATTERNS`, 규칙 엔진 발견)에 같은 규칙을 씁니다. 예외: 값이 `machineTerms`의 계정 이름과 같거나, 발견이 홈 경로(`user-home-path`) 종류이면 절대 지우지 않습니다(todo 9의 누출 방지와 같은 판정). `["transport"]`만 있는 값은 아무것도 지우지 않습니다. 기존 규칙 단위 허용(`scripts/secret-scan.allow.json`, `scripts/private-strings.ts:23-24,105`)은 지금처럼 규칙 엔진 발견에만 적용합니다. 용어·해시 발견은 그 허용으로 지워지지 않습니다. 지운 건수는 요약의 `allowedRepo`로 보고합니다(값 없음).
  Closes: GAP-5, IS-6
  Parallelization: Wave 2b | Blocked by: 14 | Blocks: 16,19
  References: `scripts/private-strings.ts:97-108`(`findPrivate`, 이동 뒤 `src/security/terms.ts`), `:23-24,105`(규칙 허용), `src/security-allow.ts:22-30`, 범위 판정은 todo 8·9.
  Acceptance criteria: `bun run typecheck` 0. 값 경계 시험(같은 공유 코드 경로, 모의 없음): 합성 본문 한 줄(예: 실행 시 조립한 비밀번호 이름에 합성 값을 대입한 줄, 기기 일련번호 이름 뒤에 합성 값을 둔 줄)을 이미 dev에 있는 `defaultChecker().runtimeOccurrences([본문])`(`src/security-check.ts:115`; `scan()`은 건수만 돌려주므로 쓰지 않습니다)에 넣어 나온 `canonicalValue`를 그대로 `allow` 항목(`scopes: ["transport","repo"]`)으로 담은 기준 파일을 todo 6의 `writeBaselineAtomic`으로 임시 폴더에 씁니다(2a의 Store·내보내기는 이 단계에서 아직 dev에 없으므로 쓰지 않습니다) → 그 파일을 `readBaseline`으로 읽고, 같은 줄을 커밋한 합성 저장소에 `scanTracked`·`scanGitObjects` 결과를 `applyRepoAllow`에 넣으면 남은 발견 0건(`allowedRepo` ≥ 1), 범위가 `["transport"]`이면 남은 발견 1건 이상. 이 시험은 함수를 직접 부르며 CLI와 Store를 쓰지 않습니다(`scan` 명령 등록은 todo 18, Store·내보내기는 2a입니다). Store 기억 → 내보내기 → 실제 CLI까지 이어지는 확인은 2a가 머지된 dev를 받은 뒤의 todo 19가 합니다. `test/unit/security-scan-cli.test.ts`의 표 기반 사례: 전송만 허용한 값은 그대로 걸림, 저장소 허용 값은 지워짐, 대소문자·NFC만 다른 값도 지워짐, 그 값을 포함한 더 긴 값은 걸림(용어 `zorblax` + 저장소 허용 `zorblax`일 때 원문 `zorblax`만 있는 파일은 지워지고, 원문 `zorblax-extra`만 있는 파일은 걸림; 혼합 허용: 한 파일에 `zorblax zorblax-extra`가 함께 있으면 걸림; 좌표 회귀: 공개 계정 이름이 앞에 있는 합성 본문(공개 계정 이름 + 비밀번호 이름에 값 `safeabcdef`를 대입한 부분 + 용어 `zorblx` 순서의 한 줄, 공개 계정 이름은 `PUBLIC_ACCOUNT`에 맞는 값을 실행 시 조립)에서 `safeabcdef`만 저장소 허용하면, 기준 용어 `zorblx`의 발견은 지워지지 않음(마스킹으로 위치가 밀려 허용 범위에 잘못 들어가지 않음); 겹친 탐지: 기준 용어 `zorblax`와 본문 비밀번호 이름에 값 `zorblax/suffix`를 따옴표로 대입한 합성 줄(실행 시 조립)에서 `zorblax/suffix`만 저장소 허용하면 규칙 엔진 발견과 그 범위 안의 용어 발견이 모두 지워지고, 같은 파일의 다른 줄에 따로 있는 `zorblax`는 걸림; 전체 허용: `zorblax-extra`도 저장소 허용이면 지워짐; 해시 전용 등록도 같은 세 경우를 검사합니다: 평문 기준 용어 없이 해시 목록에만 `zorblax`를 둔 합성 기준에서, 원문 `zorblax`만 있으면 지워지고, `zorblax-extra`만 있거나 둘이 섞여 있으면 걸림), 계정 이름과 같은 값과 홈 경로 발견은 저장소 허용이어도 걸림, `allowedRepo` 건수가 맞음.
  QA scenarios: happy - 합성 저장소에 합성 값 한 줄을 커밋하고 저장소 허용 없이 1, 저장소 허용 뒤 0(`allowedRepo: 1`). failure - 전송 허용만 켜면 여전히 1입니다. 용어와 허용 값이 같고 원문이 더 긴 토큰이면 여전히 1입니다. 변이 guard(부록 B): 정확 일치를 포함 검사로 바꾸는 변이, `tokens`를 `value`로 바꾸는 변이, 마스킹 위치 변환을 지우는 변이, "전부"를 "하나라도"로 바꾸는 변이, `"repo"` 판정을 `"transport"`로 바꾸는 변이, 계정 이름 예외를 지우는 변이를 잡습니다. Evidence `.omo/evidence/security-scan-unification/task-28.json`
  Recommended task executor category: deep-high
  Commit: Y | `feat(security): apply repository-scoped allow entries by exact value`

- [ ] 16. 보고 출력과 값 금지
  What to do / Must NOT do: 사람이 읽는 형식은 기존 형식을 유지합니다: `SECURITY_FINDING_COUNTS {"total":n,"byRule":{...}}` 한 줄, 위치 최대 50줄(`<규칙> <파일>:<행>`), 그리고 `... n findings`. `--json`은 JSON Lines입니다: 발견마다 한 줄, 마지막에 요약 한 줄. 요약에는 `status`(`complete`·`incomplete`·`not_scanned`), `didScan`, `source`(`baseline`·`legacy-list`), `revision`, `freshness`, `counts`가 들어갑니다. 종료 코드 3일 때는 `didScan: false`이고 셀 수 없는 숫자는 `null`입니다(0이 아닙니다). `--quiet`는 발견 줄만 없애고 요약·오류·경고는 남깁니다. `--out`은 보고 전체를 그 파일에 씁니다(없는 파일만, 배타적 생성). 출력 실패는 2입니다. **실제 값을 절대 쓰지 않습니다**: 규칙 id, 파일 경로, 행 번호만 씁니다. 홈 경로를 `~`로 바꾼 뒤 경로에 남은 기준 값을 `<redacted>`로 지웁니다(`test/unit/private-strings.test.ts:14-29`의 기존 방식). `scripts/secret-scan.ts`의 `redact()`(앞 네 글자를 남김)를 이 명령에 쓰지 않습니다. 파일 이름의 제어 문자를 `\uXXXX` 형식으로 escape해 보고 한 줄을 조작하지 못하게 합니다. `status: incomplete`는 검사를 시작한 뒤 읽기·Git 오류로 멈춘 경우입니다(종료 코드 2). 요약에 `allowedRepo`(todo 28)와 `hashes`(todo 2)를 넣습니다.
  Closes: IS-2, IS-4
  Parallelization: Wave 2b | Blocked by: 13,14,15,28 | Blocks: 18,19,27
  References: 기존 출력 방식 `test/unit/private-strings.test.ts:13-29`, `tildeHome`(`src/security/terms.ts`), 기존 보고 구조 `scripts/secret-scan.ts`의 report 타입.
  Acceptance criteria: `bun run typecheck` 0. 단위 시험이 네 종료 코드의 요약 모양을 각각 단언합니다. 합성 기준 값을 심은 합성 저장소에서 `JSON.stringify(보고)`에 그 값이 없습니다. `--out`이 이미 있는 파일을 가리키면 그 파일이 바뀌지 않고 2입니다.
  QA scenarios: happy - 발견 2건이 있는 합성 저장소에서 사람이 읽는 출력과 JSON Lines 출력이 같은 건수를 보여 줍니다. failure - 기준 값을 파일 이름에 넣어도 보고에 값이 나오지 않습니다. 변이 guard(20% 대상): 값 지우기와 `didScan` 판정을 바꾸는 변이를 잡습니다. Evidence `.omo/evidence/security-scan-unification/task-16.json`
  Recommended task executor category: deep-low
  Commit: Y | `feat(cli): report scan findings by location only, never by value`

- [ ] 17. `--sync-hashes` 해시 동기화
  What to do / Must NOT do: 검사하지 않고, 게이트웨이 평문 기준에서 salted 해시만 만들어 대상 저장소의 `scripts/private-strings.hashes.json`을 갱신합니다. **기본은 추가 전용**입니다(기존 해시와 합집합). 제거는 `--prune`이 함께 있을 때만 합니다(D5). 공개 저장소에서 사전 공격을 받을 수 있으므로 아래 값을 해시 목록에 넣지 않습니다: 정규화 길이 8글자 미만, ASCII 글자만으로 된 10글자 미만 값, 자동 항목(이 맥의 홈 경로·계정 이름), 루프백 값, 공개 GitHub 값. `HASH_SALT`를 바꾸지 않습니다. 기존 해시를 다시 만들지 않습니다. 평문·길이·출처를 파일에 쓰지 않습니다. 결과를 정렬하고 중복을 없애 같은 입력이면 같은 바이트가 나오게 합니다. 파일을 원자적으로 교체하고 심볼릭 링크 대상을 거부합니다. `git add`나 커밋을 하지 않습니다. `--json`·`--out`과 함께 쓸 수 있고 보고에만 적용합니다(`--out`은 해시 파일이 아닙니다). 첫 실행은 파일을 정렬해 다시 쓰므로 diff가 커질 수 있습니다(정상). 제외 기준값은 D8입니다. 제외만 남아도 종료 코드 0입니다(유효한 목록을 씁니다). 보고는 건수만 합니다: 입력 용어, 고유 용어, 중복, 제외 사유별 건수, 내보낸 해시 수, 파일이 바뀌었는지.
  Closes: IS-2
  Parallelization: Wave 2b | Blocked by: 13,14 | Blocks: 18
  References: `src/security/terms.ts`의 `hashTerm`·`normalizeTerm`, 기존 해시 파일 형식과 검증 `src/security/repo-scan.ts`의 `loadPrivateSet`, 해시 10개 이상 단언 `test/unit/private-strings.test.ts:44-50`.
  Acceptance criteria: `bun run typecheck` 0. 단위 시험: 제외 술어의 각 사유를 한 사례씩 단언합니다. 같은 입력으로 두 번 돌리면 바이트가 같습니다. 기본 실행이 기존 해시를 지우지 않습니다. `--prune`이 있을 때만 줄어듭니다. 파일에 평문이 없습니다. 게이트웨이 저장소에서 기본 실행 뒤 `bun test test/unit/private-strings.test.ts`가 그대로 통과합니다(해시 10개 이상 유지).
  QA scenarios: happy - 합성 기준 3개 중 2개가 제외되고 1개가 해시로 들어갑니다. failure - 전부 제외되면 해시 0개 목록을 쓰고 0을 돌려주며, "깨끗하다"는 뜻이 아니라고 보고에 적습니다. 변이 guard: 제외 기준값과 추가·제거 분기를 바꾸는 변이를 잡습니다. Evidence `.omo/evidence/security-scan-unification/task-17.json`
  Recommended task executor category: deep-low
  Commit: Y | `feat(cli): sync the salted hash list without publishing guessable terms`

- [ ] 18. 명령 등록과 도움말
  What to do / Must NOT do: `src/cli/main.ts`에 `scan`을 등록합니다. `security`는 todo 11이 등록합니다. 2a가 먼저 dev에 머지되므로 이 todo는 최신 dev를 머지한 뒤 같은 두 파일에 `scan` 줄만 더합니다. 동의 게이트는 `start`·`restart`만 막으므로(`src/consent/consent.ts:165`) `GATED_COMMANDS`를 바꾸지 않습니다. `src/cli/messages.ts`의 `MESSAGES.help`에 `scan [<repo>]` 한 줄을 영어와 한국어로 더합니다. 알 수 없는 명령이 여전히 종료 코드 2를 돌려주는 동작(`src/cli/main.ts:35`)을 바꾸지 않습니다. 명령이 게이트웨이를 켜거나 멈추지 않습니다.
  Closes: GAP-3
  Parallelization: Wave 2b | Blocked by: 11,13,16,17 | Blocks: 19,27
  References: `src/cli/main.ts:31-57,59-120`, `src/cli/messages.ts`의 `MESSAGES.help`(en·ko), `src/consent/consent.ts:165-169`.
  Acceptance criteria: `bun run typecheck` 0. `bun src/cli/main.ts scan --help`가 사용법을 출력하고 종료 코드 0입니다. `bun src/cli/main.ts nosuchcommand`가 2입니다. 도움말 두 언어에 새 명령이 있습니다. 기존 CLI 단위 시험이 통과합니다.
  QA scenarios: happy - `scan`과 `security import-baseline`이 등록되어 돕니다. failure - `zigmini scan --scope bogus`가 2이고 도움말을 함께 보여 줍니다. Evidence `.omo/evidence/security-scan-unification/task-18.log`
  Recommended task executor category: quick
  Commit: Y | `feat(cli): register zigmini scan and security import-baseline`

- [ ] 19. 게이트웨이 저장소 자체 검사를 새 모듈로 전환
  What to do / Must NOT do: `test/unit/private-strings.test.ts`가 새 모듈을 쓰게 하고, 기준 원천을 단언에 넣습니다: `source`가 `baseline` 또는 `legacy-list`여야 하며 용어 0개로 통과하지 않습니다(GAP-7 닫기). 검사 내용·범위·대상 파일 목록은 바꾸지 않습니다. CI에는 게이트웨이가 없으므로 CI 경로는 해시 목록과 일반 규칙으로 검사합니다(사용자 결정 2). 선언 변수는 `ZGW_SECURITY_BASELINE=hash-only`입니다. 이 변수가 있을 때만 `hashOnlySource()`(용어 없이 해시와 일반 규칙, 계정 이름 용어는 그대로 더함)로 돕니다. 선언 없이 기준 원천이 없으면 실패합니다. `.github/workflows/ci.yml`의 `unit` 작업(`:34` `bun test test/unit`)에 이 변수 한 줄(`env:`)을 더하는 것은 **허용된 CI 변경**입니다(변이 작업이 아니고, 다른 CI 줄은 바꾸지 않습니다). 지금 CI에서도 `withUser`가 실행 계정 이름을 용어로 더하므로(`scripts/private-strings.ts:181-184`), 고치기 전에 CI의 지금 동작을 증거에 기록하고 그 계정 이름 용어를 그대로 유지합니다. 게이트웨이 저장소에서는 해시 파일 없음과 해시 10개 미만을 실패로 둡니다(`test/unit/private-strings.test.ts:47`). Git 객체 검사는 작업 트리의 HEAD를 시작점에 넣습니다(todo 13과 같은 선택). 저장소 허용 CLI 끝에서 끝 확인(IS-6, todo 18에서 2a가 머지된 dev를 받은 뒤이므로 todo 8·9가 있습니다): `defaultChecker().runtimeOccurrences([본문])`가 돌려준 `canonicalValue` → 격리 Store에 기억(todo 8) → 범위 `["transport","repo"]` → todo 9로 기준 파일 내보내기를 만든 뒤 `ZGW_PORT=<닫힌 격리 포트> bun src/cli/main.ts scan <합성 저장소> --baseline <그 파일> --json`의 종료 코드가 0이고 요약의 `allowedRepo`가 1 이상, 범위가 `["transport"]`이면 종료 코드 1인 것을 확인합니다. 겹친 탐지 사례도 같은 CLI로 확인합니다: 격리 기준에 용어 `zorblax`(합성)를 넣고 본문 비밀번호 이름에 값 `zorblax/suffix`를 따옴표로 대입한 합성 줄(실행 시 조립)의 `defaultChecker().runtimeOccurrences([본문])`가 돌려준 `canonicalValue`(`zorblax/suffix`)를 기억한 뒤, 전송 전용이면 종료 코드 1, 저장소 허용이면 0(용어 발견도 함께 지워짐). 증거 `task-19-allow-e2e.json`. 병행 확인(사용자 결정 4)은 설치된 `zigmini`가 아니라 `ZGW_PORT=<닫힌 격리 포트> bun src/cli/main.ts scan --baseline <격리 기준 파일>`로 합니다(운영 게이트웨이는 아직 개정 경로가 없어 404 → 3이 되고, 설치된 패키지에는 아직 `scan`이 없습니다). 비교 키는 "계약 부록 C"입니다. 0건끼리의 비교는 증명이 아니므로 부록 C의 "폐기용 복제 절차"로 합성 발견 비교를 합니다(납품 브랜치에는 합성 커밋을 만들지 않습니다). `bun run test:all`에서 기존 검사를 지우지 않습니다. CI 작업 파일에 변이 작업을 넣지 않습니다.
  Closes: GAP-7, IS-5, IS-9
  Parallelization: Wave 2b | Blocked by: 1,2,9,14,16,18,28 | Blocks: 24,25,26,27
  References: `test/unit/private-strings.test.ts:31-42`, `.github/workflows/`의 `unit`·`contract` 작업, `docs/security-check.md:29-33`(최소 환경과 통합 전 검사).
  Acceptance criteria: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` 통과. 기준 파일이 없고 CI 선언도 없는 환경에서 그 시험이 **실패**합니다(지금은 통과합니다). 이 환경은 실제 파일을 옮기지 않고 명시 원천으로 만듭니다: `ZGW_SECURITY_BASELINE_FILE=<임시 폴더 안의 없는 경로> ZIGMINI_PRIVATE_STRINGS=<같은 폴더의 없는 경로> bun test test/unit/private-strings.test.ts`(명시 원천이 없으면 아래로 내려가지 않고 실패, todo 14). `~/.zigmini-release/private-strings`와 `~/.zigmini/secrets/`의 실제 파일은 건드리지 않습니다. `bun src/cli/main.ts scan`과 `test:all` 검사의 발견 집합이 부록 C의 키로 같습니다(깨끗한 트리 1회 + 합성 발견 1회, 증거 파일). 마지막 완료 기준: 2b 단계 게이트를 통과하고 dev에 머지합니다.
  QA scenarios: happy - 기준 파일이 있는 환경에서 둘 다 0건입니다. failure - 기준 파일을 치우면 `test:all`이 실패하고, CI 선언을 켜면 해시만으로 돌며 그 사실을 출력합니다. Evidence `.omo/evidence/security-scan-unification/task-19-parallel-compare.md`
  Recommended task executor category: deep-high
  Commit: Y | `test(security): require a baseline source for the repository check`

### 4단계 - 설정창 (브랜치 `feat/security-baseline-ui`)

- [ ] 20. 웹 설정창의 "보안 기준" 블록
  What to do / Must NOT do: `web/index.html`의 기존 `security-check` 절(180-199행) 안에 "보안 기준" 블록을 더합니다. 내용: 개인 문자열 목록 보기·추가·삭제, 자동 항목(홈 폴더 경로·계정 이름)을 읽기 전용으로 표시, 내보낸 기준 파일의 개정과 마지막 기록 시각. 값은 이 화면에서만 보입니다. 로직은 `web/security-inbox.js`에 더하고 기존 `createAllowedValues`(172행 근처)의 구조를 따릅니다. 기존 "보안검사" 켜기·끄기 버튼과 "기억한 정확한 값" 목록의 동작을 바꾸지 않습니다. 추가 입력은 값이 비면 막고, 루프백 값은 서버가 거부한 이유를 그대로 보여 줍니다. 값을 브라우저 저장소에 저장하지 않습니다.
  Closes: IS-1, IS-7
  Parallelization: Wave 3 | Blocked by: 10 | Blocks: 21,22,27
  References: `web/index.html:180-197`(절 전습니다), `web/security-inbox.js`(`ALLOWED_PATH`:3, `createSecurityInbox`:30, `createAllowedValues`:172, 목록 읽기 `:185`, 제거 `:221`), 타입 `web/security-inbox.d.ts`, API는 todo 10.
  Acceptance criteria: `bun run typecheck` 0. `bun test test/unit/security-web.test.ts` 통과(새 사례 포함). 목록 추가·삭제가 API를 부르고 화면이 갱신됩니다. 개정이 바뀌면 목록을 다시 읽습니다.
  QA scenarios: happy - 용어를 넣으면 목록에 나오고 개정이 오릅니다. failure - 서버가 409를 주면 화면이 최신 목록을 다시 읽고 덮어쓰지 않습니다. 변이 guard: 개정 비교와 목록 갱신 조건을 바꾸는 변이를 잡습니다. Evidence `.omo/evidence/security-scan-unification/task-20.json`
  Recommended task executor category: visual-engineering
  Commit: Y | `feat(web): manage the security baseline terms in settings`

- [ ] 21. 값마다 "저장소 검사에도 허용" 전환과 안내문 수정
  What to do / Must NOT do: "기억한 정확한 값" 각 행에 저장소 허용 전환을 더합니다. 기본은 꺼짐입니다. 켜면 `PATCH`로 `scopes`를 `["transport","repo"]`로 바꿉니다. 끄면 `["transport"]`로 돌립니다. 기존 안내문 "저장소·릴리스 보안검사는 바뀌지 않습니다"를 새 동작에 맞게 고칩니다(전송 허용은 저장소 검사에 영향이 없고, 저장소 허용을 켠 값만 저장소 검사에서 통과한다고 적습니다). 자동 항목(홈 경로·계정 이름, `GET /baseline`의 `auto`)과 같은 값에는 전환을 비활성으로 두고 이유를 적습니다(todo 9·28의 누출 방지와 같은 판정).
  Closes: GAP-5, IS-6, IS-7
  Parallelization: Wave 3 | Blocked by: 10,20 | Blocks: 22,27
  References: `web/index.html:184-196`(안내문과 목록), `web/security-inbox.js`의 허용 목록 렌더링, `src/security-allow.ts:22-30`.
  Acceptance criteria: `bun test test/unit/security-web.test.ts` 통과. 전환이 `PATCH`를 정확한 경로·본문으로 부릅니다(메서드·경로·본문을 단언). 자동 항목과 같은 값에서는 전환이 켜지지 않습니다.
  QA scenarios: happy - 값 하나를 저장소 허용으로 바꾸고 다시 끄면 `scopes`가 왕복합니다. failure - 자동 항목과 같은 값에 전환을 시도하면 막히고 이유가 보입니다. 변이 guard: 기본 범위와 전환 판정을 바꾸는 변이를 잡습니다. Evidence `.omo/evidence/security-scan-unification/task-21.json`
  Recommended task executor category: visual-engineering
  Commit: Y | `feat(web): switch a remembered value to repository scope per value`

- [ ] 22. 웹 화면 시각 확인
  What to do / Must NOT do: 브라우저 순서대로 확인합니다: 1순위 Aside CLI(`aside exec`/`aside repl`, `aside help`는 실행하지 않습니다), 2순위 BrowserSkill 확장, 3순위 작업이 소유한 headless Chrome(임시 프로필). `Bun.WebView`와 WebKit은 쓰지 않습니다. 작업이 연 탭만 쓰고 끝나면 닫습니다. 사용자 탭·쿠키·설정·화면 포커스를 건드리지 않습니다. 밝은 화면과 어두운 화면, 320px 너비와 넓은 너비에서 캡처합니다. 겹침과 잘림을 실제 픽셀로 판정합니다. 아래 순위를 쓰면 위 순위가 안 된 이유를 보고에 적습니다. 운영 게이트웨이가 아니라 격리 홈에서 띄운 게이트웨이를 봅니다.
  Closes: IS-7
  Parallelization: Wave 3 | Blocked by: 20,21 | Blocks: -
  References: 기존 시각 확인 방식은 `test/fixtures/security-inbox-qa.ts`와 `.omo/evidence/diagrams-180-dev/` 아래의 이전 캡처 증거 구조.
  Acceptance criteria: 네 조합(밝음·어두움 × 320px·넓음)마다 DOM 단언 결과를 `task-22.json`에 씁니다: `document.documentElement.scrollWidth <= window.innerWidth`, 보안 기준 블록의 각 버튼·전환의 `getBoundingClientRect()`가 화면 안에 있고 형제 컨트롤과 겹치지 않음. 네 조합 모두 참이어야 합니다. PNG 캡처는 보조 증거입니다. 마지막 완료 기준: 3단계 게이트를 통과하고 dev에 머지합니다. 탭을 닫았고 걸어 둔 설정을 지운 것을 확인했습니다.
  QA scenarios: happy - 네 캡처에서 블록이 보이고 버튼이 눌립니다. failure - 320px에서 전환 버튼이 겹치면 고친 뒤 다시 캡처합니다. Evidence `.omo/evidence/security-scan-unification/task-22-*.png`와 판정 메모
  Recommended task executor category: visual-engineering
  Commit: Y | `fix(web): keep the security baseline block readable at 320px`

- [ ] 23. Android 설정 화면의 기준 목록 보기·삭제
  What to do / Must NOT do: `android/app/src/main/kotlin/dev/zigmini/app/ui/SecurityHolds.kt`에 기준 용어 목록 보기와 삭제만 더합니다. 추가는 웹에서만 합니다(D 기본값). 목록 읽기·삭제는 기존 `SecurityAllowedPanel`이 쓰는 API 호출 경로(`AppActions`, 앱 포트 + 기기 인증)에 붙이고, 응답 모양과 포트 규칙은 부록 A를 따릅니다(앱 포트에서 GET·DELETE 허용). 기존 보류 카드와 허용 목록 동작을 바꾸지 않습니다. 값을 로그에 쓰지 않습니다. `versionCode`와 `versionName`을 이 todo에서 올리지 않습니다(배포 단계에서 합니다).
  Closes: IS-7
  Parallelization: Wave 3 | Blocked by: 10 | Blocks: 27
  References: `android/app/src/main/kotlin/dev/zigmini/app/ui/SecurityHolds.kt`(148행; `SecurityHoldCard`:35, `SecurityAllowedPanel`:105 에 이어 붙입니다), API는 todo 10, 기존 Android 시험 명령 `./android/build.sh test`.
  Acceptance criteria: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test`가 통과합니다(`:core:test :app:testDebugUnitTest :app:assembleDebug`). 새 Kotlin 시험이 목록 표시와 삭제 호출(메서드·경로·본문)을 단언합니다. Android를 바꿨으므로 단계 게이트에서 이 명령을 다시 돌립니다.
  QA scenarios: happy - 목록이 보이고 삭제가 API를 부릅니다. failure - 네트워크 실패에서 화면이 오류를 보여 주고 목록을 비우지 않습니다. Evidence `.omo/evidence/security-scan-unification/task-23.log`
  Recommended task executor category: deep-low
  Commit: Y | `feat(app): show and remove security baseline terms`

### 5단계 - 프로젝트별 전환 (각각 별도 작업)

- [ ] 24. 블로그 전환 (별도 작업 B, 공개 저장소)
  What to do / Must NOT do: `~/Developer/ever-blog`의 `dev`에서 단위 브랜치를 만듭니다. 0) 기본 체크아웃을 바꾸지 않고 `git fetch origin` 뒤 `git worktree add <새 폴더> -b <단위 브랜치> origin/dev`로 작업합니다. 1) `package.json`에 `"check:privacy": "zigmini scan --dev-ref origin/dev"`를 더하고(설치된 패키지의 `zigmini`를 PATH에서 씁니다; `--dev-ref`로 dev가 없는 클론에서 조용히 범위가 줄지 않게 합니다; 예외 파일이 생기면 `--exceptions scripts/private-scan.baseline.json`을 더합니다) 기존 `check:content`를 그대로 둡니다. 2) 먼저 부록 C의 **추가 발견 분류 절차**를 끝냅니다. 준비 브랜치(블로그 `scripts/content-checks.test.ts:36-37`의 이메일 문자열 같은 (나) 수정)를 먼저 dev에 머지하고, 그다음 전환 브랜치에서 나머지를 처리합니다(이메일 시험 문자열처럼 공통 엔진만 잡는 항목, 기존 검사가 읽지 않던 태그의 객체 포함). 블로그는 지금 예외 파일이 없으므로 (다) 항목이 있으면 `scripts/private-scan.baseline.json`을 새로 만듭니다(해시 목록 파일은 만들지 않음). 그다음 같은 커밋에서 두 검사를 돌려 발견 집합을 부록 C의 키로 비교합니다. 깨끗한 트리와, 부록 C의 폐기용 복제 절차로 만든 합성 발견 커밋 모두에서 **두 번 연속 같아야** 다음으로 갑니다. 다르면 원인을 적고, 규칙 차이면 공통 규칙에 넣을지 사용자에게 묻습니다. 3) 규칙 보존 표(먼저 만듭니다): 기존 검사의 규칙마다 합성 회귀 사례를 하나씩 만들고(값은 실행 시 조립), 그 사례를 `zigmini scan`이 잡는지 확인한 표를 증거로 남깁니다. **공통 엔진이 잡지 못하는 규칙은 지우지 않고 그 프로젝트의 고유 검사로 남깁니다.** 공통 규칙에 더하는 것은 이 계획 범위 밖입니다(Must NOT have의 규칙 변경 금지). 그런 규칙은 게이트웨이 `docs/patch-notes-next.md`에 "공통 규칙으로 옮길 후보"로 적습니다. 입력 범위 보존: 블로그 검사는 미추적 파일도 읽습니다(`scripts/content-checks.ts:85-90`의 `git ls-files --cached --others --exclude-standard`, 그 CLI 시험의 미추적 `notes.md` 사례). `zigmini scan`은 추적 파일과 Git 객체만 읽습니다(`scanTracked`, `scripts/private-strings.ts:187-191`). 그래서 블로그의 기존 검사는 **미추적·비무시 파일(`git ls-files --others --exclude-standard`)에 대한 검사를 남깁니다**(그 범위에는 기존 `PRIVACY_RULES` 전부를 그대로 적용). 그다음 공통 엔진이 추적 파일·Git 객체에서 잡는 규칙과 그 규칙만 쓰던 코드(이력 검사 등)를 지우는 커밋을 만듭니다. `localAccountNames`는 남긴 미추적 파일 검사가 쓰면 남깁니다. 2026-10-31 확인: `PRIVACY_RULES`(`scripts/content-checks.ts:8-28`) 중 `windows-home-path`(:10)는 공통 엔진에 대응 규칙이 없으므로 남깁니다. `secret-assignment`처럼 공통 규칙과 모양이 다른 것도 회귀 사례로 판정해 못 잡으면 남깁니다. **이력서 금지어 검사(`FORBIDDEN_RESUME_KEYWORDS`:30, `RESUME_PAGE`:32, `findForbiddenResumeKeywords`:56)와 그 시험은 지우지 않습니다.** 4) 해시 목록 파일을 만들지 않습니다(사용자 결정 5, 공개 저장소). 5) `AGENTS.md`와 관련 문서의 명령 이름을 바꿉니다. 블로그를 배포하지 않습니다(사용자 허가 사항). 이력을 재작성하지 않습니다.
  Closes: GAP-4, IS-4, IS-9
  Parallelization: Wave 4 | Blocked by: 19, npm 발행·설치(사용자 허가) | Blocks: -
  References: `~/Developer/ever-blog` `scripts/content-checks.ts:8,30-32,49-65,78-82,142-149,152-177`, `scripts/content-checks.test.ts:30-40,68-85,124-189`, `scripts/mutation.ts:8-9,15-42,64-65`, `package.json:13-15`. 이 저장소의 이력 범위는 새 명령과 같습니다(`rev-list --objects HEAD dev`), 그래서 전환 위험이 가장 낮습니다.
  Acceptance criteria: `bun test scripts`와 `bun run test:mutation`이 통과합니다. 두 검사의 건수·위치 비교 결과가 두 번 연속 같습니다(증거 2개). 제거 커밋 뒤에도 이력서 금지어 시험과 남긴 고유 규칙의 시험이 통과합니다. 규칙 보존 표의 모든 사례가 `zigmini scan` 또는 남긴 고유 검사 중 하나에서 걸립니다(증거 `task-24-rule-coverage.md`). 추가 발견 분류 증거 `task-24-extra.md`의 모든 항목이 (가)~(라) 중 하나로 처리되었고, (라)는 형님 답이 있습니다. 미추적 파일 전후 비교: 합성 발견을 담은 미추적 파일 하나를 두고 제거 커밋 전과 뒤에 `bun run check:content`와 `zigmini scan`을 함께 돌려, 제거 뒤에도 그 발견이 남은 블로그 검사에서 같은 위치로 걸리는 것을 확인하고 파일을 지웁니다(증거 `task-24-untracked.md`). `zigmini scan`이 0을 돌려줍니다.
  QA scenarios: happy - 두 검사 모두 0건. failure - 폐기용 복제 저장소(부록 C)에 합성 홈 경로 커밋을 만들면 두 검사 모두 1건을 같은 위치로 보고합니다. 복제는 지웁니다. Evidence `.omo/evidence/security-scan-unification/task-24-compare-1.md`, `-2.md`
  Recommended task executor category: deep-low
  Commit: Y | 블로그 저장소: 준비 브랜치(필요할 때) `test(checks): assemble synthetic values at run time`(dev에 먼저 머지), 전환 브랜치 2개 커밋: `feat(checks): run zigmini scan beside the content check`, `refactor(checks): drop the privacy scan in favor of zigmini scan`

- [ ] 25. 지그미니 전환 (별도 작업 C, 예외 514건 재사용)
  What to do / Must NOT do: `~/Developer/zigmini`의 `dev`에서 단위 브랜치를 만듭니다. 0) 기본 체크아웃(지금 다른 작업 브랜치)을 바꾸지 않고 `origin/dev`에서 새 worktree를 만듭니다. 인용한 파일은 `origin/dev`에만 있습니다. 1) `zigmini scan --dev-ref origin/dev --exceptions scripts/private-scan.baseline.json`을 기존 `privacy:scan`과 함께 돌립니다. 기존 예외 파일(객체 514개)을 그대로 씁니다(사용자 결정 7). 2) 먼저 부록 C의 추가 발견 분류 절차를 끝냅니다(공통 엔진의 규칙이 지그미니 규칙보다 많습니다). (가)·(나)가 있으면 준비 브랜치를 먼저 dev에 머지합니다. (다) 항목은 기존 예외 파일에 사유와 함께 더합니다. 그다음 부록 C의 키와 범위(`zigmini scan --scope git --dev-ref origin/dev --exceptions scripts/private-scan.baseline.json` ↔ `privacy:scan`)로 두 번 연속 결과가 같은 것을 확인합니다(깨끗한 트리 + 부록 C 폐기용 복제의 합성 발견 커밋). 새 명령이 더 읽는 작업 트리 추적 파일은 `--scope tracked`로 합성 발견이 걸리는지 따로 확인합니다(증거 `task-25-tracked.md`). 3) 입력 범위 보존: 기존 검사가 읽는 입력(추적 파일, 미추적 파일, 커밋 메시지, 태그, blob)과 `zigmini scan`이 읽는 입력을 표로 맞춥니다. 2026-10-31 확인으로는 이 프로젝트의 기존 검사가 미추적 파일을 읽지 않지만, 표에서 새 명령이 덮지 못하는 입력이 나오면 그 범위의 검사를 남깁니다. 규칙 보존 표(먼저 만듭니다): 기존 검사의 규칙마다 합성 회귀 사례를 하나씩 만들고(값은 실행 시 조립), 그 사례를 `zigmini scan`이 잡는지 확인한 표를 증거로 남깁니다. **공통 엔진이 잡지 못하는 규칙은 지우지 않고 그 프로젝트의 고유 검사로 남깁니다.** 공통 규칙에 더하는 것은 이 계획 범위 밖입니다(Must NOT have의 규칙 변경 금지). 그런 규칙은 게이트웨이 `docs/patch-notes-next.md`에 "공통 규칙으로 옮길 후보"로 적습니다. 규칙 보존 표에서 모든 규칙(`HOME_PATH`, 계정 이름, `TOKEN_RULES` 8개, `scripts/private-scan.ts:36-80`)이 공통 엔진에서 걸릴 때만 `scripts/private-scan.ts`, `scripts/mutation-private-scan.ts`, `tests/private-scan.test.ts`, `tests/private-scan.guards.test.ts`, `scripts/private-scan.mutation-exclusions.json`을 지우는 커밋을 만듭니다. 걸리지 않는 규칙이 있으면 그 규칙만 남긴 작은 고유 검사로 줄입니다. **예외 파일 `scripts/private-scan.baseline.json`은 남깁니다.** 4) `package.json`의 `privacy:scan`과 `mutation:private-scan`을 새 명령으로 바꿉니다. `test`가 `bun test`이므로 지운 시험이 빠지는 것을 확인합니다. 5) 해시 목록 파일을 만들지 않습니다. 6) `AGENTS.md`를 갱신합니다. 이력을 재작성하지 않습니다.
  Closes: GAP-4, IS-4, IS-9
  Parallelization: Wave 4 | Blocked by: 19, npm 발행·설치(사용자 허가) | Blocks: -
  References: `~/Developer/zigmini` `scripts/private-scan.ts:1-13`(범위 설명), `:29-33`(예외 파일과 dev ref), `:36-50`(홈 경로 규칙과 제외 집합), `:239-252`(실행과 출력), `scripts/private-scan.baseline.json`(`description`, `objects` 514개), `package.json:11-22`.
  Acceptance criteria: `bun test`와 변이 명령이 통과합니다. 두 검사의 건수·위치가 두 번 연속 같습니다. 예외 514건이 그대로 건너뛰어집니다. 예외 목록에 없는 새 객체는 걸립니다. 규칙 보존 표의 모든 사례가 걸립니다(증거 `task-25-rule-coverage.md`). 추가 발견 분류 증거 `task-25-extra.md`의 모든 항목이 처리되었습니다.
  QA scenarios: happy - 두 검사 모두 0건(예외 적용). failure - 예외 파일을 치우면 새 명령이 과거 발견을 보고합니다(예외가 실제로 쓰이는지 확인). Evidence `.omo/evidence/security-scan-unification/task-25-compare-1.md`, `-2.md`
  Recommended task executor category: deep-low
  Commit: Y | 지그미니 저장소: 준비 브랜치(필요할 때) `fix(privacy): clean values only the shared scan reports`(dev에 먼저 머지), 전환 브랜치 2개 커밋: `feat(checks): run zigmini scan beside private-scan`, `refactor(checks): drop the local private scan`
  
- [ ] 26. 레이더 전환 (별도 작업 D, Python 프로젝트, 범위가 넓어짐)
  What to do / Must NOT do: `~/Developer/zigmini-rader`의 `dev`에서 단위 브랜치를 만듭니다. **먼저 범위 차이를 확인합니다**: 기존 `verify_private.py`는 HEAD·dev 트리의 blob과 `dev..HEAD` 커밋만 봅니다. 새 명령은 dev에서 닿는 모든 객체를 봅니다. 그래서 새 발견이 나올 수 있습니다. 0) 기본 체크아웃(지금 `main`)을 바꾸지 않고 `origin/dev`에서 새 worktree를 만듭니다. 1) 새 명령(`zigmini scan --dev-ref origin/dev`)을 먼저 돌려 발견 목록을 받습니다. 2) 발견을 부록 C의 추가 발견 분류 절차로 처리합니다. (가)·(나)가 있으면 준비 브랜치를 먼저 dev에 머지합니다. (다) 항목은 예외 파일(`scripts/private-scan.baseline.json`, 지그미니와 같은 형식)로 만듭니다. 지금 트리에 있는 항목은 예외에 넣지 않고 (가)·(나)로 고칩니다. 발견 건수와 분류만 보고합니다(값은 쓰지 않습니다). 3) 두 검사를 병행해 두 번 연속 결과가 같은 것을 확인합니다. 비교 범위는 부록 C대로 `--scope git`이고, 작업 트리 추적 파일은 `--scope tracked`로 따로 확인합니다. 비교는 부록 C의 "같음"(⊆ + 차집합 전부 분류 처리)으로 합니다(범위가 달라 건수가 같을 수 없습니다). 4) 입력 범위 보존: 기존 검사가 읽는 입력(추적 파일, 미추적 파일, 커밋 메시지, 태그, blob)과 `zigmini scan`이 읽는 입력을 표로 맞춥니다. 2026-10-31 확인으로는 이 프로젝트의 기존 검사가 미추적 파일을 읽지 않지만, 표에서 새 명령이 덮지 못하는 입력이 나오면 그 범위의 검사를 남깁니다. 규칙 보존 표(먼저 만듭니다): 기존 검사의 규칙마다 합성 회귀 사례를 하나씩 만들고(값은 실행 시 조립), 그 사례를 `zigmini scan`이 잡는지 확인한 표를 증거로 남깁니다. **공통 엔진이 잡지 못하는 규칙은 지우지 않고 그 프로젝트의 고유 검사로 남깁니다.** 공통 규칙에 더하는 것은 이 계획 범위 밖입니다(Must NOT have의 규칙 변경 금지). 그런 규칙은 게이트웨이 `docs/patch-notes-next.md`에 "공통 규칙으로 옮길 후보"로 적습니다. 규칙 보존 표에서 모든 규칙(`HOME_PATH`, 계정 이름, `TOKEN_PATTERNS` 7개, `scripts/verify_private.py:29-40`)이 공통 엔진에서 걸릴 때만 `scripts/verify_private.py`, `scripts/test_verify_private.py`, `scripts/mutate_verify_private.py`를 지웁니다. 걸리지 않는 규칙이 있으면 그 규칙만 남깁니다. 5) CI는 지금도 이 검사를 돌리지 않으므로 CI 파일을 바꾸지 않습니다. 해시 목록 파일도 만들지 않습니다. 6) `AGENTS.md`를 갱신합니다. 이력을 재작성하지 않습니다. NAS에 배포하지 않습니다.
  Closes: GAP-4, IS-4, IS-9
  Parallelization: Wave 4 | Blocked by: 19, npm 발행·설치(사용자 허가) | Blocks: -
  References: `~/Developer/zigmini-rader` `scripts/verify_private.py:1-17`(범위 설명), `:29-40`(규칙과 일반 계정 제외), `:70-83`(dev ref와 계정 이름), `:101-167`(트리·커밋·태그 검사), `.github/workflows/ci.yml:21-48`(privacy 검사가 없음).
  Acceptance criteria: 새 명령이 0을 돌려줍니다(예외 적용 뒤). 예외 없이 돌린 첫 실행의 발견 건수와 사유 분류가 증거에 있습니다. 기존 Python 시험을 지우기 전에 두 검사 병행 비교 증거가 2개 있습니다. 규칙 보존 표의 모든 사례가 걸립니다(증거 `task-26-rule-coverage.md`). `python scripts/verify_static.py`와 pytest는 영향받지 않습니다.
  QA scenarios: happy - 예외 적용 뒤 새 명령이 0건입니다. failure - 폐기용 복제 저장소(부록 C)에 합성 홈 경로 커밋을 만들면 걸립니다(예외에 없으므로). 복제는 지웁니다. Evidence `.omo/evidence/security-scan-unification/task-26-scope-diff.md`, `-compare-1.md`, `-compare-2.md`
  Recommended task executor category: deep-high
  Commit: Y | 레이더 저장소: 준비 브랜치(필요할 때) `fix(privacy): clean values only the shared scan reports`(dev에 먼저 머지), 전환 브랜치 3개 커밋: `feat(checks): add the zigmini scan exception baseline`, `feat(checks): run zigmini scan beside verify_private`, `refactor(checks): drop verify_private.py`

### 문서

- [ ] 27. 사용자 문서·에이전트 규칙·릴리스 기록 갱신
  What to do / Must NOT do: 같은 변경에서 영어 문서와 `.ko.md` 한국어 문서를 함께 고칩니다. 고칠 파일: `docs/security-check.md`(기준 원천, 읽기 순서, 종료 코드, 허용 범위 구분, 개정 확인, 변이 명령), `docs/operator.md`+`.ko.md`(새 명령과 기준 관리 절차, 릴리스 목록 이전), `docs/second-mac-check.md`+`.ko.md`(다른 맥 설치 흐름 7단계), `README.md`+`.ko.md`, `docs/manual.md`+`.ko.md`(패키지에 들어가는 사용자 설명서), `AGENTS.md`(dev 머지 전 검사 명령과 허용된 읽기 전용 개정 확인 경로), `assets/agent/gateway-rules.md`(개인 값 없이), `CHANGELOG.md`의 `## Unreleased`, `docs/patch-notes-next.md` 232번(상태를 설계 중 → 수정 중으로, 계획서 링크 추가). 홈 폴더는 `~`로 씁니다. 사용자 이름·호칭·개인 값을 쓰지 않습니다. 설계 문서는 지우지 않고 계획서를 링크로 더합니다. 운영 업데이트 직후 기준 용어가 0개라 `zigmini scan`이 종료 코드 3(`empty`)인 구간(가져오기 전까지), 오프라인에서는 낡음을 알 수 없는 한계, 작업 세션에 허용한 읽기 전용 경로 `GET /api/settings/security-check/baseline/revision`을 문서에 적습니다.
  Closes: IS-3, IS-10
  Parallelization: Wave 3 | Blocked by: 10,16,18,19,20,21,23 | Blocks: F1
  References: `docs/security-check.md:1-33`, `docs/operator.ko.md`의 "업데이트 절차"·"운영 배포의 버전 번호", `docs/second-mac-check.md`, `docs/patch-notes-next.md:1124-1132`, `CHANGELOG.md`의 `## Unreleased` 첫 항목(이 설계의 기존 줄).
  Acceptance criteria: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` 통과(보안검사가 문서 내용까지 검사합니다). 언어 쌍 확인: `for f in $(git diff --name-only origin/dev -- README.md docs/operator.md docs/second-mac-check.md docs/manual.md); do git diff --name-only origin/dev | grep -qx "${f%.md}.ko.md" || echo MISSING $f; done`의 출력이 비어 있습니다. 마지막 완료 기준: 문서 단계 게이트를 통과하고 dev에 머지합니다. `docs/patch-notes-next.md`의 232번 상태가 바뀌었습니다. `CHANGELOG.md`에 이 작업의 줄이 있습니다.
  QA scenarios: happy - 문서에 새 명령, 종료 코드 4가지, 다른 맥 흐름이 적혀 있습니다. failure - 영어만 고치고 한국어를 빠뜨리면 위 명령이 MISSING을 출력합니다. Evidence `.omo/evidence/security-scan-unification/task-27.log`
  Recommended task executor category: writing
  Commit: Y | `docs(security): document one baseline, zigmini scan and the second-Mac flow`

### 사용자 허가가 필요한 단계 (에이전트가 하지 않습니다)

이 계획 안에서 에이전트가 하지 않고 형님이 따로 허가하는 단계입니다. 계획의 완료 조건에 넣지 않습니다.
1. dev→main PR 머지(CI `unit`·`contract`·`android` 통과 뒤).
2. npm 발행과 버전 번호 배정(다음 미사용 beta 번호, Android `versionCode` +1).
3. 설치된 게이트웨이 업데이트(웹 설정의 "업데이트" 또는 `zigmini update`).
4. 운영 게이트웨이에 실제 기준 가져오기(`zigmini security import-baseline`). 운영 DB에 쓰는 동작입니다.
5. 옛 평문 목록 파일(`~/.zigmini-release/private-strings`) 삭제 시점.
6. 폰 APK 설치, 레이더 NAS 배포, 블로그 배포.

## Final verification wave
> Runs in parallel after ALL todos. ALL must APPROVE. Surface results and wait for the user's explicit okay before declaring complete.

- [ ] F1. Plan compliance audit
  이 계획의 todo 1-23, 27, 28이 모두 끝났는지, 각 Acceptance criteria가 실제 명령 결과로 증명되는지 확인합니다. Must NOT have 항목의 위반이 없는지 확인합니다(특히 규칙·salt·`SCOPE_REF`·보안 확인함 동작 무변경, 이력 재작성 없음, 운영 DB 미개방). 증거 파일이 `.omo/evidence/security-scan-unification/`에 있는지 확인합니다. 부족한 항목은 메모가 아니라 새 `- [ ] N.` 줄로 만듭니다.
  Recommended task executor category: deep-high

- [ ] F2. Code quality review
  `src/security/`의 네 모듈과 `src/cli/scan.ts`를 검토합니다. 확인 사항: 조용히 약해지는 분기가 없는지, 평문 값이 로그·보고·오류 메시지에 들어가지 않는지, 파일 권한과 원자적 교체가 맞는지, 종료 코드 결정이 한 곳에 있는지, 운영 DB를 열지 않는지, 중복 구현이 남아 있지 않은지.
  Recommended task executor category: deep-high

- [ ] F3. Real manual QA
  격리 홈에서 끝에서 끝으로 돌립니다: 기준 넣기 → 내보낸 파일 확인(권한 600) → 합성 저장소에서 `zigmini scan`이 1 → 허용 범위를 저장소 허용으로 바꾼 뒤 0 → 기준 파일을 치우면 3 → 게이트웨이를 끈 상태에서 파일만으로 검사 → 개정을 올린 뒤 낡은 파일로 3. 합성 값은 실행 시 조립합니다. 실제 개인 값을 쓰지 않습니다. 운영 게이트웨이와 운영 DB를 건드리지 않습니다. 격리 게이트웨이는 `test/contract/harness.ts` 방식으로 띄우고 `ZGW_PORT`를 격리 포트로 둡니다. 격리 루트는 `mkdtemp(join(tmpdir(), "zgw-contract-security-"))`로 만들어 정리 도구가 받는 이름 규칙을 지킵니다. todo 10·11의 계약 시험도 하네스가 만든 `zgw-contract-*` 루트를 정리 도구에 넘깁니다. 검사 전후 `python3 test/fixtures/owned-processes.py <격리 루트>`의 출력을 비교해 `zigmini scan`이 게이트웨이 프로세스를 띄우지 않았음을 확인합니다(Must have 3). 끝나면(실패해도) `python3 test/fixtures/owned-processes.py <격리 루트> --stop`(격리 루트는 첫 인자로 꼭 넘깁니다. 도구는 이름이 `zgw-contract-` 또는 `zgw-inbox-server-`로 시작하는 루트만 받습니다, `test/fixtures/owned-processes.py:109-111`)과 임시 폴더 삭제로 정리합니다.
  Recommended task executor category: deep-high

- [ ] F4. Ideal-state fidelity
  IS-1부터 IS-10까지를 전달된 동작과 1:1로 맞춥니다. 모자란 항목은 새 todo로 만듭니다.
  Recommended task executor category: deep-high

- [ ] F5. 보안검사와 dev 머지 기준
  각 단위 브랜치에 최신 `dev`를 머지한 트리에서 `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`을 통과시킵니다. 커밋할 모든 파일(증거 포함)이 개인정보·보안 패턴 검사를 통과해야 합니다. 발견이 0건이어야 dev에 머지합니다. 이것은 "단계 게이트"의 마지막 반복입니다. Android를 바꾼 단계에서는 `./android/build.sh test`도 통과시킵니다. 커밋 작성자는 owen-ever(`215776236+owen-ever@users.noreply.github.com`)이고 `Co-authored-by` 줄을 넣지 않습니다.
  Recommended task executor category: deep-low

- [ ] F6. 변이 감시 새 시드 실행
  dev 머지 전에 `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation`을 새 무작위 시드로 돌립니다. 묶음은 "계약 부록 B"의 이름을 씁니다. 20% 기준은 부록 B의 공식으로 세고 집계를 `task-F6.json`에 씁니다. 살아남은 변이는 실패입니다. 동등 변이는 사유와 함께 제외 목록에 있어야 합니다. 시드·만든 변이·살아남은 변이를 `.omo/evidence/security-scan-unification/`에 남깁니다. CI에는 넣지 않습니다.
  Recommended task executor category: deep-low

## Commit strategy

- 단계마다 단위 브랜치를 `dev`에서 만들고, 그 브랜치에 최신 `dev`를 머지한 트리에서 검사를 통과시킨 뒤 `dev`에 머지하고 `dev`를 push합니다. 단위 브랜치의 PR은 만들지 않습니다.
- 브랜치 이름: `feat/security-engine-move`, `feat/security-baseline-store`, `feat/security-scan-cli`, `feat/security-baseline-ui`, `docs/security-scan-unification-docs`. 다른 프로젝트는 각 저장소의 이름 규칙을 따릅니다.
- 커밋은 todo 단위로 작게 만듭니다(todo 2는 todo 4와 함께). `CHANGELOG.md`의 `## Unreleased`에는 단계마다 한 줄을 단계 게이트에서 적습니다. 병렬 브랜치가 같은 위치를 고쳐 충돌하는 것을 피하기 위해서입니다.
- 커밋 작성자는 owen-ever(`215776236+owen-ever@users.noreply.github.com`)입니다. `Co-authored-by` 줄을 넣지 않습니다. 커밋 메시지·브랜치 이름·파일에 홈 절대경로와 사용자 이름을 쓰지 않습니다.
- `main`에 로컬에서 커밋·머지·push하지 않습니다. `dev`→`main`은 GitHub PR과 CI 통과 뒤 사용자 허가로만 합니다.
- 실패하거나 작업 중인 상태를 커밋하지 않습니다. 검증이 끝난 변경만 커밋합니다.

## Success criteria
> One row per IS row. The plan is complete only when every IS row has a delivering todo and a proving QA scenario; F4 checks the delivered behavior against these rows 1:1, and a shortfall becomes new `- [ ] N.` rows, never a note.

| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 8,9,11,20 | 용어 추가 뒤 내보낸 파일과 검사가 같은 값을 씁니다 | `.omo/evidence/security-scan-unification/task-9.json`, `task-20.json` |
| IS-2 | 7,16,17 | 보고와 해시 파일에 평문이 없습니다 | `task-16.json`, `task-17.json` |
| IS-3 | 9,27 | 주입한 합성 계정 이름이 내보낸 파일의 `user`와 용어에 들어갑니다 | `task-9.json`, F3 기록 |
| IS-4 (작업 A) | 13,16,18,19 | 게이트웨이 저장소에서 새 명령과 기존 검사가 부록 C의 키로 같음 | `task-19-parallel-compare.md` |
| IS-4 (작업 B·C·D) | 24,25,26 | 각 저장소에서 같은 명령·범위·종료 코드. 각 작업의 F-wave가 증명합니다 | `task-24/25/26-compare-*.md` |
| IS-5 | 6,14,15,19 | 기준 없음 3, 낡음 3, 조용한 0 없음 | `task-14.json`, `task-15.json` |
| IS-6 | 9,28,19,21 | 전송 허용만 켠 값이 저장소 검사에서 걸리고, 저장소 허용 값만 지워집니다(함수 수준 todo 28, 실제 CLI todo 19) | `task-28.json`, `task-19-allow-e2e.json`, F3 기록 |
| IS-7 | 10,20,21,22,23 | 값마다 범위를 바꾸고 화면에서 확인합니다 | `task-21.json`, `task-22-*.png` |
| IS-8 | 2,14,15 | 게이트웨이를 끈 상태에서 `unchecked_offline`로 검사가 돌고 DB를 열지 않습니다 | `task-15.json`, F3 기록 |
| IS-9 (작업 A) | 2,19 | 예외 OID 목록이 적용되고 새 객체는 걸림. 게이트웨이 검사가 약해지지 않음 | `task-2.json`, `task-19-parallel-compare.md` |
| IS-9 (작업 B·C·D) | 24,25,26 | 예외 514건 재사용, 레이더 범위 차이 설명. 각 작업의 F-wave가 증명합니다 | `task-25-compare-*.md`, `task-26-scope-diff.md` |
| IS-10 | "사용자 허가가 필요한 단계" 절, 27 | 허가 단계가 문서에 적혀 있고 에이전트가 하지 않습니다 | `task-27.log`, F1 기록 |

## 계약 부록

### A. 기준 API (todo 10이 만들고 11·15·20·21·23이 씁니다)

신뢰 규칙(메서드별): GET과 기준 용어 DELETE는 두 포트에서 받습니다. 앱 포트에서는 기존 `appPortGate`의 기기 인증을 통과한 요청만 받습니다(`src/main.ts`의 앱 포트 분기). 이것은 기존 `allowed-values`의 GET·DELETE와 같은 규칙입니다(`src/security-check.ts:541-556`에는 신뢰 포트 판정이 없고, Android `SecurityAllowedPanel`이 앱 포트로 삭제합니다; Android 앱은 앱 포트 8701로 연결합니다, `android/README.md:5`). POST(용어 추가)와 PATCH(범위 변경)는 신뢰 웹 포트에서만 받습니다(`src/security-check.ts:470-479`의 PUT 규칙). 앱 포트의 POST·PATCH는 403 `{"error":"forbidden"}`입니다. 개정 충돌은 409입니다(`src/security-check.ts:547-556`). 값은 이 응답과 설정창에서만 보입니다.

- `GET /api/settings/security-check/baseline` → 200 `{"revision":7,"baselineId":"<uuid>","terms":[{"id":"<uuid>","value":"<term>","addedAt":"<ISO>"}],"auto":{"home":"<이 맥의 홈 경로>","user":"<계정 이름>"},"exportedAt":"<ISO>"|null,"exportError":null|"<code>"}`
- `POST /api/settings/security-check/baseline` 본문 `{"value":"<term>","expectedRevision":7}` → 200 `{"revision":8,"term":{"id":"<uuid>","value":"<정규화한 term>","addedAt":"<ISO>"}}`, 400 `{"error":"term_invalid","reason":"empty"|"too_short"|"loopback"}`, 409 `{"error":"baseline_conflict","revision":8}`(중복 값도 `{"error":"term_duplicate"}` 400)
- `DELETE /api/settings/security-check/baseline/<id>` 본문 `{"expectedRevision":7}`(기존 `allowed-values` DELETE와 같은 방식) → 200 `{"revision":8,"removed":1}`, 404 `{"error":"term_not_found"}`, 409 `{"error":"baseline_conflict","revision":8}`
- `PATCH /api/settings/security-check/allowed-values/<id>` 본문 `{"expectedRevision":7,"scopes":["transport","repo"]}` → 200 `{"revision":8,"value":{...AllowedValue,"scopes":["transport","repo"]}}`, 400 `{"error":"scopes_invalid"}`(`["repo"]`만, 빈 배열, 모르는 값, 자동 항목과 같은 값에 `"repo"`), 409 `{"error":"allowlist_conflict","revision":8}`
- `GET /api/settings/security-check/baseline/revision` → 200 `{"revision":7,"baselineId":"<uuid>"}`(용어 값 없음)
- `GET /api/health`에 `"security":{"baselineRevision":7,"baselineId":"<uuid>","exportError":null|"<code>"}` 추가(기존 칸 무변경)

기준 개정과 허용 값 개정은 같은 `security_allow_revision` 행을 씁니다(todo 8). 그래서 위 `expectedRevision`은 모두 같은 숫자입니다.

### B. 변이 감시 묶음과 20% 공식

| 묶음(파일) | guard 모듈 | 감시 구간(MUTATION_REGIONS anchor) |
| --- | --- | --- |
| `test/mutation/private-strings.test.ts`(기존, 재지정) | `test/unit/private-strings.guards.ts` | `src/security/terms.ts`: `export function normalizeTerm`, `export function hashTerm`, `export function candidates`, `export function findPrivate`, `export function machineTerms`, `export function homePaths`, `export function tildeHome`. `src/security/repo-scan.ts`: 기존 anchor 중 남는 것 + `export function applyRepoAllow`, 예외 OID 판정 함수 |
| `test/mutation/private-git-scope.test.ts`, `private-dex.test.ts`, `secret-scan.test.ts`(기존, 재지정) | 기존 guard 모듈 | 기존 구간(경로만 변경) |
| `test/mutation/security-baseline.test.ts`(새) | `test/unit/security-baseline.guards.ts`(새) | `src/security/baseline.ts`: `export function parseBaseline`, `export function resolveBaselineSource`, `export function readBaseline`, `export function writeBaselineAtomic`. `src/security-baseline.ts`: 투영·누출 방지 함수. `src/store.ts`: 기준 용어 추가·범위 변경 메서드 |
| `test/mutation/security-scan-cli.test.ts`(새) | `test/unit/security-scan-cli.guards.ts`(새) | `src/cli/scan.ts`: `export function parseScanArgs`, 기준 선택·검증 함수, 개정 확인 분류 함수, 종료 코드 결정 함수, 보고 렌더링 함수, 해시 동기화 제외 술어 |
| `test/mutation/security-web.test.ts`(기존) | `test/unit/security-web.guards.ts` | `web/security-inbox.js`의 새 기준 블록·범위 전환 함수 |

20% 공식: 작업 A에서 새로 만든 guard 함수 수 ÷ (새 `test()` 블록 수 + 새 guard 함수 수) ≥ 0.20. F6이 두 수와 비율을 `task-F6.json`에 적습니다. 묶음마다 변이 수가 0이면 실패입니다(구간 anchor가 빠진 것).

### C. 병행 비교 키 (todo 19, 24, 25, 26)

**비교는 두 검사가 함께 읽는 입력 범위에서만 합니다.** 새 명령의 `--scope`와 기존 검사의 비교 대상 위치를 프로젝트마다 이렇게 맞춥니다: 게이트웨이(todo 19) `--scope all` ↔ `test:all`의 추적 파일 + Git 객체 검사 전체; 블로그(todo 24) `--scope all` ↔ 기존 검사 발견 중 미추적 파일 위치를 뺀 나머지(미추적 파일은 블로그 검사에 남기므로 todo 24의 미추적 전후 QA가 따로 증명); 지그미니(todo 25) `--scope git` ↔ `privacy:scan` 전체(기존 검사가 Git 객체만 읽음, `scripts/private-scan.ts:1-13`); 레이더(todo 26) `--scope git` ↔ `verify_private.py` 전체(범위 차이는 todo 26의 ⊆ 규칙). 새 명령이 더 읽는 입력(지그미니·레이더의 작업 트리 추적 파일)은 비교에 넣지 않고 별도 QA로 증명합니다: 합성 발견을 추적 파일에 두면 `zigmini scan --scope tracked`가 그 상대 경로로 걸립니다. 두 검사의 발견을 각각 `(위치, 행)` 집합으로 바꿔 비교합니다. 위치는 추적 파일과 미추적 파일이면 저장소 기준 상대 경로, Git 객체이면 `<경로> @ <OID 앞 12자리>`입니다. 행이 없으면 `-`입니다. 규칙 id는 키에 넣지 않습니다(프로젝트마다 규칙 이름이 다름). 같음의 정의: 게이트웨이(todo 19)는 두 집합이 같음입니다(같은 엔진). 블로그·지그미니·레이더(todo 24-26)는 공통 엔진의 규칙이 더 많고(예: `email`, `scripts/secret-scan.rules.json:14`) 새 명령이 모든 태그를 읽으므로 "기존 집합 ⊆ 새 집합, 그리고 차집합의 모든 항목이 아래 **추가 발견 분류**로 처리됨"을 같음으로 봅니다.

**추가 발견 분류 절차(todo 24-26 공통)**: 두 브랜치로 나눠 합니다. 새 명령은 dev 트리도 읽으므로, 지금 파일을 고친 변경이 dev에 들어가기 전에는 dev 트리의 옛 blob이 계속 걸리기 때문입니다.
- **준비 브랜치**(`origin/dev`에서 새 worktree): 새 명령을 보고용으로 돌려(`--json`, 종료 코드는 판정에 쓰지 않음) 차집합을 받고, 아래 (가)·(나) 항목만 고칩니다. 그 저장소의 기존 검사와 `AGENTS.md` 게이트를 통과시킨 뒤 dev에 머지하고 push합니다. 이 단계에서는 기존 검사를 지우지 않고 `package.json`도 바꾸지 않습니다.
- **전환 브랜치**(준비 브랜치가 머지된 최신 `origin/dev`에서 새 worktree): 새 명령을 다시 돌립니다. 이제 (가)·(나)의 옛 blob은 HEAD·dev 트리에 없고 이력에만 있으므로 (다)로 처리합니다. 남은 항목을 아래로 분류합니다.
차집합(새 명령만 찾은 발견)의 각 항목은 다음과 같이 처리합니다. 항목마다 하나로 분류해 증거 `task-<N>-extra.md`에 위치·행·분류만 적습니다(값은 적지 않음).
- (가) 지금 추적 파일의 실제 개인값: 그 파일을 고치는 일반 커밋을 만듭니다.
- (나) 지금 추적 파일의 시험용 합성 값·문서 예시(예: 블로그 `scripts/content-checks.test.ts:36-37`의 이메일 문자열): 값을 실행 시 조립하도록 시험·문서를 고칩니다(게이트웨이의 합성 값 관례, `test/unit/private-strings.guards.ts`의 `HOME`). 규칙을 바꾸지 않습니다.
- (다) 과거 객체에만 있는 발견(전환 브랜치 기준 HEAD·dev 트리에는 없음, 기존 검사가 읽지 않던 태그 포함): 그 OID를 저장소 예외 파일(`scripts/private-scan.baseline.json`, todo 2 형식)에 사유와 함께 넣습니다. 준비 브랜치에서 (가)·(나)로 고친 파일의 옛 blob도 여기에 들어갑니다. 전환 브랜치에서 HEAD·dev 트리에 남아 있는 항목은 (다)로 넣지 않고 준비 브랜치로 돌아가 고칩니다. 이력을 재작성하지 않습니다.
- (라) 저장소에 남겨야 하는 공개값이라고 판단되는 것: 에이전트가 정하지 않습니다. 확인함 질문(required)으로 형님께 허용 여부를 묻고, 허가된 값만 게이트웨이 설정창에서 저장소 허용(`"repo"`)으로 등록합니다. 답이 오기 전에는 전환을 멈춥니다.
분류를 마친 뒤 새 명령이 0을 돌려주어야 하고(예외 파일 적용), 그 상태에서 위 "같음" 비교를 두 번 연속 통과해야 기존 검사를 지울 수 있습니다. 공통 규칙 파일과 `scripts/secret-scan.allow.json`은 바꾸지 않습니다. 비교는 깨끗한 트리와 합성 발견 커밋에서 각각 합니다. **폐기용 복제 절차**: 합성 발견 커밋은 납품 브랜치(작업 worktree)에 절대 만들지 않습니다. 되돌리기(revert)를 해도 그 blob이 조상에 남아 Git 객체 검사(`scripts/private-strings.ts:215-239`)가 계속 실패하고, 이력 재작성은 금지이기 때문입니다. 대신 (1) `d=$(mktemp -d)`; (2) `git clone --no-hardlinks --no-local <작업 worktree> "$d/repo"`(객체를 공유하지 않는 별도 복제); (3) 복제 안에서 `dev`·`origin/dev`가 필요하면 `git -C "$d/repo" branch dev <작업 dev 커밋>`과 `git -C "$d/repo" update-ref refs/remotes/origin/dev <같은 커밋>`; (4) 복제에 합성 값(실행 시 조립)을 담은 커밋을 만듭니다; (5) 기존 검사와 `zigmini scan "$d/repo"`를 **같은 복제**에 돌려 비교합니다; (6) 성공·실패와 관계없이 `rm -rf "$d"`. 복제는 원격이 없으므로 push되지 않습니다. 증거에는 위치·행과 복제 HEAD SHA만 적고, `$d`의 실제 경로는 적지 않습니다. 비교 결과 파일에는 위치·행만 적고 값은 적지 않습니다.

## 위험과 대응

| 위험 | 증상 | 대응 |
| --- | --- | --- |
| 평문 기준이 한 파일에 모입니다 | 그 파일이 새면 모든 값이 한 번에 노출됩니다 | 권한 600, 폴더 700, 패키지 금지 목록, 로그·보고·백업에 값 금지, 작업 세션은 이 파일을 열지 않습니다 |
| 내보낸 파일이 낡습니다 | 약해진 검사가 통과합니다 | 쓰기와 같은 흐름에서 동기 내보내기, 시작 시 내보내기, 개정 비교(todo 15), `doctor`에 DB 개정과 파일 개정 표시 |
| 게이트웨이에 닿지 못하는 동안 낡음을 모릅니다 | 같은 증상 | 한계를 문서에 적습니다(todo 27). 오프라인 실행은 `freshness: unchecked_offline`로 표시합니다 |
| 운영 DB 스키마 변경 | 라이브 불일치(beta.1 전례) | 에이전트는 수동 백업을 하지 않습니다(운영 DB를 열지 않음). 운영 업데이트(허가 단계 3)가 시작 전에 DB를 백업합니다. 추가 전용 스키마(기존 테이블 구조 무변경), 격리 홈에서 마이그레이션 확인, 운영 반영은 사용자 허가 |
| 레이더 범위가 넓어집니다 | 전환 중 새 발견이 머지를 막습니다 | todo 26의 1·2단계로 먼저 측정하고 예외 파일로 설명합니다. 이력을 바꾸지 않습니다 |
| 허용 범위 누출 | 홈 경로가 저장소 허용으로 들어가 검사가 통과합니다 | 내보낼 때 자동 항목과 같은 허용에서 `"repo"`를 제거(todo 9), 화면에서 그 전환을 막음(todo 21), 적용한 저장소 허용 건수를 보고에 적음(todo 16) |
| 재내보내기 파일 없이 경로를 재지정 | 한 곳을 빠뜨리면 빌드가 깨집니다 | todo 4의 `grep` 기준으로 전부 확인하고 `test:all`로 막습니다. 빠뜨리면 조용히 통과하지 않고 `typecheck`가 실패합니다 |
| 런타임과 저장소 검사의 홈 경로 규칙 차이(D6) | 한쪽만 잡는 값이 생깁니다 | 이 작업에서 바꾸지 않고 패치 예정 노트에 별도 개선으로 적습니다 |
