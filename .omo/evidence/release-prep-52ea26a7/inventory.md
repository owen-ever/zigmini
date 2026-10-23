# Release inventory: origin/main..HEAD

Lane: inventory. Source: `git log`, `git show --name-only` and `git diff --name-status origin/main..HEAD` in the owned checkout. No gate was repeated.

## Exact range

| Item | Value |
|---|---|
| Base (origin/main) | `46f57dd257c4451fbc4f2d9f4022501e20798032` |
| Head (HEAD = remote dev) | `288e1f8c03e22b1cc5265cc8d05974b42035ba8c` |
| Head tree | `45960109e9630e331fb935fc99b951f432b11989` |
| Head parents | `bc724db581ddd2c7827c7dcd5f7bc4dabaa7bf99`, `4b7384b64c5b3406a65cf4ee8300a8c57194bdf5` |
| Commits in range | 77 (`git rev-list --count`), including merge commits |
| Diff size | 2354 files, 436117 insertions, 438 deletions (almost all evidence, fixtures and tests) |
| Working tree | Local preparation edits are uncommitted; see the final handoff for their exact list. |

Range contents: merge of `release/0.8.0-beta.6` (version 0.8.0-beta.6, versionCode 25; `5016a4f2`) plus the dev work after it. The base already contains beta.6 per the scope file; the dev merge brought its release branch back, so no beta.6 product code is new here.

## Exclusions (verified)

| Excluded work | Commit | Ancestor of HEAD? |
|---|---|---|
| Diagnostic reporting in the gateway | `0c52c7cb836dd2d8b2b09df3510a6bb5d675c8ce` | Not in the complete `git rev-list HEAD` result |
| Diagnostic receiver | `7baadb5128398f58a3422ec8c63a35332ea72720` | Not in the complete `git rev-list HEAD` result |
| Diagram display improvement 180 | `8f9d9c7d` (docs only: plan record) | Planned, unimplemented. No diagram code in the delta. |
| Diagram request rules | `76086b44` | Per-request rules hold ASD writing principles only (`assets/agent/gateway-request-rules.md`); no diagram rule. |

The two excluded commit objects are not present in this checkout (`git cat-file`
and the initial ancestry command exit 128). That error alone is not ancestry
proof. The lead checked the complete 1,239-commit reachable list separately.
Neither excluded SHA is reachable. The actual product delta contains no
diagnostic reporting or receiver implementation.

DEX scanner fixes (bugs 167 and 178) were integrated independently
(`e10ae73d`, `8774f611`) and stay. Command 2 assigns diagram improvement 180 to
`0.9.0-beta.1`; it remains unimplemented and excluded from this beta.7.

## User-facing features and fixes

### 1. Security check of every user message (improvement 165)
- Commit: `fc6bedf8` (merged by `106cad1d`).
- Files: `src/security-check.ts`, `src/decisions.ts`, `src/hub.ts`, `src/main.ts`, `src/runtime/paths.ts`, `web/app.js`, `web/decisions.js`, `web/index.html`, `web/style.css`, `android/app/.../AppModel.kt`, `MainActivity.kt`, `ui/Screens.kt`, `android/core/.../Chat.kt`, `Gateway.kt`, `scripts/security-check-bench.ts`, `package.json`, README (en/ko), `docs/manual*`, `docs/operator*`.
- Change: web chat, app, voice, references and inbox free-text answers pass a shared check before the engine. A finding holds the message and shows a card (send or drop). Web setting, on by default; restart drops held messages.

### 2. Setup wizard (improvements 169/174; bugs 168 hints, 171, 172)
- Commits: `04feef10` (docs/evidence: `2ed8a6e1`, `df495953`, `cfc1f9ac`, `021bcee0`, `fb5d63d9`, `0a23da57`, `aa192c44`); merged by `fad5f03b`.
- Files: `src/cli/setup.ts`, `src/cli/messages.ts` (new), `src/cli/access.ts`, `src/cli/launchd.ts`, `src/cli/main.ts`, `src/cli/pair.ts`, README (en/ko), `docs/second-mac-check*`.
- Change: language choice (en/ko, `--lang`), global omo-ai install, wait for OMO login with skip, web-settings QR guidance instead of terminal QR, ready-wait hints.

