# Contract repair verification boundary

Approved plan SHA256: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
Worktree: `~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3`.
Actual environment: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`.
No implementation commit, model call, production access, or child delegation.

## Confirmed failures and chosen repair

- STORE-F1 red: `../wave1/verification/store-command10-probes.log:31-61`. Keep the actual Store projection, including nulls and revision zero. Derive status and update variants from the same lifecycle fields. An old prepared manifest retained after an original-integrity failure remains preparation metadata, never admission authority.
- STORE-F2 red: `../task-2/final-unit.log:97-101`. Keep full shipped-schema equality, using a common static comparison type.
- C3 red: run the real existing Swift codec with a digest-bound text cursor before changing it. Add bounded scalar-position continuation to document text/OCR only. Preserve selector, ownerDocument, admission, normalized document RPC and history.
- C3 internal cursor contains original digest, representation digest, and scalar offset. It is not a public model cursor or authorization token. The gateway must map its opaque, conversation-bound external cursor to this internal location after authorization.
- A prepared text value contains all canonical per-page text, at most 20 MiB UTF-8. The native codec returns at most 48 KiB and 2000 lines per invocation, exact intersected page coverage, and a continuation until all scalars are delivered. No stream cap is raised.

## Fixed check scope

1. Existing `bun test test/unit/attachment-contract.test.ts`.
2. Existing `bun test test/native/attachment-protocol.test.ts`; compile the real Swift codec and fixture driver with warnings as errors.
3. Owned isolated SQLite projection tests here: actual select/seal/prepare/publish/error/discard/recover transitions, update projection, strict ready/bound metadata, rejected late completion.
4. One `bun run typecheck` after fixes. Report unrelated errors without suppression.
5. Separate bounded local mutation checks, fresh seed, actual source changes, control success and zero survivors. At least 20% of new cases watch mutations.

Every command uses clean environment, the existing heavy wrapper and its shared slots, a bounded tracked monitor, and per-command pre/post fseventsd, large Node/Bun RSS, memory/swap and disk observations. Exit codes and raw sanitized output are preserved. Native and Store harnesses close children/connections before moving only their owned temp roots to macOS Trash.

Reuse unchanged Store 30-pass and native baseline evidence. Do not run the full suite. Do not modify historical evidence. HTTP/WS, parser/OCR, selector, UI, sandbox and actual model semantics remain T6/T4/T3/T7/T8/T11 obligations.
