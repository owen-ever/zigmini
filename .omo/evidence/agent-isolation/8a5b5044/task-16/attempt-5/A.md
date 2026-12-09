# Todo 16 attempt 5: earlier guarantees on the newest dev

- Merges (orchestrator command_seq 258/262): 75667a7721318279698183db21738ae452a58159 (origin/dev 61a89523) and 3eb1391a4db9d4837ff4e32dd62947112f94a09e (origin/dev dea0753c) on
  feat/agent-isolation-8a5b5044-w3-t16d; attempts 1-5 applied on top uncommitted (one conflict: agent-terminal-engine.ts env, both kept).
- Real-Trash uses converted to owned-temp: fb53d08f's (t14 unit, native/process children) in merge 1; this work's t16 unit and ownership
  contract after applying; grep of test/ leaves only dev's guard files in no-real-trash's own exception list.
- 74 call-path units 1634/0 (logs-t16d/units.log); 19 call-path contracts 87/0 + policy-gate/registry 2/0 on the revision-6 engine
  (contracts.log, contracts-rev6.log); ownership x3 48/0; plan QA from a home scratch copy 65/0 (plan-qa-home.log); tsc 0 (tsc-2.log);
  known failures 11/19, the same 19 names (known-failures.compare.txt).
- F1, F1b, F1c, F12, F2, F3, F5, F7, F10, rotation retired-copy refusal and genuine reopen/restart keeping created threads are cases of the
  ownership contract and t16 guards above (all pass).
- Candidate manifest re-derived (rederive-t16d.json): 12 patches, 67/67, 0 mismatches, t16 after t14. Shipped manifest and compat.json equal
  origin/dev. Shared engine folder 91/91, 0 files newer than the start marker.
- Engine inputs: isolation tests use my own revision-3 build (the baseline manifest stays revision 3 until it is re-derived on dev's
  revision 6); policy-gate/registry verify against the shipped manifest, so they ran on my own revision-6 build.
