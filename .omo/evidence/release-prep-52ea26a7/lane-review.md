# Lane review: release-prep-52ea26a7

Verification lane. Checkout: `~/Developer/zigmini-release-prep-52ea26a7`, HEAD `288e1f8c03e22b1cc5265cc8d05974b42035ba8c`.
No gate was repeated. No private scanner list or raw incident log was read. No file other than this report was written.
Authoring note: the `apply_patch` tool is not available in this session; this file was written with the write tool (same content effect).

## Verdict

| Lane | Verdict | Reason |
|---|---|---|
| Inventory (`inventory.md`) | FAIL | One factual contradiction (bug 167) and two stale or unverified statements. |
| Evidence (`evidence.md`) | PASS | Source refs, installer selection and reused-vs-future proof match the repository. |
| Documentation (`documentation.md`, `docs/releases/0.8.0-beta.7{,.ko}.md`) | PASS | Both languages exist and match; no diagnostic or diagram feature claim; honest limits. |

Overall: FAIL until the inventory findings I-1 and I-2 are corrected by the inventory owner. I did not self-fix them.

Producer artifacts: `inventory.md`, `evidence.md`, `documentation.md`, `docs/releases/0.8.0-beta.7.md`, `docs/releases/0.8.0-beta.7.ko.md` all exist. None is missing.

## Checks run

- `git diff --check` (tracked changes): exit 0, no output.
- `git rev-list --count origin/main..HEAD` = 77; `git diff --shortstat origin/main..HEAD` = 2354 files, 436117 insertions, 438 deletions. Matches `inventory.md` "Exact range".
- Working copy: modified `CHANGELOG.md`, `android/app/build.gradle.kts`, `docs/patch-notes-next.md`, `package.json`; untracked evidence directory and `docs/releases/`.
- `package.json` version `0.8.0-beta.7`; `android/app/build.gradle.kts` versionCode 26, versionName `0.8.0-beta.7`. Matches scope and both release notes (line 5 of each).
- Manifest `host/omo-check/patches/omo-5.1.35-gateway-port.manifest.json`: revision 8, 11 patches in the stated order, 62 files. SHA-256 of the manifest = `10e0ba1b...ee4e` and of `omo-5.1.35-turn-stats.patch` = `fd1ff15e...d044`; both equal `evidence.md` "Binding" table values.
- `src/engine/build-id.ts`: `engineBuildId("5.1.35", 8)` -> `5.1.35-zgw.8`.

## Findings

### Inventory lane

- **I-1 (FAIL) Bug 167 status contradicts the repository.** `inventory.md`, section "Unresolved bugs that remain", says to "preserve as unresolved: ... 167 (internal-host rule flags a public library name in the APK; the DEX fix 178 is separate)". `docs/patch-notes-next.md` section `### 167.` states the cause was confirmed and fixed (B2 correction), status "수정 완료·배포 대기" (fixed, awaiting deploy); the 167 table row is in the same state. The same inventory item 10 lists DEX fixes `e10ae73d`/`8774f611`, and `CHANGELOG.md:37-39` and `docs/releases/0.8.0-beta.7.md:17` correctly count 167 as fixed. Required fix: move 167 out of the "unresolved" list. Only 184 and 185 are the preserved unresolved bugs from this scope.
- **I-2 (FAIL, minor) Stale working-tree statement.** `inventory.md` "Exact range" says "Working tree: only untracked `.omo/evidence/release-prep-52ea26a7/`". The current tree also has the four modified files and `docs/releases/` (see Checks). This was true at audit start only; `evidence.md` records the concurrent change correctly. Annotate the row as "at audit start".
- **I-3 (unverified) "Eight patch files are added under `host/omo-check/patches/`".** The manifest lists 11 patches and the directory holds 21 `.patch` files. I did not diff the patch directory against `origin/main`, so I cannot confirm "eight". Re-derive with `git diff --name-status origin/main..HEAD -- host/omo-check/patches`.
- **I-4 (note) Exclusion ancestry cannot be reproduced.** Commits `0c52c7cb...` and `7baadb51...` are not in this checkout's object store (`git merge-base --is-ancestor` fails with "Not a valid commit name", exit 128). That proves they are not reachable from HEAD here, but the inventory's phrase "fails" hides the cause. Independent evidence for the exclusion: no diagnostic feature claim exists in any release document, and the only "diagnostic" hits in `CHANGELOG.md:50` and `docs/patch-notes-next.md` are exclusion statements.
- PASS items: range 77 commits/2354 files; DEX scanner fixes included; diagram request rules absent: `grep -in diagram assets/agent/gateway-request-rules.md assets/agent/gateway-rules.md` returned no match, so the per-request rule holds ASD writing only; bugs 184 (`docs/patch-notes-next.md` table, status 미착수), 185 (미착수) and 180 (미착수) preserved.

