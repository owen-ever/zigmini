# APK security repair journal

Scope: fix/diagnostics-17b62927-artifact-security at frozen contract
94e983040f8df3d5e8032924a8311798525c0332. No candidate values are recorded.

## Hypotheses

1. A real sensitive value is in DEX string data. Resolve string IDs and byte offsets; fix build inclusion if confirmed.
2. A printable run is fabricated from binary structure or string length bytes. Compare the raw scan with length-delimited MUTF-8 data.
3. A true string is compiler type metadata, not a user value. Prove its structural use before changing extraction.

## Numbering constraint

Command sequence 3: improvement 176 belongs to diagnostic reporting. Number 177
is reserved by main for unrelated Sonnet summary-loss work 7658f604. Do not use
or modify 177 or integrate that work. Before recording a confirmed additional
scanner issue, check the next free number after 177. Preserve 165/173/175/176.
The existing single Android build remains bash_7; no duplicate build.

## Resources and checks

- Artifact: original verifier removed APK; root receipt authorizes one same-source build. Record the new digest.
- Owned temporary/cache root: `.omo/tmp/apk-security`; remove after checks.
- Receipt watcher: watch_1 completed. Initial launch bash_6 exited 127 before Android started because env options followed assignments. Corrected launch: bash_7.
- No servers, debugger, browser, emulator, containers or operational DB.
- Runtime: Bun 1.4.2. Actual bun-1-4 skill file read.
- Preflight: disk 58 GiB free; fseventsd RSS 8,416 KiB; largest Bun RSS approximately 1.5 GiB.
- Frozen dependency install completed. Baseline scanner guards: exit 0, 28 passed.
- LSP attempted, unavailable; retain compiler checks.
- Android generated directories and APK will be cleaned after retaining the immutable APK for root verification.
- Planned checks: original `bun scripts/secret-scan.ts --pack` on a relative APK list, focused private-string/secret-scan tests, compiler, tracked/shipped/Git checks, fresh bounded local mutations.
- Actual APK scan command: `bun scripts/secret-scan.ts --pack .omo/evidence/apk-security/apk-list.txt --out .omo/tmp/apk-security/original-scan.json`. Expected original exit 1 and two findings. The raw redacted report is temporary; durable evidence omits values entirely.
- Single APK build passed in 2m12s, exit 0. Actual new SHA-256 is independently reproduced as 8b6508ea1212ace76021960694b007afd3f7fca28d50dfccff1002bc892a2011, equal to the previous digest.
- Temporary `.omo/tmp/apk-security/provenance.ts` reads bytes and reports only structural positions/classifications. Remove after recording evidence.
- Heavy checks use shared test/mutation slots with ZIGMINI_HOME and ZGW_HOME unset. TMPDIR and compile/transpiler caches stay under the owned root.
- Preserve red outputs; report only counts, classifications, offsets and rule IDs.

## Session

`~/.omo/agent/projects/zigmini-diagnostics-1bbbd2c81fe8/senpi-task/children/st_01a15d75/sessions/st_01a15d75/2026-10-21T07-55-49.758Z_054ba753-6c4e-45ee-a04b-2f3beaa82da8.jsonl`

## Confirmed provenance and original failures