### 3. Android: switch gateway from work status screen (improvement 173)
- Commit: `cc49d3a3`; merged by `dd4f619b`.
- Files: `android/app/.../ui/StatusGateways.kt` (new), `ui/Screens.kt`, `android/README*`.

### 4. Shared app notification levels (web and Android)
- Commit: `1ec79a7a`; merged by `cd7ca2b4`.
- Files: `src/reply-notifications.ts` (new), `src/protocol.ts`, `src/hub.ts`, `web/notifications.js`/`.d.ts` (new), `web/app.js`, `web/index.html`, `web/style.css`, `android/core/.../NotificationSettings.kt`, `ReplyNotifications.kt`, `Gateway.kt`, `android/app/.../ui/NotificationSettings.kt`, `AppModel.kt`, `MainActivity.kt`, `ReminderNotifier.kt`, `ui/Screens.kt`, `android/build.sh`, README (en/ko), `android/README*`.
  (File list is from the diff name-status; `src/protocol.ts`, `src/hub.ts` and `web/*` are shared with other items.)

### 5. Base and per-request writing rules (improvement 181)
- Commits: `76086b44`, `c400c0fe` (handoff docs); merged by `a547f246`.
- Files: `src/agent-request-rules.ts`, `assets/agent/gateway-request-rules.md`, `assets/agent/gateway-rules.md`, `AGENTS.md`, `host/omo-bridge/task-control.ts`, `host/omo-check/patches/omo-5.1.35-request-rules.patch`, patches `README.md`, `omo-5.1.35-gateway-port.manifest.json`, `scripts/check-agent-request-rules.ts`, `scripts/package-shape.ts`, `docs/operator*`.
- Scope: ASD writing principles only. No diagram rule.

### 6. Completed-turn statistics (improvement 183)
- Commits: `1fe3ac59`, `3c0b065b`, `4949d764`, `4436c6f7`, `be2418aa` (docs), `972bc3ed` (revision 8 integration); merged by `288e1f8c`.
- Files: `src/turn-stats.ts`, `src/store.ts`, `src/hub.ts`, `src/protocol.ts`, `host/omo-check/patches/omo-5.1.35-turn-stats.patch`, `web/turn-stats.js`/`.d.ts`, `web/app.js`, `web/style.css`, `android/core/.../TurnStats.kt`, `Chat.kt`, `android/app/.../ui/Screens.kt`, README (en/ko), `android/README*`, `docs/operator*`, `scripts/check-turn-stats.ts` (test tool, `0813823a`).

### 7. Compaction: engine behavior (patches packaged as `omo-5.1.35-compaction-*.patch`)
- `e572540b` refusal: structured refusals preserved (`compaction-refusal.patch`).
- `bf15dc61`, `36dddb53` model: compaction model chosen within the active provider; unknown providers stay on the current model (`compaction-model.patch`).
- `d8b75461`, `01485f78`, `a36e5570` preservation: working context kept on failure, no retry after partial output, pending input counted in the fit (`compaction-preservation.patch`).
- `643835c0` intent: durable intent kept in split-turn summaries (`compaction-intent.patch`).
- `f85e7638` idle: nonblocking idle compaction events (`compaction-idle.patch`), docs in `docs/manual*`, `docs/operator*`.
- `0ed126c2`, `758d517f` bind the packaged patches in `omo-5.1.35-gateway-port.manifest.json` and patches `README.md` (revision seven).
- Merged by `bc724db5`.

### 8. Compaction: gateway display and recovery
- `a4fec86d`: explains compaction progress and recovery. Files: `src/hub.ts`, `src/omo/client.ts`, `src/work-watch.ts`, `docs/manual*`, `docs/operator*`.
- `55e64786`: ignores invalid stored compaction timestamps (`src/work-watch.ts`).

