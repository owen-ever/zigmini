# V3-01 생산자 수정 검토

## 결과

긴 이름과 짧은 이름 모두에서 지정 상태를 이름 옆의 독립 텍스트로 표시합니다.
이름은 기존 native select 안에서 줄어들지만 지정 문구는 줄어들지 않습니다.
기존 current/pending/unknown/오류 안내는 별도 영역을 유지하며 긴 안내는 줄바꿈합니다.
새 정책·서버·editor·thinking 변경은 없습니다.

최종 앱 SHA256은 `d235248618ac43b272672fc7f3dde14c41d4dee3dacd8a50bfd5c116e4d636ea`입니다.
현재 11개 파일 digest는 `ea931bce070cf8c0dc1c74de8d68fa3a5bff2f5d10466b18340e908eeaddad9a`입니다.
참조 통합 HEAD는 `95c6ec35d32cd19a1b5c2bbb1da770ad23e0fe4d`이고 승인 계획은
`fd962c787754f079c74e16957b0598626ec5e8422d3560ab5cc6a956244a4469`입니다.

## 접점

| 제공자 / 소비자 | 경로·데이터·이벤트 | 호환·수정 소유자 | 근거 |
| --- | --- | --- | --- |
| task1 scoped GET / task3 헤더 | source/dedicated/current/pending/sessionActive | 서버 6개 바이트 불변. task3는 표시만 수정 | 새 실제 GET200/503, 미시작 open0, 기존 178개 단위·18개 계약 재사용 |
| task3 헤더 / HTML·CSS | model-select, model-designated, model-pending | 이름과 상태를 flex로 묶고 상태를 축소하지 않습니다. CSS/index 확장은 V3-01 계약 범위 | 최종 16개 긴·짧은 이름 캡처, 실제 Range·DOM box와 원본 PNG |
| 기존 main/global / 보조 설명 | aria-describedby=model-pending | 숨긴 지정 노드를 main에 참조하지 않습니다. 기존 설명 계약 유지 | 기존 A12 guard와 실제 main/global DOM |
| task2 editor / 모델 목록·저장 | web/agents.js, 사전, 선언 | 변경 없음. 기존 main/scoped 시험 수리는 유지 | 영향 U-A 125/0 |
| root 독립 검증 / 생산자 | 이전 needs-fix와 새 repair·DoneClaim | 이전 판정과 원본을 보존했습니다. 독립 재판정은 root 소유 | task-3-verify-round1-needs-fix.json, task-3-v3-01-repair.json |

## 화면 판정

필수 16개 조합과 보조 5개 화면을 모두 현재 소스에서 새로 캡처하고 직접 열었습니다.
긴 값은 독립 V3-01과 같은 실제 POST201/scoped GET200 입력입니다.
전체 문자열 존재만으로 통과시키지 않았습니다. 실제 glyph 범위가 marker box 안에 있고,
이름과 겹치지 않으며 뷰포트 안에 있음을 확인하고 원본 PNG와 대조했습니다.

| 확인 | 결과와 범위 |
| --- | --- |
| 긴·짧은 이름, en/ko, 1280/390, light/dark media | 16/16 지정 상태 가시성 PASS, 겹침·문서 가로 넘침 0 |
| main/global | 지정 상태 비노출 PASS. 숨긴 지정 노드의 설명 참조도 없음 |
| actual와 dedicated | 짧은 지정 B와 실제 Y를 별도로 표시 PASS |
| pending·미시작·unknown | 현재 A/대기 Y, 미시작 지정, unknown 잠금 구별 PASS |
| 오류 줄바꿈 | 한국어 scoped GET503와 영어 PUT503/GET200의 전체 안내가 보임. 잘림 0 |
| 프로그램 방식 change | own/unknown에서 disabled를 강제로 풀어도 호출 0, 잠금 복원 |
| 새 세션 생성 | 긴 미시작 값의 open 0. 전체 가짜 엔진 open은 초기 4개 그대로 |
| WCAG 2.2 AA 전체 | 미판정. 기존 25px select, 전체 대비·focus·320px·200% 확대 검사는 이번 범위가 아님 |

두 media는 기존 어두운 팔레트입니다. 새 밝은 테마, 실제 폰/touch, 전체 앱 시각 승인을 주장하지 않습니다.
긴 모델 이름 자체의 native 잘림은 의도된 제한이며 짧은 지정 상태는 잘리지 않습니다.
원본 needs-fix를 뒤집는 독립 승인은 root가 별도로 수행합니다.

## 코드 검토

1. 책임: 현재 헤더의 이름·지정 상태 배치입니다.
2. 경계: 기존 ModelInfo와 scope 검사를 그대로 사용합니다.
3. 변형 분기: 새 정책 분기는 없으며 dedicated 표시 조건만 추가했습니다.
4. 타입 우회: 새 any·assertion·non-null·suppression은 없습니다.
5. 방어 계층: 새 폴백·retry·제품 timer는 없습니다.
6. helper: 새 제품 helper는 없으며 기존 DOM 컨트롤과 상태 패턴을 재사용합니다.
7. 시험: 기존 A08·A09·A12를 강화했습니다. 변경 전 2개 실패를 기록했고 최종 125개 영향 시험이 통과합니다.
8. 인자: 새 다중 인자 API는 없습니다.
9. 중복 검증: 제품 setter 뒤 확인용 요청은 추가하지 않았습니다.
10. 이름: modelDesignated와 model-choice가 표시 역할을 직접 나타냅니다.
11. 로그: 제품 로그·오류 경계는 바꾸지 않았습니다.

작은 시험 파일은 주석·빈 줄 제외 약 184/85/64행입니다.
기존 app.js·사전·CSS·index의 광범위한 분리는 허용된 좁은 수정 범위 밖이라 하지 않았습니다.
TypeScript LSP의 기존 tsserver 부재는 남지만 저장소 최종 typecheck는 종료 0입니다.

## 보존한 실행 한계

첫 pending 관찰 Promise는 DOM과 응답 기록 순서 때문에 만료됐습니다.
실제 PUT200과 pending 화면을 확인한 뒤 관찰기가 DOM 변화와 응답 기록 완료를 함께 구독하도록 수정했습니다.
그 실패를 없애거나 제품 통과 증거로 계산하지 않았습니다.
첫 PNG 메타데이터 출력은 Buffer key를 과도하게 출력했습니다. 픽셀은 보존했고 이후 값·경로만 출력했습니다.
중간 소스의 16개 캡처와 seed1789112287은 그대로 보존하고 최종 바이트 증거로 재사용하지 않았습니다.
기존 mutation-safe의 복사본 삭제 방식과 과거 UI 실행 한계도 이전 영수증에 남아 있습니다.

## 정리와 후속

소유 탭 2개를 정상 크기와 media로 복원한 뒤 닫았습니다.
게이트웨이·RPC와 두 QA wrapper가 종료 0으로 끝나고 슬롯을 반납한 뒤 최종 단위·타입·변이 명령을 실행했습니다.
생성 PNG는 탭을 닫기 전에 바이트 그대로 보존했습니다. 소유 임시 루트는 폴더 전체를 휴지통으로 옮겼습니다.
운영 경로 추가·삭제는 0입니다. 스테이징·S·커밋·머지·push·배포·OMO 변경은 하지 않았습니다.
