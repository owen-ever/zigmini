## Release 0.8.0-beta.7

Android versionName `0.8.0-beta.7`, versionCode `26`; combined engine
`5.1.35-zgw.8`. This PR publishes the complete dev delta from main
`46f57dd257c4451fbc4f2d9f4022501e20798032`.

### Included

- Message security holds and send/drop decisions (165).
- English/Korean setup, global OMO/login guidance and web QR flow
  (169/174; fixes171/172;168 diagnostic hints only).
- Android work-status gateway switch (173).
- Shared per-gateway app notification levels (175).
- Separate base and per-request ASD writing rules (181).
- Provider-local compaction, context/intent/input preservation, blocking/manual
  notices and silent idle application; app prompt surface (177).
- Exact-answer turn statistics in web and Android (183).
- Independent DEX scanner corrections without weakening security rules
  (167/178), package scanner dependencies and associated test/documentation work.
- Test-only corrections182/187-195 and migration guard135; not new features.

### Excluded and limits

Diagnostic reporting and its receiver await a prepared server. Diagram180 and
diagram request rules remain unimplemented;180 is planned for0.9.0-beta.1.
Known184/185, setup168 root cause and notification166 remain open.
Numeric live TPS was not observed: the authorized real query419/512 tokens
took488.209ms, so TPS was omitted while time/cache matched. Numeric UI data
was synthetic. Android isolation used AppModel interceptors, not two concurrent
servers. No phone installation. The earlier steering-timeout cause is unknown.

### Checks and one-release CI exception

The operator explicitly authorized this beta.7 to replace mandatory GitHub CI
with local checks; no Actions spend or standing workflow-policy change.
The `[skip ci]` head/merge messages implement that exception. Skipped CI is not
reported as passing.

Unchanged-source proof is reused: typecheck,2432unit,132contract, Android522pass
with1pre-existing live-only skip,103mutation bundles with no survivors or
bundle timeouts (seed2748977175). Eight individual timeout kills are separate.
Preparation metadata37tests and fixed security checks passed; source identity
and updated doc/metadata checks (41 pass) are recorded in the local receipts.
Tracked-file/package checks have passed on the new input; the final report
corrections receive the same fixed file gate. New-commit/tag history checks
follow before the corresponding remote publication and are recorded separately.
Both the original preparation review and subsequent
publication-specific review are retained with their limits.

Final packaging is after this PR's merge and new tag, using the existing
release-pack on its clean exact SHA. Signed APK/tarball security, file list,
size, hash and engine-manifest checks must pass before npm publication.
Their results and the actual merge SHA are recorded in the GitHub Pre-release
and same-SHA local pack receipt. This PR does not claim them in advance.

### Authorization boundary

Authorized: version/dev/PR/merge/tag, signed packaging, npm latest and GitHub
Pre-release with APK. Not authorized: installed gateway/engine update, restart,
main-session replacement, phone installation, diagnostic/diagram work,
server changes or further model calls.

Release notes: `docs/releases/0.8.0-beta.7.md` and `.ko.md`.
Source release record: `CHANGELOG.md`, dated2026-10-23 KST.
