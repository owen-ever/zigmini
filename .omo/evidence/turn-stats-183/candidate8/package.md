# Immutable combined TPS candidate 5.1.35-zgw.8

## Result and bounded handoff

Candidate exists at `/tmp/zgw-tps-4e82ccb4/omo/5.1.35-zgw.8`.
The existing installer built eleven ordered patches from verified pristine files.
All 62 manifest bindings match actual installed files after first-RPC preparation.
The four requested focused suites passed 96 tests with zero failures. Genuine
`bun run typecheck` and the isolated installer smoke exited 0.
Owned packaging runtime resources are removed. No process or monitor remains pending.

**Parent action outside this node's allowlist:**
`test/unit/engine-request-rules.test.ts:19` still expects shipping revision 7.
Change that numeric expectation to 8 and run its affected test in parent scope.
This file was read, not edited or included in the 96-test focused run.
This is a known stale assertion, not a recorded test failure. The package artifact
is ready for the dependent read-only verifier; final integration is not claimed.

This document was written last, after candidate preparation, command completion,
source provenance assembly, and owned-runtime cleanup.

## Source and ownership

- Workspace: `~/Developer/zigmini-tps-4e82ccb4`.
- Branch: `feat/turn-stats-4e82ccb4`.
- TPS HEAD: `f8f1dde4c29ff44f375527f989dc87e74ec0f124`.
- Resolved uncommitted MERGE_HEAD: `bc724db581ddd2c7827c7dcd5f7bc4dabaa7bf99`.
- The merge remains uncommitted. This node did not stage files, commit, switch
  branches, edit merge state, or revert concurrent parent changes.
- Only the following three source files and this candidate8 evidence subtree changed.

| Authored source | Complete file SHA-256 |
| --- | --- |
| `host/omo-check/patches/omo-5.1.35-gateway-port.manifest.json` | `10e0ba1b5358611c5224ed95827820f370b183febd97a05a43be2dfa5888ee4e` |
| `host/omo-check/patches/README.md` | `dda563e401f3af060118b780977e19e28e7503535c0848e834623daea0c309f3` |
| `test/unit/engine-compaction-package.guards.ts` | `3b6c2db0bb94964865effc4e59f8773107cfb97c18af600e6b1bb23b036a98bf` |

`source-packet.json` contains all three complete file contents and their hashes.
README exceeded the read window; lines 762-814 were read separately and assembled.
The assembled content hash equals the actual complete README bytes.
No TPS patch or compaction patch was edited. The existing sparse compaction
fixture remains revision 7 because it tests only its five compaction patches.
The shipping-manifest guard now checks that receipt plus the TPS binding.
Generic revision/install fixtures require no current-manifest numeric changes.
The source hashes of the existing installer, applier, provenance helpers, package
fixture, receipts, and all four focused test files are in `candidate.json`.

## Manifest and complete patch replay

- Manifest: `host/omo-check/patches/omo-5.1.35-gateway-port.manifest.json`.
- Manifest SHA-256: `10e0ba1b5358611c5224ed95827820f370b183febd97a05a43be2dfa5888ee4e`.
- Revision: 8. Patch count: 11. Full-file binding count: 62.
- All ten revision7 patches, all their intermediate inputs/outputs, and all
  61 revision7 bindings are unchanged. The previous manifest SHA-256 is
  `03d28eece123677f0043c81454c0715d7b55685de384589bcec800d89d5f3c76`.
- Existing `fullChain` replay verified complete pristine files and every final
  output. `candidate.json` records every stage input/output hash, the complete
  manifest, and each actual installed file hash. These are not sparse-fixture claims.

