# 엔진 원본 시험 (2026-12-24 09:02 KST)

- 명령: `bun run heavy test -- bun run test:engine-source`
- 트리: 최신 dev `998a6c10a`(3.1.0-beta)를 합친 작업 폴더, 엔진 수정 67개(senpi 51, omo 16)
- 결과: 통과 1,673개, 실패 0개, 건너뜀 0개, 종료 코드 0
- 수정을 뺀 엔진에서 실패하는지 보는 시험: 545개

```text
TEST_SPLIT alone file=test/engine-source/account-hold-recheck.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t02.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t03.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t05.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t07.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t08.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t09.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t10.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t11.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t12.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t13.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t14.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t16.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t17.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t18.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-isolation-t19.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/agent-tool-authority.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/bridge-drain.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/child-cut-twice.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/command-keeper.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/compaction-long-context.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/compaction-original-payload.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/compaction-original-reopen.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/compaction-original.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/compaction-port.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/compaction-recovery.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/compile-cache-env.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/evidence-keep-records.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/extra-usage-release.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/fallback-restore.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/fallback-revert-policy.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/first-turn-plan.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/git-guard-env.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/git-master-original.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/init-deep-advisor.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/listen-startup-notice.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/memory-receipts.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/omo-agent-isolation-t10.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/omo-agent-isolation-t14.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/omo-agent-isolation-t15.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/omo-agent-isolation-t16.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/omo-agent-isolation-t18.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/omo-agent-isolation-t19.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/omo-review-policy.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/omo-run-resume-repeat.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/omo-stop-session-work.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/omo-task-send-lane.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/one-binding.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/original-input.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/provider-failover.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/provider-port.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/question-chat-input.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/refusal-narrow.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/required-question-safe-point.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/restart-contract.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/resume-release-barrier.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/review-policy.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/rpc-login.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/rpc-port.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/run-resume-repeat.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/session-held-reopen.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/settle-order.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/slow-command-delivery.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/slow-command-reminder.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/summary-cut-off.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/summary-fallback-login.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/task-send-lane.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/thinking-scope.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/trim-copies-entries.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/update-background.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-category-models.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-chatgpt-models.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-child-engine.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-cli-login-url.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-detached-child-answer.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-fallback-login.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-kind-names.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-opus-5-6.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-runtime-compat.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-settings-refusal.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-sonnet-5-6.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-stalled-hooks.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-store-schema.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-table-model-missing.test.ts exit=0
TEST_SPLIT alone file=test/engine-source/upstream-workflow-restart.test.ts exit=0
TEST_SPLIT result shared=0 alone=85 failed=none
```
