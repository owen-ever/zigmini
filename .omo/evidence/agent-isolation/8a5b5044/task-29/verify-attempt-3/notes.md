# task-29 verify attempt 3: notes

Verifier: independent adversarial verifier (Claude Opus 5.5), senpi-task st_01a2462f, attempt 3 of 3. I only read the worktree. I ran everything in a git clone (`git clone --no-hardlinks` of the worktree at HEAD 1d5eadac), with the 13 uncommitted files and all task-29 evidence copied in. The clone's node_modules was an APFS clone of the int worktree's. The scratch folder was ~/Developer/zigmini-gateway-wt/t29-verify3-root. Paths are relative to this folder unless they start with `~`.

## 0. Bytes
- All 13 sha256 values in attempt-3/doneclaim.json match the worktree. HEAD is 1d5eadac. `git status` shows only those 13 files plus untracked task-29 evidence. The gate run printed the same hashes again (gates.txt).
- The snapshot in attempt-3/fail-first/bytes matches attempt 2:
  - Each copied file hashes to its value in sha256.json.
  - test, web/app.js, patch notes and CHANGELOG equal attempt-2/doneclaim.json.
  - src/agent/tool-permissions.ts was not in attempt 2's claim, and its snapshot equals HEAD (38ceebff...).
- The other 8 files are unchanged since attempt 2: same hashes in both doneclaims.

## 1. N1 (blocking in attempt 2): fixed
- **The restored case.** The T26 H case "blocked access explains the recovery..." is byte-identical to HEAD: 12 lines, `cmp` equal. `git diff HEAD` has no hunk inside it (n1-test-diff.txt). It renders a blocked page with an empty list and asserts `.pe-empty` is null, as before.
- **The new case.** The attempt-2 revoked-row assertions are now a separate case, "T29 F1". It checks that:
  - the row renders;
  - no `.pe-tool-reallow` line shows;
  - the blocked help shows;
  - the help text is the KO shipped copy;
  - no request is sent.
- **Nothing was weakened.** Every `expect(` line of the attempt-2 file is still in the final file (0 missing). The only HEAD `expect(` line that is gone is the intended C10 KO confirmation pin, which was updated for F1. Top-level cases went from 31 at HEAD and in attempt 2 to 32 now.
- **Hand mutants on my clone** (mutants.txt; each applied with perl to the exact line, then restored and hash-checked to f5fc22fd...):
  - M-A, web/app.js:7172 `if (page.policy?.accessState !== "blocked") section.append(...pe-empty...)` changed to `if (true)`: agent-tool-web 63 pass / 1 fail. Only the restored T26 H case fails, at test line 801 `expect(section.querySelector(".pe-empty")).toBeNull()`.
  - M-B, web/app.js:7235 reallow guard changed to `if (true) {`: 63 pass / 1 fail. Only the new T29 F1 case fails, at test line 814 `expect(section.querySelector(".pe-tool-reallow")).toBeNull()`.
  - Control (unchanged final): 64 pass / 0 fail, and both cases pass (control-full.log).
- This matches the executor's gates/mutant-M-A.log and gates/mutant-M-B.log line for line.

## 2. N2: fixed, comment-only
- From the attempt-2 snapshot to the final bytes, web/app.js and src/agent/tool-permissions.ts each change one line, and both lines are comments. The changed-line count is 2 comment lines and 0 code lines for each file. Line counts are unchanged (8133 and 1639), so no cited line or mutation anchor moved.
- No file in test/, host/, scripts/, src/ or web/ contains the old or new comment text, apart from the file the comment is in (n2-comments.txt).
- **Content.**
  - The new ownerGrant comment says the owner's add is the only way to re-open access after a revoke-all. That agrees with the code:
    - Only two statements set `access_state = 'open'`: tool-permissions.ts:652 (answer, on allow) and :1083 (ownerGrant).
    - The answer path needs a pending card. While access is blocked, proposal() refuses with agent_access_blocked (:591), scope edits refuse it too (:1182), and revokeAll closes the pending cards (:1126-1146).
  - The app.js docstring now says pending cards are closed and agent requests stay refused until the owner adds a tool from the search. That matches revokeAll.

## 3. Bug 554 (N5): recorded correctly
- **Fields.** It has the same six fields as its siblings 531, 549 and 550: 발견, 증상, 원인, 영향 범위, 담당 / 예정 버전 / 상태, 근거. The cause label "원인(확인됨, 코드 흐름)" is an existing form; it appears 2 times in the file, counting this one.
- **Cause is confirmed by the code flow** (bug554.txt):
  - src/hub.ts:707 is now `store.onCollaborationEvents = () => store.finalRepliesQueued() ? this.wakeCollaborationReplies() : this.publishCollaborationEvents();`.
  - `git diff d7b96066~1 d7b96066 -- src/hub.ts` shows todo 23 replacing the old line.
  - test/unit/agent-collaboration-f3.guards.ts:294-295 still uses the old full line as both `anchor` and `remove`.
  - test/mutation/agent-collaboration-f3.test.ts:14-19 builds every candidate before sampling and throws `f3_mutation_anchor_missing:<id>` when an anchor is missing. So the spec fails before any mutant runs, whatever the seed.
  - `test:mutation` runs every test/mutation file (scripts/mutation-run.ts), so the dev-merge mutation check fails.
  - hub.ts and the two f3 files equal HEAD.