| Ordered patch | SHA-256 |
| --- | --- |
| `omo-5.1.35-gateway-port.patch` | `4cd9925af40d940ef47a239af3058c2eeb6a6bf019a7cce115c9dc7a77a6b94a` |
| `omo-5.1.35-image-replay.patch` | `93a307040e1b7a53dac614642dcf53b2a55865ce273bb8494e63f7bf4d2a1a5a` |
| `omo-5.1.35-question-capability.patch` | `79af8e96678fb544c1ea66ddf13f563e1b061f1d6276993a06f48d13f1e5e4e2` |
| `omo-5.1.35-phantom-attach.patch` | `21424b08031c9b1024ab392e7c259b316cace4349ec31a496e823aafd98ff6a4` |
| `omo-5.1.35-request-rules.patch` | `9ed4923c6e71cac914be7d06d313d6e992f1bf6fadef5a9ed81d9e18948d9256` |
| `omo-5.1.35-compaction-model.patch` | `9277d3d8bfb59a56f4c39e84cf68a66cb058309dfe0007fd3ff347858d38cdcd` |
| `omo-5.1.35-compaction-refusal.patch` | `a9e6ee6c0f49faf195995d988948d9455fb218a52a369c64ab082db704328dae` |
| `omo-5.1.35-compaction-preservation.patch` | `c1b0c9c41e9387bab3ec1224f2be080d59d9b0c05c231e05104691416a700b9e` |
| `omo-5.1.35-compaction-intent.patch` | `0a17c01c7333b41d13724611f378cd8a1793c118e4a7a67b91ad37f01605c679` |
| `omo-5.1.35-compaction-idle.patch` | `26ffafeae6e81a0e51382c96ba532efd9f7b90cb1f2b4b9135d44b2285e1afa8` |
| `omo-5.1.35-turn-stats.patch` | `fd1ff15e02777fc4af7cc7d3501bb54984a4cb53cd5d400ee8156ce75342d044` |

The sole appended binding is
`node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/tps.js`:

- Original: `c1a22d2520e84f136aa91a770eb49bd42cfbcce57864bfa263e491f45bb08f65`.
- Patched and installed: `c72d51910bf8e61452cc11d57702075be96d3b5e51c00c30678eb499f2551509`.

## Reservation, pristine source, and preservation

The reserved .8 output did not exist before build. The command checked absence
again immediately before invoking `buildPatched`. No existing candidate was
replaced. An owned stock clone was removed in the builder's finally block.
No network install or upstream version lookup was needed.

| Preserved input | Before and after tree SHA-256 |
| --- | --- |
| `/tmp/zgw-request-rules-d7b6cc2e/5.1.35` | `18b5029557448ae35174344b52d5e289e9731c723a7f523b94b7ba90fb54b704` |
| `/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.7` | `1fd985e3a533e94fa0b368b498fafc581db138fe5b2f43a62d5c49e3cb208eba` |

All 61 actual revision7 installed bindings also matched before packaging.
The complete prepared .7/.8 comparison found exactly two changed files:
`tps.js` and the generated `ZIGMINI-MODIFIED.md` file list.
No other prepared-package contents differed. Production current's link target
is unchanged. No previous revision directory or production installation was written.

## As-built and exact prepared identities

The existing `treeIdentity` binds recursive sorted paths, entry types, modes,
link targets, and every regular-file hash without following symlinks.
The existing `launcherIdentity` resolves the actual local unbundled CLI,
then binds its relative literal import/worker graph and resolved pi dependencies.
Other bare dependencies remain external graph edges; the complete tree identity
still binds their installed bytes. No bundled CLI or outside-package launcher
was selected.

| Identity | As-built | Prepared |
| --- | --- | --- |
| Complete tree SHA-256 | `d4089ff7d97392ed3290cac08ba4b71c685435b2d317e01f46fe863fec083636` | `a11509af9c3ea4da56e23de4b905bd3cffe5bc7d58ab811e0bb32c6b058e98ed` |
| Launcher graph SHA-256 | `69c3e168f0542f85923eec500ea3615b3454d54900305f6b11a897d9d500e61f` | `384684cb0533c28d765aed1e06d192fce249fdb9f885f06d8048605be0e74961` |
| Regular files | 28592 | 28593 |
| Links | 13 | 13 |
| Regular-file bytes | 459070270 | 459070762 |
| Graph nodes / edges | 1745 / 5915 | 1745 / 5915 |

Executable: `node_modules/omo-ai/bin/omo.js`.
Resolved CLI: `node_modules/@code-yeongyu/senpi/dist/cli.js`.
Full graph nodes and edges are in `as-built-launcher.json` and
`prepared-launcher.json`; graph digests serialize `{nodes,edges}` and differ
from the evidence files' whole-document hashes.

The first actual isolated RPC launch invoked unchanged upstream preparation.
Its two exact changes are:

| File | Before SHA-256 | Prepared SHA-256 |
| --- | --- | --- |
| `node_modules/@code-yeongyu/senpi/dist/modes/rpc/rpc-mode.js` | `b1a3df9eb15ce89a95e5290f03e14e449e2bf505685eaac766a6a0ffec68ae01` | `494819cbf9978d0635dd1d4630ec45c8f00c3ddaf98658dd1b8d1ffabf15beb6` |
| `node_modules/@code-yeongyu/senpi/.omo-engine-prepared` | absent | `83aa6840ad8641f6b3ab309e67415d4d337c37ecd9a8f274a2adc24ed3eb00d4` |

