# Engine 5.1.79-zgw: session and shared-store carry-over (copies only)

Date: 2026-11-21. Work 383c012a, worktree `~/Developer/zigmini-gateway-wt/engine-5179-383c012a`.

## Result

| Item | Verdict | Key observable |
| --- | --- | --- |
| 1. Store migration | PASS | Store copy `PRAGMA user_version` was 10 before start, 10 after bridge ready, 14 after the 5.1.79 engine used it. Against a 5.1.51 engine (supported 10): `storeIncompatibility` = `{store:14, supported:10}`, `checkSchema` = `too_new`, `schemaRefusal` = `schema_incompatible`, and a real 5.1.51 bridge start is refused by the schema guard. |
| 2. Session files | PASS | On 3 copied sessions with 5.1.79, the durable id (get_state) equals the file header id, `get_entries` count = file lines - 1, and the original bytes stay as an unchanged prefix. The prompt was answered by the scripted model. A manual compact wrote a compaction entry (the large session). `set_model` went fake-1 then fake-2. After close and reopen: same durable id, same message count, transcript prefix intact, model fake/fake-2 kept. The 5.1.51 baseline opened the same small session with the same durable id and the same entry count. |
| 3. Restart | PASS | Engine SIGTERM (exit 143), bridge started a new engine pid. `list_sessions` before any client open = `[]` (nothing reopened by the engine). The gateway-style `open_session` resumed the same durable id with the transcript intact, and a later prompt was answered. |

## Inputs

- Candidate engine: `$TMPDIR/zgw-contract-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw/node_modules/.bin/omo`. Key `6ba5b04bd562aab0` = first 16 hex chars of `shasum -a 256 host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json` (current manifest, 14 patches incl. restart-contract). Bridge log: `omo bridge: using …/omo/5.1.79-zgw/node_modules/.bin/omo`.
- Baseline engine: `$TMPDIR/zgw-engine-383c012a/omo/5.1.51-zgw.8/node_modules/.bin/omo`.
- `engine.supportedThreadSchema` read from the two engine folders: 5.1.51 = 10, 5.1.79 = 14.
- Production locations, read only, copied with `cp -p` (never opened with SQLite, never written):
  - Shared thread store `~/.omo/agent/gateway/gateway.sqlite` (532480 bytes), `-wal` (0 bytes), `-shm` (32768 bytes).
  - The bridge session folder `~/.zigmini-gateway/omo-agent/sessions` comes from `ZGW_OMO_SESSION_DIR` in the `com.zigmini.bridge-b` launch agent and in `~/.zigmini/config.env`. The production bridge runs engine `5.1.51-zgw.8`. `~/.zigmini/data` was not touched.
- Session copies (names withheld; content never printed or written):

| Label | Kind | Size (bytes) | Lines | Compaction entries |
| --- | --- | --- | --- | --- |
| S | work session | 34889 | 56 | 0 |
| M | work session | 126417 | 87 | 0 |
| C | main session | 3096428 | 408 | 1 |

- Scripted model: `test/fixtures/fake-model.ts` (local HTTP, provider `fake`, models `fake-1` and `fake-2`, contextWindow 1000000, maxTokens 64000). Isolated agent dir `models.json`/`settings.json`/`auth.json` hold only the fake provider. HOME, ZGW_HOME and OMO_MEMORY_HOME were isolated temp folders. The fake model log recorded 5 requests: 3 prompts, 1 compaction (C), and 1 prompt after the restart. No other provider was called. The copied sessions open on `anthropic-subscription/claude-opus-5-5` (S, M) and `chatgpt-subscription/gpt-6-astra` (C), so the probe switched each one to `fake/fake-1` before any model call. It would also have aborted without prompting if a switch had not applied.

## Method

The temp root was `/tmp/zgw383c-fGCXXb`, a short base so the bridge socket stays under 104 bytes. The driver script `driver/driver.ts` lived in that root, outside the repository. It reuses the harness pieces (`waitForLine`, `freePort`, `within`, `isolatedBridgeEnvironment` from `test/contract/harness.ts`), plus `OmoClient`, the bridge `host/omo-bridge/bridge.ts` and `test/fixtures/fake-model.ts`. Its layout matches the contract harness: ZGW_HOME with a `gateway-data/` marker, sessions in `<ZGW_HOME>/omo-agent/sessions`, and `ZGW_OMO_AGENT_DIR` pointing to an isolated agent dir. That agent dir holds a copy of the store under `gateway/`. `<ZGW_HOME>/omo/current` links to the engine folder under test, so the bridge's schema guard reads the engine's supported schema. Store schema readings use `readStoreSchema(agentDir)` from `src/engine/schema-guard.ts`, which reads a temp copy of the copy.

