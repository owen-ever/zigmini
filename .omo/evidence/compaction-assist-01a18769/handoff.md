# Gateway compaction recovery assistance

Date: 2026-10-29 (KST).
Base: `57b967512c1ce953f49481833a65d8c28ffa3143`.
Branch: `fix/compaction-assist-01a18769`.
Worktree: `~/Developer/zigmini-gateway-wt/compaction-assist-01a18769`.
Changes are uncommitted. No merge, push, release or production change occurred.

## Delivered changes

1. Keep each user prompt admission held until RPC settlement or session
   retirement. The release callback is idempotent. Retirement releases only
   prompt admissions, not voice admissions. A late acknowledgement from the old
   session cannot release a newer admission.
2. Redact complete private-key blocks before normalizing or truncating provider
   errors. Truncated errors without an END marker also lose the remaining key
   body. Other security detectors still process the resulting diagnostic.
3. Write compaction failure diagnostics using cached model identities. Missing
   cache entries become `unknown`; logging issues no additional engine RPC.

Source: `src/hub.ts`.
Regression guards and mutation sentinels extend the existing
`compaction-deadlock` and `compaction-failure-log` suites.
Release notes: `CHANGELOG.md`; existing bug records 223 and 224 in
`docs/patch-notes-next.md`.

## Verification

- Initial regression run before the fixes: 23 passed, 3 failed. Failures prove
  pending admission can rotate, PEM body leaks, and logging queries metadata.
- Independent re-review found the first admission fix could leave the old RPC
  holding a fresh session. The added retirement guard failed before the
  idempotent-release fix with `turn_running`.
- Final focused run: typecheck passed; 154 tests passed, zero failed across
  `compaction-deadlock.test.ts`, `compaction-failure-log.test.ts`, `hub.test.ts`.
- Independent reviewer `st_01a18770`: APPROVE for the final gateway-source
  delta, before the later model-isolation assertion update. The reviewer did not
  claim to run the test suites.
- Failure-log mutations: seed `295975801`, 16/16 killed, zero survivors.
  The required private-key-block bypass was killed by its behavioral guard.
  One different mutant was killed by the existing 10-second child supervisor.
  Sanitizer and logging code did not change after this run.
- Initial admission mutations: seed `159250845`, 16/16 killed. These results
  precede the retirement follow-up and do not substitute for its final run.
- Admission mutation seed `1422407652` killed 15/16. The surviving pre-existing
  fresh-session guard mutation changed `!threadId || rotating` to `&&`.
  A deterministic guard now delivers compaction failures during manual rotation
  and proves only that rotation owns retirement. No exclusion was added.
- Final admission mutation seed `745279802`: 16/16 killed, zero survivors.
  Admission bypass, retirement-release deletion and the previously surviving
  concurrent-retirement mutation are mandatory samples and were all killed.
- After the additional guard, both focused suites passed 28/28.
- Full `test:all`: TypeScript passed, then 2,823 unit tests passed and one
  failed across 170 files (210.63 seconds). `TEST_ALL_EXIT=1`.
  The failure is the default all-ref Git-object privacy gate, not a behavioral
  test. It reports eight existing findings: two each under `private-term` and
  `private-list`, and four under `credential-assignment`.
  The three reported blobs are:
  - `docs/patch-notes-next.md`, `f20dcfb26e9a81db0d0524776cdcb136cbacf0a2:135`;
  - `docs/patch-notes-next.md`, `e3e223450c1ca723bd8b08c59f1e2259b884d14a:134`;
  - `test/fixtures/request-rules-provider-mock.ts`,
    `982bc44a9e455bf82364b858c8e643098adb655e:155,171,173,178`.
  This assistance made no commits, and these committed blobs are not products
  of the working-tree changes. No refs, history or exclusions were changed.
- The tracked-file privacy gate passed. An explicit scan of all 12 proposed
  files, including untracked handoff and mutation evidence, found zero matches.
  After the contract correction and final documentation, the explicit scan of
  all 13 proposed files also found zero matches.
- The full real-engine contract suite ran separately: 163 passed, one failed,
  one existing live-old packaged-update test skipped, across 53 files
  (401.06 seconds). `CONTRACT_EXIT=1`.
  Its only failure was `omo-plugin.contract.test.ts:77`, which still expected
  the old two-field `zgw.set_model` response. The preceding engine change had
  added `current`, `pending`, and `applied`; the related model-thinking contract
  already asserted them. A focused pre-fix run reproduced the exact extra-field
  mismatch (zero passed, one failed).
  The isolation test now asserts all five fields with exact equality and keeps
  its session/default-model/history assertions. Post-fix: TypeScript passed and
  all 10 tests in that contract file passed (7.71 seconds).
  Previously passing contract files were not rerun for this assertion-only
  correction. The full-gate failure above remains a recorded failure, not
  relabelled as a passing run.

Commands use `bun run heavy test` or `bun run heavy mutation`.
The full gate uses a clean environment retaining HOME, USER, LOGNAME and PATH,
with TMPDIR=/tmp and the isolated engine candidate:
`/tmp/zgw-compaction-recovery-a2a758aa-engine-dc2B96/release/omo/5.1.48-zgw.3/node_modules/.bin/omo`.
Git-object privacy coverage remains the repository default, not a narrowed
mirror. If the unit gate fails, the command runs the contract suite separately
and preserves the original nonzero test:all result.

The completed checks do not clear the existing all-ref privacy findings.
Integration remains blocked by that gate; this verified local support patch is
ready for the existing worker to inspect and apply. No tests, refs or history
were weakened to clear it.

The first full run was stopped after the reviewer identified the retirement
race. It is not a passing verification result.
LSP was unavailable to this session; the repository TypeScript compiler passed.

## Integration

The existing worker owns engine follow-up E and the integration branch.
Apply only this worktree's diff from the stated base after examining any newer
changes. No authorization to merge or deploy is implied by this handoff.
The bridge acknowledged the final handoff to the existing worker. That is
delivery evidence, not a claim that the worker applied or committed the diff.

## Separate account-routing finding

Installed engine revision 2 pre-resolves a summary API key and then forwards it
to `ModelRuntime.stream`, whose credential-rotation gate rejects requests with
an explicit API key. A synthetic, credential-free probe confirmed that exact
mechanism without sending a provider request. It does not identify the actual
account used by the incident.

Probe and investigation:
`~/Developer/zigmini-compaction-assist-01a18769/`.
The engine worker received the evidence. This gateway diff does not change
account selection or shared account pins.
