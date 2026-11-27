# 1.4.1-beta local checks (work 47ab61b9)

Times are KST, 2026-11-28. Clean environment (`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG`).

## test:all on 826ec0c9 (removal + version commit, before the bug 468 fix)

```
TEST_SPLIT shared files=348 exit=0
TEST_SPLIT alone file=test/unit/android-build-lock.test.ts exit=0
TEST_SPLIT alone file=test/unit/attachment-api.test.ts exit=0
TEST_SPLIT alone file=test/unit/decision-reconcile.test.ts exit=0
TEST_SPLIT alone file=test/unit/private-strings.test.ts exit=1
TEST_SPLIT alone file=test/unit/voice-host.test.ts exit=0
TEST_SPLIT result shared=348 alone=5 failed=test/unit/private-strings.test.ts
TREE_CHECK result clean
TESTALL_EXIT=1
```

The one failure was `test/unit/private-strings.test.ts` with `spawnSync git ENOBUFS` (bug 468). The operator then chose to ship the bug 468 fix too.

## test:all on 6412fa60 (with the bug 468 fix)

```
TEST_SPLIT shared files=348 exit=0
TEST_SPLIT alone file=test/unit/android-build-lock.test.ts exit=0
TEST_SPLIT alone file=test/unit/attachment-api.test.ts exit=0
TEST_SPLIT alone file=test/unit/decision-reconcile.test.ts exit=0
TEST_SPLIT alone file=test/unit/private-strings.test.ts exit=0
TEST_SPLIT alone file=test/unit/voice-host.test.ts exit=0
TEST_SPLIT result shared=348 alone=5 failed=none
```

`tsc` passed (the unit step runs only after it). The contract step was stopped by operator instruction ("계약 시험 패스해"), so it has no result.

## zigmini scan

- Installed 1.4.0-beta, default scope, on 826ec0c9: exit 2 `scan_execution_failed` (bug 468).
- Installed, `--scope tracked`, on 826ec0c9:
```
SECURITY_SCAN_SUMMARY {"type":"summary","status":"complete","didScan":true,"source":"baseline","revision":6,"freshness":"verified","counts":{"total":0,"byRule":{}},"error":null,"probe":{"reason":"answered","status":200,"code":null,"startMs":129.9,"connectMs":2
EXIT=0
```
- dev code 3941939d (with the bug 468 fix), full scope, temp ZIGMINI_HOME, gateway baseline, on 826ec0c9:
```
SECURITY_SCAN_SUMMARY {"type":"summary","status":"complete","didScan":true,"source":"baseline","revision":6,"freshness":"verified","counts":{"total":0,"byRule":{}},"error":null,"probe":{"reason":"answered","status":200,"code":null,"startMs":117.3,"connectMs":2
EXIT=0
```
- Release code itself (6412fa60), full scope, temp ZIGMINI_HOME, gateway baseline:
```
SECURITY_SCAN_SUMMARY {"type":"summary","status":"complete","didScan":true,"source":"baseline","revision":6,"freshness":"verified","counts":{"total":0,"byRule":{}},"error":null,"probe":{"reason":"answered","status":200,"code":null,"startMs":283.1,"connectMs":6
EXIT=0
```
- Installed, `--scope tracked`, on 6412fa60:
```
SECURITY_SCAN_SUMMARY {"type":"summary","status":"complete","didScan":true,"source":"baseline","revision":6,"freshness":"verified","counts":{"total":0,"byRule":{}},"error":null,"probe":{"reason":"answered","status":200,"code":null,"startMs":124.8,"connectMs":2
EXIT=0
```

## Mutation (fresh random seeds, run outside the heavy slots by operator permission)

Suites that cover the removal's files (46 names, 47 files), tree 826ec0c9:

