# Bug 642: before and after (work 57c21371)

Base: origin/dev d98414612 ("before"). Fix: branch fix/binary-scan-642-57c21371 ("after").
All values are made up at run time. No real value, no operational file. Finding values are not printed; only rules and counts.

## Random pictures (scanBytes, same xorshift32 sequence as the bug note, seeds 1-40)

| Input | Size | Before | After | Time before | Time after |
|---|---|---|---|---|---|
| 40 PNG, 512x512 RGB, `deflateSync` default level, no text chunk | 31.5 MB | 1 finding, `email` (seed 27) | 0 | 1,114 ms | 4 ms |
| 40 JPEG, random stuffed scan data (786,000 bytes each) | 31.6 MB | 1 finding, `email` (seed 27) | 0 | 1,070 ms | 6 ms |

Seed 27 is the PNG the bug note reproduced with `zigmini scan` (exit 1, `byRule {"email":1}`).

## Guard suite test/unit/private-image.guards.ts (32 guards)

- Before (guards loaded against the origin/dev `src/security` copy): 11 failed, 21 passed.
  Failed: png-pixel-data-is-not-read-as-text, png-animation-frame-data-is-not-read-as-text, jpeg-scan-data-is-not-read-as-text,
  jpeg-stuffed-and-restart-markers-stay-inside-scan-data, jpeg-progressive-scans-and-fill-bytes,
  png-text-chunk-value-is-not-joined-to-its-crc, png-compressed-text-chunk-is-read, png-compressed-international-text-chunk-is-read,
  parts-are-not-joined-into-one-value, format-is-found-by-signature-not-by-name, pictures-inside-an-apk-use-the-same-path.
- After: `bun test test/unit/private-image.test.ts`: 32 pass, 0 fail.
- The real-value guards (plain iTXt, eXIf, unknown chunk, bytes after IEND and EOI, JPEG COM and APP1, private list and hashed
  terms, and all 16 malformed-picture fallbacks) pass before and after: the fix loses no detection.

## Mutation watch test/mutation/private-image.test.ts (23 candidates)

- First full run (seed 3833046802, all 23): 22 killed, 1 survived: `private-image-17`, deleting the `bytes[at] !== 0xff` check
  in `jpegParts`. The guard "jpeg bytes where a marker belongs" did not reach it: without the check that file still failed later
  on a segment length past the end. Added the guard "jpeg scan marker without its 0xff byte": a fake scan header after a
  0x00 byte would hide the scan data if the check were gone.
- Second full run (same seed 3833046802, all 23, heavy mutation slot): 23/23 killed, 0 survived, no crash or load kill.

## Final gates

- test:all on 1645bb7f8 (origin/dev 0f871c11 and fix/rule15-watch-0b7186e6 merged in), `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:all`:
  - run 1: exit 1, one failure, test/unit/fresh-install-check.test.ts "cleanup of a run that left nothing is clean and does nothing"
    (actions held one `kill -TERM <pid> (already gone)`). Another work's test:all started 5 s later and ran at the same time (heavy-slot end
    records). The test looks for every process whose command line holds its fixed run id and signals it; a decoy process with that id made
    it fail alone (reproduced). Not caused by this work; reported to main as a bug candidate.
  - run 2 (alone): exit 0. tsc passed; unit shared=437 alone=5 failed=none; contract shared=155 alone=3 failed=none; TREE_CHECK clean.
  - ~/.zigmini (depth 2, heavy-slots excluded): no new entries before vs after.
- test:mutation (files that watch the changed files, 13 selected, anchors checked=3325 missing=0):
  - run 1: 12/13 files passed. private-strings (seed 580128265) 19/20: `src/security/repo-scan.ts#logical-flip#1#|| !("hashes" in parsed) || !Array.isArray(parsed.hashes)`
    survived. Equivalent: the original and the mutant gave the same result for 10 hash-file shapes (missing, string, number, object, null,
    boolean, empty, invalid, valid, object with length). Added to EQUIVALENT with the reason.
  - run 2: 12/13 files passed. security-scan-cli (seed 2023760951) 31/32: `allowable: finding.allowable === true` to `=== false` in
    `src/cli/scan.ts` survived (an observable change, no guard checked it). Added guard
    reveal-rows-carry-located-values-and-only-a-true-allowable-flag; it fails with that mutant and passes without it.
  - Both survivors are on lines this work did not change; the suites were selected because they watch repo-scan.ts.
  - run 3 on ea59c7ff2 (after the EQUIVALENT entry and the new report guard): 13/13 files passed, 0 survivors, anchors missing=0.
- Checks of ea59c7ff2 (changed after the test:all of 1645bb7f8: only test/mutation/private-strings.test.ts,
  test/unit/security-scan-cli-report.guards.ts, CHANGELOG.md and evidence; no product code):
  - heavy test: `tsc --noEmit` and test/unit/security-scan-cli-report, security-scan-cli, private-image, private-strings: 124 pass, 0 fail.
  - heavy test: the unit files that load the changed guard file through security-scan-cli.guards.ts (security-scan-cli-allow, -baseline,
    -probe, -sync, security-baseline-export): 78 pass, 0 fail.
