# First live attempt and settlement correction

Run `20261001-a` used approved controller commit `71c8ab7` and immutable
plan `f2e6debbaccc8a00c86429a6767b08cc420c905871c358181d54976024be8b6a`.
The one-shot launchd job ran once and exited 2.

The journal records `pause-attempted` at `2026-10-01T01:38:21.183Z`.
`HOLD.json` records `gateway_not_quiescent` at that stage. The same Goal
`c21191e6-68c4-458f-9c17-fc5273bda440` is paused. There was no backup,
gateway stop, native drain, replacement deployment, future-service change or
resume attempt. The stopped one-shot job was removed with `launchctl bootout`;
its original definition, logs, plan and run directory remain preserved.

## Runtime boundary found

Installed `core/agent-session.js:1150-1157` clears `_isAgentRunActive` before
awaiting extension `agent_settled` hooks and publishing `agent_settled`.
The actually deployed `54214ac:src/hub.ts:586-591` clears `rt.running` only
after receiving that event. Therefore native idle can precede gateway idle.
The controller waited for native idle and then performed one immediate health
assertion, which could reject that legitimate intermediate state.

The original HOLD did not archive the health response body, so it does not
independently prove which conjunct failed. A subsequent live health read was
`ok:true`, `omo:ready`, `busy:true` while this parent was handling the follow-up.
The concrete event-ordering gap is established by the installed/deployed
implementations and covered by the new wire regression; it is not permission
to ignore an unhealthy gateway.

The root checkout is now `d411950`, not the deployed revision. Its Hub blob
differs, so the diagnosis used the actual deployed Git object and did not
modify that checkout.

## Correction and verification

`waitGatewayQuiescent` subscribes to the gateway WebSocket before probing
health, then rechecks on `turn.completed`. An event during an in-flight HTTP
probe requests another check; no event can be lost in that gap. It resolves
only for a ready, healthy gateway with `busy:false`. Invalid health, disconnect
and bounded timeout hold. It never resets busy or bypasses later native,
ownership, byte-preservation, drain or maintenance checks.

The regression uses a real ephemeral HTTP/WebSocket server. Its first health
response is busy; an explicit completion event changes it to idle, requiring
the second health probe. No sleeps or polling determine test success.

`mon_VVW4RQZ5YYMQG1QC` / `bash_278`: strict compiler, **46 tests / 65 assertions /
0 failures**, static audit without violations, rebuilt controller; exit 0.
The same independent reviewer was asked for a bounded delta gate.

A subsequent attempt must use a new run name, corrected committed controller,
fresh reviewed digest and the still-preserved same parent/paused Goal. Never
replay the first run directory or send a speculative resume.
