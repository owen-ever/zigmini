# T3 로컬 구성요소 수락 기록

**CONFIRMED: 로컬 files/Store-lineage/운영체제 플랫폼 구성요소만 독립 승인됐습니다.**
**fullT3: NOT_READY. 부모 T3 체크박스: OPEN.**

기준 브랜치는 `feat/collaboration292-artifacts-5b22e7fc`,
기준 commit은 `e52ed56c4e35b0df9db20bc988f86622ea90bf18`입니다.
최종 로컬 커밋의 실제 SHA/tree와 최종 보안검사·정리는 커밋 이후
미스테이징 `finalization.json`에 기록합니다. 이 파일은 아래 완료된 게이트만 증명합니다.

## 완료된 검증과 입력

- `verification-independent-command18.md`: APPROVE/confirmed, blockers 0.
  Store 계보·stage 재검사·release fence와 실제 artifacts 연결 범위입니다.
- `platform/verification-independent-command18.md`: APPROVE/confirmed, blockers 0.
  실제 Ubuntu import 회귀 수정과 기존 안전한 파일 경계 보존 범위입니다.
- `platform/inputs.json` 15개와 `command18-inputs.json` 9개를 대조했습니다.
  중복 Store/artifacts 2개를 뺀 현재 입력 22개 SHA-256이 모두 일치합니다.
  command18의 Git blob 9개도 일치합니다.
- Linux/macOS 영향 시험은 각각 76 pass / 0 fail, 타입은 exit 0입니다.
  core 변이는 seed 2699515350, killed 9 / survivors 0입니다.
  Store focused 검증은 42+11=53 pass / 0 fail, 타입은 exit 0,
  계보 변이는 seed 2787013236, killed 8 / survivors 0입니다.
  동결된 같은 입력의 시험을 재실행하지 않았습니다.
- 부모 `resource-observed.sh` SHA-256은
  `c322bcce69fae1b787aa15e579731dfe63eaa69bd7190613ba0c6649de144248`입니다.
  플랫폼 실제 외곽 명령은 `platform/command-envelope-proof.json`,
  전체 원시 출력의 이식 가능한 사본은 `platform/raw-index.md`에 연결했습니다.

과거 `file-manifests.json`과 현재 입력의 차이는 artifacts, file-core,
artifacts mutation 시험 3개뿐입니다. 이전 artifacts SHA
`ea7ad16bf20492e85317831c6336cf94f6d0d2107b3e977c1f45af7529eb1035`는
command18의 `40c3dcd26594d93559bad992ffb3a921f48be6031b1b719ab7c07d3b4d75356f`로
바뀌었습니다. 이전 core SHA
`0431f7e2eba9e5a113f8e68d842e85734ad66224d127f0d4af28a099ad6530ae`는
플랫폼 수정의 `c7cda9f2ec12bad827ed0fd63a634fb8b87fd26b9e9af3dd571aa8a7e1533d57`로
바뀌었습니다. 이전 artifacts mutation SHA
`a88501d847d73570f2078fb8c25213293cffa3bb7965b866eb4c871f809c3cfb`는
`09d6ce376e7fbb93166bf8dba1a1f0a1a936dfef2bb5927164b5721ec4d0cebe`로 바뀌었습니다.
각 변경에는 해당 독립 검증이 있습니다. 과거 매니페스트와 실패를 덮어쓰지 않았습니다.

기존 DoneClaim과 execution 파일의 미커밋·리뷰 대기·과거 정리 상태는
작성 당시 기록입니다. 현재 독립 승인 범위는 위 두 리뷰로 판단합니다.
기존 리뷰의 외곽 환경 관측 한계는 그대로 보존하고 회수한 명령 증거를 추가했습니다.
이를 재측정이나 전체 runtime 승인으로 표현하지 않습니다.

## 승인된 동작과 남은 접점

no-follow descriptor로 일관된 bytes를 봉인하고 완전한 쓰기·fsync 뒤 배타적으로
게시합니다. ordinary 사본은 독립적이며 scoped 결과는 실제 직접 입력·release·소비된
child 계보를 유지합니다. stage의 각 Store 경계와 결과 준비 이후 release를 검사합니다.
업로드의 이름 충돌, 사본 출처와 Trash 동작을 유지합니다.
Ubuntu 시험 진입 호환성 복구는 Linux 패키지 지원 확대가 아닙니다.

접점 기준은 `command18-interfaces.md`의 P/N/S/K와 293/294 상대 계획 해시,
`platform/inputs.json`의 최종 파일 해시입니다. 기존 T2 기준은 base에 포함된
`2d2afe7982f4a0330c55122601ca2008baeae889`입니다.
해결한 로컬 충돌은 직접 입력만 보던 계보, stage 중 scoped 노출,
freeze 이후 release와 Darwin 전용 초기화입니다.

다음은 면제하지 않은 별도 수락 조건입니다.

| 제공자 → 소비자 | 남은 계약과 증거 |
| --- | --- |
| T4 → T3/T8 | 단일 SnapshotResult export, authenticated ticket, zgw.agent_snapshot, immutable claim/complete receipt, 같은 SDK queue의 실제 writer/snapshot 경합 |
| T9 → cold reader | lifecycle/admission lease, exact quiescence, attach/rotate/delete 경합 |
| 293 → stage/read | 실제 selected metadata/export와 같은 transaction eligibility, bounded text/pages/OCR 및 release callback, 실제 PDF sentinel/coverage/held/resume |
| 294 → Store | 실제 access/authority/outcome/revoke-all provider |
| T8 → result/settle | durable result intent, 예약된 동일 resultId, 실제 native settle 이후 terminal commit |

LSP는 기존 tsserver 부재로 성공하지 않았습니다. 실제 타입 검사 exit 0을 재사용합니다.
Linux 증거는 Ubuntu 24.04 arm64/glibc 2.39/Bun 1.4.3이며 x86_64 CI나
전체 contract/E2E를 실행했다고 주장하지 않습니다.
과거 플랫폼 정리의 비소유 com.apple 열린 descriptor 관측도 해소됐다고 주장하지 않습니다.
