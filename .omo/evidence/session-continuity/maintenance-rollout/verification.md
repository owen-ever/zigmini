# Verification ledger

Date: 2026-09-30
Writer task: `st_01a0f468`

## Static gates

- `bun install --frozen-lockfile`
  - Exit `0`; installed the worktree-local declared TypeScript tooling only.
- `bun run typecheck`
  - Exit `0`.
- Language-server diagnostics
  - Unavailable because the harness invokes `typescript-language-server` without
    the worktree-local `node_modules/.bin` on its PATH.
  - The project compiler above is the fallback diagnostic gate.
- TypeScript no-excuse audit over changed files
  - Found six inherited findings in the pre-existing large `src/hub.ts` and the
    existing Bun WebSocket header assertion in `src/omo/client.ts`.
  - One new test cleanup catch finding was corrected.
- `git diff --check`
  - Exit `0`.
- skipped/stubbed test scan over `src`, `host`, and `test`
  - No matches.

## Unit and contract gates

- `bun test test/unit`
  - Exit `0`; `137 pass`, `0 fail`, `485 expect()`.
- `bun test test/contract/maintenance-guard.contract.test.ts`
  - Exit `0`; `1 pass`, `0 fail`, `13 expect()`.
- `bun test test/contract`
  - Background handle `bash_59`, exit `0`.
  - `35 pass`, `0 fail`, `135 expect()` across seven files in `67.46s`.
  - Includes installed omo/senpi version contract, RPC/permission/question
    contracts, maintenance HTTP/native-restart contract, automatic compaction,
    requester transport including >8 MiB history and >8 MiB accepted input,
    and native goal/todo/child ownership.

## Build gates

- `bun build src/main.ts --target=bun --outfile .omo/evidence/session-continuity/maintenance-rollout/gateway.build.js`
  - Exit `0`; 16 modules, 123.28 KB.
  - SHA-256 `6a3705dd7482a730f5da051914c393551b3c355b9f635883c8b704a0778d625e`.
- `bun build host/omo-bridge/bridge.ts --target=bun --outfile .omo/evidence/session-continuity/maintenance-rollout/bridge.build.js`
  - Exit `0`; 3 modules, 25.00 KB.
  - SHA-256 `f2037e9e83e32d46920c85c965f37a212d8f16cdf66336f26567887559d14688`.
- `bun build host/omo-check/check.ts --target=bun --outfile .omo/evidence/session-continuity/maintenance-rollout/checker.build.js`
  - Exit `0`; 2 modules, 15.33 KB.
  - SHA-256 `be1d7851b9317de5d1bb278a749bcc5c23f7b135c48928caaee34117a1cf1e54`.

## Manual installed-5.0.1 proof attempts

All attempts use:

```text
ZGW_OMO_BIN=/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/.bin/omo \
  bun .omo/evidence/session-continuity/maintenance-rollout/manual-installed-5.0.1-proof.ts
```

- `bash_63`: exit `1`; harness addressed the bridge fence directly rather than
  the gateway controller (`maintenance_transport_pending`). No mutation began.
- `bash_64`: exit `1`; gateway correctly refused while its WebSocket admission
  remained in flight (`maintenance_admission_pending`). No mutation began.
- `bash_66`: exit `1`; the first attempted exact RPC barrier did not eliminate
  the still-owned bootstrap WebSocket admission. No mutation began.
- `bash_68`: exit `1`; fenced restart ran, but an empty HTTP-opened session had
  no persisted durable identity to compare after reopen.
- `bash_69`: exit `1`; a process-local `get_state.sessionId` attachment handle
  was incorrectly compared as the durable UUID. The proof now uses the native
  registry's authoritative `durableSessionId`.
- `bash_71`: exit `1`; corrected the proof to compare registry
  `durableSessionId`, not the process-local attachment handle.
- `bash_72`: exit `1`; diagnostic proved `append_user_message` had not created
  the session file (`ENOENT`), explaining the regenerated UUID.
