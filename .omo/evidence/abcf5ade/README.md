# 개선 173 증거 (작업 abcf5ade)

- 새 테스트: StatusGatewaysScreenTest 4/4, StatusGatewaysGuardTest 3/3, GatewayIsolationTest 새 모델 테스트 1개 통과.
- `./android/build.sh test` (heavy android): BUILD SUCCESSFUL.
- `bun run test:all` (최신 dev 합친 트리): 1880 pass, 3 fail. 보안검사 2건은 테스트 주소(`*.local`)를 `.example`로 바꾼 뒤 `test/unit/private-strings.test.ts` 19 pass 0 fail. 남은 1건은 알려진 버그 164(bridge pinned omo).
- 뮤테이션 (`./android/build.sh mutation 882161445`): EXIT=0. status-gateways 시드 882161445, 변이 12, 제외 0, 선택 10, 살아남은 변이 0 (`status-gateways.txt`).
- 화면 캡처 (390dp, 저장소 `.gitignore`가 PNG를 빼므로 이 폴더에만 있음): `status-gateways-390.png`(208443 B, 게이트웨이 2개 목록), `status-gateways-single-390.png`(182475 B, 1개일 때 목록 숨김).
