# Release preparation scope

This is a local, uncommitted preparation. It authorizes no external release action.

- Owned checkout: `~/Developer/zigmini-release-prep-52ea26a7`.
- Remote main: `46f57dd257c4451fbc4f2d9f4022501e20798032`.
- Remote dev: `288e1f8c03e22b1cc5265cc8d05974b42035ba8c`.
- Source tree: `45960109e9630e331fb935fc99b951f432b11989`.
- Dev parents: `bc724db581ddd2c7827c7dcd5f7bc4dabaa7bf99` and `4b7384b64c5b3406a65cf4ee8300a8c57194bdf5`.
- Remote refs were checked once with `git ls-remote`, then fetched without changing the shared checkout.
- npm registry latest is `0.8.0-beta.6`. Published 0.8.0 versions are beta.2 through beta.6.
- GitHub releases and local/remote tags allocate beta.1 through beta.6.
- Proposed next unused version: `0.8.0-beta.7`; Android versionCode: `26` (current `25`).
- Recheck allocation immediately before a later authorized version commit. No version is published or tagged here.

## Components and write ownership

1. Inventory lane: read actual main..dev; write only `inventory.md` here.
2. Evidence lane: read existing final evidence and installer/manifest paths; write only `evidence.md` here.
3. Documentation lane: edit paired README, manual, operator, second-Mac and Android documentation as needed; create `docs/releases/0.8.0-beta.7.md` and `.ko.md`; write `documentation.md` here. Do not edit CHANGELOG, patch notes, metadata or code.
4. Lead: package/Android metadata, CHANGELOG, patch notes, source/ref checks, bounded validation and final handoff.
5. Verification lane: after the first three lanes, cross-check their reports and documentation; write only `lane-review.md` here.

## Hard boundaries

- Exclude diagnostic reporting and its receiver until the server is ready. Do not merge `0c52c7cb836dd2d8b2b09df3510a6bb5d675c8ce` or receiver `7baadb5128398f58a3422ec8c63a35332ea72720`.
- Existing integrated DEX scanner fixes remain included.
- Diagram display improvement 180 remains planned. Per-request rules currently contain ASD writing principles only. Add no diagram rule or functionality.
- Command 2 assigns improvement 180 to `0.9.0-beta.1`, still not started. Only its planned version is recorded in patch notes. Current beta.7/Android 26 preparation remains unchanged; implementation starts as a separate main-owned task after the current actual release.
- Preserve bugs 184 and 185 and all failed-run evidence.
- No commit, remote push, PR, tag, release, npm publish, CI invocation, production update, engine replacement, server change or phone installation.
- No further live-provider tests. All four TPS reservations are consumed.
- Preserve engine candidates .6/.7/.8; do not rebuild or allocate a candidate.
- Use `~` for home paths. Do not read private scanner lists or unrelated raw incident logs. Use only existing fixed security checks; never loosen rules.

## Validation planned before edits

- Reuse typecheck, 2,432 unit and 132 contract passes on the unchanged integrated implementation.
- Reuse Android 522 passes and one pre-existing live-only skip; no phone claim.
- Reuse mutation seed 2748977175: 103/103 bundles, zero survivors, bundle timeouts or unrun bundles. Distinguish individual timeout kills.
- Read final-review, final-gate-matrix, final-test-all, final-mutation, candidate8/package, candidate8/parent-resolution and live-provider/attempt-4 under the committed turn-stats-183 evidence.
- Check exact source/manifest bindings and actual installer selection without changing compatibility.
- Run existing package/release metadata regression tests and fixed submitted-file security checks for this preparation delta. Use a fixed existing scanner for any untracked deliverable.
- Do not rerun the entire unchanged implementation suite or mutation run.
- Final tagged clean-SHA release-pack, APK/tarball checks, CI, publication, installed update and phone installation remain later actions.
- Heavy commands use shared heavy slots, explicit time bounds and a completion monitor. Inspect resources before/after and clean owned processes/temporary fixtures.
