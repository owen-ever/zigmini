# Notification levels verification ledger

Baseline: `fad5f03b`. Work branch: `feat/notification-level-48a3b820`.
No production changes, external notifications or phone installations.

| Check | Input / command | Result |
| --- | --- | --- |
| Dependencies | `bun install --frozen-lockfile` | Exit 0, 10 packages |
| Server focused tests | Command in `implement-server.md` | Implementer reports typecheck and 267 tests passing; component verification follows separately |
| Initial server mutation | `bun run heavy mutation -- bun run test:mutation notification-server`, seed 2074835843 | Exit 1, 15/16 killed; cancellation timing guard gap documented in `mutation-followup.md` |
| Failure-seed reproduction after guard correction | Same command with `ZGW_MUTATION_SEED=2074835843` | Exit 0, 16/16 killed, no exclusions |
| Fresh server mutation after correction | Same command without seed override, seed 272517577 | Exit 0, 16/16 killed, no exclusions |
| Completed work tail regression | New focused work test before fix | Exit 1: final reply missing after completed work restart |
| Completed work tail fix | `bun test test/unit/work.test.ts test/unit/notification-server.test.ts` through test slot | Exit 0, 93 pass; enabled recovery now includes terminal work sources |
| Final publication/native regression | Five focused server/store/work/Hub/contract files through test slot | Exit 0, 245 pass |
| Final server mutation including publication | Fresh seed 88436052 | Exit 0, 16/16 killed, zero exclusions |
| Initial Web mutation | Seed 2122835142 | Exit 1, 23/24 killed; online-unconfirmed control guard corrected |
| Web failure-seed reproduction | Seed 2122835142 after correction | Exit 0, 24/24 killed |
| Final fresh Web mutation | Seed 529579741 | Exit 0, 24/24 killed |
| Android full test/build | `bash android/build.sh test` through android slot | Exit 0; 504 passed, one existing test-live assumption skip, zero failures/errors; debug APK assembled |
| Android mutation | Fresh seed 1326009492, NotificationSettingsMutationTest | Exit 0; 12/12 killed; equivalent exclusions documented |
| Web manual QA | Aside then BrowserSkill; `web-qa.md` and four PNGs | Both modes, live sync, persistence, offline state, desktop/mobile inspected |
| Android manual QA | `android-qa.md` and eight PNGs | Both modes, one/multiple gateways, 390/320 dp inspected |
| Initial full suite | 1951 pass, 1 failed | New fixture's synthetic authorization header caught; fixed without allowlist changes |
| Superseded full suite | 1952 pass, 1 failed | Source changed while test process was active, mixing cached Store with new guard; not final evidence |
| First source-frozen full suite | Monitor `mon_K1JEK7F8VJX2GPX9` | Unit 1953 pass; contract 119 pass, 1 failed; exit 1. New blanket work reconciliation regressed held-work runtime state; corrected without changing the existing contract |
| Runtime correction regression | Monitor `mon_T6XRNW80SFCJ1W3B` | Exit 0; 85 pass including the unchanged restart-continuity contract |
| FINAL full suite | Monitor `mon_MBM2N2X0MH8JJKP5`, `bun run test:all` | Exit 0; typecheck passed, 1953 unit tests and 120 contract tests passed, zero failures |
| FINAL security gate | Monitor `mon_HJ3N05GEHEPD8G8K`, `bun test test/unit/private-strings.test.ts` | Exit 0; 19 pass, zero tracked-file/evidence/reachable-history findings |
| Final source review | `gate-review.md`, same independent reviewer after corrections | APPROVE; no source blockers |
| Cleanup | Browser sessions, test monitors and process/cwd probe after full exit | Owned tabs/emulation and QA gateway/RPC/temp home removed; no task-process/path matches; 63 GiB disk free |
| Language server | Attempted changed-file diagnostics | Unavailable: TypeScript 7.0.2 has no `tsserver.js` for installed language server; compiler checks remain required |

All heavy invocations clear `ZIGMINI_HOME` and `ZGW_HOME` before acquiring the slot.
Mutation runners removed their isolated copies and released the slot on exit.
Raw mutation results are in `.omo/evidence/mutation/notification-server-seed*.json`.
Initial failure details are retained in `mutation-followup.md`; same-seed rerun replaces that seed's JSON.

Guard coverage independently exceeds 20% for server, Web and Android.
Web has 23/23 guards and Android has 9/39; server exceeds 40%.
Mutation runner cases do not weaken the ratio.

All implementation verification gates are complete. Dev integration and push
are recorded in the task's final report. Production deployment and APK
installation are not authorized and were not performed.
