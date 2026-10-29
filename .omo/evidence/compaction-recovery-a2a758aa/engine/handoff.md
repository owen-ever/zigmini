# OMO 5.1.48-zgw.3 engine handoff

## 2026-10-29 automatic-OFF and account-routing follow-up

Implementation and guards:
`79bb09b7991a9c3edb9ed6811a42a88cd4ad8bbe`
(`fix(engine): honor automatic compaction off and summary credential rotation`).
Author and committer: owen-ever, requested GitHub noreply identity.
This SHA reference is the following documentation-only increment.

Use this candidate instead of the earlier dc2B96 candidate:

`/tmp/zgw-compaction-recovery-a2a758aa-autooff-mebclJ/release/omo/5.1.48-zgw.3`

Executable: the candidate's `node_modules/.bin/omo`.
The build remains revision 3; no compatibility pin or production engine changed.
Manifest SHA-256:
`07e4348410f0e089a958a17baf61b0d9b3f4bad19bf5bc99bc77734fa5f4d0d9`.
`auto-off-candidate-hashes.json` binds the observed 67 targets and five patches.

The new investigation is `e-investigation.md`. It separates observed log
events from inferred incident attribution and records exact rev2 source lines.
The bypass is the context reduction lifecycle's unconditional threshold
ceiling, not a logged turn-start threshold trigger. OFF/parked providers now
use the hard request budget. Hard-limit recovery appends an existing
resume-slice checkpoint and preserves pending input without a summary call.
Manual compact still works while OFF.

The additional account defect is confirmed. Both extension and core-default
summaries previously forwarded a resolved token that disabled the normal pool.
They now let the runtime resolve a healthy slot when rotation is admitted.
The synthetic spent/usable-slot guards evaluate the real runtime and pool
bodies. Explicit runtime keys remain pinned. Actual incident login identities
remain unknown; no account store or provider was accessed.

Final required tests: 126 pass / 0 fail in manifest replay, and 126 pass / 0 fail
against the new candidate. `node_modules/.bin/tsc --noEmit` passed.
The existing tracked-file security gate passed (1 pass / 0 fail, zero findings);
staged evidence was included. The staged whitespace check passed.
Read-only pre-fix rev3 and rev2: selected ten guards, 3 pass / 7 fail each.
Fresh mutation seed `482782088`: 10/10 killed, zero survivors and exclusions.
Both the final seed and earlier `1122550971` (9/10, missing positive start guard
subsequently added) remain in `auto-off-mutation/`.

No push, merge, activation, restart, gateway change or paid/subscription request.
Independent review was unavailable: the harness rejected a nested reviewer.
The parent must not interpret the passing local tests as review approval.

The earlier sections below describe the original revision 3 increment and
retain its earlier candidate/evidence provenance.

## Commits and scope

- Implementation: `c5e3e92091fe4a66ed42231bb65a909ca2ca283f` (`fix(engine): add 5.1.48 revision 3 compaction recovery`).
- Base: `73d32b9f`.
- This handoff is the following documentation-only commit on `fix/compaction-recovery-a2a758aa-engine`.
- Author and committer: owen-ever, GitHub noreply identity requested by the parent. No co-author trailer.
- Only the assigned engine worktree and allowed paths changed. No push or merge.

## Behavior delivered

C1: summary quota and local-pool unavailability are stored outside speculative
jobs, keyed by stable session identity and selected provider/model. Invalidating
a generation or starting another turn does not release the block. A known future
deadline is retained; an unknown deadline uses a 30-minute local re-evaluation
park. The common speculative start checks availability before allocating its
generation. The selected model is checked again before authentication and
immediately before dispatch. Core-default selection and auth failures use the
same availability state. No probe request is created.

C2: ordinary 429 pacing, 5xx, and recognized network failures retain the existing
three-extra-attempt bounded retry behavior. Quota classification uses structured
quota/account-limit evidence or recognized ChatGPT-provider usage-limit text.
The mixed pool sentence does not become quota or auth.

