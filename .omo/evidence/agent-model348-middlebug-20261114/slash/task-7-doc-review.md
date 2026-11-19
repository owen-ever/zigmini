# Task 7 슬래시 키 문서 검토

## 범위와 기준

- CONFIRMED: 작업 `2db2011d-c63b-4ecd-a4a0-064fc3adf415`, task7, LIGHT, attempt1입니다. 원래 checkpoint는 `2026-11-14T21:34:02.942Z`이며 재설정하지 않았습니다.
- 작업트리는 `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-w2-t7`, 브랜치는 `docs/slash-ime298-2db2011d-w2-t7`입니다.
- 시작과 문서 검증 시 HEAD는 `b1c00f0171d17f5db3489396111254bcc5afd9bf`, tree는 `ccc59ebadcb8d1488e52cbc638151773cc25ed2c`입니다. 이 HEAD의 제목은 `fix(web): keep IME commit Enter out of slash selection`입니다.
- 승인 계획 SHA-256은 `fd962c787754f079c74e16957b0598626ec5e8422d3560ab5cc6a956244a4469`입니다. 전체 계획·초안·승인 고정본·wave2 계약·자기 AGENTS.md를 읽었습니다.
- 현재 계획 SHA-256 `03405bc2e6165533eb9f1aab4b17a922b36bf717b30d5d01078d6573bfceb665`는 승인본과 task1·task6 체크박스만 다릅니다. 이를 새 범위 승인으로 해석하지 않았습니다.
- 초안 SHA-256: `546b085dab72dea331148eadb9e8619835f5449de2109b5d78715dc801970ab8`.
- wave2 계약 SHA-256: `033d90973b895ef208811491e5a6989c99ee7fabad9d432a32f2f93d5806e709`. 위치는 `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-models/.omo/evidence/agent-model348-middlebug-20261114/execution-2db2011d/wave-2-contract.md`입니다.
- 자기 AGENTS.md SHA-256: `842ef17f74c7220592b66d089fe97bb81c00f923aced05e5c89f626497ab6587`.
- 실제 eval 환경은 `PI_PROVIDER=anthropic-subscription`, `PI_MODEL=claude-opus-5-5`였습니다. 모델·계정 설정을 바꾸거나 별도 모델 요청을 하지 않았습니다. 재위임도 없습니다.
- 공식 `apply_patch`로만 파일을 작성했습니다. 번들 `bun-1-4/SKILL.md`를 직접 읽었지만 Bun 명령, 도구 설치, 제품 실행은 하지 않았습니다.

## 변경 경로와 유지한 경로

| 경로 | 처리 |
| --- | --- |
| `docs/manual.md` | `:83,454-467`의 설명이 맞아 바이트 그대로 유지했습니다. |
| `docs/manual.ko.md` | 같은 절과 범위를 그대로 유지했습니다. |
| `CHANGELOG.md:9` | 이번 문서 검토와 bug298 추적 기록 마무리를 Unreleased에 추가했습니다. 기존 수정 기록은 유지했습니다. |
| `docs/patch-notes-next.md:494-503` | bug298만 수정했습니다. 원인·수정·담당·QA 근거를 갱신하고 `미정 / 수정 완료·배포 대기`로 기록했습니다. |
| `.omo/evidence/agent-model348-middlebug-20261114/slash/task-7-doc-review.md` | 이 문서 검토 증거입니다. |
| `.omo/evidence/agent-model348-middlebug-20261114/slash/task-7-done.json` | 정리 뒤 마지막으로 작성하는 생산자 완료 주장입니다. |

CONFIRMED: 매뉴얼의 조합 확정 Enter와 별도 Enter·Tab 설명에는 불일치가 없습니다. 문구를 꾸미기 위한 변경은 하지 않았습니다. bug298 항목은 제거하지 않았고 버전도 배정하지 않았습니다. 다른 버그, 개선348·버그347·354와 이후 모델 동작은 수정하지 않았습니다.

## B01-B06과 문서 대조

아래 QA 경로는 모두 `.omo/evidence/agent-model348-middlebug-20261114/slash/` 아래입니다. 이번 작업은 기록을 읽고 동일 소스와 대조했으며 시험이나 브라우저를 다시 실행하지 않았습니다.

