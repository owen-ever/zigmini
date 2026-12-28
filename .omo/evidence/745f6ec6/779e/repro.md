# 버그 779 재현 (고치기 전)

모델: PI_PROVIDER=anthropic-subscription, PI_MODEL=claude-opus-5-6

작업트리: `~/Developer/zigmini-gateway-wt/lane-779e-745f6ec6`, 브랜치 `fix/lane-779e-745f6ec6`, HEAD `a17183783`, 변경 없음.

네 시드 모두 기록된 변이를 그대로 골랐고, 네 변이 모두 살아남았습니다. ZGW_MUTATION_ID는 필요하지 않았습니다.

## t11

명령: `bun run heavy mutation --clean-env -- env ZGW_MUTATION_SEED=1513743785 bun run test:mutation engine-source-agent-isolation-t11`

종료 코드: 1

```text
MUTATION_CONTROL ms=1823 limit=60000 base=60000
MUTATION_SEED seed=1513743785 sample=5 candidates=40
MUTATION_RESULT seed=1513743785 killed=4/5
Ran 5 tests across 1 file. [8.53s]
MUTATION_FILE_FAILED file=engine-source-agent-isolation-t11.test.ts seed=1513743785
MUTATION_RUN files=1 passed=0 failed=1 timedOut=0 notRun=0 seconds=9
MUTANT {"id":"host/omo-check/source/omo/agent-isolation-t11.patch#logical-flip#0#+      recorded: agentIdentity === undefined || previous?.identity === resolved.id ? previous : undefined,","file":"host/omo-check/source/omo/agent-isolation-t11.patch","line":116,"operator":"logical-flip","killedBy":null,"verdict":"survived","ms":1263}
```

걸린 시간: 8.53s (bun test가 잰 값)

## t13

명령: `bun run heavy mutation --clean-env -- env ZGW_MUTATION_SEED=857270221 bun run test:mutation engine-source-agent-isolation-t13`

종료 코드: 1

```text
MUTATION_CONTROL ms=1133 limit=30000 base=30000
MUTATION_SEED seed=857270221 sample=4 candidates=48
MUTATION_RESULT seed=857270221 killed=3/4
Ran 4 tests across 1 file. [5.52s]
MUTATION_FILE_FAILED file=engine-source-agent-isolation-t13.test.ts seed=857270221
MUTATION_RUN files=1 passed=0 failed=1 timedOut=0 notRun=0 seconds=6
MUTANT {"id":"host/omo-check/source/senpi/agent-isolation-t13.patch#logical-flip#0#+\tif (target.kind === \"id\" && target.id !== undefined) {","file":"host/omo-check/source/senpi/agent-isolation-t13.patch","line":197,"operator":"logical-flip","killedBy":null,"verdict":"survived","ms":947}
```

걸린 시간: 5.52s (bun test가 잰 값)

## t14

명령: `bun run heavy mutation --clean-env -- env ZGW_MUTATION_SEED=1454726205 bun run test:mutation engine-source-agent-isolation-t14`

종료 코드: 1

```text
MUTATION_CONTROL ms=583 limit=120000 base=120000
MUTATION_SEED seed=1454726205 sample=8 candidates=106
MUTATION_RESULT seed=1454726205 killed=7/8
Ran 8 tests across 1 file. [7.39s]
MUTATION_FILE_FAILED file=engine-source-agent-isolation-t14.test.ts seed=1454726205
MUTATION_RUN files=1 passed=0 failed=1 timedOut=0 notRun=0 seconds=8
MUTANT {"id":"host/omo-check/source/senpi/agent-isolation-t14.patch#logical-flip#0#+\tif (isRecord(decision) && (decision.action === \"allow\" || decision.action === \"deny\"))","file":"host/omo-check/source/senpi/agent-isolation-t14.patch","line":224,"operator":"logical-flip","killedBy":null,"verdict":"survived","ms":787}
```

걸린 시간: 7.39s (bun test가 잰 값)

## t17

명령: `bun run heavy mutation --clean-env -- env ZGW_MUTATION_SEED=869722698 bun run test:mutation engine-source-agent-isolation-t17`

종료 코드: 1

```text
MUTATION_CONTROL ms=2697 limit=30000 base=30000
MUTATION_SEED seed=869722698 sample=6 candidates=73
MUTATION_RESULT seed=869722698 killed=5/6
Ran 6 tests across 1 file. [19.11s]
MUTATION_FILE_FAILED file=engine-source-agent-isolation-t17.test.ts seed=869722698
MUTATION_RUN files=1 passed=0 failed=1 timedOut=0 notRun=0 seconds=19
MUTANT {"id":"host/omo-check/source/senpi/agent-isolation-t17.patch#statement-dropped#0#+\t\tif (entry.type !== \"custom\") return markers;","file":"host/omo-check/source/senpi/agent-isolation-t17.patch","line":558,"operator":"statement-dropped","killedBy":null,"verdict":"survived","ms":2619}
```

걸린 시간: 19.11s (bun test가 잰 값)