```
MUTATION_RUN contract engine /var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/C/zgw-contract-engine/5.1.79-820acd332a79d313/omo/5.1.79-zgw.6/node_modules/.bin/omo
MUTATION_SEED seed=1114294741
MUTATION_SEED seed=1278987817
MUTATION_SEED {"seed":472474379,"candidates":15,"sampled":["target-status-stored","owner-origin-as-peer","wake-does-not-publish","outbox-taken-twice","admission-does-not-publish","recipient-not-listed","hook-not-register
MUTATION_SEED seed=1030845978
MUTATION_SEED seed=1737289233
MUTATION_SEED seed=3759816737
MUTATION_SEED seed=531750349
MUTATION_SEED seed=1069151904
MUTATION_SEED seed=1084957125 sample=24 candidates=136 excluded=0
MUTATION_RESULT seed=1084957125 killed=24/24 ms=1676
MUTATION_SEED seed=1632129067
MUTATION_SEED seed=3970811600
MUTATION_SEED seed=1492145795
MUTATION_SEED seed=1119489284
MUTATION_SEED seed=199269823
MUTATION_SEED seed=1527160323
MUTATION_SEED seed=3292711754
MUTATION_SEED seed=687294027
MUTATION_SEED seed=4080775300
MUTATION_SEED seed=1757180782
MUTATION_SEED seed=2568982512
MUTATION_SEED {"seed":2899207180,"candidates":18,"sampled":40,"mandatoryCaps":2,"mandatoryRepairs":26,"excluded":[]}
MUTATION_SEED seed=2003857159 sample=13 candidates=13 excluded=0
MUTATION_RESULT seed=2003857159 killed=13/13
MUTATION_SEED seed=837910422 sample=21 candidates=26
MUTATION_SEED bundle=agent-model-web seed=1429769561 sample=12 candidates=18 excluded=0
MUTATION_RESULT bundle=agent-model-web seed=1429769561 killed=12/12 ms=2046
MUTATION_SEED bundle=command21-header seed=1744974268 sample=14 candidates=38 excluded=0
MUTATION_RESULT bundle=command21-header seed=1744974268 killed=14/14 ms=42097
MUTATION_SEED seed=273749969 sample=14 candidates=14
MUTATION_SEED seed=2041742106 sample=20 candidates=55 excluded=0
MUTATION_RESULT seed=2041742106 killed=20/20 ms=9886
MUTATION_SEED seed=2042158007 sample=20 candidates=92 excluded=0
MUTATION_RESULT seed=2042158007 killed=20/20 ms=4811
MUTATION_SEED seed=300781372 sample=20 candidates=46 excluded=1
MUTATION_RESULT seed=300781372 killed=20/20 ms=4298
MUTATION_SEED seed=1339918209 sample=16 candidates=152 excluded=2
MUTATION_RESULT seed=1339918209 killed=16/16 ms=6037
MUTATION_SEED seed=172685021 sample=24 candidates=110 excluded=0
MUTATION_RESULT seed=172685021 killed=24/24 ms=2579
MUTATION_SEED seed=1183471229 sample=24 candidates=240 excluded=0
MUTATION_RESULT seed=1183471229 killed=24/24 ms=2539
MUTATION_SEED seed=1443281532 sample=12 candidates=26 excluded=0
MUTATION_RESULT seed=1443281532 killed=12/12 ms=2634
MUTATION_SEED seed=565904430 sample=16 candidates=18 excluded=0
MUTATION_RESULT seed=565904430 killed=16/16 ms=5089
MUTATION_SEED seed=1596970349 sample=16 candidates=111 excluded=0
MUTATION_RESULT seed=1596970349 killed=16/16 ms=1641
MUTATION_SEED seed=844282359 sample=16 candidates=153 excluded=2
MUTATION_RESULT seed=844282359 killed=16/16 ms=6656
MUTATION_SEED seed=467180999 sample=5 candidates=5 excluded=0
MUTATION_RESULT seed=467180999 killed=5/5 ms=1198
MUTATION_SEED seed=38634674 sample=16 candidates=52 excluded=5
MUTATION_RESULT seed=38634674 killed=16/16 ms=7054
MUTATION_SEED seed=1111761234 sample=16 candidates=24 excluded=0
MUTATION_RESULT seed=1111761234 killed=16/16 ms=3129
MUTATION_SEED seed=1695570891 sample=16 candidates=37 excluded=0
MUTATION_RESULT seed=1695570891 killed=16/16
MUTATION_SEED seed=37301585 sample=10 candidates=10 excluded=0
MUTATION_RESULT seed=37301585 killed=10/10 ms=3411
MUTATION_SEED seed=795547826 sample=16 candidates=39 excluded=0
MUTATION_RESULT seed=795547826 killed=16/16 ms=4217
MUTATION_SEED seed=433339331 sample=24 candidates=37 excluded=0
MUTATION_RESULT seed=433339331 killed=24/24 ms=5884
MUTATION_SEED seed=1023714961 sample=16 candidates=48 excluded=0
MUTATION_RESULT seed=1023714961 killed=16/16 ms=5390
MUTATION_SEED seed=1808671346 sample=20 candidates=23 excluded=1
MUTATION_RESULT seed=1808671346 killed=20/20 ms=5882
MUTATION_SEED seed=1062062267 sample=16 candidates=34 excluded=2
MUTATION_RESULT seed=1062062267 killed=16/16 ms=5970
MUTATION_SEED seed=1393930917 sample=20 candidates=174 excluded=0
MUTATION_RESULT seed=1393930917 killed=20/20 ms=8884
MUTATION_SEED seed=274251311 sample=16 candidates=278 excluded=13
MUTATION_FILE_FAILED file=security-check.test.ts seed=274251311
MUTATION_SEED seed=1556518317 sample=12 candidates=55 excluded=0
MUTATION_RESULT seed=1556518317 killed=12/12 ms=2451
MUTATION_SEED seed=463455865 sample=12 candidates=38 excluded=0
MUTATION_RESULT seed=463455865 killed=12/12 ms=2993
MUTATION_SEED seed=1679772921 sample=16 candidates=97 excluded=0
MUTATION_RESULT seed=1679772921 killed=16/16 ms=3773
MUTATION_SEED seed=1757013574 sample=16 candidates=156 excluded=0
MUTATION_RESULT seed=1757013574 killed=15/16 ms=10859
MUTATION_FILE_FAILED file=work-question-handoff.test.ts seed=1757013574
MUTATION_RUN files=47 passed=45 failed=2 timedOut=0 notRun=0 seconds=778
```

