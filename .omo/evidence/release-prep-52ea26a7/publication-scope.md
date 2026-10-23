# Beta.7 publication continuation

Command 3 supersedes only the earlier prohibition on the expressly authorized
publication actions. Decision `849f3fff-16e4-4ceb-b58c-54dd5967d994`, submission
`bdab5448-748f-424d-849b-0579417d4fde`: publish through npm and GitHub prerelease,
and use local checks instead of GitHub CI for this beta.7 only.

- Date: 2026-10-23 KST.
- Version: `0.8.0-beta.7`, Android26, engine `5.1.35-zgw.8`.
- Rechecked remote dev `288e1f8c03e22b1cc5265cc8d05974b42035ba8c` and main
  `46f57dd257c4451fbc4f2d9f4022501e20798032`, unchanged.
- All10 product/documentation blobs in the original source.json still match.
- Official npm latest remains beta.6; beta.7 is absent. GitHub releases and
  local/remote tags allocate through beta.6. No existing beta.7 release PR
  or publication is observed.
- Authenticated GitHub and npm identities are `owen-ever`.
- Original preparation records remain historical and unmodified.

## Authorized sequence and evidence

Version commit -> latest-dev integration and normal push -> dev/main PR ->
GitHub merge commit -> new tag -> clean same-SHA canonical release-pack ->
fixed artifact checks -> npm latest -> GitHub prerelease with same-SHA APK ->
remote identities and cleanup.

Use `[skip ci]` on this release's head/integration/merge messages to avoid
push/pull_request workflow runs under the one-release authorization. No workflow
or repository-wide setting changes. A skipped CI is not a passing CI.
The repository has one workflow with push(main), pull_request(main) and manual
triggers. No manual run is invoked.

Reuse unchanged implementation/Android/mutation evidence after exact source
comparison. Run existing doc-link and package/metadata checks for changed
release inputs and fixed tracked-file/history checks for new content/commits.
Canonical release-pack is mandatory after the clean tagged SHA exists.
Keep final artifact/SHA evidence outside the frozen tagged tree; do not amend
or move the tag to add results.

## Parallel phase

- Documentation lane: edit only `docs/releases/0.8.0-beta.7.md` and `.ko.md`;
  write publication-docs.md in this folder.
- Evidence lane: read existing proof and code; write publication-matrix.md only.
- Lead: CHANGELOG, patch notes, release orchestration, fixed checks, artifacts.
- Verification lane after both producers: read current release delta and
  their reports; return its verdict without edits.

The next phase is packaging/publication once source checks pass. No producer
may perform commits, remote actions, heavy tests, installs or provider calls.

## Still forbidden

Installed gateway update, engine current replacement, restart/main rotation,
phone installation, diagnostic/diagram implementation, NAS/DNS/server changes,
extra model calls, paid CI/resources, force-push or tag reuse.
Diagram180 stays unimplemented, planned for `0.9.0-beta.1` after this publication.
Use only fixed security commands and unchanged rules/allowlists.
Use `~` for home paths; never inspect or report secret contents.
