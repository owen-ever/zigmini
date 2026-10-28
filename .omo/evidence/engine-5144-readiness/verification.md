# Engine 5.1.44 readiness: frozen local evidence

## Outcome and boundaries

Local behavior checks pass. Integration and update readiness do not pass:
the authoritative full remote-history security check still has 14,922 findings,
and exact-source candidate CI and integration/update permissions remain outstanding.
The 14,922 total counts rule findings, including overlapping rules/list entries
at the same value and location. It is not a count of unique locations or secrets.
No commit, dev merge/push, PR, tag, publication, installed-engine change, gateway
restart/update, phone installation or real-provider test occurred.
The normal index of the isolated checkout is staged for security coverage only.

Source baseline is remote dev `55fd077a29e5084f84123f5c6cd498918d93a984`.
The owned checkout is `~/Developer/zigmini-engine-5144-readiness`, branch
`fix/engine-5144-readiness`.
The installed engine is still `5.1.35-zgw.8`; the candidate is `5.1.44-zgw`.
The gateway version remains `0.8.0-beta.7`; Android versionCode is unchanged.

## QA and gate matrix

| Scenario / gate | Exact check | Observed | Result / artifact |
| --- | --- | --- | --- |
| Baseline real notification and reload | `bun test test/unit/omo-status-notify.test.ts test/contract/omo-plugin.contract.test.ts test/contract/session-reload.contract.test.ts`, explicit owned `.8` copy | 12 passed, 0 failed; exit 0 | PASS, `baseline-notify-reload.log` |
| Candidate original and patched bytes | Existing `installStock`, `buildPatched`, `verifyHashes` APIs | Stock 5.1.44 / Senpi 2026.10.21-3; 62 original and 62 patched hashes matched | PASS, `installer-candidate.log` |
| Candidate real installer surface | Existing `smokeEngine` API with isolated home | RPC handshake, session and extension probe completed; post-smoke 62 hashes matched | PASS, `installer-candidate.log` |
| Actual candidate compaction modules, including failed/aborted/stale/remote outcomes | `bun test test/unit/engine-compaction-preservation.test.ts`, actual candidate source root, old idle patch disabled | 87 passed, 0 failed; exit 0; 47 unique module hashes independently matched | PASS, `candidate-dist-compaction-attempt3.log` and its JSON directory |
| Final typecheck and unit invocation | `bun run test:all` | Typecheck passed; unit 2433 passed / 1 failed; exit 1 | FAIL only at full-history security, `candidate-full-suite-attempt2.log` |
| Full actual candidate RPC contracts | Separate `bun run test:contract`, explicit owned candidate executable | 132 passed, 0 failed; exit 0, including versions/notification/reload | PASS, `candidate-contract-suite.log`; does not revise the failed full invocation |
| Source mutation | `bun run test:mutation engine-adapter engine-install engine-revision omo-status-notify` | Fresh seed 2344381302; 16+16+14+1 mutants killed; 0 survivors; exit 0 | PASS, `final-mutation.log`, `mutation/*.json` |
| Package inclusion | Existing `packDryRun` / `findPackViolations`, explicit candidate input inventory | 213 files, 6,445,447 compressed bytes; manifest, three patches and compat present; no violations; exit 0 | PASS, `candidate-package.log`; dry run, not a published artifact |
| Submitted-file and package security including final evidence | Existing tracked-file and npm/APK-source canonical tests, normal staged index, actual private list | 2 passed, 0 failed; exit 0; 5438 indexed files at the input freeze | PASS, `submitted-security-final.log`; full-history failure is separate |
| Package and APK-source security | Existing canonical unit check | Passed | PASS, `candidate-full-suite-attempt2.log`; no new APK built or installed |
| Full remote-history security | Existing Git-object test against unfiltered mirror and actual configured list | 149 refs / 173 remote rows; remote acquisition stable and exact; 14922 findings | FAIL, `security-history-initial.log`, `remote-ref-input.json`, `security-history-result.md` |
| Independent final review | One read-only reviewer after the code/evidence freeze, including command 2's prose delta | Local implementation/evidence APPROVE; overall readiness REJECT for history security and missing CI; no new code blocker | `review.md`; final review-file security check remains |
| Exact-source candidate CI | Existing CI policy | Not run; no CI execution permission | PENDING, not replaced by beta.7's exception |

## Candidate identity

