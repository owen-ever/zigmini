# Policy documentation handoff

## 결과와 범위

- 작업 트리: `~/Developer/zigmini-diagrams-dev-78cbbf36`, 브랜치 `feat/chat-diagrams-180-integration`, 시작 dev `4097bb6e`.
- 대조한 구현: `scripts/private-strings.ts`의 blob `48cc6075`. 이 blob에서 `gitObjectScope`와 `scanGitObjects`의 양수 시작점 순회를 확인했습니다. 제외 정규식은 `^refs/pull/(?:[1-9]|1[0-9])/(?:head|merge)$`입니다.
- 커밋, push, merge, 버전 변경을 하지 않았습니다. CHANGELOG, 패치 노트, 매뉴얼, UI는 수정하지 않았습니다(부모 담당).

## 변경한 절

1. `docs/security-check.md`
   - "기준과 실행 범위"의 첫 항목: 검사 범위를 "모든 ref"에서 "보존 시작점"으로 바꿨습니다.
   - 새 절 "Git 객체 검사 범위": 제외 범위, 보존 시작점, 공유 객체, 바꾸지 않은 항목, 과거 실패 기록 보존과 지원 요청 보류(ON HOLD), 증거 기록 방식을 적었습니다.
   - 새 하위 절 "최소 환경과 통합 전 검사": 실제 USER/LOGNAME과 비공개 목록 경로를 유지하는 이유를 적었습니다. 증거를 포함한 제안 파일 전부를 dev 머지 전에 검사하는 규칙도 적었습니다.
   - "런타임 전송 허용 목록과의 구분"(개선 204)은 바꾸지 않았습니다.
2. `docs/operator.md`와 `docs/operator.ko.md` (짝 문서)
   - "에이전트 규칙 파일" 표의 `gateway-request-rules.md` 행: 모든 답변과 설명에 적용하는 ASD 지시문과 조건부 도식 문장 하나를 적었습니다.
   - 매 요청 규칙 설명 뒤: 구 기능(`~/Developer/zigmini-diagrams-78cbbf36`)의 도식 문단 hunk를 옮겼습니다. 파일 전체는 복사하지 않았습니다.
   - `test:all` 개인정보 검사 항목: 범위를 "보존 시작점"으로 바꿨습니다. 정확한 제외와 보존 범위, 공유 객체, 과거 실패 기록 보존, ON HOLD, 최소 환경, 머지 전 전체 파일 검사, 204 런타임 목록과의 구분을 한 문단으로 추가했습니다.
3. `AGENTS.md`: 개인정보 검사 규칙 아래에 보존 시작점 gate 하위 항목 하나를 추가했습니다.

## 부모가 확인할 사항

- 문서에는 과거 실패 기록을 "14922건"(영문 "14922 findings")으로 적었습니다. 지시문의 "Historical14922"가 발견 건수가 아니면 이 두 곳의 표현을 고쳐 주세요.
- 이 문서는 dev 통합 완료를 주장하지 않습니다. 실제 inventory, 전체 gate, 머지 결과는 부모가 기록합니다.

## 제안 문구 (부모가 CHANGELOG·패치 노트에 사용)

- CHANGELOG `## Unreleased`: "개발 보안검사의 Git 객체 검사가 과거 PR 1~19의 head·merge 시작점만 제외하고, 모든 branch·tag·새 PR·다른 ref와 현재 HEAD에서 닿는 객체는 공유 이력까지 계속 검사합니다(버그 205). 검출 규칙, 허용 항목, 과거 실패 기록은 바뀌지 않습니다. 이전 작업은 필요하지 않습니다."
- 패치 노트 205 상태: "수정 완료·배포 대기. 근거: `scripts/private-strings.ts`의 `gitObjectScope`, `test/unit/private-git-scope.test.ts`, `docs/security-check.md`의 'Git 객체 검사 범위'. GitHub 지원 요청은 보류합니다."

## 확인

- `git diff --check`: 출력이 없습니다(공백 오류 0건). 정책 문서 변경은 4개 파일, 35줄 추가, 5줄 삭제입니다.
- 컴파일러, 전체 테스트, 문구 고정 테스트는 실행하지 않았습니다(지시 범위 밖).
