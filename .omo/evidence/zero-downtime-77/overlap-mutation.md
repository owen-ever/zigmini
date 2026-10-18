# Overlap policy and resource parser verification

Confirmed on 2026-10-18, Bun 1.4.2, branch `feat/zero-downtime-77-phase0`.

## Final result

- Focused units: **29 pass, 0 fail, 48 assertions**.
- `bun run typecheck` (`tsc --noEmit`): exit 0.
- Fresh random seed: **1535651515**.
- Candidates after exclusions: **73**; selected: **73**; killed: **73**;
  survivors: **0**. Mutation loop elapsed: **434 ms**.
- Mutation test: **1 pass, 0 fail, 1,211 assertions**.
- All **29/29 new unit cases (100%)** are mutation-watch guards.
- Full output, including every source mutation and killing guard:
  [`part1-checks.txt`](part1-checks.txt), archived unchanged from the command's
  ignored `.log` output.

The single command held the shared Mac heavy-command lock for the whole
unit/type/mutation sequence:

```sh
sh /tmp/zgw77/heavy.sh bash -o pipefail -c \
  'sh .omo/evidence/zero-downtime-77/verify-part1.sh 2>&1 | tee .omo/evidence/zero-downtime-77/part1-checks.log'
```

The verification script sets `ZGW_MUTATION_COUNT=256`, an upper bound larger
than this candidate set, so every current candidate ran in fresh seeded order.
For exact replay on the same source tree:

```sh
sh /tmp/zgw77/heavy.sh env ZIGMINI_HOME=/tmp/zgw77.ac9Z18 \
  ZGW_MUTATION_SEED=1535651515 ZGW_MUTATION_COUNT=256 \
  bun run heavy test -- bun test test/mutation/overlap-policy.test.ts
```

## Coverage and bounds

The repository's `test/fixtures/mutation.ts` materializes changed source copies.
Targets include named policy constants, initial admission, observation counters
and deadlines, all resource parsers, and process-tree traversal. Numeric
mutations include decimal thresholds and numeric separators (`0.6`, `60_000`).
The recorded run also exercises the repository's equality, logical, boolean
and statement-deletion mutations. These are source mutations, not randomized
input tests.

Guards cover threshold equality, independent counter resets, mixed violations,
non-extending deadlines, critical-pressure precedence, all swap units, missing
VM fields, KiB conversion, unrelated descendants, cycles and one-snapshot
sampling. A cyclic-tree guard limits source-array reads to 1,000 operations,
so loss of cycle protection fails rather than blocking the event loop.
The outer mutation budget is 120 seconds, within a 150-second test deadline.

One equivalent mutant is excluded and printed on every run:

```text
src/runtime/resource-sample.ts#relational-flip#0#while (pending.length > 0) {
```

Changing `> 0` to `>= 0` enters once after the work list empties. `pending.pop()`
then returns `undefined` and the explicit `break` runs before any observable
side effect. The result and termination are unchanged.

## Earlier interrupted attempt

Seed **3836043892**, sample 64 of 70, was interrupted and was not a passing
result. It exposed a missing-page-size guard gap and a cyclic-tree gap. An
empty-work-list mutation also blocked its synchronous guard. The final code
uses an explicit empty-pop break, restores traversal mutation coverage, adds
the bounded cyclic guard, and passes the fresh final run above. No old
interrupted result is counted toward the final zero-survivor result.

TypeScript LSP could not initialize because TypeScript 7.0.2 has no
`tsserver.js`; the explicit TypeScript compiler check passed instead.
