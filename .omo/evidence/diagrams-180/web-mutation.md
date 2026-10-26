# Web diagram mutation evidence

Date: 2026-10-23. Runtime: Bun 1.4.2. Branch: `feat/chat-diagrams-180`.
Base: `55fd077a29e5084f84123f5c6cd498918d93a984`.

## Final routing-correction run

The same shared-slot mutation command below exited 0 with fresh seed
`1125640486`: 25 candidates, 25 sampled, 25 killed, zero survivors/timeouts,
one mutation test passed. The unmutated control took 51 ms.
The 45 shared guards are 45 of 46 new cases (97.8%). Count/time limits and
the four exclusions remain as documented below.

The exact seeded order was:

`5, 8, 24, 26, 14, 6, 4, 16, 7, 1, 21, 9, 23, 20, 28, 15, 10, 19, 12, 0, 2, 27, 13, 3, 18`.

IDs 0 through 25 retain their executable mutation definitions and killing
guards in the earlier table below. Three added real-source mutations were:

| ID | Line | Executable mutation | Killing guard |
| --- | --- | --- | --- |
| 26 | 199 | Replace skip-level detection with `false`, restoring the path through B | skip-level native/enlarged box-intersection guard |
| 27 | 188 | `right + 12` gutter to `right - 12`, inside B | skip-level native/enlarged box-intersection guard |
| 28 | 200 | Target entry `y2 - 24` to `y2 + 24`, through C | skip-level native/enlarged box-intersection guard |

All three were killed by `path intersects a native node at scale 1`.
The same guard also tests the valid renderer at scale 1.5 and observer
disposal. It executes the complete actual module source with only native
box measurements and ResizeObserver delivery replaced by deterministic test
boundaries. Production exports and declaration remain unchanged.

Replay:

```sh
cd ~/Developer/zigmini-diagrams-78cbbf36
env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_SEED=1125640486 ZGW_MUTATION_COUNT=32 bun run heavy mutation -- bun run test:mutation diagram-web
```

The concurrent 46-case unit run passed. TypeScript then required an explicit
`boolean` annotation on the guard's `crosses` variable (TS7022). The annotation
was added and typecheck passed. It changes no emitted runtime code, so the
unit and mutation runtime evidence remains applicable without a duplicate run.

## Initial implementation run

```sh
cd ~/Developer/zigmini-diagrams-78cbbf36
env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_COUNT=32 bun run heavy mutation -- bun run test:mutation diagram-web
```

Exit 0. Fresh seed `801941560`. Control 53 ms, per-mutant deadline
10,000 ms. Candidate count 22, sample count 22, killed 22, survivors 0.
One mutation test passed in 2.01 seconds. Runner: one file passed, zero
failed, zero timeouts, zero not run. Count cap 32; suite budget 90 seconds;
test deadline 120 seconds. Each mutant uses the existing supervised child
runner and a copied real `web/diagram.js`. Temporary copies are removed by
the existing runner. No original source file is modified by mutation execution.

The 44 shared guards are 44 of the 45 new unit cases (97.8%). All 44 run
against each sampled module. This exceeds the required 20%. The app-boundary
test is the remaining unit case. Mutation remains outside normal CI/test:all.

Reproduce the same ordered source mutations and verdicts:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_SEED=801941560 ZGW_MUTATION_COUNT=32 bun run heavy mutation -- bun run test:mutation diagram-web
```

## Executed mutations, in seeded order

All targets below are in `web/diagram.js`; every verdict was `killed`.
IDs are `diagram-web-<number>`. Timings ranged from 46 to 50 ms.

| ID | Line | Executable mutation | Killing guard |
| --- | --- | --- | --- |
| 12 | 41 | Delete duplicate-edge rejection | duplicate edge |
| 20 | 72 | `push(node)` to `unshift(node)` | maximum depth/input order |
| 14 | 14 | code-point `<= limit` to `< limit` | exact Unicode/id limits |
| 9 | 38 | Remove source-endpoint membership check | unknown source |
| 10 | 38 | Remove target-endpoint membership check | unknown endpoint |
| 0 | 18 | Body cap to `BODY_LIMIT + 1` | exact UTF-16 size |
| 8 | 33 | Label cap 48 to 49 | long label |
| 16 | 13 | Nonblank test to `value.length >= 0` | blank title |
| 18 | 9 | Allowed-key predicate to `true` | unknown root key |
| 5 | 29 | Edge cap 24 to 23 | valid sixteen-node/24-edge DAG |
| 3 | 28 | Node minimum 1 to 0 | empty nodes |
| 2 | 27 | Title cap 80 to 81 | long title |
| 6 | 33 | Remove duplicate-ID rejection | duplicate node ID |
| 21 | 68 | Invert visited-node/cycle comparison | cycle |
| 19 | 63 | `Math.max` depth to `Math.min` | maximum depth/input order |
| 15 | 14 | Remove control-character rejection | control title |
| 1 | 26 | Accepted version 1 to 2 | unknown version |
| 4 | 28 | Node cap 16 to 15 | valid sixteen-node/24-edge DAG |
| 24 | 111 | Remove invalid-input source branch condition | exact complete fence |
| 23 | 110 | Replace fence parse result with `null` | exact complete fence |
| 7 | 32 | Remove ID regular-expression check | invalid ID prefix |
| 13 | 44 | Remove parser cycle rejection | cycle |

## Equivalent/removed candidates

These are printed by the mutation suite, not silently treated as kills.

- ID 11: Removing explicit self-edge rejection still rejects self edges as cycles.
- ID 17: Each required field also has a semantic check. Removing the generic
  required-key check cannot admit a missing required field.
- ID 22: The exact raw opening-fence expression independently enforces the language.
- ID 25: The real marked lexer resolves inline links before parsing tokens.
  Mutating the old `ordinary.links` assignment was equivalent; the redundant
  assignment was removed from production.

## First failure and repair

The first run exited 1 with seed `154546299`: 12/16 killed. Survivors were
IDs 6, 7, 8 and 25. Some invalid-node fixtures also carried unrelated broken
edge endpoints, so endpoint rejection masked duplicate-ID, ID-format and
label-limit mutations. Those fixtures now use zero edges and exercise one
invalid field at a time. No assertion was removed or weakened. ID 25 exposed
the redundant lexer-link assignment described above. The final fresh-seed run
included every remaining candidate and killed all 22.
