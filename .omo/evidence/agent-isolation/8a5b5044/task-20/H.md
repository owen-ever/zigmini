# QA-T20-H (todo 20): list, read, act and owned-tab close in one turn, with no extra card

Plan: "합성 사이트의 같은 탭에서 목록→읽기→행동→소유 탭 종료를 추가 카드 없이 실행한다."

## Real engine and bridge
Test: `test/contract/agent-tool-aside-hold.contract.test.ts` "T20 QA-T20-H". The real bridge (test/contract/harness.ts) runs the candidate engine
(APFS clone of the owned rev-3 build 5.1.79-zgw.3 plus the candidate patches t02..t19 of test/fixtures/agent-isolation-candidate.manifest.json),
with host/omo-bridge/agent-control.ts loaded as an extension the way the production bridge loads it; the agent loop and the tool host run in
the engine process apart from the test. The gateway side is a real Store, AgentToolBindings and AgentToolInternalApi behind a local HTTP
server with the production pushSessionPolicy. The model is the local scripted fixture (test/fixtures/agent-tool-aside-model.ts, ASIDE_SEQ).
The Aside CLI is the fake test/fixtures/aside-cli-fake.ts: it runs the adapter's own script text on the simulated browser and reports
every page-side effect to the test. No real browser, paid model or network service.

Flow (one owner grant of zgw_aside, any operation = the whole tool): list_tabs -> read (borrowed site tab S1) -> click e1 (Like) ->
open_owned https://site.example/work -> close_owned (that work tab).

Results: see the run rows below and logs/.

## Runs
- pre-fix copy (prefix-contract-2): pass. results [True, True, True, True, True], actions ['S1:1:click'], opened ['T100'], closed ['T100'], cards 0, tool routes []
- final tree (post-contract-2): pass. results [True, True, True, True, True], actions ['S1:1:click'], opened ['T100'], closed ['T100'], cards 0, tool routes []

H passes on both: the flow is existing behavior that todo 20 must keep; it is the regression guard for the new checks.


## Final bytes (run final-planqa on a fresh copy, exit 0: 61 pass / 0 fail incl. the 8 contract cases)
All H, F (F1-F6) and A cases pass with the same effects as post-contract-2: logs/final-aside-t20-*.json.
