# F: fail-first, fix, gates (gateway work 8a5b5044, wave 5, reflection/dream gate)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-gfix, base HEAD 40e4af2f, no commit. Scratch root ~/Developer/zigmini-gateway-wt/.reflect-root (own E2 r3 5.1.79-zgw.3 and contract engine 5.1.79-3be88f96dda4a94a, built offline from the read-only shared stock; shared engine digest 253e8d12... at start and end, logs/shared-engine-digest.log). Every heavy command: probes/heavy.sh.txt (slot launcher, perl alarm, clean `env -i`, disk and fseventsd before and after). Local fixture model only.

## Changed files

| File | Change |
| --- | --- |
| host/omo-check/patches/omo-5.1.79-agent-isolation-t11.patch | `zgwNoRuntime` (first block); `factsEnabled` reads `zgwBg`; 3 new replace blocks: `lce` header `zgwBg`, `m(t)` runtime choice, `g(e)` gate (H.md) |
| test/fixtures/agent-isolation-candidate.manifest.json, ...-pre-t14.manifest.json | omo.js patchedSha256 only (re-derived): candidate fe6d6068... -> eda9fe59..., pre-t14 df8e27ca... -> 4052aadd... |
| test/contract/agent-memory-background.contract.test.ts (new) | QA-BACKGROUND, real candidate engine |
| test/fixtures/agent-memory-identity.ts | second local model id `fixture-quick`; `personaRequests` recorder (bounded exact-signal wait); `slash` (a slash command's notice or its extension_error) |
| test/unit/agent-isolation-t11.guards.ts | new ENGINE_GUARD + 3 mutation regions |
| test/contract/agent-memory-facts.contract.test.ts | precondition: main writes a memory note before its first facts run (root cause below) |

Not changed (0 diff lines against 40e4af2f, logs/manifest-rederive.log): src/, host/omo-bridge/, the deploy manifest, src/engine/compat.json, CHANGELOG.md, docs/patch-notes-next.md. The kibitzer code is not touched.

## Fail-first (40e4af2f product bytes, trees/ffirst = git clone at 40e4af2f + the new tests only)

| Run | Result | Log |
| --- | --- | --- |
| contract QA-BACKGROUND | exit 1 on the property: agent reflection requests 2, agent dream requests 2, run state under both agent roots (dream/state.json, reflection/runs/reflection-run-1..2, completions), agent `/dream` "dream run reflection-run-1 reserved", agent `/reflect` "reflection request queued as reflection-run-2 ...". Controls present: main+work reflection 2, main dream 1, reflection model fixture-quick, managed kibitzer fixture-memory | logs/ff-bg-final.log |
| t11 unit guards | 9 pass / 1 fail: the new guard fails on the agent replies (stock "dream run ... reserved") | logs/ff-bg-final.log |

Earlier stock runs (logs/ff-bg-pristine.log, ff-bg-diag*.log, ff-bg-contract.log) were test-design diagnostics: a reserved run launches when the engine reaches it, and reflection requests do not carry the conversation marker (the first predicate required it). Fixed in the test before the fail-first above.

## Fix check (final bytes)

| Run | Result | Log |
| --- | --- | --- |
| contract | 1/0: agent reflection 0, agent dream 0, agent run state [] (no `reflection/`, `dream/`, `worktrees/` under either agent root), agent `/dream` "dreaming is not available without a bound memory session", agent `/reflect` "error: reflection reservation rejected"; main dream reserved and launched; main and work reflection launched on fixture-quick; managed agent-a's kibitzer sent on fixture-memory (its own model, unchanged) | logs/dev-bg-final.log |
| t11 unit guards | 10/0 | logs/dev-bg-final.log |

## Old queue (probe, not committed: probes/zz-reflect-oldqueue.test.ts.txt)

The stock engine leaves agent-a with an active dream reservation and a queued reflection (`reflection/active.lock`, `reflection/pending.json`); the host is stopped at once; the same world reopens.

| Reopen on | Result | Log |
| --- | --- | --- |
| final engine (agent turns before and after the reservation is older than 60 s, main dream control) | agent reflection/dream requests 0; reflection/dream files changed: none; main dream reserved and launched | logs/probe-oldq-final.log, logs/probe-oldq2-final.log |
| stock engine (control) | no relaunch of the stale agent queue either within the bounds (240 s; one run also missed main's dream, see the OMO race below) | logs/probe-oldq-stock.log, logs/probe-oldq2-stock.log |

Confirmed: on the final engine an old agent queue is neither launched nor touched. Not shown: that stock would relaunch this particular queue. The guarantee rests on code flow: for an agent session `m(t)` never builds `jee`, which owns the only reconcile/relaunch path (H.md).

## Two control flakes: root cause (confirmed) and fix in the tests

The first gate chain had one failed run each in background x3 (main dream request missing for 240 s) and facts x3 (work facts request missing). Diagnostics with the engine's stderr (logs/diag-maindream-x5.log, logs/diag-facts-x5.log, 1 of 5 runs failed in each):

- dream: `memory reflection launch failed ... commit -m chore: initialize local memory failed: ... nothing to commit, working tree clean`; main's `reflection/active.lock` stays, no request.
- facts: `facts extractor launch failed ... git log failed: fatal: your current branch 'main' does not have any commits yet`, then `facts run reconciliation remains pending` repeated: the identity's facts queue stays pending, so work gets no request.

Cause: stock OMO first-use race on the operator's memory repo (created by one memory writer while another run starts and finds it without, or racing for, the seed commit). Main and work run the unchanged stock path; the same main-dream symptom also appeared on the stock engine (logs/probe-oldq2-stock.log, logs/ff-bg-pristine.log). Fix in the tests (no wait was lengthened): main writes a memory note first, which creates and seeds the repo before any background run. Not an engine change; the race is an upstream OMO finding (A.md).

## Gates on the final bytes

sha256 of the final bytes: logs/final-bytes-g2.sha (equal to doneclaim.json `sourceSha256`). Steps whose inputs did not change after the first chain keep its results (provider, ownership, known group, unit suite, todo-11 memory contract, mutation); the steps whose files changed afterwards (the two contract files) or that never ran (todo 9: its whole 3600 s alarm went to slot waits, "슬롯 대기", 0 tests run) ran again.

| Gate | Result | Log |
| --- | --- | --- |
| tsc (`./node_modules/.bin/tsc --noEmit -p .`, 7.0.2) | tsc_exit=0 | logs/g2-tsc.log |
| background contract `--rerun-each 3` | 3/0 | logs/g2-background-x3.log |
| facts contract `--rerun-each 3` | 3/0 | logs/g2-facts-x3.log |
| todo-11 memory contract | 3/0 | logs/g-memory-t11.log |
| todo-9 contracts (agent-tool-engine) | 22+9+11+8+6+5 = 61/0 | logs/g2-todo9-engine.log |
| provider-process `--rerun-each 3` | 3/0 | logs/g-provider-x3.log |
| ownership `--rerun-each 3` | 48/0 | logs/g-ownership-x3.log |
| known-failure group (5 files) | 9 pass / 19 fail; the 19 names equal the pristine 474dcca5 list (0 added, 0 missing) | logs/g-known.log, logs/g-known.fails.txt |
| whole unit suite (`bun scripts/test-split.ts unit`) | shared 6396 pass / 2 fail (the 2 pre-existing: T12 generate_image, bug 418 lab engine, same as pristine; +1 = the new guard); the 5 alone files exit 0 | logs/g-units.log |
| mutation t11 x2 fresh seeds + full coverage | mutation.md | logs/m-t11-*.log, mutation/ |
| manifests re-derived | 0 mismatches; only omo.js changed in both; other fields identical to 40e4af2f | logs/manifest-rederive.log |
| patched engine byte diff (final vs 40e4af2f candidate) | 1 of the candidate files differs (omo.js), 5 segments: `zgwNoRuntime`, `zgwBg` in `lce`, `m` runtime choice, `g` gate, `factsEnabled` reads `zgwBg` | logs/manifest-rederive.log |
| zigmini scan (clone + temporary index, 7 product files + reflect/) | exit 0, didScan true, total 0, revision 6 verified (after redacting 2 raw engine dump lines, cleanup.md) | logs/scan-final.log |

Disk free stayed above 72 GiB; fseventsd RSS at most about 36 MB, post-run waits at most 12 s (each log's pre/post lines).