The source manifest SHA-256 remains
`e2c1480f3e8a004b9005721f8edfd1f267301bb786b9cf280c689631f4be89c8`.
The three patch files preserve the original 11 behaviors / 62 bindings.
After runtime checks, these owned candidate file hashes matched the original preflight:

| Candidate file | SHA-256 |
| --- | --- |
| `package.json` | `8ef07806d87f2ffdbe0c9ccb625676446c8949f56f345c1441e4f4d5e16c0bfa` |
| `bun.lock` | `c9237ee886f734a32c329e43786b84f1292a1bae6cde0b5f0d561c9905535a40` |
| `node_modules/omo-ai/bin/omo.js` | `4fe9e5f483f32af8980459fb621f0194883b3475ddae45bff7770bd32484a88f` |

No new candidate label was allocated. No existing candidate was overwritten.
The original preflight source, lab, failures, review and engine bytes remain intact.

## Failures and execution deviations retained

- Original preflight full runs remain baseline 131/1 and candidate 129/3 at the
  contract stage. Later targeted success never rewrites those totals.
- The first actual-dist run lacked the newer `session-entry-file.js` dependency.
  The second could not resolve the new public package export used by remote
  compaction. Both logs and JSON outputs remain. The fixture now reads the real
  dependencies; assertions and candidate bytes were not changed.
- The first combined run inherited a submission index into temporary Git
  repositories and was stopped after three pre-push fixture failures.
  `full-suite-environment-failure.md` records why it is not a completed pass.
  The second complete invocation removed that environment variable.
- The first tracked-file logging attempt failed in the shell/Perl filter.
  The successful corrected attempt and the failed attempt are distinguished.
- The initial history log needed path/account-display redaction. Its original
  and sanitized hashes are recorded; failure data and source identities remain.
- A planning child wrote one new report in the shared checkout. The lead moved
  only that owned file to this checkout. Pre-existing shared files were untouched.
- The candidate-input child lacked apply_patch and used edit/write plus byte-exact
  copies. This procedural deviation is recorded in its report. The lead checked
  the resulting hashes; no extra source or engine changes were accepted.
- Complete `git diff HEAD --check` reports whitespace inside immutable preflight
  patch bytes and original assertion logs. Source/docs outside those files pass.
  No candidate byte, original failure or warning policy was changed to hide it.

## Coverage limits and handoff

Synthetic providers and the real RPC/installer surfaces were used. The SDK-refusal
adapter boundary inside the compaction harness still supplies synthetic outcomes.
No live provider reliability, source-map regeneration, long-running production
stability or fix for the earlier installed-engine summary incident is claimed.
No browser QA was needed: no UI code changed.

Paired README/operator docs, patch guidance, CHANGELOG Unreleased and bugs 200/201
were updated. Diagram180, later ASD wording, UI185/199, paused notification196/197,
diagnostics and beta.7 post-publication docs were not imported.
Command 2 additionally updates existing open bug 80 and one Unreleased note only:
the 2026-10-23 Android reference-drag symptoms are user-reported and not reproduced,
horizontal gesture ownership/vertical locking are future requirements, and cause,
current phone version, implementer and target version are not established.
The 2026-10-14 evidence remains explicitly historical. No Android code or tests changed.

The earlier local-rewrite-first proposal in `history-decision-plan.md` is withdrawn.
Command 4 attributes the captured full-input findings to PR-only history using
the one authorized heads/tags isolation experiment and native Git reachability.
The current deliverable is the unsent `github-support-request-draft.md` for main
to inspect before any external-action permission. Exact integration, CI policy, release version,
publication and installed update actions require later concrete permissions.
Do not declare the overall request complete while these gates remain open.

Evidence-input tree before the final supplemental scan:
`77d14c1b71d52c93070b989e8785f1c9f02ff10d` (Git tree, not a commit).
The scanner, rules, allowlist, registered hashes and actual private-list hash
still matched `security-history-initial.log` at that scan.
This final report update and the later review report are documentation-only
evidence additions and require the planned last evidence-file check.

Command 2's final documentation input also passed the canonical tracked-file
and npm/APK-source checks: 2 passed / 0 failed, exit 0, at tree
`c793d4e10489fcb944ba044603a0ee90c93c9454` (not a commit).
See `command2-submitted-security.log`.
The reviewer completed before the review receipt existed, so its statement that
the final review receipt still needs a supplemental scan is correct.
