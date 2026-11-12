# T5 API 검증 계획

2026-11-08. 실제 eval: PI_PROVIDER=chatgpt-subscription,
PI_MODEL=gpt-6-astra. 다른 공급자, 계정 선택, 유료 추론은 사용하지 않는다.

작업트리 `~/Developer/zigmini-gateway-wt/collaboration292-api-5b22e7fc`,
브랜치 `feat/collaboration292-api-5b22e7fc`,
HEAD `04a712d2981edb75434cdec0369a099ced67f24b`.
시작 시 tracked 변경 없음. 기존 node_modules 링크는 보존한다.
list lane, Store/types/file-core/common managed-call은 읽기 전용이다.

## 기준

원 승인 계획 d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8,
부모 실행 계획 16ef501c02e5aa1c6a7c1b035562a85d6b74eed132d332c5040d8b72e24bbe3b,
승인 제안 1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de.
command21과 C1-C10/T5, N1-N7, S 전체를 소비한다.
T4 extension의 source-final-r2 및 T3 로컬 코어 수락을 재사용한다.
T3 전체 cold/T8/external 수락은 이번 선행조건이 아니다.

## 구현과 직접 확인

| 대상 | 입력과 실행 | 통과 기준 |
| --- | --- | --- |
| ingress/인증 | 집중 unit의 실제 Request, 공통 signer/verifier, 실제 Store | listener/Origin/bearer, 현재 native binding, nonce, body/method/route, 논리 호출 대응, stale commit의 정확한 거절 |
| 실제 도구 채널 | 집중 contract의 기존 native harness, scripted provider, 실제 main/agent 등록 도구와 Hub, 격리 HTTP | request receipt202/중복200, durable request와 양쪽 queued 이벤트, native 실행 없이 대상 queued 유지, literal text 보존 |
| 파일 | native allowed reader에서 얻은 multipart bytes, 실제 T3 seal/read grant | exact digest, 요청/수신자 한정 read, stage만으로 grant0, forbidden path/다른 request 거절 |
| 결과 | 제공된 prepare/snapshot만 소비 | 자기 native settle을 기다리지 않음. T8 intent/terminal 미제공을 성공으로 위조하지 않음 |
| 외부 포트 | attachment/scoped transfer, representation, owner/revoke/resume, authority mode | 실제 미제공 포트만 fail closed. PDF/권한 공동 수락으로 계산하지 않음 |
| 변이 | `bun run test:mutation agent-collaboration-api` | 새 seed, 실제 소스 변경, 감시>=20%, assertion kill, survivor0 |

집중 명령:
`bun test test/unit/agent-collaboration-api.test.ts test/contract/agent-collaboration-api.contract.test.ts`.
새 행동은 먼저 같은 호출의 실패를 기록한다. 전체 typecheck와 최종 결합 tree는
부모 후속 노드 소유다. 동일 성공 입력은 재실행하지 않는다.
LSP는 TypeScript 7.0.2의 tsserver.js 부재로 시작 실패했다. 설치하지 않는다.

## 실행과 정리

각 실행은 새 `/tmp/zgw-t5-api.*` root의 HOME/runtime/cache/ports를 격리한다.
환경은 env -i의 HOME/PATH/USER/LOGNAME/SHELL/TMPDIR/LANG와 명시한 캐시만
전달하고 runtime 변수는 heavy 진입 전에 제거한다.
`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test|mutation -- ...` 안에서
부모 `.omo/ulw-execute/resource-observed.sh`가 실제 PRE/POST를 기록한다.
명령은 perl alarm으로 상한을 두고 background 완료 monitor를 등록한다.
고정 sleep/poll/timeout 증가는 없다. mutation은 별도 명령이다.

fixture는 정확한 event/barrier를 동작 전에 구독한다. 실제 native/file/Store를
auth bypass나 가짜 VerifiedManagedCall로 바꾸지 않는다.
실행자는 API lane 하나다. 각 실패와 stdout/stderr/종료 코드를 보존한다.
소유 native/process/server/socket을 닫고 실행 root의 정확한 경로를 기록한 뒤
root 전체를 Trash로 옮긴다. 기존 의존성 링크와 다른 lane 자원은 건드리지 않는다.
최종 source/test/evidence 해시와 접점표, DoneClaim 뒤에는 소스·시험을 수정하지 않는다.
