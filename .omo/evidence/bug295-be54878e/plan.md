# Bug 295 repair and verification

## Goal and baseline

- Command: be54878e, command_seq 1. Fix T18-B7 only and integrate once into dev.
- Baseline: origin/dev `1bffaf35f943a911d27ce7fc2e18887b58bd4f55`.
- Own checkout: `~/Developer/zigmini-gateway-wt/fix-draft295-be54878e`.
- Earlier rejection remains unchanged: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616/.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t18-attempt-5-gate-review.md`.
- Acceptance linkage: T18-B7 / F4-B1 / IS-6 / IS-26 / todos 11 and 18. The historical partial mark is not completion evidence.
- No Store/Hub/collaboration implementation, bug 291/296, attachments 293, permissions 294, release or production changes.

## Dependency stages

1. Parent: reproduce through existing appFunctions and actual createDraftSaver, AgentApi, AgentFileStore, Store and Hub.
2. Parent: minimal production correction and regression/guard tests. Same web files have one writer.
3. Parallel preparation: QA executor prepares an isolated browser scenario using existing inbox-server/agent-web-qa seams. A dependent verifier checks the fixture's assertions and resource ownership. Only the new bug295 fixture and named evidence files are writable in that track.
4. Parent: run real desktop/mobile failure/reopen/next-edit/persistence sequence. Independent final reviewer audits production delta and captured evidence.
5. Parent: update paired manuals, CHANGELOG and bug295 note; run final combined-tree gates; integrate once into dev and push; clean owned resources.

Parallel track uses the native mass-ulw workflow. One fixture producer then one verifier is intentional: both consume the same fixture. Production fixing runs alongside it. GPT subscription routing is explicit; no paid provider fallback.

## Planned checks

All commands run from the own checkout under a clean environment retaining HOME, PATH, USER, LOGNAME, SHELL, TMPDIR and LANG. Heavy commands enter `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- <command>`; mutation uses the mutation slot. Runs have process deadlines and background completion monitoring.

Environment correction after the first full gate: contract suites for request rules, diagrams and turn statistics require an explicit patched `ZGW_OMO_BIN`. The clean command omitted it, producing seven precondition failures. The harness had already defaulted to the same installed test candidate for other suites. The corrected full run explicitly sets `ZGW_OMO_BIN=~/.zigmini-gateway/omo/5.1.51-zgw.4/node_modules/.bin/omo` (expanded by the shell). The real path and version were checked. No installation, current link, production program, test assertion or security baseline is changed.

| Target | Command / input | Pass criterion | Owner / evidence |
| --- | --- | --- | --- |
| Rejected save / reopen | `bun test test/unit/agent-web.test.ts --test-name-pattern 'bug 295'`; old stored body/file, deferred PUT rejection during reopen, next edit | Before: exact loss assertion fails. After: newest local body and name/size survive, warning visible, next edit persists through real API | Parent; before/after transcript |
| Existing B1-B6 / autosave / preview | `bun test test/unit/agent-web.test.ts test/unit/agent-api.test.ts` | All existing tests pass; no weakened assertions; navigation and ownership remain | Parent; targeted transcript |
| Mutation surveillance | Existing `bun run test:mutation agent-web` with fresh seed; new guards at least 20% of new named cases | No unexplained survivors; changed reopen/save regions included; seed and mutations retained | Parent; mutation JSON and transcript |
| Real visible recovery | `bun test/fixtures/agent-draft295-qa.ts .omo/evidence/bug295-be54878e/browser`; isolated server, owned background tab, desktop/mobile | Held PUT fails after close/reopen; latest body/files visible with action; next edit saved in real storage; screenshots show unclipped warning | Parent; browser report and images |
| Independent review | Complete diff plus red/green/browser evidence and B1-B6 | No unresolved acceptance blocker | Independent reviewer; review.md |
| Final combined tree | `bun run test:all` through heavy slot after latest dev integration | Exit 0 including typecheck, unit, contract and real-default security checks; any baseline failure requires concrete handling, never suppression | Parent; test-all transcript |
| Security | `zigmini scan <own-checkout>` and repository mandatory security gate | Exit 0; no synthetic baseline/allow-list edits | Parent; category/count-only evidence |
| Git / integration | Refresh origin/dev, inspect delta, integrate verified whole fix once and push dev | Remote dev contains verified fix; no main/release operations | Parent; commit and remote SHA receipts |

No Android files change, so no Android build is planned. No native model turn is necessary to prove draft persistence.

## Resource journal

- Own checkout and node_modules link: preserve source/evidence; do not touch other checkouts.
- Each browser/server run must record its owned tabs, PID, port, socket and temp root before use; close them on success or failure.
- Browser order: Aside CLI (`aside guide repl` first), attached BrowserSkill only if needed, owned headless Chrome last. No WebView/WebKit.
- Before closing tabs, remove viewport overrides and verify normal width and height. Do not change shared settings, cookies, focus or user tabs.
- Use macOS Trash for owned temporary folders; preserve screenshots and logs. Existing fixture teardown is retained unless an owned new fixture needs a cleanup callback.
- Before/after heavy runs: inspect fseventsd and largest Bun/Node processes plus free disk. Production DB is never opened.

## Hypotheses before reproduction

1. Save failure is swallowed and settle completion authorizes stale GET. Distinguish by held rejected PUT and recorded GET count/editor text.
2. Local state itself was already stale before rejection. Distinguish by inspecting saver latest state before releasing rejection.
3. Later navigation, rather than persistence, replaces the editor. Distinguish by fixed navigation token and separate moved-on/closed cases.

## Initial evidence

- CONFIRMED: source contains saveDraft catch paths that return without exposing failure; openDraft selects local only on wait expiry.
- Runtime reproduction, corrected behavior and all final gates are pending.
