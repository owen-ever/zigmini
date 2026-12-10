# Mutation guard fixes 599-603 (work d6a14a6d, 2.4.0-beta release)

Found by the full `bun run test:mutation` of release commit 797ef7be (2026-12-10, 341 files, 9 failed). Fixed on `fix/mutation-guards-240-d6a14a6d` (base origin/dev ba8fc812). Test files only; no product code changed.

Command for every run: `bun run heavy mutation --clean-env -- env ZGW_MUTATION_SEED=<seed> ZGW_MUTATION_COUNT=1000 bun run test:mutation <file>` (COUNT 1000 = every candidate). Before = the release worktree at 797ef7be, after = the fix branch. Full logs stay outside the repository.

## Same seed, every candidate, before and after

| Guard file | Seed | Before | After |
|---|---|---|---|
| agent-isolation-t04 | 913197253 | 161/164 | 164/164 |
| git-guard-recheck | 1058348697 | 99/109 | 106/106 |
| session-entries | 918136035 | 93/102 | 102/102 |

Before survivors (all killed after, or listed as EQUIVALENT with a reason in the mutation file):

- agent-isolation-t04: `host/omo-bridge/agent-control.ts#boolean-flip#0#if (next?.kind !== "directory") { absent = true; break; }`
- agent-isolation-t04: `src/agent/file-core.ts#equality-flip#1#if (input.expected !== undefined && contentIdentity(before) !== input.expected) throw new AgentContentError("file_changed`
- agent-isolation-t04: `src/agent/file-core.ts#statement-deletion#0#if (input.expected !== undefined && contentIdentity(before) !== input.expected) throw new AgentContentError("file_ch`
- git-guard-recheck: `src/store.ts#logical-flip#2#if (!old || old.status !== "submitted" || operation?.data.commandId !== commandId ||`
- git-guard-recheck: `src/store.ts#boolean-flip#0#return { decision: this.getDecision(id)!, operation, fresh: true };`
- git-guard-recheck: `src/store.ts#literal-swap#1#if (guardCard && request.mode === "recheck" && decision.submissionId === null && decision.status !== "submitted") {`
- git-guard-recheck: `src/decisions.ts#equality-flip#1#!(decision.status === "needs_review" && decision.reason === context)) {`
- git-guard-recheck: `src/decisions.ts#literal-swap#0#!(decision.status === "needs_review" && decision.reason === context)) {`
- git-guard-recheck: `src/decisions.ts#equality-flip#0#!(decision.status === "needs_review" && decision.reason === context)) {`
- git-guard-recheck: `src/security/git-guard.ts#logical-flip#0#const entries = values.map((entry) => typeof entry === "object" && entry !== null ? entry as Record<string, unknown> : `
- git-guard-recheck: `src/decisions.ts#logical-flip#0#!(decision.status === "needs_review" && decision.reason === context)) {`
- git-guard-recheck: `src/store.ts#negation-removal#0#if (gitGuardCard(decision) || (decision.method === "question" && !decision.permission)) return null;`
- git-guard-recheck: `src/store.ts#logical-flip#0#if (blockedQuestion(decision) || releasedWorkQuestion(decision) || gitGuardCard(decision)) return null;`
- session-entries: `src/omo/session-entries.ts#logical-flip#0#if (page.hasMore !== true || !page.next_before) return "start";`
- session-entries: `src/omo/session-entries.ts#logical-flip#0#if (page.hasMore !== true || !page.nextSince) return entries;`
- session-entries: `src/work.ts#logical-flip#0#if (candidate.type === "message" && candidate.message?.role === "user") userMessages.push(messageText(candidate.message?.content));`
- session-entries: `src/work.ts#logical-flip#0#if (!read || !live()) throw new RoutingError("source_session_not_current", 403);`
- session-entries: `src/work.ts#logical-flip#0#const expected = record(input?.data) && typeof input.data.text === "string" ? input.data.text : null;`
- session-entries: `src/housekeeping/reconcile/stall.ts#logical-flip#0#if (entry.type !== "custom" || data === null) continue;`
- session-entries: `src/work.ts#logical-flip#0#if (!entry && read.stop === "limit") throw new RoutingError("report_entry_unread");`
- session-entries: `src/work.ts#statement-deletion#0#if (!read || !live()) throw new RoutingError("source_session_not_current", 403);`
- session-entries: `src/work.ts#equality-flip#0#const stored = typeof entryId === "string" ? this.store.ledgerEntry(sessionPath, entryId) : null;`

