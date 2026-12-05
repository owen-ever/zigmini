# task-29 attempt 3 H

Input: verify-attempt-2.json (needs-fix 0.87). Scope: N1 (blocking), N2, N5 (record only). Attempt-2 bytes of the five changed files are kept with hashes in fail-first/bytes/ (sha256.json; copies verified equal before editing).

## N1: the blocked empty-list case is back
- test/unit/agent-tool-web.test.ts: the T26 H case "blocked access explains the recovery and moves to the permission search; no request is sent by itself" is restored byte for byte as in HEAD (blocked policy, empty list, .pe-empty must be null). The attempt-2 assertions moved into a new case next to it: "T29 F1: blocked access with a revoked row offers no inbox way back, and the recovery line names only the permission search" (revoked row renders, no .pe-tool-reallow, blocked help present, shipped Korean copy of agents.tool.blocked.help, no request sent).
- Hand mutants on the final bytes (applied in place to web/app.js, the exact final file restored after each, sha256 f5fc22fd... re-checked):
  - M-A web/app.js:7172 `if (page.policy?.accessState !== "blocked") section.append(make("p", "pe-empty", ...))` -> `if (true) ...` (shows the empty-list inbox hint while blocked): agent-tool-web 63 pass / 1 fail; only the restored T26 H case fails, at test line 801 `expect(section.querySelector(".pe-empty")).toBeNull()` (gates/mutant-M-A.log, mutants/M-A.diff.txt).
  - M-B web/app.js:7235 `if (page.policy?.accessState !== "blocked") {` (reallow line guard) -> `if (true) {`: 63 pass / 1 fail; only the new T29 F1 case fails, at test line 814 `expect(section.querySelector(".pe-tool-reallow")).toBeNull()` (gates/mutant-M-B.log, mutants/M-B.diff.txt).
  - Unchanged final code: the gate below passes (286/0).

## N2: comments only
- web/app.js revokeAllGrants docstring: pending cards closed, agent requests refused until the owner adds a tool from the search.
- src/agent/tool-permissions.ts ownerGrant comment: the owner's add is the only way to re-open access after a revoke-all.
- No test or mutation anchor references either comment (grep: 0 hits).

## N5: recorded as bug 554
- Cause confirmed by code flow and by re-running only the spec's anchor-resolution step (f3-anchors.txt: 14 OK, 1 MISSING hook-not-registered): todo 23 (d7b96066) rewrote src/hub.ts:707; the f3 list still anchors the old line (test/unit/agent-collaboration-f3.guards.ts:294-295); the spec throws during candidate building (test/mutation/agent-collaboration-f3.test.ts:14-19), so it fails on every run. Owner: todo 30; release-blocking for this work's dev merge. Not fixed (scope).
- Number: after a fresh fetch (origin/dev 693ebcbe) the highest heading on any other ref or worktree is 521, and 522-553 exist only in this lane; 554 is the next unused. CHANGELOG bug list updated (it enumerates numbers).

## Gates on the final bytes (once)
- tsc (heavy test slot, clean env): exit 0.
- tool-web, agent-web, agent-tool-names, agent-editor-update, agent-collaboration-web, settings-i18n-web, ui-language, web-i18n-c, manual, manual-layout, manual-compact: 286 pass / 0 fail, 11 files.
- Scan: cleanup.md.

## Measurements
pre-mutants at=2026-12-05T12:27:08Z free_kib=71635676 fseventsd cpu=33.2 rss_kib=8768
pre-gates at=2026-12-05T12:28:48Z free_kib=71638376 fseventsd cpu=0.4 rss_kib=8928
post-gates at=2026-12-05T12:28:55Z free_kib=71638308 fseventsd cpu=0.2 rss_kib=8080