- `bash_73`: exit `1`; a seed turn started after gateway attachment was
  correctly classified as `maintenance_gateway_work`.
- `bash_76`: exit `1` after all maintenance/restart identity checks passed;
  reconnect expected a duplicate `action.request`, but the gateway correctly
  deduplicated it against persisted history.
- `bash_79`: exit `1`; answering immediately after public `omo.status=ready`
  raced ahead of Hub owner recovery.
- `bash_86`: exit `0`.
  - `omo 5.0.1 (engine: senpi 2026.9.27)`.
  - Durable session path:
    `/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/zgw-contract-s2ZY0F/gateway/omo-agent/sessions/zgw-main.jsonl`.
  - Durable UUID: `01a0f477-a757-7582-98ad-57f00fdc99f6`.
  - Idle acquire/cancel passed.
  - Fenced native generation restart passed.
  - Owned old native PID `93632` was gone.
  - Input during hold was refused before native admission.
  - Exactly one fresh post-release input completed.
  - Gateway reconnect recovered the retained requester.
  - Generic private question `2a395250-98c8-4ba0-be85-fa5eabb110fb`
    was found through reconnect history and produced exactly one native tool
    result/effect.
  - Successful proof script SHA-256:
    `de2a8d90ea514b7eaf91cb1bdbe45cd7af0e7fc4043884a4c44d8a30b07487bc`.

## Cleanup proof

- After `bash_86`, enumerating the owned temp prefix produced no
  `zgw-contract-*` directories.
- Process inspection produced no gateway, bridge, manual-proof,
  `bridge-native.ts`, or `maintenance-native.ts` process launched from this
  worktree.
- All background handles are terminal:
  - `bash_59` exit `0`
  - `bash_63`, `bash_64`, `bash_66`, `bash_68`, `bash_69`, `bash_71`,
    `bash_72`, `bash_73`, `bash_76`, `bash_79` exit `1` with the bounded
    harness findings listed above
  - `bash_86` exit `0`

## Current source SHA-256

```text
c66cc66c21d5a1dfbe0d229e80708eb1c91aa3fb1a16182136169fa4b8428d22  host/omo-bridge/bridge.ts
c321e878426662523028a732953972c1c00a8758041598aca9f8864c7a5c1093  host/omo-bridge/maintenance.ts
0df64910b0be14499c8e618fd81473e6a1a19fe1bdc592f9f0ecbc5fba9c557e  host/omo-bridge/model-control.ts
e3337ac45197e1573650b1d3b11790e52ff87e7cbc451a13f6a5a4d49147c255  host/omo-bridge/continuity-control.ts
8ee1d203f43289e4f8dcc5df02b2cb0be533d528e6a0527d5957080827ab359c  host/omo-check/check.ts
e57c0c7939757cec124e728aef511fccadab5d99059779b860aac25a2762a118  src/maintenance.ts
7cfe08f83bda96289bf8c38d87a0f6e52f6fac2b8dd1e5abbc1482e410b7788a  src/omo/client.ts
f0822ca9c969d46f965baf2deb614f64270c04b9c68fa6bf7d8d28c7a42f8ebf  src/hub.ts
8fbf54a49293df2830869b4b366ca63356b68feb4d2bddbf143ca36998c71775  src/main.ts
```

## Prohibited actions

- No production/native reload, restart, deploy, or compaction.
- No pin, auth, model, permission, installed-runtime, global configuration, or
  LaunchAgent mutation.
- No commit, tag, push, reviewer child, or parent migration.

## Remaining limits

- No production or native parent was reloaded; all runtime proof was isolated.
- The LSP harness could not resolve the worktree-local
  `typescript-language-server`; `tsc --noEmit` passed instead.
- The no-excuse checker reports inherited findings in the already-large
  `src/hub.ts` and the existing Bun WebSocket header assertion. Every newly
  created TypeScript file passes that checker.