| 사례 | 실제 소스와 시험 정의 | 두 언어 문서 판정 |
| --- | --- | --- |
| B01 | `web/slash.js:71-89`, `web/app.js:2772-2779,2812-2813`; `test/unit/slash-ime.guards.ts:195-218`. Safari 순서의 확정 Enter·Tab은 선택·전송 0회이고 별도 키는 선택 1회입니다. | 두 매뉴얼 `:83,466`과 일치합니다. |
| B02 | 같은 입력 연결과 `test/unit/slash-ime.guards.ts:219-234`. macOS Chrome의 keydown229 뒤 두 번째 Enter도 소비합니다. | 조합 확정과 별도 선택의 구분이 일치합니다. 실제 Safari·OS IME 시험을 했다고 쓰지 않았습니다. |
| B03 | `test/unit/slash-ime.guards.ts:235-257`, `web/slash.js:77-87`. 표준 순서 뒤 별도 Enter·Tab은 한 번 선택합니다. 메뉴가 닫힌 뒤 Enter 전송은 기존 경로입니다. | 두 매뉴얼 `:83,460,466`의 메뉴별 구분과 일치합니다. |
| B04 | `web/app.js:2721-2724,2749-2796`, `test/unit/slash-ime.guards.ts:258-314`. 일반 전송, 비조합 선택, 클릭, 화살표·Escape·Shift+Enter를 유지합니다. | 두 매뉴얼 `:460-467`을 유지했습니다. 일반 메시지의 새 전송 정책을 주장하지 않았습니다. |
| B05 | `web/slash.js:74-87`, `web/app.js:2798,2812-2816`, `test/unit/slash-ime.guards.ts:315-374`. blur·클릭·별도 키·새 조합과 늦은 글자 keyup을 명시적 이벤트로 구분합니다. | 확정 뒤 별도 키라는 설명과 맞습니다. 타이머나 IME 대기 시간을 추가로 설명하지 않았습니다. |
| B06 | `web/app.js:2774,2780-2790`, `test/unit/slash-ime.guards.ts:375-408`. 파일 선택기의 키 처리가 먼저이며 메뉴가 닫히면 기존 recall 경로입니다. | 두 매뉴얼 `:463-464`를 유지했습니다. 파일 선택기나 recall에 새 규칙을 만들지 않았습니다. |

- CONFIRMED: `task-6-verify.json:143-175`의 B01-B06 판정과 위 대조 결과가 같습니다.
- CONFIRMED: `web/i18n/main.js:148-173`, `web/i18n/slash.js:2-36`, `web/slash.js:6-26`을 읽었습니다. 새 UI 레이블은 추가하지 않았습니다. 영문 사전의 `Skill`, `Command`, `Template`, `Web Zig`와 한국어 짝은 그대로입니다. `/옵션`, `/기기`는 실제 명령 이름이며 번역한 UI 레이블이 아닙니다.

## 재사용한 QA와 그 한계

- CONFIRMED: `task-6-done.json:58-98`과 `task-6-verify.json:128-170,238-271`은 수정 전 67 통과·5 실패·exit1, 수정 후 72 통과·0 실패·exit0을 기록합니다. 새 실행으로 보고하지 않습니다.
- CONFIRMED: seed `407480509`의 실제 코드 변이 12/12 탐지, 생존0, 제외0을 재사용합니다. task6의 신규 자동 시험 8개 중 감시 지정 6개는 75%입니다. 이번 task7은 새 시험0개이며 비율의 새 분모가 없습니다.
- CONFIRMED: `verify-task-6/current-surface-result.json`의 실제 입력 11개 체크포인트에서 조합 확정 선택·전송·프레임0, 별도 키 선택1, 첨부 선택과 recall 결과가 기록되어 있습니다.
- CONFIRMED: `final-artifact-binding.json`과 `task-6-verify.json:313-457`은 새 독립 desktop 원본8장과 보존된 mobile 원본8장을 연결합니다. 이번에 화면을 실행하거나 이미지를 새로 캡처한 것은 아닙니다.
- CONFIRMED: 생산자 기록의 `approval:false`와 화면 결과의 완료 표시는 독립 승인 자체가 아닙니다. `task-6-verify.json:8-19`의 더 늦은 `confirmed:true`와 현재 생산자 해시를 함께 확인했습니다.
- 한계: 실제 Aside의 합성 이벤트 재생은 Safari·운영체제 IME·실물 모바일 시험이 아닙니다. 수정 전 전체 소스 해시 manifest와 진짜 before 이미지는 없었다는 한계를 그대로 둡니다.
- 한계: 과거 이미지 누락, exit142, 운영 메타데이터 +1 기록은 삭제하거나 성공으로 바꾸지 않았습니다. 과거의 고정 어두운 스타일, 작은 행 높이, 합성 전송 뒤 엔진 응답 한계도 이번 문서 작업으로 해결했다고 주장하지 않습니다.
- task6의 과거 보안검사 결과는 이번 task7 파일의 검사 결과가 아닙니다. 현재 작업은 stage·scan·commit을 하지 않으며, 독립 검토와 커밋 전 검사는 후속 담당자의 일입니다.

### QA 참조 SHA-256

