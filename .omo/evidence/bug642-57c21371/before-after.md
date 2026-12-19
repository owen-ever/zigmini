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
