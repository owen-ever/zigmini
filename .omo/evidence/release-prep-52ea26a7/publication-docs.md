# Publication docs lane (beta.7)

Date: 2026-10-23 KST. Scope: publication-scope.md, documentation lane.

## Changed files
- docs/releases/0.8.0-beta.7.md
- docs/releases/0.8.0-beta.7.ko.md

## Changes (both languages, same meaning)
1. Title: removed "(prepared, not published)" / "(준비됨, 발행 안 함)".
2. Status: "release record prepared before publication"; npm and GitHub prerelease publication authorized for 2026-10-23 KST; the file does not confirm tag, artifacts or publication.
3. Publication date: 2026-10-23 KST (authorized).
4. Engine line: "This release record doesn't replace any installed engine."
5. Section "Before publication" renamed "Verification for this release" / "이번 릴리스의 확인". First paragraph (reused typecheck, 2,432 unit, 132 contract, Android 522 + 1 skip, 103 mutation bundles; real-provider time/cache and sub-500 ms TPS omission; synthetic numeric UI capture) kept unchanged.
6. Old "remain unexecuted ... Earlier CI exceptions do not apply" paragraph replaced by: beta.7-only local checks instead of GitHub CI, `[skip ci]`, skipped CI is not passing CI, reuse of unchanged runtime proof by exact source match, doc-link/package/metadata/tracked-file/history checks for changed inputs, exception not carried to later releases; tagged source cannot hold its own final SHA, actual receipt attached to GitHub prerelease and kept separately; no installed gateway update or phone installation authorized.

## Unchanged
Feature wording, compatibility, Excluded (diagnostics, diagram), known problems 184/185/168/166, steering timeout text. Original preparation evidence files not touched.

## Not asserted
No artifact, CI, tag or publication success is claimed.

The parent subsequently made the artifact-receipt tense explicit:
"will accompany" / "확인한 뒤". The earlier numbered change summary describes
the lane's first edit, not an assertion that the future receipt already exists.

## Tool note
No apply_patch tool exists in this session. Release notes were edited with the exact-replacement edit tool; this file was created with `git apply` of a new-file patch (worktree only, no index or commit).
