# 버그 1000의 증거: 웹에서 새로 고른 자기 도메인을 게이트웨이가 스스로 거절함

작업 e69f303c가 2026-12-31 KST에 모았습니다. 이 작업은 기록만 했고 코드를 바꾸지 않았습니다. 버그의 설명은 `docs/patch-notes-next.md`의 1000번에 있습니다.

## 파일

- `gateway/domain-host-31cfd47a.ts`: 재현 스크립트입니다. 진짜 게이트웨이를 격리한 홈에서 돌리고, 앞에 시험용 https 프록시를 세웁니다.
- `gateway/domain-host-before.txt`: 고치기 전의 결과입니다. 앞부분은 헤비슬롯을 기다린 기록이고, 끝의 여섯 줄이 결과입니다.

두 파일은 작업 31cfd47a가 만들고 돌렸습니다. 그 작업트리의 `.omo/evidence/31cfd47a/gateway/`에서 그대로 복사했습니다. 이 작업은 스크립트를 다시 돌리지 않았습니다.

## 이 작업이 직접 확인한 것

- 코드의 길: dev `005ce4043`에서 `src/cli/access.ts`, `src/gateway-hosts.ts`, `src/main.ts`, `src/cli/setup.ts`, `src/cli/onboarding-server.ts`, `src/phone-ports.ts`, `src/config.ts`, `web/app.js`, `web/onboarding.js`를 읽었습니다.
- 시작 버전: `git tag --contains 5df2b5d96`의 첫 태그가 `v2.4.0-beta`입니다. `v2.3.0-beta`에는 `src/gateway-hosts.ts`가 없습니다. 두 태그 모두 `applyAccess`가 저장보다 확인을 먼저 합니다.
- 번호: 2026-12-30 이후에 움직인 브랜치 148개와 작업트리 41개의 패치 예정 노트와 CHANGELOG에서 1000번을 쓰는 곳이 없었습니다.

## 확인하지 않은 것

- 진짜 Caddy로는 시험하지 않았습니다. Host를 그대로 넘긴다는 것은 Caddy 문서로 봤습니다.
- 터미널의 `zigmini setup --access domain`, 새 설치의 첫 선택, 다른 도메인으로 바꾸기, 윈도우는 코드로만 봤습니다.

## Git 보안검사에 막힌 명령 하나

작업트리를 만드는 명령에 훅 경로 설정을 읽는 줄이 있어 보안검사가 막았습니다. 필요 없는 읽기 줄이라 빼고 나머지를 실행했습니다. 훅과 검사는 끄지 않았습니다.
