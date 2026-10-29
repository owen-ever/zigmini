# Schema 10 hotfix verification

Work b7a3c601, command 2. Implementation baseline: dev
`8ed0a791aa865dc6305942153e221412f3509bed`.
This record is implementation evidence, not publication or operating-install evidence.

## Candidate

- OMO 5.1.48, senpi 2026.10.25-2, thread schema 10.
- Immutable build `5.1.48-zgw.2`, manifest revision 2.
- Manifest SHA-256:
  `4b52529f0598e9445d50678a09c5f36bbaa7071cfdb1b3d162f3317e070d6797`.
- All 67 original and final patch target hashes are verified by the existing
  installer. Four version-specific patches preserve the eleven prior gateway
  behaviors and correct auxiliary cwd delivery and handoff socket termination.
- The earlier candidate and published beta.1 artifacts are unchanged.

## QA matrix

All provider calls below use a local fake HTTP provider or a narrow fake SDK
boundary. No real account request, production database access, shared-state
change, installed-engine update, gateway restart or phone installation occurred.

| Scenario | Action | Result | Evidence |
| --- | --- | --- | --- |
| Complete source checks | `bun run test:all`, explicitly selecting revision 2 | Typecheck; 2745 unit and 161 contract cases pass, exit 0 | External results `logs/final-all.log`, `qa/final-contracts.xml` |
| Packaged old7 to existing10 update | Existing `fresh-install-check.ts --schema-update`, beta.7 and final internal package | Old process survives legitimate 7-to-10 migration; update, both responses, durable registration, history, settings and drain pass | `qa-packaged-handoff-wire.json` |
| Forced incompatible update | Actual settings update and POST with force/schema consent | HTTP 409/schema_incompatible; package SHA and current link unchanged | `qa-web-incompatible-update.json` |
| Desktop error surface | Actual settings/update at 1440x1000 | Complete readable refusal, no overlapping controls | External results `qa/web/error-desktop.png` |
| Mobile error surface | Same actual response at 390x844 | Complete wrapping refusal and usable buttons | External results `qa/web/error-mobile.png` |
| Required Android tasks | `bash android/build.sh test` | 85 suites: 592 pass, 0 failures/errors, 1 existing live-only skip; debug APK build succeeds | Android `**/build/test-results/**/TEST-*.xml`, monitor bash_37 |
| Fresh local mutation | Existing `test:mutation` for 10 changed groups after the bug 220 bridge fix, new random seeds | 140/140 killed; no survivor, timeout or omitted group (runner exit 0). The earlier revision 2 run (148/148) is retained | `mutation-wire/summary.json`, `mutation/` |
| Submitted files and retained history | Existing `private-strings.test.ts`, real private-list inputs and submission-history mirror | 20 cases pass; no findings; fixed PR 1-19 scope retained | External results `logs/security-final-precommit.log` |

The one opt-in packaged case is skipped by the ordinary contract command.
The separate actual package command above executes that scenario successfully.
Every owned fixture reports cleanup; browser emulation and owned tabs were removed.
Aside CLI was attempted first. Its page object lacked viewport resizing, so
BrowserSkill used a task-owned background tab for both screen sizes.
The screenshots use the same unchanged web refusal code; later revision 2
changes native compaction/handoff, and the final bridge normalizes JSON wire text.

The external results directory is
`~/Developer/zigmini-hotfix-results-b7a3c601`.
Signing key and keychain entry availability were checked without printing
credentials. The versioned signed APK is built by canonical release-pack later.

## Failed evidence and corrections

- Earlier full runs selected the wrong default engine or leaked a temporary
  Git index. They are retained and are not candidate passes.
- Default candidate replay initially omitted runtime dependencies. The fixture
  now binds all required original bytes and hashes; old and new suites pass.
- Early package attempts exposed a long socket path and adjacent-port collision.
  The reusable fixture now uses disjoint ports; the owned test root is short.
- History comparison initially used a connection-local RPC ID. It now compares
  durable get_state identity and every original entry, with missing hashes.
- A first browser hold timed out. The final run completed normally and proved
  installation invariance; the timed-out receipt is retained externally.
- Native 5.1.48 adds lifecycle bookkeeping and session-local thinking memory.
  Updated contracts still preserve exact original records, active context,
  shared credentials/settings and global preferences.
- Actual Claude auxiliary requests lacked cwd (218). The existing SDK contract
  fails on the old candidate and passes on revision 2.
- Immediate native socket destruction dropped the last worker terminal event
  (219). Awaiting socket.end in handoff makes the unchanged real contract pass.
