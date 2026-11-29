# 버그 452 증거 (작업 08439a9d, 2026-11-26 KST)

엔진 하위 호스트(하위 작업·관리 에이전트용 daemon)가 `NODE_COMPILE_CACHE`를 받지 못해 `$TMPDIR/node-compile-cache`에 쓰는 문제의 고치기 전·후 확인과 뮤테이션 기록입니다.

## 1. 고치기 전·후 하위 호스트 실행 (`repro/probe.sh`, `repro/results.txt`)

- 방법: 엔진의 `host ensure`(기본 실행 사양)로 하위 호스트 하나를 띄웁니다. 이 명령은 하위 작업이 쓰는 것과 같은 실행 경로(`host-ensure-start.js`, `daemonEnvironment`)를 씁니다. 격리 HOME, 격리 TMPDIR, 시험 전용 캐시 폴더를 쓰고 `NODE_COMPILE_CACHE`를 그 캐시 폴더로 줍니다. 멈추기 전에 하위 호스트 프로세스의 시작 환경을 읽고, 멈춘 뒤 두 폴더의 항목을 셉니다.
- 엔진: 계약 시험 엔진 캐시의 `5.1.79-zgw.3`(manifest revision 3, 운영과 같은 패치)과 `5.1.79-zgw.5`(revision 5, 이 수정). 운영 설치본 `~/.zigmini/omo`와 운영 `$TMPDIR/node-compile-cache`는 쓰지 않았습니다.

| 엔진 | 변수를 받은 하위 호스트 프로세스 | 시험 `$TMPDIR/node-compile-cache` 항목 | 준 캐시 폴더 항목 |
| --- | --- | --- | --- |
| revision 3 (고치기 전) | 0 | 2,937 | 3,763 |
| revision 5 (고친 뒤) | 2 (`host-lifecycle.js`, `cli-main.js`) | 0 | 3,977 |

준 캐시 폴더 항목에는 `host ensure`를 부른 프로세스 자신의 항목이 들어 있습니다. 하위 호스트의 항목은 대부분 같은 파일이라 같은 항목을 씁니다.

## 2. 계약 시험 (`test/contract/daemon-compile-cache.contract.test.ts`)

- revision 3 엔진(`ZGW_OMO_BIN`): 실패. 하위 호스트 프로세스 2개의 시작 환경에 변수가 없습니다(`expect(...).toEqual([])`).
- revision 5 엔진: 통과(8 expect).

## 3. 뮤테이션 (`mutation/`)

| 파일 | 시드 | 결과 |
| --- | --- | --- |
| `engine-5179-compile-cache-env-seed687677922.json` | 687677922 | 무작위 2개, 2/2 잡음 |
| `engine-5179-compile-cache-env-seed1366721007.json` | 1366721007 | 후보 7개 전부(`ZGW_MUTATION_SLICE=1/1`), 7/7 잡음 |

살아남은 변이와 동등 변이는 없습니다.

## 4. 정리

탐색 폴더 `/tmp/zgw-b452-*` 두 개는 프로세스가 끝난 것을 확인한 뒤 휴지통으로 옮겼습니다. 계약 시험은 자기 폴더를 지웁니다.
