# Final mutation run triage (housekeeping)

Input: `.omo/evidence/housekeeping/final-mutation-run.log` (untracked). That run had `files=153 passed=145 failed=8`. It ran in the plan-housekeeping worktree while another full `test:all` held a heavy slot.

Reruns ran on 2026-11-04 with one suite and one heavy slot per command, in the foreground, under a `perl alarm` bound:

```
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 ZGW_MUTATION_SEED=<seed> bun scripts/mutation-run.ts <suite>.test
```

- t18 = `~/Developer/zigmini-gateway-wt/housekeeping-t18`, branch `feat/housekeeping-t18`. The rows below show HEAD bf40a4e0 before the fix and the fix commit after it.
- base = `~/Developer/zigmini-gateway-wt/housekeeping-base`, detached at f879c958 (origin/dev before housekeeping).
- Classes: A = caused by this branch; B = pre-existing (same result on base); C = load or timing only (passes on both trees when run alone).

| Suite | Seed | t18 result | base result | Class | Action |
|---|---|---|---|---|---|
| agent-android | 467216921 | Runs exactly as in the final run: fail, timeout after 240 s (exit 143). Its log shows only `슬롯 대기: mutation`. With `ZGW_HEAVY_SLOT=mutation` kept: pass, 12/12 killed in 231 s. | Runs exactly as in the final run: the same 240 s slot wait. With `ZGW_HEAVY_SLOT=mutation` kept: fail. The cold Gradle build took 4 m 3 s, which is over the 240 s guard limit (exit 143). | B (harness) | No fix. Pre-existing finding 1 below. |
| agent-rules | 408876757 | fail, 9/16 killed (7 survivors in `src/agent-rules.ts`) | fail, 9/16 killed (the same 7 survivors) | B | No fix. Finding 2. |
| cli-doctor | 250706124 | fail, 19/20 killed. Survivor: `src/cli/doctor.ts#number-shift#0#if (unknownIds.length > 0) …` | pass, 20/20 killed (115 candidates against t18's 117) | A | Added a guard case. After the fix: same seed 20/20 killed, fresh seed 64764441 20/20 killed. |
| engine-5148-compaction | unknown (the final run failed before it printed a seed) | pass, fresh seed 571887063, 2/2 killed, control 752 ms | pass, fresh seed 2058619297, 2/2 killed, control 780 ms | C | None. Under load the control took 1108 ms, over the 1000 ms bound. Alone it stays under the bound on both trees. |
| private-strings | 1390419283 | fail, 19/20 killed. Survivor: `src/security/repo-scan.ts#logical-flip#1#if (typeof parsed !== "object" \|\| parsed === null \|\| !("salt" in parsed) \|\| parsed.salt !== HASH_SALT` | fail, 19/20 killed (the same survivor) | B | No fix. Finding 3. |
| release-publish | 256976388 | fail: `mutation_control_killed: load: Cannot find module '../src/security/repo-scan.ts'` from `scripts/release-publish.ts` | fail, with the same error | B | No fix. Finding 4. |
| security-web | 1360314722 | fail: `mutation_control_killed: load: Cannot find module './i18n.js'` from `web/security-inbox.js` | fail, with the same error | B | No fix. Finding 5. |
| ui-language | 371346975 | fail, 11/12 killed. Survivor: `web/i18n.js#logical-flip#0#if (typeof root.matches === "function" && root.matches(SELECTOR)) translate(root);` | fail, 11/12 killed (the same survivor) | B | No fix. Finding 6. |
| gc-web (web/gc.js changed after the final run) | fresh seed 578857339 | pass, 16/16 killed (40 candidates) | not run (not needed) | — | None. |

## A: cli-doctor

None of the branch's added lines are survivors. The branch added the reconcile item to `collect()` in `src/cli/doctor.ts`. That raised the candidates in the `collect(` region from 115 to 117, so seed 250706124 now picks `unknownIds.length > 0` → `> 1`. No guard in `test/unit/cli-doctor.guards.ts` passed exactly one unknown rule id, so the mutant survived.

Fix: a new guard, `a-single-unknown-rule-id-already-warns-and-none-adds-no-item`. With one unknown id, the guard requires a `rules.mapping` warn item that names the id. With none, it requires that the item is absent. Checks: `bunx tsc --noEmit` exit 0; `bun test test/unit/cli-doctor.test.ts` 35 pass, 0 fail, including the new guard on unmutated code. The mutation evidence JSONs are `.omo/evidence/mutation/2026-11-04T091332.507Z-cli-doctor-seed250706124.json` and `…091334.346Z-cli-doctor-seed64764441.json`.

## Pre-existing findings (B), not fixed here

1. agent-android, harness. The `env -i` in the mandated invocation drops the `ZGW_HEAVY_SLOT=mutation` that `host/heavy-slot.ts` sets. `android/build.sh mutation` then asks for its own `mutation` slot (kind cap 1). That slot is already held by its own outer `bun run heavy mutation`, so the build waits until the guard's 240 s `AbortSignal.timeout` kills it. This happens on both trees whatever else is running. Even with the slot variable kept, the run takes 231 s on a warm Gradle build and over 240 s on a cold one (base). So the 240 s guard limit itself is marginal.
2. agent-rules, seed 408876757. 7 survivors in `src/agent-rules.ts` (mapping, replaced and unknown notes): `equality-flip#0` and `equality-flip#1` and `logical-flip#0` on `const mapping = install.status === "used" && pkg.status === "used" …`; `equality-flip#0` on `const replaced = …`; `equality-flip#0` on `const unknown = …`; `number-shift#0` on `if (unknown.length > 0) notes.push(…)`; `number-shift#0` on `if (replaced.size > 0) notes.push(…)`. This branch does not change the file or its guards.
3. private-strings, seed 1390419283. Survivor `src/security/repo-scan.ts#logical-flip#1`. No guard feeds a parsed baseline that has a `salt` key but is otherwise invalid in the flipped way.
4. release-publish. `test/mutation/release-publish.test.ts` copies only `scripts`, but `scripts/release-publish.ts` imports `../src/security/*` and `../src/runtime/paths.ts`. The control fails to load for every seed.
5. security-web. `test/mutation/security-web.test.ts` copies only `web/security-inbox.js`, but that file imports `./i18n.js` and `./i18n/security-inbox.js`. The control fails to load for every seed.
6. ui-language, seed 371346975. Survivor `web/i18n.js#logical-flip#0`: no guard translates a root element that has `matches` but does not match `SELECTOR`.

The reruns' logs are in `/tmp/zgw-triage/` (not committed). The t18 mutation JSONs from these reruns are committed under `.omo/evidence/mutation/`.
