# First combined test:all run

Monitor `mon_CES7ZD1N407JE5XP`: tsc passed; unit 2425 passed and 7 failed
across 2432 cases. Exit 1 stopped the chain before the complete contract stage.
The focused actual-native TPS contracts had already passed separately.

## Revision expectation

`engine-phantom-attach.test.ts` still expected shipping revision 7. The parent
changed only this numeric expectation to 8. Patch order and router hash
assertions stay intact.

## Release APK fixture

Four release-pack flow guards used a ten-byte `dex` magic stub as an APK entry.
The verified DEX scanner correctly rejected it with `private_scan_dex_header`.
This is a compatibility gap caused by integrating the authorized stricter
scanner, not a scanner defect. The parent replaced the invalid stub with the
existing `makeDex({ strings: ["zgw-qa"] })` fixture. The guards still run actual
ZIP extraction, scanning, tarball contents and sidecar hash checks; no assertion
or security rule changed.

## Security environment

The two fixed security gates reported private-list findings in old files and
history. A targeted rerun preserved that failure. The parent then compared
Bun's `os.userInfo()` under inherited and minimal environments without printing
the real account name. With inherited USER, the name matches the home basename.
With USER omitted by the parent's `env -i`, Bun returns the literal `unknown`.
The existing `withUser()` gate therefore added that common word to its input.

Correct the execution environment by preserving the real USER and LOGNAME.
Do not change the scanner, private list, hashes, allowlist or stored history.
The local private list predates this work and was not edited. Re-run the
affected fixed gates and final suite with the corrected input.

This observation does not prove the reason for the live provider authentication
error. That failed receipt remains failed; no new provider call is implied.

## Corrected-environment run and precomment contract

Monitor `mon_AZEDN1XPM1MAJ3GK` passed tsc and the 2432-unit stage, then ran
131 contracts: 130 passed and one failed. The precomment test treated every
non-delta `message.*` event as body content, so the newly added `message.stats`
made its old body-order expectation stale.

The parent keeps the exact user/precomment/final order and text assertions,
excludes the separate statistics metadata from that body list, and adds an
exactly-one-statistics assertion matching the final answer's itemId/messageSeq.
Targeted monitor `mon_W9A1KBQES9FQXGE3` passed tsc and this native contract
(1 passed, 0 failed, exit 0). No product or candidate bytes changed.

Final whole-suite monitor `mon_VG1PZGZHYFS07AVZ` checks this corrected input;
its result is pending at this checkpoint.
