# gfix F: gates on the final bytes

All heavy commands ran through ~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts in the foreground with a perl alarm, clean `env -i` environment, own engines (logs/heavy.sh.txt). Final bytes = doneclaim.json `sourceSha256`. Logs in logs/ (home written as ~).

| Gate | Command | Result | Log |
| --- | --- | --- | --- |
| tsc | `tsc --noEmit -p .` (7.0.2) | exit 0 | g-tsc.log |
| whole unit suite | `bun scripts/test-split.ts unit` | 6394 pass / 2 fail + all split groups 0 fail; the 2 are the pre-existing ones the todo-25 verifier recorded on the same base: `T12 generate_image ...` (passes alone, verifier g-t12-alone) and `bug 418 lab engine ...` (fails the same on pristine d0103dc2, verifier c418-*) | g-units.log |
| t05 and t19 guard/contract files | unit t05 + unit t19 + agent-skill-registry + agent-skill-workspace contracts | 92 pass / 0 fail | g-t05-t19.log |
| provider-process contract x10 | `bun test --rerun-each 10 .../agent-tool-provider-process.contract.test.ts` | 10 pass / 0 fail | g-provider-x10.log |
| todo 9 contracts (provider-native tools fence, in-process provider cases) | `bun test test/contract/agent-tool-engine.contract.test.ts` | 61 pass / 0 fail (all groups) | g-todo9-engine.log |
| ownership x3 | `bun test --rerun-each 3 .../agent-thread-ownership.contract.test.ts` | 48 pass / 0 fail | g-ownership-x3.log |
| known-failure group | the verifier's 5 files | 9 pass / 19 fail; the 19 names are identical to pristine d0103dc2's 19 (verifier g-known-pristine.fails.txt) | g-known.log, g-known.fails.txt |
| exhaustive t05 mutation | scratch probe logs/zz-gfix-all.test.ts.txt on a copy of the final bytes | gateway 121 / 1 survivor (198, EQUIVALENT); engine 39 / 0 | m-all-gateway-2.log, m-all-engine-2.log |
| fresh seeds | `bun scripts/mutation-run.ts agent-isolation-t05` x2 | gateway 12/12, 12/12; engine 8/8, 8/8; candidates=120 excluded=2 | m-t05-seed-3.log, m-t05-seed-4.log |
| zigmini scan | see cleanup.md / final report | see final report | - |

## Failure modes seen and handled

- m-all-engine-*.log end with `(fail) (unnamed) ... a beforeEach/afterEach hook timed out`: the scratch probe's single 6-minute test is followed by test/preload.ts's `afterAll` hooks (compile cache, 5 s default). The todo-25 verifier's identical probe shows the same line (its m-all-engine-final.log). It is a scratch-probe artifact; the probe's own test passes and the spec runs (mutation-run) end clean.
- m-all-engine-1.log: patch:156 survived the first version of the new engine guard, because it loaded `a` before the empty turn and the engine's reveal is not repeated for an already revealed tool. The guard now loads `a` only after the empty turn, and a later turn with `a` is the positive control. m-all-engine-2.log: 0 survivors.
- m-t05-seed-1.log, m-t05-seed-2.log (superseded): the EQUIVALENT key was first copied from a log that cut mutant ids at 160 characters, so it did not match (`candidates=121`). Fixed to the full id from `enumerateMutants`; seeds 3 and 4 show `candidates=120 excluded=2`. Their evidence JSON files stay in .omo/evidence/mutation.
- n9-trace-1.log (scratch): the tracing copy's probe had a raw newline inside the probe template string, so the probe failed to load (`timeout:session_start`). Fixed in the scratch copy; not in the worktree.
- u-t05-1.log: the t05 unit file on the first guard version (31/0); superseded by g-t05-t19.log on the final bytes.

Disk free stayed about 69-73 GiB; fseventsd RSS 11-14 MB, post-run CPU waits at most a few seconds; no stop condition.
