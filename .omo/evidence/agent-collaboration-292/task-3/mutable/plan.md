# T3 mutable core 검증 계획

상태: 구현 전 계획. 전체 T3/T4 수락은 열려 있다.

## 실제 실행과 입력

- CONFIRMED: 실제 eval의 `env("PI_PROVIDER")`, `env("PI_MODEL")` 결과는
  `chatgpt-subscription`, `gpt-6-astra`이다.
- 확인 시각: `2026-11-08T12:12:57.243Z`.
- 출처: 이 작업 세션의 실제 eval 결과. task host 모델 표기를 사용하지 않았다.
- 작업트리: `~/Developer/zigmini-gateway-wt/collaboration292-mutable-core-5b22e7fc`.
- 브랜치: `feat/collaboration292-mutable-core-5b22e7fc`.
- HEAD: `06a07dfdd83c15c9cac6e3d85d670daf3b4dcee7`. 시작 시 변경 없음.
- 부모: `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc`.
- 소비자: `~/Developer/zigmini-gateway-wt/collaboration292-extension-5b22e7fc`.
- 읽은 계약: 부모 `.omo/plans/agent-collaboration-292.md` T3/T4,
  `.omo/evidence/agent-collaboration-292/interfaces/snapshot-boundary-accepted.md` 전체,
  소비자 `task-4/extension/core-required.md`.
- 제품 변경은 `src/agent/file-core.ts`만이다. auth, Store, 소비자 및 문서 변경 없음.

## 구현 결정과 검사 범위

기존 descriptor walk와 regular/nlink/size 검사 및 Darwin/Linux 매핑을 재사용한다.
`read`는 기존 bytes 반환을 유지하고 `readWithIdentity`는 같은 읽기에 버전을 추가한다.
버전은 dev/ino/size/mtimeNs/ctimeNs 및 root부터 부모까지의 식별 증거를 보존한다.
`write`는 같은 leaf를 생성하거나 검증된 fd에 덮어쓴다. suffix/다른 output으로 대체하지 않는다.
expectedIdentity가 오래됐으면 `file_changed`로 거절한다.

승인 경계 문서 4절의 실제 첫 filesystem mutation 직전에 동기 beforeMutation을 호출한다.
누락 directory 생성도 이 경계 안이다. 모든 인수는 mutation 전에 검증한다.
콜백 거절은 mkdir/create/truncate/write에 도달하지 않는다.
동기 호출에는 await/HTTP/모델/추가 SDK queue가 없다. 콜백 뒤에도 descriptor 연결을 확인한다.
외부 프로세스의 마지막 검사 이후 syscall 사이 경쟁을 OS sandbox로 막는다고 주장하지 않는다.

기존 파일은 하나의 descriptor 수명 경계를 소유한다. 추가 코드로 250 순수 LOC를 넘으면
사용자가 허용한 단일 제품 파일 범위를 우선한다. 다른 제품 파일로 분리하거나 기존
publication을 재설계하지 않고 이 제한 사유를 최종 크기와 함께 기록한다.
refactor 스킬의 재위임/커밋/전체 suite 단계는 명시된 재위임·커밋 금지와 좁은 검증 범위를 따른다.

## 실행 행렬

담당은 이 작업자 한 명이다. 기존 dependencies만 사용한다.
각 명령은 별도 heavy 슬롯, clean env, 소유 HOME/runtime/cache/TMPDIR,
부모 `.omo/ulw-execute/resource-observed.sh`, `perl` alarm 300초,
완료 monitor 340초로 실행한다. pressure가 1이 아니면 heavy를 진행하지 않는다.
PRE/POST disk, fseventsd, 큰 Node/Bun, memory, swap 관측을 보존한다.

| 단계 | 명령/입력 | 통과 기준 |
| --- | --- | --- |
| RED | `bun test test/unit/agent-collaboration-mutable-core.test.ts` / 원본 core | 실제 호출에서 누락 API 실패를 확인. 소스 추측으로 대체하지 않음 |
| 직접 회귀 | 같은 명령 / 수정 core | bytes 및 버전 동작 전체 통과 |
| 기존 영향 회귀 | `bun test test/unit/agent-collaboration-artifacts.test.ts test/unit/agent-api.test.ts test/unit/agent-files.test.ts` | immutable publication, suffix, 링크 거절 등 기존 동작 통과 |
| 타입 | `bun run typecheck` | 종료 0. LSP는 설치 인식 오류가 확인되어 이 명령이 타입 증거 |
| 변이 | `bun run test:mutation agent-collaboration-mutable-core` | 새 seed, 실제 소스 변경, control 통과, assertion kill, survivors 0, 감시 사례 20% 이상 |
| Ubuntu | 기존 T3 platform `command-envelope-proof.json`의 로컬 이미지/Bun 추출 및 읽기 전용 source mount 방식으로 직접 회귀 실행 | 실제 Linux/glibc에서 새 mutable 사례 통과. 매핑 과거 전체 suite는 재실행하지 않음 |

직접 사례: unchanged overwrite, 중첩 create, 동일 이름 edit, stale size/time/inode/ancestor,
leaf/ancestor symlink, hardlink/FIFO, callback 거절 시 bytes/dirs 불변,
정확한 10 MiB 상한과 초과, 동기 취소 handoff, 성공/실패 fd release.
실제 파일/descriptor를 사용하고 spy는 syscall 전후의 결정적 개입에만 쓴다.
고정 sleep과 시간 운에 의존한 timestamp 단언은 없다.

## 자원·정리

시작한 서버, helper, container, 모델 세션 없음. Git 조회 프로세스는 exit 0으로 종료했다.
시험별 mktemp root와 container 이름을 출력하고 완료 결과에 보존한다.
부모/타 작업의 프로세스·임시 폴더를 정리하지 않는다.
시험 종료 후 소유 프로세스를 종료하고 정확한 소유 root 목록을 확인한 뒤
폴더 전체를 macOS Trash로 옮긴다. evidence와 기존 플랫폼 산출물은 보존한다.
기존 변이 runner의 복제·정리 동작을 재사용하며 별도 runner는 만들지 않는다.
운영 DB/서비스 접근, 계정·인증·모델 경로 변경, 설치/업그레이드, commit/merge/push 없음.