### 9. Main and work sessions use app prompts
- Commit: `1e8d7c4d`. Files: `src/hub.ts`, `src/work.ts`, `docs/manual*`, `docs/operator*`.

### 10. Security scanner (DEX) fixes (bugs 167 and 178)
- Commits: `e10ae73d` (DEX strings without fabricated findings), `8774f611` (DEX map consistency and encoded declarations).
- Files: `scripts/dex-strings.ts` (new), `scripts/private-strings.ts`, `docs/security-check.md`. Build/CI tooling, no runtime product change. Rules are not loosened.

## Operational changes
- Engine patch manifest and bindings: `host/omo-check/patches/omo-5.1.35-gateway-port.manifest.json` and `README.md` (items 5, 6, 7). Seven patch files are added under `host/omo-check/patches/`.
- `scripts/package-shape.ts` requires the request-rule asset. `package.json` adds the shared scanner module and two rules JSON files to the package allowlist. `android/build.sh` adds the scoped mutation suites and their shared slot handling. The package scripts do not add a benchmark command.
- No migration is described in the commit messages for these items.

## Internal-only changes (no user-facing effect)
- Test, fixture and evidence commits: `08f7b244`, `57eee4b9`, `3e7c8f8c`, `728131cf`, `ad1d6d7f`, `63d173d2`, `5e919b55`, `540bbb5a`, `cd0ec851`, `4d0f1b50`, `446154e2`, `e8929d20`, `1e3d949a`, `6d20ad41`, `686374af`, `c176fed7`, `d73cb78a`, `0813823a`.
- Docs and record commits: `1671bd90`, `4ba2d606`, `aa192c44`, `0a23da57`, `fb5d63d9`, `99223953`, `745e1205`, `504315bc`, `85f96e3f`, `025f12e1`, `f8f1dde4`, `4b7384b6`, `8f9d9c7d`.
- Android live test: `540bbb5a` aligns the device-status expectation with the auth contract (bug 182); no app change.
- Mutation-guard repairs (bugs 135, 187-195, task 784504a7) are test code only: `test/unit/*.guards.ts`, `test/fixtures/mutation.ts`, `test/mutation/*`.
- New test trees: `test/unit`, `test/contract`, `test/mutation`, `test/runtime`, `test/fixtures` (including `test/fixtures/engine/*` source snapshots).

## Product-domain coverage check against the name-status list
| Domain | Covered by item |
|---|---|
| `src/*` | 1, 2, 4, 5, 6, 8, 9 |
| `web/*` | 1, 4, 6 |
| `android/app`, `android/core` | 1, 3, 4, 6 |
| `assets/agent`, `AGENTS.md` | 5 |
| `host/omo-bridge`, `host/omo-check/patches` | 5, 6, 7 |
| `scripts/*`, `package.json` | 1, 5, 6, 10 |
| README, `docs/*`, CHANGELOG | docs for items 1-9 |

## Unresolved bugs that remain (source: `docs/patch-notes-next.md`)
- Preserve as unresolved: 184 (Android 1.5x font header clipping), 185 (mobile web jump button overlaps last notice), and 168 (setup health does not respond on the reported Mac; diagnostic hints improved, but the original cause remains unknown).
- Other open entries not changed by this delta: 8, 10, 11, 49, 56, 58, 74, 79, 80, 81, 83, 95, 97, 115, 120, 123, 128, 130, 140, 158, 159, 160.
- Marked "fixed, awaiting deploy" in the notes (test-only or in this delta): 167, 178, 171, 172, 182, 187-195, 135.
- Bugs 171 and 172 are fixed in item 2. Their older symptom/cause paragraphs remain historical context, not the final status.

## Verification
- `git diff --check origin/main..HEAD`: clean at the time of the audit (no output).
- Name-status list reviewed in full; every non-test, non-evidence path above maps to an item.