| 상대 경로 | SHA-256 |
| --- | --- |
| `task-6-done.json` | `801043034dfbb823ea1698efa3387d1abacbb0b747ea037192329125f8a210a9` |
| `task-6-verify.json` | `bd086d15bdbc3ff8a7c109960e6675a9a49374f502303e4819981c5e431ce9aa` |
| `verify-task-6/current-surface-result.json` | `31ee96ecbac3497a7f8a9a476e25ae67f8afcd16c28fb3efea906ecbeb2ff306` |
| `verify-task-6/current-input-probes.json` | `ce529d3c7466eb984ca43a15564aad8d6a8ad524019acd3f2d7b622f9a257143` |
| `final-artifact-binding.json` | `771c0a0fe528344c2229d50c6fec435d6aee8af6eee81afaf27a5954234066ab` |
| `actual-surface-matrix.json` | `336419adeed691c3e71f6408b4027ecbd5eeb7ea81c656d07df1be8c143b0973` |
| `task-6-increment-docs.json` | `6b68ae6f5f27d07e801278ce8f02aba283cc70e9f338f74aeeb7fca50ab48ac3` |

## 현재 검증

검증 관찰 시각은 `2026-11-15T04:03:30.645742Z`입니다. 동일 문서 diff의 결과를 재사용하며 의미 없는 재실행은 하지 않습니다.

| 검사 | 결과 |
| --- | --- |
| `GIT_MASTER=1 git -C "$HOME/Developer/zigmini-gateway-wt/agent-model348-2db2011d-w2-t7" diff --check` | exit0, 공백 오류 없음. |
| 초기 작업트리 | 지정 브랜치·HEAD·tree 일치, staged/unstaged/untracked 변경0. |
| 문서 변경 범위 | tracked 변경은 `CHANGELOG.md`와 `docs/patch-notes-next.md`뿐입니다. |
| bug298 외 구간 | 해당 절만 제외해 전후를 비교했으며 모두 동일합니다. |
| 기존 릴리스 구간 | Unreleased 밖은 모두 동일합니다. |
| Markdown 구조 | 바뀐 bullet·인라인 code·강조의 짝과 제목 구조를 확인했습니다. 새 링크0개, 새로 인용한 현재 파일5개 존재. 기존 문서의 무관한 anchor는 검사·수정하지 않았습니다. |
| 매뉴얼 짝 | 두 파일의 전체 바이트가 task6 확정본과 동일합니다. |
| 소스·시험 | `src/`, `web/`, `test/`의 tracked 1,613개 해시 동일. |
| 기타 보호 파일 | 허용 문서4개를 뺀 tracked 11,458개 해시 동일. |
| 과거 슬래시 증거 | 기존 43개 파일 해시 동일. |
| Markdown LSP | `No LSP server configured for extension: .md`. 성공 진단으로 세지 않았고 설치하지 않았습니다. 위의 범위 한정 구조 검사로 문서를 확인했습니다. |

### 해시

`git diff --binary -- CHANGELOG.md docs/patch-notes-next.md` SHA-256은 `68009b11c77f62ae76943adcfc4e3538b6a0dd54aa0027b727df9609cf2d5bdf`입니다.

| 경로 | 작업 전 SHA-256 | 작업 후 SHA-256 |
| --- | --- | --- |
| `CHANGELOG.md` | `406329dd670309117688da7acc85b0ecdf129537a378b29adb43f89c4d084921` | `e5839308d7d53eb360cb684950c561904ac2b25b5f14d7afd0df2fec882b34ca` |
| `docs/patch-notes-next.md` | `5427506b90418d41f2f36869538845121c2ce9fdc55c3def4892ca1521646751` | `1fbd90f25dc9e581a5390f331d2c777f2100bb06b17c41e459091792b6bb1783` |
| `docs/manual.md` | `e57778e074488c7624a36ee2d9a9b2f0f21db89942b69a99ffaea2c0434e5cf2` | 동일 |
| `docs/manual.ko.md` | `4da88d5247539ab3fc80221abb14b835e8d39971000e764018223cd3a958df2b` | 동일 |

| 보호한 소스·시험 | 전후 동일 SHA-256 |
| --- | --- |
| `web/app.js` | `34a930ec63f48232b18db5de9064a18b6c1acc59af029e1b63bff444c9498c33` |
| `web/slash.js` | `70f69b0f21d37428d3bec4a3bf09f7bbe4d5d32e63f3ddd74532dbb584d2034c` |
| `test/unit/slash-ime.test.ts` | `96cd64a4415aa7f3349dfdfe3c9bfd4cfb2ff8e43c365c494d94d62d5c0f3618` |
| `test/unit/slash-ime.guards.ts` | `c4066a7f4b128ce3a324d04cdfae428bfdf5ad7ed709d2d1b1fb2c4748f89854` |
| `test/mutation/slash-ime.test.ts` | `99b431d0fbf08c1de7ed7d85558fd53a27011c9d47185a59e9800ca28bddddf6` |