- Original CLI on actual rebuilt APK: exit 1; total 2, failing 2, personal 2, secret 0.
- Internal-host: classes.dex, version 038, byte 14257527; string index 58544 starts at 14257528, ends at 14257639, UTF-16 length 111. The printable length prefix was incorrectly attached to the match. Decoding the string alone still yields a host-shaped package, so the two causes are not conflated.
- Exact getter trace matches class index 6450, type index 6658, source-file string index 50341 and getter method index 38935.
- Email: classes6.dex, version 038, byte 3772756, code-item map section type 8193 starts at 1318088. No decoded DEX string contains an email finding. This is instruction data, not a string-data value. Its age remains unknown.
- TDD red command: `bun test test/unit/private-dex.test.ts` under heavy test. Exit 1, 7 pass, 17 fail. Failures include fabricated code-byte email, declared getter metadata, ordinary host alongside metadata, private registrations, MUTF-8 and all 12 initial malformed cases.
- First green focused command: `bun test test/unit/private-dex.test.ts test/unit/private-strings.test.ts test/unit/secret-scan.test.ts --test-name-pattern 'guard|secret-scan --pack'`. Exit 0, 52 pass, 0 fail.
- Unchanged actual APK with corrected scanner: `bun scripts/secret-scan.ts --pack .omo/evidence/apk-security/apk-list.txt --out .omo/tmp/apk-security/corrected-scan.json`, heavy test, exit 0; total/failing/secret/personal all 0.
- Compiler check after helper and first tests: `bun run typecheck`, exit 0. Later added CLI/encoding guards require the final focused run.
- First mutation launch seed 53859267 failed during unchanged-control cleanup, before any selected mutation result. Existing `mutation-safe.ts` permits only temporary roots under `/tmp` or `/var/folders`; the worktree-local TMPDIR was refused. This is a harness-input error, not a surviving mutation. Keep the existing cleanup guard unchanged. Use one new owned `/tmp/zgw-apk-security.*` runtime root for subsequent mutation runs; remove it at teardown.
- Review concern to exercise before finalization: unreferenced nonzero bytes between declared string items must fail closed rather than disappear during extraction.
- The intermediate full related run passed: compiler and 95 tests, 0 failures. It includes actual CLI clean/sensitive/malformed APK controls, tracked files, shipped files, reachable Git objects, security guards and documentation links.
- The new owned mutation runtime root is `/tmp/zgw-apk-security.ghxUnK`; no shared cache cleanup is authorized.
- String-gap red: 0 pass, 1 fail, missing expected exception. Corrected extraction accepts only up to three zero alignment bytes after each terminated string and rejects a skipped initial string region.
- Final compiler/related suites: exit 0, 96 pass, 0 fail, 175 expectations. Actual APK scan after string-gap correction: exit 0, all finding counts 0.
- Fresh DEX mutation seed 1044079359: control 58ms, 12/12 killed, zero survivors, no crash/timeout kills, zero exclusions.
- Fresh existing private-string mutation seed 1813686110: control 168ms, 12/12 killed, zero survivors. Four pre-existing documented equivalents remain unchanged.
- Existing secret-scan mutation seed 658047242 failed its unchanged control because its isolated helper-copy list lacked the newly imported DEX helper. No mutation result was counted. Added that helper to the existing isolated copy list; rerun only this failed suite with a new seed. Passing DEX/private-string evidence remains valid.
- Corrected secret-scan mutation seed 1524426833: control 43ms, 12/12 killed, zero survivors, exit 0. Three pre-existing documented equivalent exclusions are unchanged. All 36 selected source mutations across the three suites were killed; no timeout verdict.
- New normal tests: 31 designated guards plus 3 actual CLI tests, guard ratio 31/34 (91.18%). Counting the additional local mutation-runner test gives 31/35 (88.57%). Both exceed 20%.

## Architectural review

The new helper owns one DEX extraction boundary. It returns readonly decoded
strings with optional declaration provenance; untrusted byte lengths, offsets,
indexes and MUTF-8 are checked there. The existing scanner still owns matching.
No new type assertions, non-null assertions, catch/fallback, logging, parameter
mutation, negative boolean names or production dependency were introduced.
The MUTF-8 decoder is shared by every declared string; it is not a one-off
wrapper. Existing scanner function signatures and generic binary behavior are
preserved. Source size is 142 pure lines in the helper and 203 in the existing
scanner; the scanner is in the 200-250 warning band and should split its
repository-history responsibility before future substantial growth.

The metadata distinction requires exact source shape plus matching class
package, source-file reference and JVM getter name. A package allowlist, an
email exception, blanket DEX skip and changed entropy thresholds were rejected.
Registered private values and other sensitive rules still run on the full
decoded text. The parser intentionally does not claim bytecode verification;
unsupported DEX container versions fail rather than pass without inspection.

## Primary format sources

- AOSP DEX format, string IDs, ULEB128, MUTF-8 and map sections: `https://android.googlesource.com/platform/dalvik/+/23ada0f/docs/dex-format.html`.
- AOSP supported magic versions: `https://android.googlesource.com/platform/art/+/refs/heads/main/libdexfile/dex/standard_dex_file.cc`.
- Compose compiler `irTraceEventStart`, generated Kotlin fully qualified name plus source file and line: `https://raw.githubusercontent.com/JetBrains/kotlin/master/plugins/compose/compiler-hosted/src/main/java/androidx/compose/compiler/plugins/kotlin/lower/ComposableFunctionBodyTransformer.kt`.
- The main Android documentation endpoint redirected to authentication; the complete primary AOSP source was read instead. No candidate values were sent to external sources.