C3: pending explicit switches first measure the target. A blocked summarizer is
not called. Existing `planResumeSlice` and `applyResumeSlice` append a checkpoint
with `recoveryOrigin: explicit-model-switch` and `originalLeafId`. Original
entries remain untouched. The target budget must pass before the durable model
entry and `model_changed`. Impossible suffixes keep the old model and return a
concrete budget error. Aborted, stale, and superseded attempts do not trigger
slice recovery. The pending path also clears the old manual fallback window.

C4: `zgw.set_model` returns actual `current`, `pending`, and `applied` state.
Legacy top-level `provider/modelId` describe current, never requested, identity.
A lazy engine context getter reads the actual session, not an extension snapshot.
A direct probe of the base bridge returned requested while current was old and
the request was pending. The new bridge returned old current, requested pending,
and `applied: false`. The probe evaluated the real base/current extension bodies
with the same synthetic session setter.

## Exact failure field contract

Every failed terminal projection passes through the session's common
`compaction_end` emission boundary. Success and abort behavior are retained.
The user-facing `errorMessage` for a failure is fixed:
`Compaction failed; previous context retained`.

`failure` contains only these fields:

| Field | Contract |
| --- | --- |
| `kind` | Existing invalid_model, auth_missing, auth_expired, quota, org_denied, model_unavailable, refused, timeout, incomplete, empty, context_budget, stale, provider; plus account_blocked. |
| `provider`, `model` | Actual selected summary model, including explicit overrides and core auth failures. Unknown identities are omitted at terminal projection rather than echoed. |
| `error` | Sanitized original direct provider error message, at most 512 characters. A failure without a provider message uses a generic engine diagnostic. |
| `inputTokens` | Finite nonnegative number. Final prepared-request estimate when available, otherwise selection estimate; non-request terminal defaults are zero. |
| `inputTokensSource` | estimate for engine sizing; provider only for explicit request-context usage (contextUsage.input). Initialized zero billing counters are not provider measurement. |
| `requestSent` | true for observed provider response evidence, including later stream exceptions; false for proven pre-dispatch auth/budget refusal or initial local account-pool refusal before SDK invocation; omitted when unknown. Never inferred from duration or calling a stream wrapper. |
| `retryAt` | Finite epoch milliseconds when known. Cached unavailable responses can expose the local re-evaluation deadline; it is not asserted to be a provider reset. |

The parent changed the diagnostic contract during the task. **Before:** fixed
sentences or withheld text. **After:** original cause wording, plan advice, and
retry hints survive, with sensitive values removed. The sanitizer removes bearer
and basic credentials, Authorization values, API-key/token assignments, sk keys,
JWTs (including short encoded headers), base64/hex runs of at least 24 characters
(including leading punctuation), private-key blocks, e-mail addresses, URL query
strings, and printed pool account labels/ids. Home folders normalize to `~` and
foreign macOS/Linux home prefixes normalize to `~/`. It reads no nested causes,
stacks, request/response objects, prompt, summary, or conversation fields.
Labelled body/content and stack suffixes in a direct diagnostic are excluded.

## Candidate and reproducible build

Final tested candidate:

`/tmp/zgw-compaction-recovery-a2a758aa-engine-dc2B96/release/omo/5.1.48-zgw.3`

Executable:

`/tmp/zgw-compaction-recovery-a2a758aa-engine-dc2B96/release/omo/5.1.48-zgw.3/node_modules/.bin/omo`

Pattern: `/tmp/zgw-compaction-recovery-a2a758aa-engine-*/release/omo/5.1.48-zgw.3`.
Manifest SHA-256: `ff6e25472795e9ea36d9d7f841b1cf03c0bfed4c3596b93d14d992232d272387`.
Observed changed-target hashes and ordered patch hashes: `candidate-hashes.json`.
The manifest binds 67 pristine/final targets and applies five ordered patches.
Earlier draft candidates remain only under the same work-owned temporary root;
use the final path above.

Build command (fresh work-owned root; same APIs and layout as the verified run):

