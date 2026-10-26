# Diagram dev integration: commands 5 and 6

## Goal and authority

Integrate the existing diagram feature and the precise PR-root scope correction
into latest dev once, push normally, and verify remote SHA/tree and tracked state.
Command 6 forwards the explicit inbox approval for commits, dev merge and push.
No release/version/engine/production/phone changes are authorized.

## Inputs and preservation

- Actual-origin fresh clone: ~/Developer/zigmini-diagrams-dev-78cbbf36.
- Starting dev: 4097bb6ea79a824fada1b607c0edd37787314c18, including 203/204.
- Feature source: ~/Developer/zigmini-diagrams-78cbbf36 at 55fd077a.
  Preserve its five unrelated task-record deletions; do not stage or restore them.
- Preserve original evidence, rejected/repaired M20 records and full-history mirror.
- Keep the current request-rule ASD sentence covering all replies AND explanations
  and exactly one conditional diagram sentence.
- Compare beta.7 preparation's four document edits by hunk. Do not overwrite or
  import unrelated post-publication cleanup. Preserve the original files.

## Components and execution

The parent combines existing diagram files with current UI/manual changes.
A mass-ulw chain owns scanner source/tests, then policy documentation, then a real
typecheck. The scanner lane needs cross-object reachability reasoning (deep-low).
The document lane is writing; the compiler check is mechanical (quick).
Write scopes are disjoint from the parent. Each lane leaves a bounded handoff.
After the combined gates, one independent reviewer checks scope and UI integration.

## Fixed security contract

Exclude only refs/pull/1..19/head and refs/pull/1..19/merge roots/name checks.
Retain all branch heads, tags, newer PRs, other refs and HEAD/integration commits.
Traverse retained roots positively: an object shared with an excluded root stays
in scope if any retained root reaches it. Do not subtract shared history.
Keep detectors, private-list, hashes, allow entries and historical failure evidence.
Record included/excluded ref names/OIDs and exact source SHA without private values.

## Verification and evidence plan

| Target | Command / input | Pass criterion | Owner / evidence |
| --- | --- | --- | --- |
| Scope behavior | Deterministic real Git fixture guards through existing unit runner | Old-only roots excluded; branch/tag/new PR/new change/shared object detected | Scanner lane receipt |
| Scope mutation | Existing local source mutation runner, fresh seed, bounded candidates | At least 20% new cases actually execute; no unexplained survivor | Scanner lane receipt |
| Combined TypeScript/unit/contract | bun run test:all on current combined tree | exit 0; retain actual private list and USER/LOGNAME | Parent / gate receipt |
| Android | ./android/build.sh test with existing SDK | core/app tests and debug assemble exit 0 | Parent / Android receipt |
| Fresh local mutations | bun run test:mutation plus existing diagram delivery and Android guards | bounded runs; recorded fresh seeds; no unexplained survivors | Parent / mutation receipts |
| Changed rendering paths | Existing fake-provider real gateway on isolated ports/homes; desktop/mobile web and Android emulator | Diagram delivery/source/history preserved; 203/204 inbox/settings retained | Parent / screenshots and QA receipt |
| Proposed Git files | Existing fixed file scanner over all staged/new evidence and source; scoped Git-object gate over actual retained refs | 0 findings; private values never logged | Parent / scope inventory and scan receipt |
| Final review | One independent reviewer after parent actual QA | No unresolved scoped blocker | Reviewer / report |
| Delivery | Scoped commits, one dev merge, normal push, ls-remote and tree/status | remote SHA/tree matches verified integration; no tracked dirt | Parent / delivery receipt |

Unchanged-source diagram QA and prior independent review remain valid for unchanged
paths. Recheck only the render/integration inputs changed by latest dev. No paid
model calls. Use synthetic providers and data.

Heavy commands use env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy with one slot per
command. Caps: total 2, test 2, Android 1, mutation 1. Preserve USER/LOGNAME and the
real private-list path when using env -i. Use bounded monitors for long runs.
Observe memory/fseventsd/disk. Close owned browser tabs, emulator/ADB, gateways,
child engines, temp homes and watchers on every outcome. Preserve code/evidence.

## Observed gate failures and command 7 amendment

The full source sweep passed102/106 bundles; four bundles reported five survivors.
Android reported one security helper survivor. Original receipts are preserved.
Command7 authorizes only the observed test gaps206-208 and two exact equivalent
mutations, with no product changes. Three disjoint guard lanes (DEX, retry, web)
run in parallel then one compiler node consumes their reports. The web lane is
deep-low for cross-request state ordering; the two local boundary guards and
compiler step are quick. Parent owns the exact TS/Android equivalence proofs.
Replay original failing seeds, then fresh seeds for affected bundles. Preserve
102 successful unchanged source bundles, other Android bundles, type/unit/contract
and actual UI evidence. Run affected normal guards and final source/file security
checks. No full106 rerun or new UI cycle unless production inputs actually change.
