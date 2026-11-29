# Todo 16 attempt 5: mutation

- Merged tree: fresh seed 1865967561 38/38 killed, 0 survivors; sweep seed 1121300772 180/180 killed, 0 survivors
  (logs-t16d/mutation-fresh.log, mutation-sweep.log; mutation-runs/*seed1865967561.json, *seed1121300772.json). EQUIVALENT: none.
- Before the merge: first runs left 17 survivors in the recovery code; the recovery guard was added and managedAgent() shared, then
  fresh 427050064 38/38 and sweep 294854604 180/180.
- New test cases over attempts 1-5: 38 (21 t16 guards + 16 contract cases + 1 t02 gate change counted before); mutation sentinels 21
  (the t16 guards run by the mutation suite) = 55%.