`git-guard-recheck` after: 106 candidates because three are now EQUIVALENT (reasons in `test/mutation/git-guard-recheck.test.ts`).

## Anchor fixes (bug 599) and private-strings (bug 603), every candidate after the fix

| Guard file | Seed | Result |
|---|---|---|
| blocked-main-question | 448027941 | 71/71 |
| work-question-release | 723422780 | 37/37 |
| git-guard-allow | 661040113 | 14/14 |
| private-strings | 414842962 | 301/329 |
| blocked-main-question | 799286971 | 12/12 |
| work-question-release | 1387151559 | 12/12 |
| git-guard-allow | 978281423 | 10/10 |

Before the fix the three anchor files stopped with `mutation_anchor_missing` and ran no mutant; private-strings stopped with `mutation_control_slow` (1149 ms seed 117641945, 1159 ms seed 331215750, limit 1000 ms). After: control 1020 ms against the 2000 ms limit of the 20 s mutant limit.

## Bug 603 measurement

- Unmutated guard run about 1.1 s; 80 git process starts take about 1000 ms (66 from `src/security/repo-scan.ts`, 14 from the guards' git fixtures).
- `/usr/bin/git --version` 10.4 ms average, the real git binary 4.3 ms (Xcode shim).
- Same code measured 930 ms on 2026-12-07 (`.omo/evidence/mutation-guards-559-561/runs/after-fresh.txt`).

## Bug 320 addition: private-strings survivors of the exhaustive run (seed 414842962, 301/329)

Not fixed in this release (operator decision, command 4). Pre-existing: the code and guards did not change since v2.3.0-beta.

- `src/security/repo-scan.ts#equality-flip#1#const error = added === 0 && record.state === "loaded" ? null : saveCleanRecord(record.cache.file, record.fingerprint, record.ke`
- `src/security/repo-scan.ts#number-shift#0#if (ids.length === 0) return findings;`
- `src/security/repo-scan.ts#number-shift#0#const tokenCharacter = (at: number) => /[A-Za-z0-9\uac00-\ud7a3._%+@-]/.test(text[at] ?? "")`
- `src/security/repo-scan.ts#number-shift#0#? [...mapped.text.matchAll(/[a-z0-9\uac00-\ud7a3._@-]+/g)].filter((match) => candidates(match[0]).has(hit.value))`
- `src/security/repo-scan.ts#statement-deletion#0#if (!/^\d+$/.test(size ?? "")) throw new Error(`private_scan_git_batch:${id}`);`
- `src/security/repo-scan.ts#number-shift#0#for (const match of text.matchAll(HOME_PATH)) if (!NON_PERSONAL_HOMES.has(match[1] ?? "")) {`
- `src/security/repo-scan.ts#relational-flip#0#while (from > 0 && tokenCharacter(from - 1)) from--;`
- `src/security/repo-scan.ts#relational-flip#0#while (to < text.length && tokenCharacter(to)) to++;`
- `src/security/repo-scan.ts#statement-deletion#0#if (ids.length === 0) return findings;`
- `src/security/repo-scan.ts#logical-flip#1#if (typeof parsed !== "object" || parsed === null || !("salt" in parsed) || parsed.salt !== HASH_SALT`
- `src/security/repo-scan.ts#number-shift#0#const entries = record?.keys.size ?? 0;`
- `src/security/repo-scan.ts#logical-flip#2#if (!value || !range || (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) || isAllowed(rule.id, value, ALLOW, f`
- `src/security/repo-scan.ts#number-shift#0#const error = added === 0 && record.state === "loaded" ? null : saveCleanRecord(record.cache.file, record.fingerprint, record.key`
- `src/security/repo-scan.ts#number-shift#0#while (hit.value.length > 0 && at >= range.start && at + hit.value.length <= range.end) {`
- `src/security/repo-scan.ts#logical-flip#0#if (start !== undefined && end !== undefined) {`
- `src/security/repo-scan.ts#number-shift#1#const bytes = (list: readonly string[]) => list.reduce((sum, id) => sum + (sizes.get(id) ?? 0), 0);`
- `src/security/repo-scan.ts#number-shift#0#at = mapped.text.indexOf(hit.value, at + 1);`
- `src/security/repo-scan.ts#logical-flip#0#const error = added === 0 && record.state === "loaded" ? null : saveCleanRecord(record.cache.file, record.fingerprint, record.key`
- `src/security/repo-scan.ts#number-shift#0#const bytes = (list: readonly string[]) => list.reduce((sum, id) => sum + (sizes.get(id) ?? 0), 0);`
- `src/security/repo-scan.ts#logical-flip#3#if (!value || !range || (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) || isAllowed(rule.id, value, ALLOW, f`
- `src/security/repo-scan.ts#logical-flip#1#|| !("objects" in input) || !Array.isArray(input.objects)`
- `src/security/repo-scan.ts#equality-flip#0#const error = added === 0 && record.state === "loaded" ? null : saveCleanRecord(record.cache.file, record.fingerprint, record.ke`
- `src/security/repo-scan.ts#logical-flip#1#|| !("hashes" in parsed) || !Array.isArray(parsed.hashes)`
- `src/security/repo-scan.ts#equality-flip#0#if (!value || !range || (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) || isAllowed(rule.id, value, ALLOW, `
- `src/security/repo-scan.ts#relational-flip#0#if (!value || !range || (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) || isAllowed(rule.id, value, ALLOW`
- `src/security/repo-scan.ts#logical-flip#0#if (!value || !range || (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) || isAllowed(rule.id, value, ALLOW, f`
- `src/security/repo-scan.ts#relational-flip#0#&& !publicRanges.some((range) => at >= range.start && at < range.end);`
- `src/security/repo-scan.ts#logical-flip#0#if (error instanceof Error && "code" in error) throw new RepoScanError(error.code === "ENOENT" ? "private_scan_baseline_missing" `

## Bug 604: agent tool contract files killed by the fixture's home guard

- Fix branch `test:all` on 0376bd14 (19:16-20:30 KST): unit failed=none; contract failed only the seven `agent-tool-*.contract.inproc.ts` files, each with exit 137 in 7-9 s and no test output.
- Kernel log (`log show`, Sandbox sender, 20:04-20:05 KST): `bun deny(1) file-read-data ~/.agents/skills` at each failure. `~/.agents` was created 16:27 KST and `~/.agents/skills/ddicode` 18:56 KST the same day (stat); the 15:32-16:54 run of the same files passed.
- Engine reads that folder on every start, with `--no-skills` too: senpi `dist/core/package-manager.js:1949` and `:2007` (user agents skills), `dist/core/skills.js:274`.
- Same condition, one file (`bun run heavy test --clean-env -- env ZGW_OMO_BIN=<contract engine 5.1.79-zgw.18> bun test test/contract/agent-tool-races.contract.test.ts`): before (release worktree, old fixture) exit 137 in 7.4 s, 0 pass 1 fail; after (fix branch) 1 pass 0 fail in 9.8 s.
- t06 guards: the read-only list holds `~/.agents/skills`; listing and reading a skill there pass; writing a skill and reading another `~/.agents` file are killed. Exhaustive t06 mutation, seed 926935782: 26/26 killed, control 1289 ms of 60000. The new `homeGuardSpec` region adds no candidate under the current operators (no relational, logical or deletable statement in it); the guard still checks the spec values.
