# Blocker: task6 candidate changes on first RPC launch

Status: BLOCKED. No manual candidate or installed-engine edit was made.
Do not accept this lane as proof against the original immutable artifact.

## Observed identities

| Object | Task6 receipt | Runtime observation |
| --- | --- | --- |
| Complete candidate SHA256 | `bda5d536432ccecccdf5c44205932f70daf9685f4cfecd896cd2a0835c50510d` | `4bdfdbd56d6869a38555941baadda336120e19920d5b14797f23a2a6722a2792` |
| Complete candidate files | 28592 | 28593 |
| Complete candidate bytes | 459066951 | 459067443 |
| Launcher graph SHA256 | `9f1e259c4e6a2118dedca3c1f9a6729f627b1e5896aee3b5385e1279f9490df6` | `5f968bc0cae2824f4fcdbbfb0bcb43c9d6f403ff6b25122dcd6920d380c432eb` |
| Launcher graph nodes / edges | 1745 / 5915 | 1745 / 5915 |
| Manifest SHA256 | `0d5edba12fd9db942eff4d1b3dc7f0aee587e2c18447201efa25eae0dc60c949` | unchanged |
| Manifest final file checks | 61 | 61 match |

The manifest does not cover the additional launcher preparation below.
The broader candidate and launcher identities do cover it, and do not match.

## Exact source path

Under the candidate's `node_modules`:

- `omo-ai/bin/lib/engine-prepare.js:11-15` calls prepareRpcStreamErrors.
- `omo-ai/bin/lib/engine-prepare.js:17-18` writes `.omo-engine-prepared`.
- `omo-ai/bin/lib/engine-prepare.js:46-51` performs both actions on an
  unstamped engine before launching it.
- `omo-ai/bin/lib/rpc-stream-errors.js:25-36` rewrites
  `@code-yeongyu/senpi/dist/modes/rpc/rpc-mode.js`.

The RPC serializer changes from a direct JSON.stringify to a guarded serializer
that catches errors, schedules shutdown and emits invalid_stream_event.
The guard is 485 bytes longer. The new engine preparation stamp is 7 bytes:
the upstream version plus a newline. This accounts for the complete 492-byte
increase. No patch-chain file changed and no package install occurred here.
The added stamp SHA256 is
`83aa6840ad8641f6b3ab309e67415d4d337c37ecd9a8f274a2adc24ed3eb00d4`.

RPC source SHA256:

- Pristine task6 input: `b1a3df9eb15ce89a95e5290f03e14e449e2bf505685eaac766a6a0ffec68ae01`,
  13512 bytes.
- Actual runtime candidate: `494819cbf9978d0635dd1d4630ec45c8f00c3ddaf98658dd1b8d1ffabf15beb6`,
  13997 bytes.

The task6 manifest does not list this RPC source, so the successful 61-file
manifest check cannot establish immutable launcher identity.

## Reproduction and scope

The supplied candidate's --version smoke did not prepare the engine. The actual
contract harness starts the supplied executable in RPC mode through the normal
bridge. Its launcher then invokes ensureEnginePrepared on first use.

The actual test commands and exits are recorded in commands.md. Reuse the
existing provenance helpers without writing to the candidate:

```sh
bun -e 'import { treeIdentity, launcherIdentity } from "./test/fixtures/engine-compaction-package-provenance.ts"; const c=process.env.CANDIDATE; if(!c) throw new Error("candidate_required"); console.log(treeIdentity(c)); const g=await launcherIdentity(c); console.log({nodes:g.nodeCount,edges:g.edgeCount,sha256:g.sha256});'
```

CANDIDATE is `/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6`.
The helpers were executed in the native eval kernel and returned the values
above. No source was extracted or evaluated in place of the real runtime.

Parent must decide how to prepare and attest the shippable candidate before
further immutable-artifact proof. This lane does not remove the stamp, undo the
guard, alter packaging, reissue revision 6 or substitute a new expected hash.
The candidate remains available for parent inspection.

This is expected upstream first-launch behavior for an unstamped package.
The launcher comments explicitly describe the preparation fallback when
postinstall did not run. It is not evidence that the compaction patches
corrupted the candidate. The blocker is that task6 attested the unprepared
tree, while task7 necessarily executed the newly prepared tree.
Parent accepted ownership of this packaging/provenance follow-up and directed
this lane to stop testing. No candidate restoration or rebuild was attempted.

## Other open failures, not hidden by this blocker

- The unchanged automatic continuity contract and native child ownership
  contract failed with:
  `prompt: Context remains above the compaction threshold because compaction did not complete`.
  Their append_user_message repetition is not a valid semantic recall fixture.
  This lane did not edit those out-of-scope contracts or weaken their checks.
- The tightened gateway failure contract timed out waiting specifically for a
  failed session.compaction notice. It no longer permits completed fallback.
- The production overflow scenario timed out waiting for hard_limit_trigger
  after the turn settled. Its actual route still needs separate diagnosis;
  this is not a passing overflow gate.
- Later added request-rule assertions and anchored fake summary output have not
  received a clean final complete runtime run. Earlier partial passes must not
  be promoted to current-source lane completion.
