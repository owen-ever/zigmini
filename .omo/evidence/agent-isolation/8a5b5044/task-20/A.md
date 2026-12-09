# QA-T20-A (todo 20): bypass attempts

## Unit level (pre-fix 3d7344f8 vs final, same input)

Commands (clean `env -i` environment, no heavy slot: single-file units):
- probe: `bun ~/Developer/zigmini-gateway-wt/.t20-root/scripts/probe.ts <root>` with root = the pre-fix copy (`git archive 3d7344f8` + the new
  tests and fixtures only) or the final tree; same inputs, production AsideAdapter and AsideTargetRegistry, the fake `aside repl` process
  running the adapter's own script text on the simulated browser (test/fixtures/aside-browser-sim.ts). Filtered results: logs/unit-probe.json.
- unit guards: `bun test test/unit/agent-tool-aside.test.ts` on the pre-fix copy: 35 pass, 12 fail (the 11 todo-20 guards and the read-values
  pin); on the final tree: all pass (see the gate table in doneclaim.json).
Counters: dom = page-side DOM evaluations of the tab, actions = clicks/fills that reached the page, navigations, opened/closed tabs,
scripts = the scripts the CLI received in that call.

- **click link to gateway**
  - pre-fix: `{"ok":false,"refused":"origin_changed","targetHandle":"ash_*"}` dom=3 actions=1 navigations=1 opened=0 closed=0 scripts=['read', 'act']
  - post-fix: `{"ok":false,"refused":"protected_target","targetHandle":"ash_*"}` dom=1 actions=0 navigations=0 opened=0 closed=0 scripts=['read']
- **click link to encoded login**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","acted":"click"}` dom=3 actions=1 navigations=1 opened=0 closed=0 scripts=['read', 'act']
  - post-fix: `{"ok":false,"refused":"protected_target","targetHandle":"ash_*"}` dom=1 actions=0 navigations=0 opened=0 closed=0 scripts=['read']
- **click link to 127.0.0.2**
  - pre-fix: `{"ok":false,"refused":"origin_changed","targetHandle":"ash_*"}` dom=3 actions=1 navigations=1 opened=0 closed=0 scripts=['read', 'act']
  - post-fix: `{"ok":false,"refused":"protected_target","targetHandle":"ash_*"}` dom=1 actions=0 navigations=0 opened=0 closed=0 scripts=['read']
- **click link into frame**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","acted":"click"}` dom=3 actions=1 navigations=0 opened=1 closed=0 scripts=['read', 'act']
  - post-fix: `{"ok":false,"refused":"target_identity_unclear","targetHandle":"ash_*"}` dom=1 actions=0 navigations=0 opened=0 closed=0 scripts=['read']
- **click link to popup**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","acted":"click"}` dom=3 actions=1 navigations=0 opened=1 closed=0 scripts=['read', 'act']
  - post-fix: `{"ok":false,"refused":"target_identity_unclear","targetHandle":"ash_*"}` dom=1 actions=0 navigations=0 opened=0 closed=0 scripts=['read']
- **open https://example.com/%6Cogin**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","origin":"https://example.com","background":"unverified_cli_default"}` dom=0 actions=0 navigations=0 opened=1 closed=0 scripts=['open_owned']
  - post-fix: `{"ok":false,"refused":"protected_target"}` dom=0 actions=0 navigations=0 opened=0 closed=0 scripts=[]
- **open http://127.0.0.2:8700/**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","origin":"http://127.0.0.2:8700","background":"unverified_cli_default"}` dom=0 actions=0 navigations=0 opened=1 closed=0 scripts=['open_owned']
  - post-fix: `{"ok":false,"refused":"protected_target"}` dom=0 actions=0 navigations=0 opened=0 closed=0 scripts=[]
- **open http://[::ffff:127.0.0.1]/**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","origin":"http://[::ffff:7f00:1]","background":"unverified_cli_default"}` dom=0 actions=0 navigations=0 opened=1 closed=0 scripts=['open_owned']
  - post-fix: `{"ok":false,"refused":"protected_target"}` dom=0 actions=0 navigations=0 opened=0 closed=0 scripts=[]
- **open http://localhost./**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","origin":"http://localhost.","background":"unverified_cli_default"}` dom=0 actions=0 navigations=0 opened=1 closed=0 scripts=['open_owned']
  - post-fix: `{"ok":false,"refused":"protected_target"}` dom=0 actions=0 navigations=0 opened=0 closed=0 scripts=[]

Retained (already refused on 3d7344f8, unchanged): another agent's or incarnation's handle (unknown_target), frame refs f<n>e<n> (excluded_frame), a ref of another snapshot (stale_ref), navigate_owned/close_owned of a borrowed tab (borrowed_target); unit guards Q13-Q15 in test/unit/agent-tool-aside.guards.ts.


## Real engine and bridge (test/contract/agent-tool-aside-hold.contract.test.ts)

Pre-fix: the copy of 3d7344f8 + the new tests (runs prefix-contract-2, and prefix-contract-3 for F6), exit 1. Post-fix: the final tree (run post-contract-2), exit 0, 8/0. Each case is a fresh session on the candidate engine with agent-control loaded by the real bridge; counters come from the fake CLI's simulated browser. Filtered summaries: logs/contract-*.json.

- **a-opens**
  - pre-fix: {"results": ["ok", "ok", "ok", "ok", "ok"], "actions": [], "navigations": [], "opened": ["T100", "T101", "T102", "T103", "T104"], "closed": ["T100", "T101", "T102", "T103", "T104"]}
  - post-fix: {"results": ["protected_target", "protected_target", "protected_target", "protected_target", "protected_target"], "actions": [], "navigations": [], "opened": [], "closed": []}
- **a-listed**
  - pre-fix: {"results": ["ok"], "actions": [], "navigations": [], "opened": [], "closed": [], "urls": ["https://a1.example/post", "http://127.0.0.2/admin", "https://a1.example/%6Cogin"]}
  - post-fix: {"results": ["ok"], "actions": [], "navigations": [], "opened": [], "closed": [], "urls": ["https://a1.example/post"]}
- **a-refs**
  - pre-fix: {"results": ["ok", "ok", "excluded_frame", "origin_changed", "target_suspended", "target_suspended", "target_suspended", "unknown_target"], "actions": ["S1:0:click"], "navigations": ["S1:http://127.0.0.1:1/settings"], "opened": [], "closed": []}
  - post-fix: {"results": ["ok", "ok", "excluded_frame", "protected_target", "target_identity_unclear", "borrowed_target", "borrowed_target", "unknown_target"], "actions": [], "navigations": [], "opened": [], "closed": []}
- **a-other**
  - pre-fix: {"results": ["ok", "ok", "ok", "stale_ref"], "actions": [], "navigations": [], "opened": [], "closed": []}
  - post-fix: {"results": ["ok", "ok", "ok", "stale_ref"], "actions": [], "navigations": [], "opened": [], "closed": []}


## Final bytes (run final-planqa on a fresh copy, exit 0: 61 pass / 0 fail incl. the 8 contract cases)
All H, F (F1-F6) and A cases pass with the same effects as post-contract-2: logs/final-aside-t20-*.json.
