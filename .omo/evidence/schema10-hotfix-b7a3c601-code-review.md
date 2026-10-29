# Code review: schema10 hotfix (st_01a185da)

Scope: `git diff --cached 8ed0a791` + `git diff` in ~/Developer/zigmini-hotfix-b7a3c601 (branch fix/schema10-hotfix-b7a3c601).
Read-only review. No tests were rerun; the claimed tsc, unit, contract, and packaged-update results were not re-verified here.
The JS eval toolkit was not available, so `currentAttemptDir` could not be read. This report uses the `.omo/evidence/<goal>-code-review.md` fallback.

Skill-perspective check: no skill loader was available, so the documented `remove-ai-slops` and `programming` criteria from the prompt were applied by hand. No tautological or deletion-only tests were found, and no needless parsing was added to production code. The two notes below are LOW/MEDIUM.

## CRITICAL
None.

## HIGH
None.

## MEDIUM
1. `host/omo-bridge/bridge.ts:241-244` (bug 220 escape): there is no regression test. No test under test/ covers `deliver` escaping (grep for escape/multibyte/1002 finds nothing). The behaviour is correct:
   - The regex has no `u` flag, so it walks UTF-16 code units. A surrogate pair becomes two `\uD8xx\uDCxx` escapes, which JSON.parse turns back into the same character.
   - Lone surrogates are also kept.
   - Valid JSON never has non-ASCII outside strings, and no non-ASCII character can follow a lone backslash, so the rewrite cannot change parsed values.

   But nothing protects this behaviour. Minimal fix: one guard test that sends a large Korean+emoji line through `deliver` (or the bridge contract) and checks that the frame is ASCII-only and JSON.parse-equal to the input.
2. `host/omo-bridge/bridge.ts:244,248-256`: the escape grows the wire size. Hangul goes from 3 bytes to 6, and astral characters from 4 bytes to 12. `bytes` is measured after escaping, so the 8 MB `MAX_BYTES` frontend queue and backpressure limit now trip at about half the Korean text volume they did before. A large Korean history or handoff frame that fit before can now end in `gateway_frontend_backpressure`. This does not block the hotfix, but it is a behaviour change. Note it in docs/patch-notes-next.md bug 220, or measure `bytes` on the unescaped line.

## LOW
1. `src/engine/rpc-socket.ts:15-28`: if the auth module path is not found, the code silently falls back to a raw `createConnection`. Security still holds, because an auth-requiring engine rejects the raw connection. The path calculation (`realpath(.bin/omo)` -> 3x dirname) matches the real layout `node_modules/omo-ai/bin/omo.js`. But if the layout changes, the result is an unclear `omo_requester_disconnected` instead of an auth error. Optional: log once when the fallback is used with an engine version that is expected to have auth.
2. `src/update/handoff-system.ts:134` / `src/engine/schema-guard.ts:199` vs `host/omo-bridge/bridge.ts:39,44`: `attemptRefusal` requires `saved.engine === record.engine`.
   - When `ZGW_OMO_BIN` is set, the bridge records `engine: null`, but the record carries a folder name.
   - When `record.engine === null` (no `omo/current`), the bridge records `basename(current)` and the record has null.
   - In both cases the refusal is never matched, and the handoff waits for `BRIDGE_START_WAIT_MS` and fails with NOT_UP. It still fails safely (untouched rollback), just slowly and with a less exact cause. The first case only happens in tests, and the second cannot happen in production. No fix required.
3. `test/fixtures/schema-update-environment.ts:23`: it prints `SCHEMA_ENV` with HOME and the env key names (no values) when run as main. This is a test fixture used by the contract test, not leftover debug logging in production code. OK.
4. `test/contract/model-thinking.contract.test.ts`: the expectation changed from `remembered` to a literal `"medium"`. This is justified by native senpi#3819 behaviour and documented inline. The contract test was adapted, not weakened. The other contract edits were checked and are also adaptations:
   - entries prefix + lifecycle-only tail
   - lifecycle revision +1
   - auxiliary race that asserts `entered`

   Each still asserts the same invariant, or a stricter one.

## Checked and found correct
- **Refusal ordering:** nothing is installed or changed before a refusal.
  - `precheck` (`src/update/request.ts:96-97`) refuses `schema_incompatible` before busy, consent, or any install, and neither `force` nor `confirmSchema` bypasses it.
  - `installEngine` (`src/engine/install.ts:326-336`) checks the pin before `installStock`. It checks the built candidate before license, smoke, and link selection.
  - The handoff `preflight` (`src/update/handoff.ts:118-119`) runs before `writeRegistry` or `startBridge`.
- **Helper fallback:** `src/update/helper.ts:149-156` sends only `engine_schema_incompatible` StepErrors to `untouchedRollback`. That rollback reinstalls the previous tgz and restores the engine link and consent, with no restart. Other errors keep the full rollback.
- **Bridge upstream migration to net.Socket:**
  - Write backpressure is handled: `upstreamBlocked` is set when `write()` returns false and cleared on `drain`.
  - `outBytes` accounting is kept, and the maintenance idle check now includes `upstreamBlocked`.
  - `fail()` is idempotent (`if (link.failure) return`), so the double close/error is harmless.
  - `destroy()` on fail is right for a failed link.
- **Smoke:** frames are queued until the authenticated upstream connects. An auth failure rejects the handshake, which is already awaited by then, and nothing falls back to a raw connection.
- **runtime-compat patch:** graceful `socket.end` on handoff park, and `cwd` passed to the auxiliary compaction request. Both are minimal.
- **check.ts:** `passed` stays the functional result. An `incompatible` host blocks `--accept`/`--nightly` apply; `unverified` does not, as designed.
- **Personal data in tracked files:** none of the added lines (staged evidence JSON included) contain `/Users/`, the user name, or the email.
- **Leftover diagnostics:** none in production code. The new `console.log` lines are in test fixtures and mutation runners only.
- **Worktree state:** the only unstaged change is a one-line comment rewording in bridge.ts. The untracked files are three mutation evidence JSONs under `.omo/evidence/mutation/`. Stage or drop them on purpose.

## Verdict
No blocking findings. codeQualityStatus: WATCH (medium items 1-2). recommendation: APPROVE.
