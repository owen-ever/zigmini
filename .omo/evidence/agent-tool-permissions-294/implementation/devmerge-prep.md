# 294 latest-dev merge preparation (task 83f99d33)

- Integ branch: `integ/agent-tool-permissions-294-devmerge`, worktree `~/Developer/zigmini-gateway-wt/integ-agent-tools-83f99d33` (hooksPath `.githooks`, `node_modules` symlinked to the exec worktree's).
- Unit branch merged into: `feat/agent-tool-permissions-294-83f99d33` at `3170daa52f0b0da3fd30b5e2d1adbaa3ab09d862`.
- origin/dev merged: `51eb628ec6647e0c7d604f9efdae534d3fdb122d` (merge base `653df59fe10d41c1071c5abb52723ef8eb0ff96c`).
- Not pushed. `dev` and `main` untouched.

## Conflicts and resolution

| File | Resolution |
| --- | --- |
| `CHANGELOG.md` | Unreleased keeps both: the 294 docs entry, then dev's bug 300, bug 304 and bugs 306-310 entries. |
| `docs/patch-notes-next.md` | Both kept: 294's bug 313, then dev's 310, 309, 308, 307, 306, 304. origin/dev uses numbers up to 310 and no 313, so 294 keeps bug 313 (no renumbering). |
| `host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json` | Revision 6, candidate `5.1.51-zgw.6`. Patches: revision 5's nine (ending `omo-5.1.51-memory-receipts.patch`), then `omo-5.1.51-agent-tool-authority.patch`. Files: union, 75 entries (this branch's 74 plus dev's `omo-ai/plugin/extensions/omo.js`). |
| `src/engine/compat.json` | Keeps `"capabilities": ["agent_tool_authority"]`; build is `5.1.51-zgw.6` from manifest revision 6. |
| `test/unit/engine-5151-terra.guards.ts` | Revision 6, Terra at `patches.at(-3)`, 75 files. |
| `host/omo-check/patches/README.md` | Revision 6 section updated for the merged manifest (ten patches, 75 files, new manifest SHA, both fixes in `zgw.6`), followed by dev's revision 5 section unchanged. |

Further changes the merge required (not textual conflicts):

- `test/unit/engine-5151-memory-receipts.guards.ts` (dev): pinned revision 5, `zgw.5` and memory receipts as the last patch. It now pins revision 6, `zgw.6` and `patches.at(-2)`.
- `test/contract/agent-tool-engine.contract.test.ts`, `agent-tool-resume.contract.test.ts`, `agent-tool-migration.contract.test.ts`, `test/fixtures/agent-tool-engine.ts`: these clone the installed `5.1.51-zgw.4` (which ends at the Terra patch) and applied only the authority patch. Under the merged manifest, `verifyHashes` failed with `engine_hash_mismatch:node_modules/omo-ai/plugin/extensions/omo.js`. They now apply every manifest patch after Terra, in order (memory receipts, then authority).

## Manifest hashes

Recomputed with the repository's own tooling (scratch script outside the repo, temp omo dir): `installStock("5.1.51")` from the npm registry (omo 5.1.51, senpi 2026.10.27-1), each manifest patch applied in order with `src/engine/apply-patch.ts`, and the sha256 of every listed file computed on both sides. All 75 original and patched hashes matched the merged manifest (no value changed), and no patched file was missing from the list. `buildPatched("5.1.51")` (`src/engine/install.ts`) then built `5.1.51-zgw.6` from stock with both hash sets verified.
Merged manifest SHA-256: `9599397d70814c79797d9763d53cbfdd536e001436b6157a16300bf5924e0e3a`.

## Verification (integ worktree)

- Disk: `df -g ~` showed 86 GB free (>= 15).
- `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun test test/unit/agent-tool-packaging.test.ts test/unit/engine-5151-terra.test.ts test/unit/engine-install.test.ts test/unit/package-shape.test.ts test/contract/agent-tool-engine.contract.test.ts test/contract/agent-tool-resume.contract.test.ts`
  - First run: 68 pass, 2 fail (both contract files, `engine_hash_mismatch` on `omo.js`; fixed as described above).
  - Final run: 79 pass, 0 fail, exit 0.
- `bun run typecheck`: exit 0.
- `zigmini scan <integ worktree> --scope all` (`~/.bun/bin/zigmini`): exit 0, 0 findings (baseline revision 4, verified). Run again on the final tree (harness edits and this file included): exit 0, 0 findings.
- `bun test test/contract/agent-tool-migration.contract.test.ts` (touched by the harness change; under `bun run heavy test`): 3 pass, 0 fail.
- `test/unit/engine-5151-memory-receipts.test.ts`: passes.

## Not resolved here (existing on the unit branch)

`test/unit/engine-5151-failover.test.ts` fails with `engine_5151_pristine_missing:@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/dispatch.js`. A detached checkout of the unit branch alone (`3170daa5`) fails the same way, so the merge did not cause it: the failover guard's fixture has no pristine source for the authority patch's new targets, and its patch-list pin does not include the authority patch. It will fail `test:all` until the 294 branch fixes it. `engine-5151-memory-receipts.test.ts` passes after the merge.
