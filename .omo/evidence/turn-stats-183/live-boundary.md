# Bounded subscription probe: offline verification

Command 13 resumes the original three-call allowance. Used before dispatch: 0.
The probe requires revision 8 and all installed manifest hashes to match before
reserving an attempt. Each attempt writes an exclusive receipt before any
gateway or provider startup; failures retain the receipt and never reset it.

The existing native subscription credential loader uses an in-memory store.
No credentials are copied to the test home or written back to the source.
The isolated registry uses a public sentinel only; the real SDK auth lane
resolves the authenticated subscription from that in-memory store.

The final offline check uses actual revision-7 SDK/auth modules, whose bytes are
unchanged by the revision-8 TPS patch. The SDK query boundary is replaced with
an in-process recorder; **no provider network call occurs**.

```sh
bun test test/contract/turn-stats-live-boundary.contract.test.ts
bun run typecheck
```

Final monitor `mon_1BJWNXRBAJ8DHYFY`: exit 0, 1 test passed, 0 failed; tsc exit 0.
The previous baseline run `mon_TY5407SC2VMX5A5J` also passed before the session
fallback assertion was added. The latter change is why the check ran again.

The test observes the actual SDK query input: maxTurns 1, empty tools and
allowedTools, output cap 512, and unrelated environment values retained.
A second SDK query throws before reaching the recorder. A second model request
throws. The session's model fallback is disabled through its own settings API.
The original credential fixture bytes stay unchanged. SDK mocks, environment
overrides and the temporary directory are cleaned in finally.

The live utility also disables automatic compaction/retry, selects a subscription
Haiku model with thinking off, enforces the 120-second response boundary, rejects
a final message from a different provider or output usage above 512, and
compares the actual native statistics with the persisted gateway event. These
live assertions remain unrun at this checkpoint.
