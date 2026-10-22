# candidate8 packaging verification

Verdict: **NEEDS_FIX** (one parent-owned item, no packaging defect found). All packaging claims below were independently confirmed. This is phase verification only, NOT final full-feature approval.

## Open item
- `test/unit/engine-request-rules.test.ts:19` still has `expect(manifest.revision).toBe(7)` (grep line: `19:	expect(manifest.revision).toBe(7);`). The shipping manifest is revision 8, so that test will fail until the parent changes it to 8. The handoff already names this as a parent action. No run of that test is in the evidence; I did not run it.

## Independently confirmed (read-only, my own hashing)
- Manifest SHA-256 `10e0ba1b5358611c5224ed95827820f370b183febd97a05a43be2dfa5888ee4e`. revision 8, 11 patches, 62 file bindings. candidate.json embeds an identical manifest value.
- Previous manifest (git MERGE_HEAD bc724db581dd...): revision 7, 10 patches, 61 files, SHA-256 `03d28eece123677f0043c81454c0715d7b55685de384589bcec800d89d5f3c76`. Patch list of revision 8 starts with the same 10 names in the same order. Binding diff: only `.../dist/core/extensions/builtin/tps.js` added; 0 removed; 0 of the 61 old bindings changed (original or patched hash).
- Ten prior patch files: SHA-256 of working-tree files equal the MERGE_HEAD blobs; mismatches: 0. Current hashes equal the table in package.md for all 11 (including turn-stats `fd1ff15e...342d044`). turn-stats appears 1 time in the patch list (appended once, last).
- TPS binding: original `c1a22d25...bb08f65`, patched `c72d5191...551509`. Installed .8 tps.js hash: `c72d51910bf8e61452cc11d57702075be96d3b5e51c00c30678eb499f2551509`. Installed .7 tps.js hash: `c1a22d2520e84f136aa91a770eb49bd42cfbcce57864bfa263e491f45bb08f65` (stock bytes, as expected for revision 7).
- Actual installed files: all 62 patched hashes in /tmp/zgw-tps-4e82ccb4/omo/5.1.35-zgw.8 match the manifest (0 mismatches). All 61 non-TPS bindings also match in read-only /tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.7 (0 mismatches).
- Authored files: README `dda563e4...c309f3` and guards `3b6c2db0...a98bf` match candidate.json.
- Evidence file hashes match package.md: candidate.json `b22e3102...12668c`, as-built-launcher.json `7422e59c...4008b2`, prepared-launcher.json `23841f8b...72d42`, source-packet.json `0fb29a39...fadf1ad`, commands.json `4cfc6899...342d9`.
- Launcher receipts: both list executable node_modules/omo-ai/bin/omo.js, cli node_modules/@code-yeongyu/senpi/dist/cli.js, same resolver hash b99f4ea5..., 1745 nodes, 5915 edges; graph digests as-built `69c3e168...00e61f` and prepared `384684cb...e74961`, as claimed. The tree identities (d4089ff7..., a11509af...) were NOT recomputed (no full hash tree, by scope); they are taken from candidate.json/package.md.
- Exit evidence in commands.json: BUILD8_EXIT=0, PACKAGE8_TEST_EXIT=0 (96 pass, 0 fail), PACKAGE8_TYPECHECK_EXIT=0, SMOKE8_EXIT=0, PACKAGE8_CLEANUP_EXIT=0. I read these; I did not rerun build, tests, typecheck or smoke.
- `git diff --check` on packaging paths (host/omo-check/patches, guards file): exit 0, no output. Whole-tree `git diff --check` exit: 0.

## Remaining limits
- Prepared-vs-as-built tree identity, the two-file .7/.8 diff, and the first-RPC preparation hashes were not recomputed; evidence only.
- No full test:all, mutation, security check, native/live, provider or browser verification; none is claimed here.
- The merge is still uncommitted; HEAD f8f1dde4 is revision 5, so MERGE_HEAD was the revision-7 baseline.