- Large Korean JSON provoked close 1002 in Bun 1.4.2 (220). A raw TCP capture
  contained 267 valid server frames. ASCII JSON escapes preserve decoded values
  and make the unchanged full RPC suite pass. The precise native parser defect
  remains inferred, not claimed as proven.
- Temporary diagnostics and the owned diagnostic engine copy were removed.
- `git diff --check` reports seven whitespace lines inside the hash-bound
  upstream patch text. These preserve the exact upstream context and output;
  they are not whitespace added to executable TypeScript.

Bug 217's broad health-model redesign is not part of this hotfix. Candidate
compatibility reporting remains separate from functional evidence, and the
actual schema10 package test proves registration, completion and controls.
No production health or installed update success is inferred from these tests.

## Independent review (work 54120b15)

- One read-only reviewer returned APPROVE with no blocking finding
  (`../schema10-hotfix-b7a3c601-code-review.md`).
- Medium 1 fixed: the bug 220 escape moved unchanged into
  `host/omo-bridge/ascii-json.ts`; `test/unit/bridge-ascii-json.test.ts` checks a
  line over 64 KB with Hangul, emoji and a lone surrogate is ASCII-only and
  parses back equal. Removing the escape makes that test fail (manual check).
- Medium 2 recorded: escaped Hangul and emoji grow wire bytes, so the 8 MB
  frontend queue holds about half as much Korean text before the existing
  backpressure failure. Documented under bug 220 in `docs/patch-notes-next.md`.
- Low findings (unauthenticated fallback when the auth helper is absent,
  exact engine-name match for start refusals) are left unchanged.

## Command 3 resume

- The completed full-suite JUnit and package receipt were read directly.
  The final original run has 2745 unit passes and 161 contract passes with
  the packaged opt-in case executed separately. No completed run was repeated.
- Commit `10e569bf` also contains the reviewed extraction of the unchanged
  ASCII encoding and its new ordinary regression test.
- The latest bridge guard now runs through the existing mutation supervisor.
  Fresh seed `2106575208` killed 4/4 real encoder mutants with no survivor.
  Evidence: `mutation-command3/bridge-ascii-json-seed2106575208.json`.
- The guard covers large Hangul, supplementary characters, a lone surrogate,
  short hexadecimal escapes, exact JSON round trip and unchanged ASCII.
  Typecheck and its ordinary test pass.
- Final integration checks and publication receipts follow separately.

## Bug 221 - Bun WebSocket client misreads valid bridge frames (work 54120b15)

- The final integration test:all on the candidate engine first failed one
  senpi RPC contract. Repeating the 14-case `senpi RPC:` bundle failed 5 of 13
  runs on engine 5.1.48-zgw.2 and 0 of 8 on 5.1.35-zgw.8 with the same gateway.
- Temporary diagnostics captured the actual close: the gateway's Bun 1.4.2
  WebSocket client closed with 1002/1011 (`unsupported control frame`,
  `control frame is fragmented`, `Compression not implemented yet`). Raw bytes
  delivered to that client on three failing connections parse as valid frames
  (268, 268 and 792 frames, none invalid); the bridge got success from every
  send and no compression was negotiated. Bun 1.4.4 also failed 1 of 13 runs.
  Replaying the captured streams to Bun alone did not reproduce (60 runs), so
  the exact trigger inside Bun stays unknown. Corking bridge sends made it
  worse (10 of 13) and was reverted. All temporary diagnostics were removed.
- Fix: `src/omo/frame-socket.ts`, an RFC 6455 client over TCP used by
  `OmoClient` for `ws://` bridge URLs only. The bridge is unchanged.
- Proof: the same 14-case bundle passed 20 consecutive runs on the final code
  (280/280; external `qa/rpc-fix-20x-final2/`). Final test:all with the
  candidate engine: typecheck, 2766 unit, 161 contract pass, 1 opt-in skip,
  0 fail; security check 0 findings (external `logs/fix221-test-all.log`).
- Mutation: all 202 candidate mutants of the new client were killed
  (`mutation-frame-socket/`, seed 1493620254, four slices). Final fresh-seed
  run over all 12 changed groups: no survivor (`mutation-final/`). The 20 new
  unit tests are all mutation-watch guards. Earlier development runs with
  survivors are kept outside the repository and were fixed by stronger guards
  or by removing equivalent code, never by exclusions.
- An independent review approved the client; its findings were applied
  (`../frame-socket-221-code-review.md`).
- Cleanup note: a qa cleanup also removed earlier harness archive folders that
  this record and the b7a3c601 notes cite (`contracts-revision2/zgw-contract-*`,
  `final-contracts/zgw-contract-*`). Their JUnit reports and logs remain.