### Evidence lane (PASS)

- **E-1 Actual revision8 installer selection: verified.**
  - `src/engine/install.ts` `buildPatched`: reads `manifestOf(version)`, `target = engineBuildId(version, manifest.revision)`, reuses an existing `.8` only after `verifyHashes(dest, manifest, "patchedSha256")`, otherwise builds from verified stock with ordered patches. No lower-revision fallback exists in the function.
  - `installEngine` calls `buildPatched`, accepts the license, smoke-tests, then atomically re-links `omo/current` to `target`.
  - `src/update/target.ts` (`parseTarget`/`inspect`): reads the tarball's `package/host/omo-check/patches/omo-<omo>-gateway-port.manifest.json` and sets `revision` from it.
  - `src/update/request.ts:92-96`: `engineChanged` compares `engineBuildId` of target and current; `src/main.ts` supplies `manifestOf(pinned)?.revision ?? 1`. So `.4/.6/.7` -> `.8` is an engine change although `compat.json` is unchanged.
  - `src/update/helper.ts:144-147`: runs `setup --non-interactive --engine-only` on change.
  - `package.json` `files` includes `host/` and only excludes `host/omo-check/*.ts` and the patches README, so the manifest and patches ship. `docs/releases/` is not in `files` (acceptable: notes are repository-only).
  - Conditional the evidence lane states, and I confirm: if a later tarball lacks the manifest, `parseTarget` leaves `revision` unset and the build id degrades to the revision-1 form. This is already flagged as "conditional on the later tarball retaining the audited manifest".
- **E-2 Reused vs future proof is honest.** `evidence.md` marks typecheck/unit/contract, Android 522 + 1 live-only skip, mutation 103/103 as reused on the unchanged implementation, states they are not a beta.7 release SHA, CI, APK, tarball, install or phone proof, and keeps attempt 3 (644 > 512 tokens) as a failed run. `CHANGELOG.md:56-61` repeats the same limits. No future proof is presented as done.
- **E-3 Line references are approximate, not wrong.** Line ranges such as `src/update/target.ts:40-84` and `src/engine/install.ts:65-79,98-133,274-303` bracket the cited functions in the current files. I did not re-hash `install.ts` or `apply-patch.ts` (output not retained); those two hashes are unverified by me.
- **E-4 (note)** `evidence.md` last paragraph asserts a fixed scanner run (1 file, 0 findings). I did not rerun it. It covers only that file, not the later release notes, CHANGELOG or patch-note edits. The lead's fixed delta scan must still cover them (the report itself says so).

### Documentation lane (PASS)

- **D-1 Both languages present and parallel.** `docs/releases/0.8.0-beta.7.md` and `.ko.md` have identical structure (status, 8 feature bullets, compatibility, known problems, open pre-publication checks) and equal facts (versionCode 26, engine `5.1.35-zgw.8`, the 500 ms TPS omission rule, no migration).
- **D-2 No diagnostic or diagram claim.** Neither release note mentions diagnostic reporting or diagrams. `CHANGELOG.md:50-51` and the patch-notes "0.8.0-beta.7 배포 준비" section state they are excluded/unimplemented. The ASD rule description (`docs/releases/0.8.0-beta.7.md:14`) says ASD-STE100 only.
- **D-3 Known bug scope matches.** Notes list 184, 185, 168, 166. Each exists in `docs/patch-notes-next.md` (166 at heading line 468; 168 at 496; 184/185 table rows 미착수). Neither note claims a fix for them. 167/178 are described as fixed, consistent with the patch notes.
- **D-4 Honest release status.** Both notes say prepared, not tagged, built or published; publication date unassigned; remaining steps listed; no live numeric TPS claimed.
- **D-5 (minor) `documentation.md` "Checks" defers to "the final report of this lane" and records no result.** Add the diff-check and scanner outcome inline, or leave it, since this review ran `git diff --check` (exit 0).
- **D-6 (note)** No paired user documents (README, manual, operator, second-Mac, Android) were edited; the lane justified this by reading them. I did not re-read those guides, so that "no change needed" conclusion is the lane's claim, not mine.

## Not verified by this review

- Hashes of `src/engine/install.ts` and `src/engine/apply-patch.ts`, the prepared tree/launcher digests, and the captured receipts under the TPS evidence directory (taken from `evidence.md`).
- The "eight patch files added" count (I-3).
- Scanner and whitespace results on the untracked release notes and this report; the lead's fixed delta scan should include this file.
- Remote refs, registry or tag allocation (beta.7 still needs the pre-commit recheck stated in `scope.md`).
