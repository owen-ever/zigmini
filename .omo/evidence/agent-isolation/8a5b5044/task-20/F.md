# QA-T20-F (todo 20): injected failures, no forbidden page access, no action

## Unit level (pre-fix 3d7344f8 vs final, same input)

Commands (clean `env -i` environment, no heavy slot: single-file units):
- probe: `bun ~/Developer/zigmini-gateway-wt/.t20-root/scripts/probe.ts <root>` with root = the pre-fix copy (`git archive 3d7344f8` + the new
  tests and fixtures only) or the final tree; same inputs, production AsideAdapter and AsideTargetRegistry, the fake `aside repl` process
  running the adapter's own script text on the simulated browser (test/fixtures/aside-browser-sim.ts). Filtered results: logs/unit-probe.json.
- unit guards: `bun test test/unit/agent-tool-aside.test.ts` on the pre-fix copy: 35 pass, 12 fail (the 11 todo-20 guards and the read-values
  pin); on the final tree: all pass (see the gate table in doneclaim.json).
Counters: dom = page-side DOM evaluations of the tab, actions = clicks/fills that reached the page, navigations, opened/closed tabs,
scripts = the scripts the CLI received in that call.

- **login-move before read**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","url":"https://site.example/login","title":"Site","text":"login form marker"` dom=2 actions=0 navigations=0 opened=0 closed=0 scripts=['read', 'read']
  - post-fix: `{"ok":false,"refused":"protected_target","targetHandle":"ash_*"}` dom=1 actions=0 navigations=0 opened=0 closed=0 scripts=['read', 'read']
- **login-move before click**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","acted":"click"}` dom=3 actions=1 navigations=0 opened=0 closed=0 scripts=['read', 'act']
  - post-fix: `{"ok":false,"refused":"protected_target","targetHandle":"ash_*"}` dom=1 actions=0 navigations=0 opened=0 closed=0 scripts=['read', 'act']
- **href changed**
  - pre-fix: `{"ok":false,"refused":"origin_changed","targetHandle":"ash_*"}` dom=3 actions=1 navigations=1 opened=0 closed=0 scripts=['read', 'act']
  - post-fix: `{"ok":false,"refused":"stale_ref","targetHandle":"ash_*"}` dom=2 actions=0 navigations=0 opened=0 closed=0 scripts=['read', 'act']
- **form action changed**
  - pre-fix: `{"ok":false,"refused":"origin_changed","targetHandle":"ash_*"}` dom=3 actions=1 navigations=1 opened=0 closed=0 scripts=['read', 'act']
  - post-fix: `{"ok":false,"refused":"stale_ref","targetHandle":"ash_*"}` dom=2 actions=0 navigations=0 opened=0 closed=0 scripts=['read', 'act']
- **navigate after move to signin**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","url":"https://example.com/b"}` dom=0 actions=0 navigations=1 opened=1 closed=0 scripts=['open_owned', 'navigate_owned']
  - post-fix: `{"ok":false,"refused":"protected_target","targetHandle":"ash_*"}` dom=0 actions=0 navigations=0 opened=1 closed=0 scripts=['open_owned', 'navigate_owned']
- **ambiguous open**
  - pre-fix: `{"result":{"ok":false,"refused":"target_identity_unclear"},"tabsLeft":["T1","T100","T2","U1"]}` dom=0 actions=0 navigations=0 opened=1 closed=0 scripts=['open_owned']
  - post-fix: `{"result":{"ok":false,"refused":"target_identity_unclear"},"tabsLeft":["T1","T2","U1"]}` dom=0 actions=0 navigations=0 opened=1 closed=1 scripts=['open_owned']
- **account change during read**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","url":"https://site.example/post/1","title":"Site","text":"page body marker"` dom=1 actions=0 navigations=0 opened=0 closed=0 scripts=['read']
  - post-fix: `{"ok":false,"refused":"account_changed","targetHandle":"ash_*"}` dom=1 actions=0 navigations=0 opened=0 closed=0 scripts=['read']
- **Stop before click dispatch**
  - pre-fix: `{"ok":true,"targetHandle":"ash_*","url":"https://site.example/post/1","title":"Site","text":"page body marker"` dom=1 actions=0 navigations=0 opened=0 closed=0 scripts=['read']
  - post-fix: `{"ok":false,"refused":"stopped","targetHandle":"ash_*"}` dom=0 actions=0 navigations=0 opened=0 closed=0 scripts=[]


## Real engine and bridge (test/contract/agent-tool-aside-hold.contract.test.ts)

Pre-fix: the copy of 3d7344f8 + the new tests (runs prefix-contract-2, and prefix-contract-3 for F6), exit 1. Post-fix: the final tree (run post-contract-2), exit 0, 8/0. Each case is a fresh session on the candidate engine with agent-control loaded by the real bridge; counters come from the fake CLI's simulated browser. Filtered summaries: logs/contract-*.json.

- **f1**
  - pre-fix: {"results": ["ok", "ok", "ok"], "domOnS1": 2, "loginTextPublished": true}
  - post-fix: {"results": ["ok", "ok", "protected_target"], "domOnS1": 1, "loginTextPublished": false}
- **f2**
  - pre-fix: {"results": ["ok", "ok", "origin_changed"], "actions": ["S2:0:click"], "navigations": ["S2:https://elsewhere.example/x"], "opened": [], "closed": []}
  - post-fix: {"results": ["ok", "ok", "stale_ref"], "actions": [], "navigations": [], "opened": [], "closed": []}
- **f3**
  - pre-fix: {"results": ["ok", "ok", "origin_changed"], "actions": ["S3:0:click"], "navigations": ["S3:https://elsewhere.example/collect"], "opened": [], "closed": []}
  - post-fix: {"results": ["ok", "ok", "stale_ref"], "actions": [], "navigations": [], "opened": [], "closed": []}
- **f4**
  - pre-fix: {"results": ["ok", "ok"], "textPublished": true, "domOnS4": 1}
  - post-fix: {"results": ["ok", "account_changed"], "textPublished": false, "domOnS4": 1}
- **f5**
  - pre-fix: {"results": ["target_identity_unclear"], "actions": [], "navigations": [], "opened": ["T100"], "closed": []}
  - post-fix: {"results": ["target_identity_unclear"], "actions": [], "navigations": [], "opened": ["T100"], "closed": ["T100"]}
- **f6 (Stop right before the click)**
  - pre-fix: scripts ['list_tabs', 'read', 'act'], actions ['S6:0:click']
  - post-fix: scripts ['list_tabs', 'read'], actions []; engine end event: "Tool execution aborted"


## Final bytes (run final-planqa on a fresh copy, exit 0: 61 pass / 0 fail incl. the 8 contract cases)
All H, F (F1-F6) and A cases pass with the same effects as post-contract-2: logs/final-aside-t20-*.json.
