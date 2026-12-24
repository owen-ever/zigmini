# 따로 두는 시험 (2026-12-24 KST)

- 명령: `bun run heavy test -- bun run test:parked`, 09:07~09:28, 파일 41개
- 결과: 37개 파일 통과, 네 파일에서 10개 실패. 네 파일은 시험을 고친 뒤 09:29~09:35에 하나씩 다시 돌려 모두 통과했습니다.
- 엔진 소스와 게이트웨이 소스는 그 사이에 고치지 않았습니다. 그래서 나머지 파일은 다시 돌리지 않았습니다.

| 파일 | 실패한 까닭 | 다시 돌린 결과 |
|---|---|---|
| `agent-collaboration-gaps-engine` | 답을 넣는 동안 사용자 글이 옴(버그 757). 시험이 첫 번째 답을 기다린 뒤 보내게 고침 | 9개 통과 |
| `agent-native-children` | 기본 조수에 모델을 직접 적음(새 엔진이 거절, 결정 31), `bash`를 셀 밖에서 부름 | 8개 통과 |
| `agent-skill-registry` | HTML 페이지의 답이 바뀜(senpi#7345), 새 `visual-qa` 글에 `librarian`이 없음 | 59개 통과 |
| `agent-tool-resume` | 비동기가 된 함수를 기다리지 않음 | 6개 통과 |

## 09:07에 돈 파일

- `test/contract/agent-api.contract.test.ts`
- `test/contract/agent-code-tools.contract.test.ts`
- `test/contract/agent-collaboration-admission.contract.test.ts`
- `test/contract/agent-collaboration-baseline.contract.test.ts`
- `test/contract/agent-collaboration-chain.contract.test.ts`
- `test/contract/agent-collaboration-copy.contract.test.ts`
- `test/contract/agent-collaboration-f3.contract.test.ts`
- `test/contract/agent-collaboration-final-reply.contract.test.ts`
- `test/contract/agent-collaboration-fixture.contract.test.ts`
- `test/contract/agent-collaboration-flow.contract.test.ts`
- `test/contract/agent-collaboration-gaps-counterexample.contract.test.ts`
- `test/contract/agent-collaboration-gaps-engine.contract.test.ts`
- `test/contract/agent-collaboration-gaps-race.contract.test.ts`
- `test/contract/agent-collaboration-gaps-restart.contract.test.ts`
- `test/contract/agent-collaboration-notice.contract.test.ts`
- `test/contract/agent-collaboration-read-engine.contract.test.ts`
- `test/contract/agent-collaboration-results.contract.test.ts`
- `test/contract/agent-collaboration-stop.contract.test.ts`
- `test/contract/agent-collaboration-tool-permission.contract.test.ts`
- `test/contract/agent-compaction.contract.test.ts`
- `test/contract/agent-control-native.contract.test.ts`
- `test/contract/agent-goal-wake-hub.contract.test.ts`
- `test/contract/agent-history.contract.test.ts`
- `test/contract/agent-isolation-chain.contract.test.ts`
- `test/contract/agent-list-tool.contract.test.ts`
- `test/contract/agent-media-tools.contract.test.ts`
- `test/contract/agent-native-children.contract.test.ts`
- `test/contract/agent-research.contract.test.ts`
- `test/contract/agent-session-resume.contract.test.ts`
- `test/contract/agent-skill-registry.contract.test.ts`
- `test/contract/agent-skill-workspace.contract.test.ts`
- `test/contract/agent-stop-evidence.contract.test.ts`
- `test/contract/agent-thread-owner-grant.contract.test.ts`
- `test/contract/agent-tool-application.contract.test.ts`
- `test/contract/agent-tool-aside-hold.contract.test.ts`
- `test/contract/agent-tool-isolation.contract.test.ts`
- `test/contract/agent-tool-migration.contract.test.ts`
- `test/contract/agent-tool-policy-gate.contract.test.ts`
- `test/contract/agent-tool-races.contract.test.ts`
- `test/contract/agent-tool-registry.contract.test.ts`
- `test/contract/agent-tool-resume.contract.test.ts`
