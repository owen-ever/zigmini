# Work cc2bb606 test runs on branch fix/agent-list-profile-cc2bb606 (tree = origin/dev 5d6aed30 + this work)

## Run 1: test:all without ZGW_OMO_BIN
Command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' 3000 bun run heavy test -- bun run test:all
Result: tsc ok; unit 3439 pass 0 fail (includes the repository security checks); contract 155 pass 31 fail.
Cause of the contract failures: the contract suite ran on the installed engine omo 5.1.30 / senpi 2026.10.11, not the pinned 5.1.51 / 2026.10.27-1 (versions.contract.test.ts says so). Earlier dev merges ran it with ZGW_OMO_BIN set to the 5.1.51-zgw.3 candidate. Run 2 repeats the contract suite that way; the unit result above is reused (same tree).

Summary lines:
```
 3439 pass
 0 fail
Ran 3439 tests across 208 files. [250.70s]
(fail) bug 224: a required-compaction refusal closes only its input and manual rotation answers the next message [62960.71ms]
(fail) bug 224: two real blocking failures rotate without close confirmation and detach late old-session output [3063.12ms]
(fail) an enforcing engine authenticates the bridge and preserves first and next turns [1293.92ms]
(fail) an enforcing engine rejects a raw requester while the authenticated bridge stays usable [1409.30ms]
(fail) engine statistics cross real RPC and authenticated gateway transport, persist and replay on the exact answer [0.38ms]
(fail) two active native sessions keep statistics separate and a later no-usage turn inherits none [0.27ms]
(fail) agent (a): automatic compaction preserves the role and original MEMORY snapshot [3193.67ms]
(fail) agent (b): manual compact succeeds, but an active answer refuses it without queuing [63734.26ms]
(fail) agent (c): provider prompt-too-long compacts in the same session without gateway replay [3049.29ms]
(fail) agent (d): consecutive failures retire the session and the next input uses fresh definition and memory [62892.97ms]
(fail) agent (f): gateway restart during compaction recovers the same native thread and agent context [62987.91ms]
(fail) openai-completions main: request-only rules survive tools, next turn, steering, retry and normal compaction [0.21ms]
(fail) openai-completions work: request-only rules survive tools, next turn, steering, retry and normal compaction [0.04ms]
(fail) oversized original-user provenance rejects before summary dispatch and preserves records [0.03ms]
(fail) controlled diagrams through real native, bridge, gateway and authenticated clients > (unnamed) [1.20ms]
(fail) reusable QA entrypoint announces loopback controls and cleans its native children on SIGTERM [32.44ms]
(fail) installed omo and senpi match the verified versions in compat.json [77.46ms]
(fail) slash pin updates shared selection without changing credentials or session configuration [2345.94ms]
(fail) a native main precomment reaches chat from the tool argument alone, before the unchanged final answer [3686.05ms]
(fail) main rotates after a stale parked record let the next slot a host reopen it once slot b released it [3445.83ms]
(fail) a session the successor reopened with no connection is gone after its owner's one close_session [3441.52ms]
(fail) same-model cold reattach preserves explicit high instead of remembered low [3935.78ms]
(fail) same-model cold reattach preserves explicit high instead of remembered xhigh [4004.13ms]
(fail) production registry geometry dispatches correctly at above [3375.90ms]
(fail) production registry geometry dispatches correctly at overflow [3589.00ms]
(fail) real Claude adapter normal invalidates the resident only after accepted compaction [4030.16ms]
(fail) real Claude adapter refusal invalidates the resident only after accepted compaction [3001.29ms]
(fail) the TPS subscription probe caps the actual SDK boundary before any provider call [79.27ms]
(fail) the final native loader keeps the probe stream and reaches its in-memory auth and offline SDK boundary [2655.81ms]
(fail) a session the new engine host reopened without a connection asks one structured question, like a fresh session [4222.26ms]
(fail) blocked summarizer is not retried and explicit switch recovers through a durable resume slice [2475.24ms]
(fail) bug 224: a required-compaction refusal closes only its input and manual rotation answers the next message [62960.71ms]
(fail) bug 224: two real blocking failures rotate without close confirmation and detach late old-session output [3063.12ms]
(fail) an enforcing engine authenticates the bridge and preserves first and next turns [1293.92ms]
(fail) an enforcing engine rejects a raw requester while the authenticated bridge stays usable [1409.30ms]
(fail) engine statistics cross real RPC and authenticated gateway transport, persist and replay on the exact answer [0.38ms]
(fail) two active native sessions keep statistics separate and a later no-usage turn inherits none [0.27ms]
(fail) agent (a): automatic compaction preserves the role and original MEMORY snapshot [3193.67ms]
(fail) agent (b): manual compact succeeds, but an active answer refuses it without queuing [63734.26ms]
(fail) agent (c): provider prompt-too-long compacts in the same session without gateway replay [3049.29ms]
(fail) agent (d): consecutive failures retire the session and the next input uses fresh definition and memory [62892.97ms]
(fail) agent (f): gateway restart during compaction recovers the same native thread and agent context [62987.91ms]
(fail) openai-completions main: request-only rules survive tools, next turn, steering, retry and normal compaction [0.21ms]
(fail) openai-completions work: request-only rules survive tools, next turn, steering, retry and normal compaction [0.04ms]
(fail) oversized original-user provenance rejects before summary dispatch and preserves records [0.03ms]
(fail) controlled diagrams through real native, bridge, gateway and authenticated clients > (unnamed) [1.20ms]
(fail) reusable QA entrypoint announces loopback controls and cleans its native children on SIGTERM [32.44ms]
(fail) installed omo and senpi match the verified versions in compat.json [77.46ms]
(fail) slash pin updates shared selection without changing credentials or session configuration [2345.94ms]
(fail) a native main precomment reaches chat from the tool argument alone, before the unchanged final answer [3686.05ms]
(fail) main rotates after a stale parked record let the next slot a host reopen it once slot b released it [3445.83ms]
(fail) a session the successor reopened with no connection is gone after its owner's one close_session [3441.52ms]
(fail) same-model cold reattach preserves explicit high instead of remembered low [3935.78ms]
(fail) same-model cold reattach preserves explicit high instead of remembered xhigh [4004.13ms]
(fail) production registry geometry dispatches correctly at above [3375.90ms]
(fail) production registry geometry dispatches correctly at overflow [3589.00ms]
(fail) real Claude adapter normal invalidates the resident only after accepted compaction [4030.16ms]
(fail) real Claude adapter refusal invalidates the resident only after accepted compaction [3001.29ms]
(fail) the TPS subscription probe caps the actual SDK boundary before any provider call [79.27ms]
(fail) the final native loader keeps the probe stream and reaches its in-memory auth and offline SDK boundary [2655.81ms]
(fail) a session the new engine host reopened without a connection asks one structured question, like a fresh session [4222.26ms]
(fail) blocked summarizer is not retried and explicit switch recovers through a durable resume slice [2475.24ms]
 155 pass
 1 skip
 31 fail
Ran 187 tests across 64 files. [728.91s]
error: script "test:all" exited with code 1
error: script "heavy" exited with code 1
```

