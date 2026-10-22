# F2 - Code quality and independent review

Verdict: **REJECT / one blocker**, source `99223953a7ff45f715957b6aebe82225cebdb2a9`.

The one independent gate reviewer `st_01a16275` audited the whole feature against baseline `a547f246ff9a787bee9795b173dc2700424f7930`. Its complete response is `final-review-01.md`. It traced representative provider, native-envelope, apply and gateway paths plus the required edge cases. It found no additional context-loss path, silent provider transfer or weakened test assertion.

B1 blocks the gate: `test/unit/compaction-notices.guards.ts:128-132` directly supplies idle/speculative/nonblocking frames, but the actual idle producer sends an extension frame without nonblocking metadata. A regression must use the producer's real frame and retain manual/blocking/dedupe behavior. Merely hiding all extension events or changing the synthetic expected frame is not a correction.

The reviewer independently recomputed all 103 replay lists and 1358 mutation identities; they match and have zero survivors. It also checked patch/manifest/live-tool provenance and `git diff --check`. The documented LSP limitation remains; genuine prior typecheck evidence was reused.

After a correction changes the reviewed input, a fresh independent delta reviewer must verify B1 and the affected evidence. This rejected review must not be relabeled or overwritten.