집합 해시는 경로를 정렬한 뒤 `path + NUL + SHA256(file bytes) + newline`을 이어 붙여 SHA-256으로 계산했습니다. 심볼릭 링크가 있으면 링크 대상 문자열을 해시합니다.

- 소스·시험 1,613개: `e754fae353d4fc61f3cb8a6d8cb95b98297162e04a298876a5a411948c874593`.
- 보호 tracked 11,458개: `4765ac3dea3ec94102c4e1ec1a915fe31371b150b7ac405fcb7fbf8eec0994ae`.
- 기존 슬래시 증거 43개: `0436605999285d8d7cc96b0102fabd9ecf4be28b1f37adcb1a4723b448f98b32`.

## 상태 오인 탐지와 적용 제외

다음 음성 대조는 eval 메모리 안의 문서 감사 검사입니다. 파일·Git 상태를 교란하거나 제품 시험을 새로 만든 것이 아닙니다. 실제 현재 자료를 넣은 양성 대조는 통과했습니다.

| 분류 | 입력과 관찰 결과 |
| --- | --- |
| stale_state | task6 이전 HEAD `cec84975f7f30ca979d391e495492748fb803926`를 넣으면 `head_mismatch`, task6 브랜치를 넣으면 `branch_mismatch`, app 해시에 slash 해시를 넣으면 `source_digest_mismatch`로 거절했습니다. |
| dirty_worktree | 실제 허용 문서2개는 통과했습니다. 그 목록에 `web/app.js`를 더하면 `unauthorized_path:web/app.js`로 거절했습니다. 실제 소스와 과거 증거의 해시는 변하지 않았습니다. |
| misleading_success_output | `producer-complete`, `PASS`, `approval:false`만 있는 자료는 `independent_confirmation_missing`과 `current_producer_binding_missing`으로 거절했습니다. 현재 confirmed 검토와 생산자 해시가 함께 있는 자료만 통과했습니다. |
| malformed_input | NA. 새 parser·입력 경계가 없습니다. 최종 JSON은 저장할 자료의 형식 검사 대상이며 제품 입력 시험을 추가하지 않습니다. |
| cancel_resume | NA. 작업을 취소하거나 재시작하지 않았습니다. 원래 attempt와 checkpoint를 유지했습니다. |
| repeated_interruptions | NA. 중단·재개 기능이나 장기 실행을 바꾸지 않았습니다. |
| hung_or_long_commands | NA. 무거운 명령·서버·감시를 시작하지 않았습니다. 짧은 읽기 명령은 모두 종료를 확인했습니다. |
| flaky_tests | NA. 시험을 새로 만들거나 다시 실행하지 않았습니다. sleep·polling도 추가하지 않았습니다. |
| prompt_injection | NA. 새 외부 입력이나 지시 실행 경로가 없습니다. 기록은 근거 데이터로 읽었습니다. |
| 새 변이 감시 비율 | NA. 순수 문서 변경이며 새 자동 시험0개입니다. task6의 6/8 감시와 변이 결과를 재사용합니다. |
| 브라우저·unit·mutation·build | NA. 같은 소스의 task6 증거가 있으며 이번 요청에서 재실행하지 않도록 정했습니다. |
| scan·commit·통합·배포 | NA. 이번 작성자에게 허용되지 않은 후속 단계입니다. |

## 정리와 인계

- CONFIRMED: 생성한 브라우저 탭·서버·백그라운드 명령·monitor·임시 뿌리는 각각0개이고 남은 소유 실행 자원도0개입니다. 삭제하거나 휴지통으로 옮길 자원이 없습니다.
- 운영 데이터·API·설정에 접근하지 않았습니다. 운영 게이트웨이, OMO, 모델·계정, Android/APK, 버전을 바꾸지 않았습니다.
- source·test·다른 작업·과거 증거를 보존했습니다. stage·commit·push·dev/main merge·PR·배포는0회입니다.
- 참조 상대 버전은 승인 계획 `fd962c78`, task6 구현 `b1c00f0171d17f5db3489396111254bcc5afd9bf`, confirmed 검토 `bd086d15bdbc3ff8a7c109960e6675a9a49374f502303e4819981c5e431ce9aa`입니다.
- 접점은 `web/slash.js`의 조합키 판정 → `web/app.js` 입력 연결 → 두 매뉴얼과 bug298 기록입니다. 제공자와 소비자 계약은 그대로이며 충돌은0건입니다. 접점 검증표는 이 문서의 B01-B06 표입니다.
- 현재 완료 범위는 task7 문서 작성입니다. task7 독립 검토, 커밋 전 검사와 커밋, task8 및 전체 계획 검증은 완료했다고 주장하지 않습니다. `task-7-done.json`은 정리와 이 검토 뒤 마지막으로 작성합니다.