The new stamp contains `5.1.35\n`. Preparation adds 492 bytes in total.
The installer smoke captures this expected upstream behavior separately from
as-built identity. All 62 authored manifest bindings still match afterward.
The prepared tree and prepared launcher above are the immutable handoff identity.
Do not rebuild or overwrite revision .8 for later changes.

## Commands and observed exit evidence

All heavy commands used `env -u ZIGMINI_HOME -u ZGW_HOME` and the existing
`bun run heavy omo-check|test --` wrapper. Inherited slot/bypass flags were
unset. Runtime homes, temporary directories, agent roots, and memory roots were
isolated. Shared caps were total 2, test 2, and omo-check 1.
Each of the three heavy runs used a bounded 600000 ms monitor.
Memory/disk were checked before heavy work; /tmp had 46 GiB available before
and after. No new runner file was created.

| Command / actual surface | Monitor or session | Observed result |
| --- | --- | --- |
| Existing `buildPatched`, complete `fullChain`, tree and launcher helpers | `mon_P89BRDDSYQMS2C3R` | `BUILD8_EXIT=0`; 11 patches, 62 files |
| `bun test test/unit/engine-compaction-package.test.ts test/unit/engine-revision.test.ts test/unit/engine-install.test.ts test/unit/engine-turn-stats.test.ts` | `mon_4562D58W4B4CPGAA` | 96 pass, 0 fail; `PACKAGE8_TEST_EXIT=0` |
| Genuine `bun run typecheck` (`tsc --noEmit`) | same test monitor | `PACKAGE8_TYPECHECK_EXIT=0` |
| Existing isolated `smokeEngine` | `mon_4TXDMPTNCC6K3HDG` | Handshake, session open, extension probe, close; `SMOKE8_EXIT=0` |
| Complete `diff -qr` of prepared .7 and .8 | `bash_6` | Expected diff exit 1, wrapper exit 0; only the two files above differ |
| `git --no-pager diff --check` and owned scratch cleanup | `bash_7` | Exit 0; `PACKAGE8_CLEANUP_EXIT=0` |

`commands.json` preserves exact replayable commands, observed exit codes,
raw decisive output, the complete focused-test output, bounds, and cleanup.
No build, test, or smoke failure occurred. Existing earlier failures and
revision7 evidence were retained unchanged.

LSP was attempted first. TS7 lacks `tsserver.js`; Biome is not installed.
No tooling was installed. Actual tsc typecheck supplied the required code check.
No full test:all, mutation, security/history, native propagation, or provider
execution is claimed by this package receipt.

## Code review and cleanup

The only edited TypeScript file has 80 pure LOC and owns the shipping package
contract guard. Boundary parsing stays at the existing fixture/manifest reads.
There is no new tagged variant branch, type escape, defensive layer, helper,
parameter list, destructive re-query, negative name, or log. Existing guards
exercise the combined machine-consumed manifest contract. No new test case was
added, so this node adds no mutation-case quota. The parent retains the planned
full integrated mutation gate.

The builder removed its owned stock clone. The existing smoke awaited engine
exit, stopped its server, closed sockets, and removed its .smoke scratch.
`/tmp/zgw-tps-package8-4e82ccb4` was removed after the tests and smoke finished.
All three finite monitors ended with exit 0. Candidate and evidence are retained.
No current link was created, provider called, account read, operational DB
opened, production service changed, or public version/tag/CI action performed.
No native/live, gateway, CHANGELOG, or parent-owned documentation file was edited.

## Evidence file identities

| Evidence file | Whole-file SHA-256 |
| --- | --- |
| `candidate.json` | `b22e3102b1e1bcf742ba32c1647e1ad84c0c044a21bbbec87275ae7fdd12668c` |
| `as-built-launcher.json` | `7422e59cb391145b917f45e5b3ed6efc81a72d0d78a371997cc0ddc9144008b2` |
| `prepared-launcher.json` | `23841f8b467fa42e296415a031619f77aa4e2ebf2f27983a952a666de6972d42` |
| `source-packet.json` | `0fb29a390cf27dd2d4ec220a86865bb6a92c2286df1192288c3d16124fadf1ad` |
| `commands.json` | `4cfc68995bb1f4e9ae6e91a31ffe1ead622226557eba30b79c32690ecc5342d9` |

The dependent verifier can check the installed candidate against this exact
manifest, complete prepared tree, launcher graph, and command receipts.
Parent owns the stale request-rules numeric expectation, native/live propagation,
final integrated gates, independent approval, commit, and dev integration.
