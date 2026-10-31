# Full test:mutation on fix/mutation-bugs-d2fdacd8 81d5a836 (origin/dev 9f26ec4a merged)

- Command (clean env, fresh random seed per file): `env -i ... ZGW_OMO_BIN=<5.1.51-zgw.3 test build> ZGW_MUTATION_TOTAL_S=7200 ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/mutation-bugs-d2fdacd8/mutation-full bun run heavy mutation -- bun run test:mutation`.
- Result: `MUTATION_RUN files=132 passed=130 failed=2 timedOut=0 notRun=0 seconds=863`.
- Failures, both also on pure origin/dev 9f26ec4a with the same seed, unrelated to bugs 228, 229, 232, 238-244:
  - persona-android.test.ts seed 168792216: the Android build tool image is missing on this Mac (new bug 245).
  - release-publish.test.ts seed 527316974: the mutant copy lacks src/security after the engine move (new bug 247).
- Files of this work (all pass in this run):

| file | seed(s) | killed | result |
|---|---|---|---|
| harness-mcp-isolation | 1382408843 | 4/4 | pass |
| version | 387991551 | 6/6 | pass |
| cli-setup | 1555554517 | 20/20 | pass |
| engine-install | 1234699739 | 16/16 | pass |
| rpc-host-gc | 575827533 | 12/12 | pass |
| engine-5151-failover | 947447353 | 19/19 | pass |
| fresh-install-check | 855876500 | 20/20 | pass |
| schema-guard | 1274421588 | 16/16 | pass |
| persona-history | 331565050 | 15 killed, 0 survived | pass |
| private-strings | 1553807092 | 20/20 | pass |
| mutation-runner | 1419529832, 864477308, 823164378, 1012293390, 2106521022, 1235434242 | 4/4, 2/2, 4/4, 4/4, 2/2, 2/2 | pass |
| security-baseline | 1503895331 | 20/20 | pass |
| security-scan-cli | 2124777503 | 24/24 | pass |
| release-pack | 1853088857 | 20/20 | pass |

- release-pack passed with this seed; with seed 1154045139 two mutants survive on this tree and on pure dev (new bug 246).
- An earlier full run on ffb24ece (before commit 44e2e80d) also failed security-baseline and security-scan-cli: the bug 228 /tmp file temp dir had the group wheel, so chmod 2600 dropped setgid. With the same seeds they pass on pure dev; after 44e2e80d they pass here.
- The required-question-resume evidence JSON held the home path of the test engine (ZGW_OMO_BIN); it was rewritten to ~ before commit (new bug 248).
