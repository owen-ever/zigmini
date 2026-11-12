# F4 fix (agent-collaboration-292, takeover 56c69b17)

- F4-1: `host/omo-bridge/agent-control.ts` `collaborationToolCard` returns null (owner card) for a bound activation with no request to execute (root request reply run), as the request tool's `request_forbidden` check already reads it. A peer without its activation still throws `binding_missing`.
- F4-2: plan C-4 (line 157) sends the fallback notice for collaboration messages the requester receives; the result-less final reply is that reply, so it gets one notice. `Store.replyWithoutResult` records the reply in an outbox, `Hub.wakeCollaborationReplies` (called after every path that appends one) sends `collaborationNotice` for it once.
- F4-3: docs/manual.md and docs/manual.ko.md section 2.13, CHANGELOG Unreleased.

## Tests
- Contract (real engine): F4-1 in test/contract/agent-collaboration-tool-permission.contract.test.ts, F4-2 in test/contract/agent-collaboration-notice.contract.test.ts.
- Unit/watchers: test/unit/agent-collaboration-f4.guards.ts (5 guards), mutation test/mutation/agent-collaboration-f4.test.ts (9 hand-written mutants, all run every time).
- fail-before/pass-after: fail-before-pass-after.txt.
- Mutation: run 1 seed 1264208441, run 2 seed 416094053; 9/9 killed both runs, 0 survivors, no equivalent exclusions; watchers 5 of 7 new cases (71%).
- Suites: tsc 0; unit agent-collaboration-*, hub*, agent-tool-*, agent-web*, manual: 995 pass 0 fail; contract agent-collaboration-* + agent-tool-*: 51 pass 0 fail (plus inproc 17/5/6/3 pass).
