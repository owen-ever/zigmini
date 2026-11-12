# Q-07 finding 1: collaboration card origin = execution input

- base: 856b4765; typecheck tsc --noEmit exit 0
- fail before (new tests on 856b4765): unit 9/12 fail incl. T10/T11/T12/T7 (unit-fail-before.log); contract "never messaged" fails, no card created (contract-fail-before.log)
- pass after: unit 12/12; contract 2/2 (real pinned engine clone with agent-tool-authority patch)
- unit suite (agent-collaboration-*, hub, agent-web, agent-tool-*): 939 pass 0 fail; contract suite (agent-collaboration-*.contract, agent-tool-*.contract): 0 fail
- mutation fresh seeds: 3217480030 kills 6/6 survivors 0 watchers 4/14; 3456808760 kills 6/6 survivors 0 watchers 6/14; admission seed 3437654922 0 survivors; store seed 3787283089 40/40 killed
- equivalent mutants excluded: none