- **Anchor lookup rerun.** I reran only the anchor lookup with my own probe (probes/probe-f3.ts.txt, same logic as the spec) on the clone: 15 entries, 14 OK, 1 MISSING (`hook-not-registered`), the same as the executor's f3-anchors.txt (f3-anchors.txt).
- **Owner and release-blocking.** The owner is todo 30 of work 8a5b5044. The plan line says "이 작업과 같은 배포(dev 머지 전 필수)", so it is release-blocking. The status is 미착수, with the fix described.
- **Number.** After `git fetch` (exit 0, origin/dev still 693ebcbe):
  - There are 0 hits for headings, table rows or "bug/개선 N" mentions of 554-559 on 994 refs (744 unique objects) in patch notes, CHANGELOG and open-issues.
  - Positive control: `### 521.` is found on 3 objects, and 521 is the highest heading on any ref.
  - Across the 40 worktrees, the only one with any heading above 521 is the t29 worktree (numbers.txt).
- **CHANGELOG** now reads "bugs 522-545, 547-550 and 554 and improvements 551-553 ... (546 is unused ...)". That matches the bug table (522-545, 547-550, 554) and the improvement table (551-553).

## 4. Attempt-1 and attempt-2 confirmations still hold (confirmations.txt, merges.txt, android.txt, docs-checks.txt)
- **F1.** Every copy names only the search: manual EN/KO:447, operator.md:237, operator.ko.md:258, and `agents.tool.blocked.help` and `agents.tool.all.confirm` in EN and KO. No revoke-all recovery text offers the inbox in the docs, dictionaries, Android strings, src/agent/tool-permissions.ts or web/app.js.
- **F2.** No 546 heading or row. The bug 266 observation with seed 1907890818400124 is now at line 1598, moved by one line because of the 554 table row. The CHANGELOG still has the 546-to-266 note.
- **F3.** 0 typos, and both fixed forms are present.
- **F4.** operator.md:245 says every registered agent, with or without a tool policy.
- **F6.** The CHANGELOG still says bug 434 is fixed.
- **Merges.** `git merge-tree --write-tree` gives 9674a549 = 7c15a153 and 1d5eadac = 659f3aea, both equal to the commit trees.
- **30 claims.** The cited code anchors still hold their key tokens (16 sampled anchors OK). The docs are byte-equal to attempt 2, and src changed only one comment line with no line shift.
- **CHANGELOG compatibility notes.** All 8 are present.
- **EN/KO pairing.** Manual lines 425-485 and operator 231-247 pair with KO 252-268.
- **Added lines (445, across docs, CHANGELOG, dictionary, app.js, test and tool-permissions.ts).**
  - Links: 36 added, 0 bad. The new one is the 554 table anchor.
  - Manual diagrams through the product parseDiagram: EN 6/6 and KO 6/6 rendered.
  - 0 en/em dashes, 0 home paths, 0 user name, 0 emails, 0 IPv4, 0 URLs, 0 token-like strings.
- **Android.** HEAD is the same as attempt 1. The only Android diff is ScreensStrings.kt, sha256 473e38c5..., equal to attempt 1's tested bytes, and there are no untracked Android files. So the Android test is not needed.

## 5. Gates on the final bytes (gates.txt, measure.txt)
- **tsc.** `bun run typecheck` (TypeScript 7.0.2): exit 0.
- **Unit files.** 19 files (agent-tool-web, agent-web, agent-tool-names, agent-editor-update, agent-collaboration-web, settings-i18n-web, ui-language, web-i18n-c, manual, manual-layout, manual-compact, doc-links, diagram-web, misc-text, agent-model-lanes, agent-tool-application, agent-tool-request, agent-tool-catalog, agent-isolation-t26): 480 pass / 0 fail. That is 479 from attempt 2 plus the new case.
- **Scan.** See scan.txt.
- **Heavy slots.** Both heavy commands ran in the heavy-slot `test` kind under `env -i`, with ZIGMINI_HOME and ZGW_HOME unset. Free disk was about 67.8 GiB before and after, and fseventsd RSS was 9-9.3 MiB.

## 6. New findings
- **V3-1 (low, non-blocking).** Attempt 3 adds one new test case, T29 F1. Rule 44 (docs/patch-notes-next.md) asks that at least 20% of new test cases be mutation-watch tests checked with fresh random seeds. No randomized spec covers this case:
  - test/mutation/agent-tool-web.test.ts mutates only web/decisions.js and web/agents.js through agent-tool-web.guards.ts.
  - The deterministic hand mutant M-B is its only proof.
  - The executor says this openly (attempt-3/F.md) and assigns a web/app.js region to todo 30, but records no patch-note number and no todo-30 ledger entry, so the follow-up lives only in evidence.
  - Not blocking: the case splits out assertions that the attempt-2 verifier asked to keep, it is killed by M-B, and todo 30 owns the work's mutation gates.
  - The orchestrator should carry it into todo 30 explicitly.
- **V3-2 (info).** tool-permissions.ts:651 still says "An explicit allow after a revoke-all re-opens access". The branch exists in the code, but no pending card can exist while access is blocked, so it is unreachable on the real surface. That makes it look inconsistent with the new ownerGrant comment, which says the owner's add is the "only way". This is a pre-existing defensive branch and not a todo 29 copy. It is a follow-up candidate only.
- **V3-3 (info).** The executor's attempt-3/gates/*.log files hold absolute home paths in bun stack traces. They are gitignored (`*.log`, .gitignore:71), so they are not committed and not scanned, the same as attempts 1 and 2. They need no action unless someone force-adds them.

## 7. Real surface
- Attempt 3 changed no rendered behavior. The web/app.js delta since attempt 2 is one comment line, and the dictionary is unchanged.
- The attempt-2 verifier's isolated-gateway Aside run (20/20, desktop and mobile, EN and KO) ran on code that is byte-identical except for that comment. The render behavior covered by N1 is checked through the product render function by the unit DOM harness and the two hand mutants above.
- I did not rerun the browser scenario. Its result cannot differ for a comment-only change (see the manual QA matrix).
