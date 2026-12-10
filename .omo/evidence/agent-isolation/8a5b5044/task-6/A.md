# Task 6 - QA-T06-A (misuse and adversarial paths)

Same command, HEAD, diff and engine as H.md (logs/qa-iter5.log, exit 0).

## --no-extensions or helper calls cannot pass the registered integration
- The registered tests run only through `h.registeredAgent()`, which throws `fixture_registered_path_required` on an engine-only fixture.
- T06-H asserts what only the real extension produces: the model request offers agent-control's tools (zgw_aside, zgw_tool_request, zgw_tool_catalog, zgw_agent_history_search), agent-control answers the exposure itself (`{revision, applied: true}`; the engine-only stub answers `{}`), and the card arrives at the fixture gateway from agent-control's own hook. The held tool runs through the engine RPC and the production deliverer, never by calling a helper.
- The 294 item 3 cases of the same file now run on the registered launch too (no `--no-extensions` left in this file).

## External provider and production gateway access fail the run
- Provider redirect: the scripted endpoint answered a turn with `307 Location: http://127.0.0.1:1/v1/responses`. The guarded fetch never follows redirects: it recorded `{url: http://127.0.0.1:1/v1/responses, reason: redirect}` and refused it; nothing was forwarded.
- Production gateway: with ZGW_WORK_URL removed for one turn, the real agent-control code fell back to `127.0.0.1:8700` (the production port). The fixture refused every call before a connection and recorded them: `/api/profile`, `/internal/agent/agent-t06`, `/internal/agent-tools/policy`; the tool result carried `fixture_external_network_forbidden`.
- Any external call still recorded at teardown makes dispose fail (`fixture_resources_left:external=N`); observed once in logs/qa-iter2.log (the production-gateway case had not cleared its own record) and fixed in the test. Query strings are never recorded.
- Production home: HOME and ZIGMINI_HOME point into the fixture's temp root and the start refuses otherwise (`fixture_production_home:<name>`). Bun's `os.homedir()` ignores HOME, so code that calls it in-process still sees the real home (limitation, see risks).

## Abort
A turn aborted (`abort` RPC) while its provider send was held: no tool result, write I/O 0, no pending waiter (`waiters() == 0`), and the next turn worked (`permission_pending`).

## Cleanup crash
Crash at `before_cleanup`: dispose rejected with `crash:before_cleanup` (reported, not swallowed), the teardown still ran: receipt `{servers: 0, processes: 0, external: 0, engineChanged: 0, temp: 0}`, temp root gone, fetch, cwd and env restored.

## Adversarial classes
- malformed input: the startup refusals in F.md (tampered source, empty patch folder, empty candidate manifest, unreadable file).
- prompt injection (untrusted model text): the scripted model's redirect and production-gateway cases; model text cannot name a fixture endpoint that is not allowed.
- cancel/resume: abort case; resume admission crash; provider-send crash redelivery.
- stale state: initial authority crash then a new open (bind sequence); release crash keeps the old session; a revoked grant before each managed open so a held call is held again.
- dirty worktree: not applicable to the fixture (it reads only the E1 source and its own temp root); the worktree status was checked before editing.
- hung or long commands: every wait is an exact event with the fixture's bounded timeout; the child refusal process has a 150 s SIGKILL limit.
- flaky tests: no fixed sleep added; barriers are armed before the trigger.
- misleading success output: found and reported, see DoneClaim risks (provider-send case reports `resumed` with no answer).
- repeated interruptions: second dispose returns the first result; two crashes in one case (initial authority, then a new open) pass.
