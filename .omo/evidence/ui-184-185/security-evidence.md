# Security evidence and publication boundary

## First final suite

`bun run test:all` exited 1: typecheck passed, 2,434 unit tests passed and one tracked-file security test failed.
The failure contained 267 `credential-assignment` occurrences in six raw UIAutomator XML files.
These occurrences describe a node's non-password boolean state, not an actual credential.
The failure is preserved in the local `test-all.log`; its output-format limitation is documented in `test-log-format.md`.
The chained contract suite did not run, so it is being run separately with the same source and pinned engine.

## Evidence remediation, not a scanner exception

- Every original native XML remains unchanged on disk, including later captures: 18 files total.
- Raw native trees are local-only artifacts, like the existing local PNG/APK captures. They are not proposed Git payloads.
- `android-184/native-public.json` is the proposed native-tree evidence. It retains every one of the 671 nodes, each node's geometry/text/accessible name/interaction state and every original file's SHA-256.
- Platform metadata and the non-credential boolean flag are omitted from this public projection. Every omitted flag was checked to have the same non-password value before projection.
- No product test, security rule, allowlist, test filter within the scanner, or pass criterion was weakened.
- Original failed JUnit receipts remain proposed text evidence. The raw native files were removed only from the intent-to-add index, not from disk.
- Bug 202 records the unrelated XML false positive. This UI bundle does not fix the scanner.

## Full remote history

The ordinary clone fetches only remote heads. Its Git-object test passed, but that is not an all-remote-history verdict.
The remote advertised 173 entries including peeled tags; the ordinary checkout had 131 refs.
A separate `--mirror` clone uses `+refs/*:refs/*` and has 149 refs.
The fixed existing Git-object test ran against that mirror and failed with 14,922 findings.
The tracked-file test passed after the public native-tree projection replaced raw XML in the proposed payload.
The combined fixed security invocation exited 1 (one pass, one fail).
No history or refs were changed. Never replace this full-history failure with the ordinary clone's smaller-ref success.
After the scan, `git ls-remote --refs` and the mirror's complete ref-name/object-id list both contained 149 entries and matched exactly.
Their sorted-list SHA-256 was `d19657cb365562008eaa7abac64e9b407bab8d83c777d45476bc01d99a0076f5`.

## Artifact gate

The existing CLI scanned `submission-files.txt`: 5,448 inputs, including all 5,417 indexed files and 30 retained PNG/APK artifacts.
It exited 1 with 74 `user-home-path` findings in 24 unchanged baseline files; secret findings were 0.
None of its findings belongs to a file changed by this work. No rule, allowlist or input sample was reduced to remove those findings.
The report is `submission-security.json`.

The report's `skipped` array belongs to its text-only `scanFiles` pass.
The same invocation also calls `scanPrivateFiles` on the entire list, including binary strings and recursive ZIP/APK entries and DEX strings.
Thus the PNG/APK entries listed as text-pass skips were still inspected by the binary-aware pass.
The original and fixed APKs had no findings in that combined report.

Raw native XML and unredacted local process logs remain local, with the reason above; neither is claimed scanned-clean or publishable.
Both the 74-item CLI failure and the 14,922-item full-history failure remain visible. Dev integration is blocked.

## Current verified gates

- Typecheck: passed in the original `test:all` invocation.
- Unit tests: 2,434 passed; the one failed tracked-file test passed on the corrected evidence payload.
- Original `test:all` exit remains 1 and is not relabelled as a successful full run.
- Contract suite: 132 passed, 0 failed, exit 0. It ran separately because the original unit failure stopped the shell chain.
- Android full suite: `BUILD SUCCESSFUL in 1m 36s`, exit 0.
- All-ref mirror security: 14,922 findings, exit 1. Integration remains blocked.
