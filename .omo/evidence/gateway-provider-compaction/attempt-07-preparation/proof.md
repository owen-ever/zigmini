# Reproducible first-launch preparation

The task6 packaging receipt identifies the as-built candidate. Normal OMO launcher startup then performs its upstream preparation before the first RPC process. This was absent from the `--version` smoke and is now explicitly linked to the runtime identity.

No compaction patch, manifest, installed engine, version or existing candidate was changed by this proof. A second disposable root was built from the same read-only pristine tree with the existing `buildPatched` function. Its complete as-built identity exactly matched the task6 receipt. The original candidate was only read.

## Result

| Stage | Complete SHA256 |
| --- | --- |
| Fresh as-built candidate | `bda5d536432ccecccdf5c44205932f70daf9685f4cfecd896cd2a0835c50510d` |
| Fresh candidate after exact upstream preparation | `4bdfdbd56d6869a38555941baadda336120e19920d5b14797f23a2a6722a2792` |
| Existing candidate already exercised through RPC | `4bdfdbd56d6869a38555941baadda336120e19920d5b14797f23a2a6722a2792` |

The prepared launcher graph is `5f968bc0cae2824f4fcdbbfb0bcb43c9d6f403ff6b25122dcd6920d380c432eb`, still 1745 nodes and 5915 edges. All 61 manifest final hashes match in both prepared copies. Repeating `ensureEnginePrepared` changes no byte. No provider request was made.

Upstream `omo-ai/bin/lib/launcher.js:130-139` calls `preparePluginLaunchSpec`, then `ensureEnginePrepared`. The latter calls `prepareInstalledEngine` and writes the version stamp. `rpc-stream-errors.js:25-36` adds the existing upstream serialization error guard to `senpi/dist/modes/rpc/rpc-mode.js`, increasing it by 485 bytes. The engine stamp adds 7 bytes. This accounts for the observed 492-byte increase and one extra file.

The old as-built receipt remains valid and is not overwritten. Runtime evidence must cite this prepared identity in addition to the manifest and patch-chain identity. Earlier UI runs invoked the same normal launcher and used this prepared tree; their compaction files did not change. No screenshots or passing same-input tests need to be rerun solely for this provenance correction.

## Reproduction

Executed once under the shared `omo-check` slot, in a scrubbed environment. A bounded native monitor recorded exit 0 and the JSON in `proof.json`.

1. Copy `/tmp/zgw-request-rules-d7b6cc2e/5.1.35` into an owned temporary root, preserving symbolic links.
2. Call existing `buildPatched("5.1.35", ownedRoot)`.
3. Call existing `treeIdentity(candidate)` and require the original task6 digest.
4. Import the new copy's `omo-ai/bin/lib/engine-prepare.js`.
5. Call its existing `preparePluginLaunchSpec`, `prepareInstalledEngine` and `writeEnginePreparedStamp` with version `5.1.35`, exactly as the normal launcher does.
6. Require complete tree equality with the already-running candidate, all 61 final manifest hashes, and the prepared launcher graph.
7. Call `ensureEnginePrepared` again and require unchanged complete identity.

The existing repository helpers in `test/fixtures/engine-compaction-package-provenance.ts` supplied all tree and graph calculations. No custom replacement scanner or new runtime preparation implementation was introduced.

This closes the provenance concern only. The runtime lane's functional failures remain open and are not converted to passes by this result.

Cleanup: the proof command exited 0. No runtime, provider SDK, server or browser was started. The owned temporary pristine and duplicate candidate root were removed after the successful comparison. The original task6 candidate remains for task7.
