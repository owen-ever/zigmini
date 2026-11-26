# Bug 450 before/after check

Command (heavy slot `test`): `sh repro.sh <label> <checkout> <out> test/unit/attachment-api.test.ts test/contract/agent-tool-aside-hold.contract.test.ts`.
The script makes a fake HOME (`/private/tmp/zgw-bug450-home-*`) with an empty `.Trash`, runs `bun test` under `env -i` with that HOME
(`AGENT_TOOL_ENGINE_SOURCE` points at the installed 5.1.51-zgw.4 engine, read only), counts what lands in the fake `.Trash`
(`ls -A`, `find -type f`, `du -sk`) and then removes the fake HOME.

- before: origin/dev `1ad33b11`, 2026-11-26 KST
- after: branch `fix/bug450-test-trash-fb43f462` working tree on `1ad33b11`, 2026-11-26 KST

## before

```
label=before test_exit=0 seconds=85 trash_entries=40 trash_files=148628 trash_kib=2896556
entries by name prefix:
   1 agent-tool-aside-act-
   1 agent-tool-aside-grow-
   2 agent-tool-aside-hold-
   1 agent-tool-aside-list-
  34 attachment-api-
   1 attachment-capability-
 40 pass
 0 fail
Ran 40 tests across 2 files. [84.73s]
```

## after

```
label=after test_exit=0 seconds=96 trash_entries=0 trash_files=0 trash_kib=0
entries by name prefix:
 40 pass
 0 fail
Ran 40 tests across 2 files. [96.34s]
```

## Mutation (owned-temp helper)

`bun run heavy mutation -- env -i ... bun run test:mutation owned-temp`: seed 2558745431, 12 sampled of 12 candidates, killed 12/12, survivors 0,
excluded 0. Evidence: `mutation/2026-11-26T014010.094Z-owned-temp-seed2558745431.json`.

## Preload refusal (fail before, pass after)

`test/unit/no-real-trash.test.ts` case "bug 450: in a test the product trash command is refused ...": with the preload line replaced by a
no-op (and `ZGW_TRASH_BIN=/usr/bin/false` so nothing reached the real Trash) it failed with `trash_exit_1`; with the line it passes.
