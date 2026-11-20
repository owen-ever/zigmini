# 버그 392·346 증거 (작업 c1f330d6)

기준: dev `a016805d`, 작업 브랜치 `fix/bug392-snapshot-imports-c1f330d6`, 코드 커밋 `89f1a274`. 시각은 2026-11-20 KST. 경로의 홈 폴더는 `~`로 씁니다. 원본 로그(임시 경로·내부 주소 포함)는 커밋하지 않았습니다.

## 1. 원인 (확인됨)

- 세대 사본은 `SNAPSHOT_ENTRIES`(`package.json`, `bin`, `src`, `host`, `assets`)만 복사합니다(`src/runtime/generations.ts:13`).
- 고치기 전 실행 코드 3개가 `scripts/`를 불러왔습니다: `src/security/repo-scan.ts:21-23`, `src/security/terms.ts:3-6`, `src/security-check.ts:1-3`.
- 정적 import 그래프(Bun 해석기, `src`·`host`·`bin` 전체)에서 세대 항목 밖을 가리키는 import는 이 3개 파일(규칙 모듈, 규칙 JSON, 허용 JSON)과 `src/cli/pair.ts:1`, `:142`의 `web/vendor/qrcode.js`뿐입니다. pair는 CLI 전용이고 패키지 폴더에서만 실행되어 고치지 않았습니다.
- 브리지·게이트웨이·확장 4개·git 가드 훅·`src/cli/scan.ts`의 그래프에 위 3개 파일이 들어 있었습니다.

## 2. 새 설치 (명령 2, 확인됨)

- 새 설치는 등록부가 없어 브리지를 패키지 폴더에서 띄웁니다(`src/cli/launchd.ts:95-106`, `:396-397`, `:188-191`).
- `scripts/fresh-install-check.ts --from-registry 1.1.0-beta.6`(격리 홈, 포트 18640-18645, 시험용 launchd 라벨): 15 통과, 1 실패(`gc`, 버그 297과 같은 증상), 4 건너뜀. setup 종료 0, health `omo=ready`, doctor ok. 정리 단계에서 라벨·plist·프로세스·포트·폴더 0개 확인.

## 3. 기존 시험이 못 잡은 이유 (명령 3, 확인됨)

- 계약 시험 브리지는 체크아웃 경로를 실행합니다(`test/contract/harness.ts:474`, `:540`, `test/contract/update-restart-continuity.contract.test.ts:194`, `:275`).
- 세대 교대 계약 시험의 슬롯 기록은 `snapshot: null`, 핸드오프 단위 시험은 가짜 사본(`test/unit/update-handoff.guards.ts:66`), 실제 `createSnapshot` 시험은 사본 안의 코드를 실행하지 않습니다.

## 4. 재발 방지 시험

- `bun test test/unit/generation-snapshot-load.test.ts`
  - 고치기 전(작업 트리, 코드 수정 전): 0 통과, 4 실패. 브리지·게이트웨이·`bin/zigmini scan --help`는 `Cannot find module '../../scripts/secret-rules.ts'`(게이트웨이는 `'../scripts/secret-rules.ts'`), 확장·훅은 `Could not resolve` 3건.
  - 고친 뒤: 4 통과.
- 뮤테이션 감시(`test/mutation/generation-snapshot-load.test.ts`, heavy mutation 슬롯)
  - 시드 113289572(첫 설계): 12/14, 생존 2개(`package.json` 항목 빼기, `createSnapshot` 거르기 조건 `||`→`&&`). 조치: 사본의 `bin/zigmini --version`이 `package.json` 버전을 내는지 확인을 더했습니다. `createSnapshot` 내부는 `test/mutation/runtime-generations.test.ts`의 범위라 영역에서 뺐습니다.
  - 시드 917343381(최종): 8/8, 생존 0. JSON: `.omo/evidence/mutation/2026-11-20T014501.057Z-generation-snapshot-load-seed917343381.json`.

## 5. npm 패키지 (확인됨)

- 발행된 `zigmini@1.1.0-beta.6` tarball(SHA-1 `75228214c4d9b2b7656e15430a62f4e738a41d60`)에 `package/scripts/secret-rules.ts`, `package/scripts/secret-scan.rules.json`, `package/scripts/secret-scan.allow.json`이 있습니다.
- 고친 트리의 `bun pm pack`(발행 안 함): `scripts/` 없음, `src/security/` 아래에 3개 파일 있음.
- 풀어 둔 패키지로 만든 세대 사본에서 `host/omo-bridge/bridge.ts`, `src/main.ts`: 종료 0, 동의 검사 문구로 끝남(모든 import 불러옴). 패키지 폴더 직접 실행은 checkout 종류로 판정되어 동의 검사를 지나 엔진 실행 단계(`src/engine/omo-ai.ts:41`)까지 갔습니다(엔진 없음으로 끝남, 불러오기 오류 없음).