```sh
cd "$HOME/Developer/zigmini-gateway-wt/compaction-recovery-a2a758aa-engine"
export BUILD_ROOT="$(mktemp -d /tmp/zgw-compaction-recovery-a2a758aa-engine-XXXXXX)"
mkdir -p "$BUILD_ROOT/home"
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy omo-check -- \
  env HOME="$BUILD_ROOT/home" OMO_DIR="$BUILD_ROOT/release/omo" bun -e '
    const { installStock, buildPatched } = await import("./src/engine/install.ts");
    await installStock("5.1.48", process.env.OMO_DIR);
    console.log(buildPatched("5.1.48", process.env.OMO_DIR));
  '
export CANDIDATE="$BUILD_ROOT/release/omo/5.1.48-zgw.3"
export ZGW_OMO_BIN="$CANDIDATE/node_modules/.bin/omo"
```

This calls neither `installEngine` nor the checker activation path. It does not
write production engine directories or links. Keep `ZGW_OMO_BIN` explicit.

## Tests and evidence

- New recovery guards: `test/unit/engine-5148-recovery.test.ts`, 14 guards. They replay the actual patch; actual-dist mode reads the installed candidate.
- Bridge state tests: `test/unit/model-control.test.ts`, 3 cases (applied, pending, unchanged).
- Real bridge contract: `test/contract/compaction-recovery.contract.test.ts`, 1 case. The real Claude pool refuses synthetic accounts; SDK calls stay zero. The smaller fake model applies with original history kept.
- New HTTP summary fixture modes: usage-limit and account-blocked. Pool-local refusal is proven at the real selector boundary, not mistaken for an HTTP 429.
- Revision 2: 1 pass / 13 fail. Quota dispatches 4 vs expected 1; pool dispatches 13 vs 1; core auth preparations 3 vs 1; blocked pending switch summary calls 1 vs 0.
- Final revision 3 actual-dist suite: 118 pass / 0 fail, including existing preservation and provenance tests.
- Required `bun x tsc --noEmit`: exit 0. The unavailable language server was not used to waive compiler errors.
- New contract: 1 pass / 0 fail in a clean environment.
- Final mutations: recovery seed 1211620496, 4/4 killed; provenance seed 1769334229, 4/4 killed; preservation seed 1443660155, 2/2 killed. Zero survivors and zero equivalent exclusions. Four of 18 new tests are mutation-watch guards (22.2%).
- `verification.md` records final results and diagnosed intermediate failures. `mutation/` retains original seeded before/after code and behavioral witnesses.

Actual-dist command:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env \
  ZGW_RECOVERY_SOURCE_ROOT="$CANDIDATE" \
  ZGW_COMPACTION_SOURCE_ROOT="$CANDIDATE" ZGW_COMPACTION_IDLE_BASELINE=1 \
  bun test test/unit/engine-5148-recovery.test.ts \
  test/unit/engine-5148-compaction.test.ts test/unit/engine-5148-provenance.test.ts \
  test/unit/model-control.test.ts
```

Contract command (clears inherited RPC bootstrap state):

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i \
  HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR=/tmp \
  ZGW_OMO_BIN="$ZGW_OMO_BIN" bun test test/contract/compaction-recovery.contract.test.ts
```

Fresh seeded mutation command:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env \
  ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/compaction-recovery-a2a758aa/engine/mutation" \
  bun run test:mutation engine-5148-recovery engine-5148-provenance engine-5148-compaction
```

## Not performed and integration notes

No requested engine behavior is deferred. Full repository test:all was not run;
verification was the requested engine unit/type/contract/mutation scope. The
existing `test/contract/model-thinking.contract.test.ts:43` exact assertion pins
the old two-field bridge response. That file is outside this lane's permitted
new-contract/shared-harness edits. The parent should update that stale assertion
to the actual-state response contract before a full integration suite. This note
is based on source inspection, not a claimed run of that legacy test.

No gateway/UI/Android changes, compat pin edit, production activation, restart,
release, push, or dev/main merge occurred. Candidate artifacts are intentionally
retained for the parent's integration. Tests clean their owned processes and
session directories. No independent reviewer was spawned: the harness rejected
nested delegation at its depth limit. No review approval is claimed.