Every launch went through the heavy slot from the worktree, one at a time, with a clean env:

```sh
cd ~/Developer/zigmini-gateway-wt/engine-5179-383c012a
env -i HOME=$HOME PATH=$PATH USER=$USER LOGNAME=$LOGNAME SHELL=$SHELL TMPDIR=$TMPDIR LANG=en_US.UTF-8 \
  WT=~/Developer/zigmini-gateway-wt/engine-5179-383c012a BASE_ROOT=<5.1.51 engine folder> CAND_ROOT=<5.1.79 engine folder> \
  bun run heavy test -- bun /tmp/zgw383c-fGCXXb/driver/driver.ts <baseline|candidate|guard> /tmp/zgw383c-fGCXXb <engine>/node_modules/.bin/omo
```

Order: `baseline` (5.1.51, store copy at 10, session S), then `candidate` (5.1.79, fresh store copy at 10, sessions S, M, C, then the restart), then `guard` (a 5.1.51 bridge on the candidate's migrated agent dir). Disk free before the heavy runs: 27 GiB or more.

## Item 1: Store migration - PASS

Observed with 5.1.79 on the copied store:

- `schema_before_start` = 10.
- `schema_after_bridge_ready` = 10. The engine does not touch the store at host start.
- `schema_after_sessions` = 14. The store was migrated once the engine used it during the session operations; which RPC first opened it was not isolated.
- `schema_after_restart` = 14.
- Schema guard functions on the migrated copy:
  - `storeIncompatibility(reading, 10)` = `{"store":14,"supported":10}`.
  - `storeIncompatibility(reading, 14)` = `null`.
  - `checkSchema(reading, 10, null).state` = `too_new`.
- Update flow (`src/update/request.ts`):
  - `schemaRefusal({engine:{omo:"5.1.51", threadSchema:10}}, store 14)` = code `schema_incompatible`, lines `["Store schema 14", "Target engine supports 10"]`. A rollback to a 5.1.51 build is refused before install.
  - `schemaLines({engine:{omo:"5.1.79", threadSchema:14}}, store 10)` = `["이 업데이트는 공유 스키마를 10→14로 올립니다.", "If you roll back, the old engine may not be able to read the shared folder"]`. The forward update asks for schema confirmation.
  - `schemaRefusal(5.1.79 target, store 10)` = `null`.
- Real 5.1.51 bridge on the migrated copy (`guard` run):
  - Exit code 0.
  - Log line: `schema guard: 저장소 스키마 14 > 엔진 지원 10, 브리지를 띄우지 않습니다`.
  - `run/schema-guard.json` = `{state:"too_new", store:14, supported:10, mode:"enforce"}`.
  - No `omo bridge: ws://` line, and no engine process.
- Baseline 5.1.51 on its own store copy: 10 before, 10 after bridge ready, 10 after the session open. There was no guard log line (10 <= 10).

## Item 2: Session files - PASS

Steps per session, all with 5.1.79:

1. `open_session {sessionPath, cwd}`.
2. `get_state`.
3. `get_entries`.
4. `set_model fake/fake-1`.
5. `prompt` and wait for `agent_settled`.
6. `compact`.
7. `set_model fake/fake-2`.
8. `close_session`.
9. `open_session` again, then `get_state` and `get_entries`.

Ids are compared as booleans or 12-hex-char sha256 prefixes only.

| Observable | S | M | C |
| --- | --- | --- | --- |
| Durable id = header id (hash) | yes (bbec5ed1566a) | yes (a33f7880d5c1) | yes (baf03c2438ab) |
| File lines before → after open | 56 → 57 | 87 → 92 | 408 → 409 |
| Original bytes an unchanged prefix after open | yes | yes | yes |
| `get_entries` on open = file lines - 1 | 56 = 56 | 91 = 91 | 408 = 408 |
| Message entries on open | 8 | 16 | 180 |
| Compaction entries on open | 0 | 0 | 1 |
| Model on open | anthropic-subscription/claude-opus-5-5 | anthropic-subscription/claude-opus-5-5 | chatgpt-subscription/gpt-6-astra |
| After `set_model fake-1` (pending switch) | fake/fake-1 (no) | fake/fake-1 (no) | fake/fake-1 (no) |
| Prompt answered by the scripted model (last assistant entry model `fake-1`, fixture text) | yes | yes | yes |
| Entries after prompt | 67 | 104 | 419 |
| Manual `compact` | refused: `Nothing to compact (session too small)` | refused: same | ok, result keys `summary, firstKeptEntryId, tokensBefore, details, estimatedTokensAfter`; compaction entries in file 1 → 2; entries 419 → 426 |
| `set_model fake-2` then `get_state` | fake-2 | fake-2 | fake-2 |
| Messages / file lines before close | 10 / 69 | 18 / 106 | 182 / 428 |
| Reopen: same durable id | yes | yes | yes |
| Reopen: `get_entries` = file lines - 1 | 70 = 70 | 107 = 107 | 429 = 429 |
| Reopen: messages | 10 | 18 | 182 |
| Reopen: pre-close file is an unchanged prefix, added lines are non-message entries only | yes | yes | yes |
| Reopen: model | fake/fake-2 | fake/fake-2 | fake/fake-2 |
| Reopen: last assistant entry is the scripted reply | yes | yes | yes |

Each open or reopen appends a few non-message entries, which is why file lines grow without new messages. These are startup bookkeeping (`pi-rules.scan`, `senpi-memory.session-binding`), session lifecycle and model/thinking entries. No original line was changed.

The manual compact on S and M was refused by the engine because those sessions are below the compaction threshold. This is the engine's normal answer for small sessions, not a carry-over failure. The compaction path was exercised on C, which already had a compaction entry from 5.1.51.

5.1.51 baseline on S (same copy source):

- Durable id hash bbec5ed1566a, equal to the header id and to the 5.1.79 value.
- File 56 → 57 lines on open, original prefix intact.
- `get_entries` 56 = file lines - 1.
- Entry types: model_change 1, thinking_level_change 1, custom 43, custom_message 3, message 8. These are the same counts 5.1.79 reported for the same file.
- Model on open was `fake/fake-1`, where 5.1.79 kept the file's `anthropic-subscription/claude-opus-5-5`. 5.1.51 falls back to the configured default model when the session's provider has no credentials in the isolated agent dir; 5.1.79 keeps the stored choice. The next item explains why that matters.
- No prompt was sent on 5.1.51.

Not a carry-over defect, but worth knowing: in an earlier attempt the scripted models used their default context window. That attempt used the previous build 8cb30dc1f41b0073 and was superseded. There, `set_model fake-1` on M was held as a pending switch (`_projectSwitchDeferral`: "fits after compaction") and the model stayed `anthropic-subscription/claude-opus-5-5`. The next `prompt` was refused by the engine with `No API key found for anthropic-subscription.` (the isolated agent dir has no such key). So no subscription request was made. The final run uses a 1M window, so every switch applied immediately (`pending_switch_after_set1` = false).

## Item 3: Restart - PASS

On M (with messages from item 2, left open):

- Before the restart: durable id hash a33f7880d5c1, 107 entries, 108 file lines, 18 messages.
- Engine processes under the bridge (`pgrep -P <bridge pid>`): 1. SIGTERM was sent to that pid. Client status went `ready → disconnected → … → ready`.
- Bridge log: `omo rpc host exited with 143; restarting in 1000ms`. After the restart there was 1 engine child, with a new pid; the old pid was gone.
- `list_sessions {include_workers:true}` right after reconnect, before any client open: `[]`. The engine reopened nothing on its own (restart-contract).
- Gateway-style `open_session {sessionPath, cwd}`:
  - Same durable id: yes.
  - `get_entries` 109 = file lines (110) - 1.
  - Messages: 18.
  - The pre-restart file is an unchanged prefix, and the added lines are non-message entries only.
  - Model: `fake/fake-2`, the choice made before the restart.
- `prompt` after the restart was answered by the scripted model (entries 117, file 118 lines).
- Store copy schema after the restart: 14.

## Constraints kept

- Only copies were used. The production store and session files were read with `cp -p` and were never opened with SQLite. Nothing under `~/.omo/agent`, `~/.zigmini` or `~/.zigmini-gateway` was written, and `~/.zigmini/data` was not touched. The production gateway was not called.
- No paid or subscription model was called. Only the local scripted model answered; the one attempted subscription call (superseded run) was refused locally for lack of credentials.
- No conversation text, session file names or home absolute paths are in this report.

## Cleanup

- After each run the driver stopped the client, then the bridge (SIGTERM), then the fake model. It waited for the engine pid and for any process whose arguments include the run folder. The final runs reported `native_alive_after_stop` = 0 and `root_processes_after_wait` = 0 for baseline, candidate and guard.
- An earlier attempt left two engine processes from the superseded build; they had exited on their own by the time they were checked. `ps -axo pid,command | grep zgw383c` showed nothing after the guard run.
- `test/fixtures/owned-processes.py <root> --stop` declined these folders (`not a fixture root`). It only accepts harness roots, so the waits above were used instead.
- The temp root `/tmp/zgw383c-fGCXXb` (copies, driver, logs, results) was moved to the Trash with `/usr/bin/trash /tmp/zgw383c-fGCXXb` after this report was written.
