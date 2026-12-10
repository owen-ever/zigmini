# Todo 9 attempt 4: mutation

Command: `env -i ... bun run heavy mutation -- bun run test:mutation agent-isolation-t09` (ZGW_MUTATION_EVIDENCE_DIR = an owned temp
folder; JSONs copied to mutation-runs/).

| seed | suite | sample | killed | survivors | file |
|---|---|---|---|---|---|
| 1311813693 (replay of the attempt-3 survivor seed) | engine | 14 (4 call-site mutants that always run + 10 sampled of 134 candidates) | 14/14 | 0 | mutation-runs/*engine-seed1311813693.json |
| 1311813693 | lanes | 10 | 10/10 | 0 | mutation-runs/*lanes-seed1311813693.json |
| 588636627 (fresh) | engine | 14 | 14/14 | 0 | mutation-runs/*engine-seed588636627.json |
| 1611760587 (fresh) | lanes | 10 | 10/10 | 0 | mutation-runs/*lanes-seed1611760587.json |

EQUIVALENT: empty. The attempt-3 survivor line (`field !== undefined && "value" in field` in controlLeaves) no longer exists;
controlData and claudeSdkRequest replace it. ENGINE_MUTATION_REGIONS adds controlData, claudeSdkRequest and hostToolDenialHooks.

New test cases this attempt: 1 (the last ENGINE_GUARDS entry, "T09 V9-3b-R1/R2 ..."), which is a mutation sentinel (it runs against
every engine mutant): 1 of 1 = 100% (>= 20%). Its cases kill the operators on the new lines: hidden key, accessor and proxy at the
top and nested (settings, a hooks entry, mcpServers, a tools element, an allowedTools element), a cyclic added key (copy map), shared
references, the copy's property descriptors (enumerable, writable, configurable), symbol keys left out, the frozen constant, per-query
copies and the canonical hooks baseline. The real-process contract adds probe modes to an existing test (not counted as new cases).
