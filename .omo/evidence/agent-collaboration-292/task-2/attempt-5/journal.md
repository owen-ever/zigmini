# T2 B6 attempt5 / command12

- 원 checkpoint: 2026-11-05T15:21:16.654Z.
- 실제 runtime: chatgpt-subscription / gpt-6.1-sol.
- 읽은 지시: wave1-t2-release-settlement-repair.md 전체, attempt-4/verification.md 전체.
- 가설: cancelAgentRequest의 released delivery 필터가 fresh 실행의 settle 원장 조회를 건너뜁니다.
- 예정 변경: src/store.ts의 해당 SQL 조건 1개, 기존 read-ownership fixture와 직접 mutation driver, 지정 T2 문서 3개와 현재 영수증.
- 검증: 실제 Store 공개 전이로 released·fresh settle 0에서 취소 red, 같은 회귀 green, 직접 Store suite와 프로젝트 tsc, fresh seed bounded source mutation. 잘못된 binding/미정산 증거 거절, 완료 child/result 및 새 owner binding 보존, 이미 settled인 실행의 즉시 취소를 포함합니다.
- 정리: 이 실행에서 생성할 /tmp/zgw-t2-a5.*만 lsof로 확인한 뒤 Finder Trash로 이동합니다. mutation supervisor의 기존 내부 사본 정리 계약은 재사용합니다.
- attempt4 및 기존 실패 기록, sibling, 운영 DB/API, commit/merge/push는 건드리지 않습니다.

## 관측과 수리

- CONFIRMED: red monitor mon_EGGGTJWERJAF0WC9는 released·fresh settle0에서 cancelled를 반환해 B6 상태 단언이 실패했습니다. 이미 settled인 대조 사례는 통과했습니다. 결과1 pass/1 fail, exit1입니다(red.log).
- CONFIRMED: src/store.ts의 취소 조회에서 released 필터 한 줄을 삭제한 뒤 동일 회귀를 포함한 직접 Store66개와 tsc가 exit0입니다(mon_RD09RE2SS5Y7JNA7, green.log). green 증거는 발췌·터미널 화면이며 전체 raw unit log가 아닙니다.
- CONFIRMED: fresh seed1269161140, 실제 source40개 모두 killed, survivor/exclusion/timeout0입니다. B6 두 회귀가 실제 필터 복원과 settle 무시 변이를 각각 검출했습니다. 전체33/67, 기존 추가분21/25, 이번 B6 2/2입니다(mon_NFA6MCAJRGJ33H5G, mutation.log/json).
- 기존 steer 변이는 삭제한 predicate 대신 동일 조회의 NOT EXISTS anchor에 dispatch-only 필터를 삽입하도록 옮겼습니다. 의미와 기존 검출 guard는 유지했습니다.
- 첫 LOC 명령은 `awk: illegal primary in regular expression`, 두 번째는 `awk: nonterminated character class`로 실패했습니다. 문자열 정규식으로 바꾼 명령의 유효한 결과는 Store3591, read-ownership244, mutation115입니다. fixture는 경고 구간이며 다음 증분 때 책임별 분리를 권합니다.
- LSP는 기존 TypeScript7.0.2 tsserver.js 부재, JSON Biome 미설치입니다. 설치나 억제는 하지 않았고 프로젝트 tsc가 통과했습니다.

## 정리 영수증

- CONFIRMED: 자체 root /tmp/zgw-t2-a5.HbUahq, inode333812275를 확인했습니다. lsof는 출력 없음/exit1입니다.
- CONFIRMED: 직접 suite의 writer PID33400-33405는 조회 출력 없음/exit1이며 화면의 CLOSED6개와 일치합니다.
- CONFIRMED: Finder가 정확한 /private/tmp/zgw-t2-a5.HbUahq alias를 ~/.Trash/zgw-t2-a5.HbUahq로 옮겼고 TRASH_EXIT=0입니다. 이동 뒤 재조회하지 않았습니다.
- 모든 실행 monitor는 terminal입니다. 서버·브라우저·listener를 만들지 않았습니다. mutation supervisor의 기존 내부 사본 정리 계약은 그대로 재사용했습니다.
- 운영 홈 전체 전후 동등성 스캔은 미실행입니다. 운영 DB/data/API를 열지 않았습니다.
- 지정 세 문서와 현재 DoneClaim/state/mutation/cleanup은 attempt5를 가리킵니다. attempt4와 모든 과거 실패는 수정하지 않았습니다. 독립 T2 승인은 남아 있습니다.
