# Task11 parent acceptance evidence

## Final source checks

Parent monitor `mon_XP4Z82E4N552DH1A` / `bash_146` completed with exit 0:

- `bun run typecheck`
- Installed, unchanged OMO 5.0.1: `bun test test/unit test/contract`:
  **419 pass, 0 fail, 2324 assertions**.
- Approved isolated Task7 candidate: `bun test test/e2e/work-inbox.test.ts`:
  **22 pass, 0 fail, 412 assertions**.
- `./android/build.sh test-live`: **7 scenarios executed, 0 skipped**;
  `BUILD SUCCESSFUL in 16s`.
- `docker build -t zigmini-gateway:work-inbox-qa .`: exit 0.

Docker manifest:
`sha256:3b294423da59168e59e56fd1005006d5a0ecfda62fd9a55ae6f4b50dc91ab032`.
Manifest list:
`sha256:9687d18c09680c483059bf90c603c3d0147e4d0178f5f48e3340215320fba93f`.

Archives: `final-production-contracts/`, `final-native/`,
`final-android-live/`. The relocation of two candidate-only native tests is
documented in `ci-boundary/verification.md`; no assertion was weakened.

## Actual native maintenance control

The worker's controlled native-wire tests were supplemented by an actual
installed-runtime positive control. Parent monitor
`mon_CXMJKT8BBF49P966` / `bash_147` ran typecheck and
`test/contract/maintenance-native.contract.test.ts`: **1 pass, 0 fail, exit 0**.

The real gateway acquired a maintenance hold for an idle native main, refused
an observer's new prompt, cancelled the hold, and accepted one fresh gateway
input. Durable parent `01a0f448-239c-7923-842b-1f1c0d3a401f` and canonical path
were unchanged; exactly two gateway prompt writes and two user messages covered
the before/after inputs. This is an additional focused test, not a claim that
the earlier 419-test command already contained it.

The inbox fixture's authenticated observer now transparently forwards the
maintenance HTTP endpoint to the actual bridge. It synthesizes no readiness,
owner, receipt or lifecycle response.

The same test was then strengthened to exercise an actual native restart under
the retained fence. Monitor `mon_KY3FP1JB2HFQYWVG` / `bash_151` passed typecheck
and the strengthened case: **1 pass, 0 fail, 17 assertions, exit 0**.
Native PID 52395 exited; the gateway observed disconnect and reconnect before
release. Durable parent `01a0f459-4cdd-782f-8b43-318ca71e1f2a` and its canonical
path survived. Exactly three gateway prompt writes covered the initial,
post-cancel, and post-restart inputs. The rejected observer prompt did not
reach native execution. Archives: `maintenance-guard/actual-native-restart/`.

## Built container surface

Parent monitor `mon_XD71VJRAFB8CTACY` / `bash_148` executed
`container-smoke.ts` against the built image and a temporary database.

- Health and inbox GET: 200; three initial unresolved display fixtures.
- Expired ordinary answer: 200, persisted `submitted`, not `delivered`.
- Same submission retry: 200, same submission ID.
- Stale different submission: 409.
- Native endpoint was deliberately offline. This proves packaging and durable
  API acceptance, not native delivery.

The owned container and database were removed. Results and logs remain in
`container-smoke.json` and `container-smoke.log`.

## Android artifact and remote evidence

The designated release worker prepared `0.7.0-beta.1`, version code 3.
The actual APK is 12,100,602 bytes with SHA256
`fde878385db0ed0a64836760e791b74b332e34bc828a615f9130fba4dce5781a`.
Core: 37 pass plus one environment-only live-test skip; app/screens: 36 pass.
Actual live coverage is the separate seven-scenario run above.
See `apk-metadata.txt`, `android-build.log`, `release-artifact-notes.md`.

Remote CI for committed test-boundary increment `8c93462` passed:
https://github.com/owen-ever/zigmini-gateway/actions/runs/36780603660
This is not yet CI approval of the uncommitted maintenance/release increment.

## Remaining gate

Independent Task11 review, final F1-F3, release commit/tag/CI, and the separately
authorized continuity-only operational rollout remain distinct. No production
pin, global authentication, permission default, or device installation changed.