## 6. 보안검사 (확인됨)

- 브랜치 자체 scan(`<worktree>/bin/zigmini scan <worktree>`): 처음에는 177건(이력의 옛 경로 `scripts/secret-scan.allow.json` blob). 허용 항목에 옛 경로를 다시 넣은 뒤 종료 0, total 0.
- 설치본 `~/.bun/bin/zigmini`(1.1.0-beta.5) scan: 종료 1, total 89. 89건 모두 `src/security/secret-scan.allow.json`. 원인은 스캐너에 묶인 허용 목록(`src/security/repo-scan.ts:23`, `:33`)의 옛 경로입니다.

## 7. 전체 시험 (heavy test 슬롯, 깨끗한 환경)

- 1차(합친 트리 `7ec26f6f`): 함께 실행 5411 통과·1 실패(`test/unit/no-legacy-home.test.ts`, 옮긴 허용 목록의 옛 홈 이름 값), 혼자 실행 4개 통과. 운영자 결정 de7dbc76로 이 데이터 파일 한 개만 시험에서 제외했습니다(`16e51b25`).
- 최종(트리 `e3190cc1`, origin/dev `e6872504` 합침): 단위 shared=328 alone=4 failed=none, 계약 shared=95 alone=3 failed=none, 종료 0.
- 그 뒤 origin/dev가 `d08cbb84`(문서만)로 움직여 합쳤습니다(`2f28045a`). `zigmini merge-check --tested e3190cc1 --target origin/dev`: 종료 0, verdict `docs_only`(파일 2개 모두 문서). 다시 시험하지 않았습니다.
- 참고: 계약 시험이 추적 중인 `.omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl`을 다시 씁니다(기존 버그 350). 이 변경은 커밋하지 않았습니다.

## 8. 전체 뮤테이션 (heavy mutation 슬롯, 새 무작위 시드)

- 범위 판단: 전체. 근거는 뮤테이션 도구 자체가 옮긴 모듈을 쓰는 것입니다(`test/fixtures/mutation.ts:4`가 `src/security/terms.ts`를 import). quick 하위 작업은 제공자 사용량 한도로 멈춰 취소했고, 판단은 이 작업이 직접 했습니다.
- 결과(트리 `7ec26f6f`, 2026-11-20 11:13~11:51 KST): 265개 파일 중 261 통과, 4 실패, 시간 초과 0, 미실행 0. 버그 392 감시(`generation-snapshot-load`)는 통과.
- 실패 4개는 깨끗한 dev(`3820ca28`)에서 같은 시드로 다시 돌려 같게 실패했습니다.

| 파일 | 시드 | 작업 트리 | 깨끗한 dev | 판정 |
| --- | --- | --- | --- | --- |
| agent-android | 1820321815 | 실패(빌드 도구 이미지 없음) | 같은 실패 | 기존(버그 245) |
| agent-tool-aside | 383046148 | 19/20, `host/omo-bridge/agent-aside.ts:413` `\|\|`→`&&` 생존 | 같은 변이 생존 | 기존, 새로 기록(버그 394) |
| agent-tool-resume | 120511768 | 19/20, `src/agent/tool-delivery.ts:297` 생존 | 같은 변이 생존 | 기존(버그 374) |
| agent-web | 2070372307 | 첫 시험 23/24, `web/agents.js:912` `saved: true`→`false` 생존 | 같은 변이 생존 | 기존, 새로 기록(버그 395) |

- agent-web의 두 번째 묶음(model-select)은 작업 트리에서 시드 258487256으로 12/12였습니다. 대조 실행은 `ZGW_MUTATION_SEED`가 두 묶음에 같은 시드를 줘서 비교 대상이 아닙니다.

## 9. dev 머지 전 scan 판정 (명령 5, HEAD `9eb4c1d2`)

- 브랜치 자체 scan: 종료 0, `SECURITY_SCAN_SUMMARY` didScan:true total 0 (`scan-final-branch.txt`).
- 설치본 scan(1.1.0-beta.5): 종료 1, total 178 (`scan-final-installed.txt`, `scan-final-installed.jsonl`, 파일별 집계 `scan-final-installed-by-file.txt`). 작업 파일 `src/security/secret-scan.allow.json` 89건과 그 커밋 객체 blob `e01d5f90` 89건입니다. blob은 지금 파일과 같은 객체이고(처음 생긴 커밋 `89f1a274`), 두 묶음의 (규칙, 줄) 89쌍이 같습니다. 다른 파일은 0건입니다.
- 명령 5의 조건은 "89건"이어서, 같은 89건이 두 번 세어진 것을 충족으로 볼지 main에 확인을 요청했습니다.
