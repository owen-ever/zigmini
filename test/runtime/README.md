# Task7 isolated runtime verification

These tests require the separately patched OMO 5.0.1 candidate. They are not
part of `test:contract`, which also verifies the unchanged production pin.
The patch is an experimental verification artifact, not a production upgrade.
It does not change global settings, authentication, permission decisions, or
the `current` symlink.

## Recreate the candidate

Run from the repository root on macOS. Use a new destination, not an existing
installation or the retained `.omo/runtime/omo-5.0.1-task7` verification copy.
The manifest contains the exact SHA-256 values before and after patching.

```sh
set -eu
BASE="$HOME/.zigmini-gateway/omo/5.0.1"
COPY=".omo/runtime/omo-5.0.1-task7-reproduction"
test ! -e "$COPY"
mkdir -p "$(dirname "$COPY")"
cp -cR "$BASE" "$COPY"

check_runtime() {
  bun -e '
    const [root, phase] = Bun.argv.slice(2);
    const manifest = await Bun.file("test/runtime/omo-5.0.1-task7.json").json();
    for (const file of manifest.files) {
      const expected = file[phase + "Sha256"];
      if (expected === null) continue;
      const bytes = await Bun.file(root + "/" + file.path).arrayBuffer();
      const actual = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
      if (actual !== expected) throw new Error("runtime_hash_mismatch:" + file.path);
    }
    console.log("Runtime hashes match: " + phase);
  ' "$1" "$2"
}

check_runtime "$COPY" base
git apply --unidiff-zero --check --directory="$COPY" test/runtime/omo-5.0.1-task7.patch
git apply --unidiff-zero --directory="$COPY" test/runtime/omo-5.0.1-task7.patch
check_runtime "$COPY" patched
```

The patch deliberately selects the unbundled `dist/cli.js`; otherwise the
bundled launcher would bypass these changes. `omo-worker` selects worker mode
using the same candidate. The zero-context patch requires the exact base hashes
and `--unidiff-zero`, not a fuzzy application to another release.

## Verify

```sh
ZGW_OMO_BIN="$PWD/$COPY/node_modules/.bin/omo" \
  ZGW_TEST_EVIDENCE_DIR="$PWD/.omo/evidence/task7-reproduction/in-process" \
  bun test test/runtime

ZGW_OMO_BIN="$PWD/$COPY/omo-worker" ZGW_TEST_SESSION_RUNTIME=worker \
  ZGW_TEST_EVIDENCE_DIR="$PWD/.omo/evidence/task7-reproduction/worker" \
  bun test test/runtime

ZGW_OMO_BIN="$PWD/$COPY/node_modules/.bin/omo" bun run test:contract
```

The runtime tests cover transformed and identical-text input identity, cold
reopen, concurrent atomic resume, stale epochs, permission source correlation,
ordinary dialogs with identical titles, all permission choices and optional
denial feedback, legacy input preservation and rotation deferral, and actual permission
expiry/re-request/new approval/explicit replacement/worker completion through
authenticated HTTP and WebSocket clients.

`bridge-continuity.test.ts` also verifies actual native permission receipts
across frontend replacement and conservative recovery after native-host loss.
These two tests require the candidate's receipt metadata. The nine deterministic
wire transport tests remain in `test/contract/bridge-continuity.contract.test.ts`
and run against the unchanged production-pin contract lane. Full
`test/e2e/work-inbox.test.ts` imports the candidate-only cases too; they are not
skipped or replaced by wire fixtures.

The harness archives owned logs and sessions before removing temporary test
roots. An archive failure preserves its source. The candidate, patch, manifest,
and verification evidence are retained deliverables, not teardown targets.
Production activation and any later OMO version change require the user's
separately chosen rollout time.