- `security-check.test.ts` seed 274251311: `mutation_control_slow: 1181 ms` (the unmutated control run was slow under load; no survivor). Same kind as bug 461.
- `work-question-handoff.test.ts` seed 1757013574: survivor `src/decisions.ts#statement-deletion#0#if (this.stopped) return [];`. `src/decisions.ts` and this test are the same on `v1.4.0-beta` and the release tree. A same-seed replay on both trees stopped at `mutation_control_slow` (1405 ms, 1443 ms) under load, so the replay gave no verdict.

Bug 468 suites (private-dex, private-git-scope, private-strings, secret-scan), tree 6412fa60:

```
MUTATION_RUN contract engine /var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/C/zgw-contract-engine/5.1.79-820acd332a79d313/omo/5.1.79-zgw.6/node_modules/.bin/omo
MUTATION_SEED seed=2655493248 sample=12 candidates=26 excluded=0
MUTATION_RESULT seed=2655493248 killed=12/12
MUTATION_FILE_FAILED file=private-git-scope.test.ts seed=1284092330
MUTATION_SEED seed=804733221 sample=20 candidates=297 excluded=8
MUTATION_FILE_FAILED file=private-strings.test.ts seed=804733221
MUTATION_SEED seed=1611790652 sample=20 candidates=136 excluded=3
MUTATION_RESULT seed=1611790652 killed=20/20 ms=3071
MUTATION_RUN files=4 passed=2 failed=2 timedOut=0 notRun=0 seconds=10
```

- `private-git-scope.test.ts` seed 1284092330: `mutation_control_slow: 629 ms` (limit 500).
- `private-strings.test.ts` seed 804733221: `mutation_control_slow: 2171 ms` (limit 1000).

The operator said "뮤테이션 테스트 패스해", so the same-seed reruns were not done. Result files: `mutation/`.

## Before and after check (work 3b5c9e8f, reported by main)

`v1.4.0-beta` (fcfbd014) fails: main gets the scheduled bug-fix instruction. `release/1.4.1-beta` (6412fa60) passes: no instruction, no web switch.
