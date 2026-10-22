# Candidate 8: parent resolution and native transport

The phase verifier's only open item was the numeric shipping revision in
`test/unit/engine-request-rules.test.ts:19`. The parent changed 7 to 8.
No assertion was removed and the prefix/full-file provenance checks remain.

Monitor `mon_8TAMTDB4WD4C2WSS` ran these commands with the actual revision-8
launcher and a clean environment through the shared test slot:

```sh
bun run typecheck
bun test test/unit/engine-request-rules.test.ts
bun test test/contract/turn-stats.contract.test.ts
```

Result: tsc exit 0; request-rules 14 passed, 0 failed; native contracts 2 passed,
0 failed; whole command exit 0. The candidate was not rebuilt.

The native tests use an actual engine host, bridge and isolated gateway with a
synthetic SSE provider. They establish structured native measurements, equality
with authenticated web/app stored events, exact final-message identity, cache
percentage, replay after restart, no generic TPS notify, denied unauthenticated
HTTP/WS, interleaved-conversation separation and omitted unavailable usage.
They do not constitute a real subscription-provider call or a new UI capture.
Each harness and socket is cleaned in finally.

This closes the phase verifier's parent-owned item. Its original NEEDS_FIX
report is retained. Final whole-feature review remains separate.