## Android app test
Command: env -i ... perl -e 'alarm shift; exec @ARGV' 3000 bun run heavy android -- ./android/build.sh test
Result: exit 0, BUILD SUCCESSFUL (:core:test :app:testDebugUnitTest :app:assembleDebug). This work does not change Android code.
```
> Task :app:assembleDebug
> Task :app:compileDebugUnitTestKotlin
> Task :app:compileDebugUnitTestJavaWithJavac NO-SOURCE
> Task :app:processDebugUnitTestJavaRes
> Task :app:testDebugUnitTest

BUILD SUCCESSFUL in 5m 27s
53 actionable tasks: 53 executed
```

## Run 2: contract suite with the pinned engine candidate
Command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' 2400 bun run heavy test -- env ZGW_OMO_BIN=~/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo bun test test/contract
Result: exit 0.
```
 198 pass
 1 skip
 0 fail
Ran 199 tests across 64 files. [536.40s]
```

## Run 3 (gate): test:all on the tree merged with origin/dev 66843cf8 (merge b09259e6)
Command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' 3300 bun run heavy test -- env ZGW_OMO_BIN=~/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo bun run test:all
Result: exit 0. tsc ok; unit (includes the repository security checks over all tracked files with the default baseline lookup) and contract:
```
 3443 pass
 0 fail
Ran 3443 tests across 209 files. [269.52s]
 198 pass
 1 skip
 0 fail
Ran 199 tests across 64 files. [526.63s]
```
