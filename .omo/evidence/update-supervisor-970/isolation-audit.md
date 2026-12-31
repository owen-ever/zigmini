# Isolation audit: two zigmini installs of one Windows account

Read-only code audit of worktree `update-supervisor-970-doctor-827bae42`. All `file:line` citations refer to commit 20466b7ac (`git show 20466b7ac:<file>`): uncommitted bug 970 edits appeared in that worktree during the audit (supervisor version record and a doctor line; they change no shared place, but they shift lines in `commands.ts`, `control.ts`, `supervisor/main.ts`, `doctor.ts`, `doctor-windows.ts`). Nothing was run on Windows. `T` = `C:\zgwtest` (throwaway folder), `<home>` = the zigmini home.
Verdicts: SEPARATE (setting named), SHARED (no setting separates it), NOT TOUCHED (by the named commands). UNSURE = not settled by reading this repository.

## (a) Shared places

| Shared place | What writes it | How to keep the two apart |
| --- | --- | --- |
| `<home>` (run, data, logs, omo, generations, update, heavy-slots, git-guard, cache) | everything | `ZIGMINI_HOME=T\home` |
| Ports 8700, 8701/8702, 18990/18991 | gateway, bridge | `ZGW_PORT`, `ZGW_OMO_PORT` in `<home>\config.env`; app port off |
| User PATH (front entry) | `start`, `setup`, `install-command`, `doctor --fix` | SHARED: never run these |
| Start menu `Zigmini.url` | `start`, changed gateway `restart`/handoff, `stop --uninstall` | `APPDATA=T\profile\AppData\Roaming` |
| `HKCU\...\Run` entry | `start`, `doctor --fix`, `stop --uninstall` | `ZIGMINI_LAUNCHD_PREFIX=com.zigmini-test` |
| Firewall rule `zigmini-phone` | `setup --access`, `pair`, `stop --uninstall` | SHARED: never run these |
| `~\.omo` (agent folder, auth, engine store, omo.jsonc, memory) | engine, bridge, updater | `ZGW_OMO_AGENT_DIR`, `HOME`, `USERPROFILE`, `OMO_HOME`, `OMO_MEMORY_HOME` |
| Bun global package, bin, cache, bunfig | updater, engine install | `BUN_INSTALL*` and `USERPROFILE` |
| TEMP | engine tools, scans | `TEMP`, `TMP` |

## (b) Environment of the test install

Set in the PowerShell that runs every test command, after removing every inherited `ZGW_*`, `ZIGMINI_*`, `OMO_*`, `SENPI_*`, `PI_*`, `BUN_*` and `XDG_*` variable:

```
ZIGMINI_HOME=T\home            ZIGMINI_LAUNCHD_PREFIX=com.zigmini-test
HOME=T\profile                 USERPROFILE=T\profile
APPDATA=T\profile\AppData\Roaming   LOCALAPPDATA=T\profile\AppData\Local
TEMP=T\tmp                     TMP=T\tmp
BUN_INSTALL=T\bun              BUN_INSTALL_GLOBAL_DIR=T\bun\install\global
BUN_INSTALL_BIN=T\bun\bin      BUN_INSTALL_CACHE_DIR=T\bun\install\cache
PATH=T\bun\bin;<Git>\cmd;<System32>;<System32>\WindowsPowerShell\v1.0
```
Also write `T\home\config.env` (plain `KEY=VALUE`, no quotes). This is required: `ZGW_*`, `ZIGMINI_*`, `OMO_*`, `SENPI_*` set only in the shell are dropped before the supervisor starts.

```
ZGW_PORT=28700
ZGW_OMO_PORT=28990
ZGW_STT_PORT=28787
ZGW_TTS_PORT=33245
ZGW_OMO_AGENT_DIR=T\profile\.omo\agent
OMO_HOME=T\profile\.omo
OMO_MEMORY_HOME=T\profile\.omo\memory
ZIGMINI_UPDATE_SOURCE=<absolute path of the target .tgz>
SENPI_GIT_BASH_PATH=<Git>\bin\bash.exe
PATH=<same value as the shell PATH above>
```
Leave `ZGW_LAN_PORT`, `ZGW_OMO_URL`, `ZGW_OMO_BIN`, `ZGW_DATA_DIR` and the other `ZGW_*_DIR`/`*_FILE` overrides unset. Copy `bun.exe` to `T\bun\bin` and use only that copy, so that PATH need not contain the real Bun bin folder (which also holds the real `zigmini.exe`).

## (c) Commands that must not be run in the test install

- `zigmini start`: PATH, Run entry, menu entry (`src/supervisor/commands.ts:194-196`).
- `zigmini stop --uninstall`: removes the menu entry and the firewall rule by fixed name (`src/supervisor/commands.ts:253`, `:259-261`).
- `zigmini setup` without `--engine-only` (it starts and may set the firewall, `src/cli/setup.ts:460`, `:471`); `zigmini pair` (`src/cli/pair.ts:275`).
- `zigmini install-command` (`src/cli/main.ts:212-213`); `zigmini doctor --fix` (`src/cli/doctor-windows.ts:132-138`): a test install lacks command and login entry, so `--fix` would create them.
- `zigmini rotate --restart` / main-session rotation with restart (it calls `start`, `src/cli/rotate-main.ts:493-494`); `zigmini consent` answered with a refusal (it stops services, `src/cli/main.ts:169`).
- `zigmini restart`: writes only the menu entry (`src/supervisor/commands.ts:285`); safe only with `APPDATA` redirected. Not needed by the test.
- Any bare `zigmini ...` (it resolves to the real install's command) and any command in a shell without (b): without `ZIGMINI_HOME` the home is the real one (`src/runtime/paths.ts:97-98`) and the port is 8700.
- `bun add -g` / `bun remove -g` without the four `BUN_INSTALL*` variables.

`<cli>` below = `T\bun\bin\bun.exe T\bun\install\global\node_modules\zigmini\src\cli\main.ts`; `<sup>` = the same package's `src\supervisor\launch.ts`.

## (d) Safe start and end

Use a PowerShell on the desktop, not SSH: running `launch.ts` directly only spawns detached (`src/supervisor/launch.ts:93`), and Windows ends an SSH session's job with it (`:9-11`).

1. Run the checks in (e). Before changing any variable set `$real = $env:USERPROFILE`, then record: `(Get-ItemProperty HKCU:\Environment).Path`, `Get-ItemProperty HKCU:\Software\Microsoft\Windows\CurrentVersion\Run`, the real `Zigmini.url`, `netsh advfirewall firewall show rule name=zigmini-phone`, listening ports, pipe names and `Get-FileHash $real\.omo\omo.jsonc`.
2. Set (b). Create `T\home`, `T\home\logs`, `T\home\run`, `T\home\data`, `T\profile`, `T\tmp`, `T\bun\bin`. `logs` must exist: `launch.ts` opens its log there without creating it (`src/supervisor/launch.ts:71`).
3. `T\bun\bin\bun.exe add -g <from.tgz>`; write `config.env`.
4. `<cli> setup --engine-only` (consent, engine, language only: `src/cli/setup.ts:322-332`).
5. `T\bun\bin\bun.exe <sup>` starts the supervisor, which starts bridge and gateway (`src/supervisor/main.ts:196`). It does none of the account steps.
6. Verify `http://127.0.0.1:28700/api/health` and that the listeners on 28700/28990 are the test processes. Only then `<cli> update <version>` (it posts to the home's web port, `src/cli/main.ts:196`), then `<cli> doctor` without `--fix`. Expect warnings for command, PATH and login entry.
7. End: `<cli> stop` (no `--uninstall`): supervisor `stopAll` and this home's command keepers only (`src/supervisor/commands.ts:227-249`). Then confirm no process command line contains `T\` and ports 28700/28990/28991 are free, compare with step 1, and delete `T` after moving out any conversation and usage records (`T\home\sessions`, the agent folder's sessions; operator rule: these are never deleted). No registry, PATH or firewall cleanup is needed if (c) was kept.

## (e) Open points and the read-only check for each

| Open point (UNSURE) | Read-only check before the test |
| --- | --- |
| Real install's actual ports, home and package folder | `Get-NetTCPConnection -State Listen \| Select LocalAddress,LocalPort,OwningProcess`; `Get-Command zigmini -All` |
| Persisted user/machine variables that leak into the test | `[Environment]::GetEnvironmentVariables('User').Keys`, same for `'Machine'` (names only) |
| A bunfig that redirects globalDir/cache | `Test-Path $env:USERPROFILE\.bunfig.toml`; `$env:XDG_CONFIG_HOME` |
| Names of the engine's pipes and of its sub-task hosts (code is in the engine package) | `[IO.Directory]::GetFiles('\\.\pipe\') -match 'senpi\|omo\|zgw'` before and after the start; new names must not replace old ones |
| Whether the engine takes every `~\.omo` path from `USERPROFILE`/`OMO_HOME` | after the start, `Get-ChildItem $real\.omo -Recurse -File \| Where LastWriteTime -gt <start>` should show only what the real install's work explains |
| Whether the engine keeps logins outside the agent folder (Windows Credential Manager) | `cmdkey /list \| Select-String 'omo\|senpi'`; do not sign in from the test install |
| Whether `bun add -g` on Windows edits the user PATH or registry | compare `(Get-ItemProperty HKCU:\Environment).Path` before and after step 3 |
| Whether Windows lets a second process bind a port already bound on another address | keep the test ports unused: check them in the first command of this table |
| Whether the per-user Git is still found with `LOCALAPPDATA` redirected | `Get-Command git`, set `<Git>` from it |

## Evidence per question

### 1. Home folder: SEPARATE (`ZIGMINI_HOME`)

- Choice: `ZIGMINI_HOME`, then `ZGW_HOME`, then `<HOME or homedir>\.zigmini` (`src/runtime/paths.ts:97-98`). run, data, omo, generations, logs, sessions, voice hang below it (`:105-140`); several have their own `ZGW_*` override (`:105`, `:117-129`, `:139`).
- `config.env` of that home is overlaid on the caller's environment (`src/cli/launchd.ts:961-969`).
- `launch.ts` (outside the job): `CreateProcessW` with no environment block, so it inherits the caller's (`src/supervisor/launch.ts:40`).
- supervisor: `serviceBase` drops `ZGW|ZIGMINI|SENPI|OMO|PI` (`src/supervisor/launch.ts:52-54`), then adds home, prefix, four ports, `BUN_INSTALL`, LAN ports if set (`src/supervisor/launch.ts:69-74`, `src/cli/launchd.ts:171-183`). It re-reads `config.env` itself (`src/supervisor/main.ts:136-141`, `:172`).
- bridge, gateway: supervisor's environment plus the agent environment including every `config.env` line (`src/supervisor/main.ts:196`, `src/supervisor/core.ts:125-134`, `src/cli/launchd.ts:184`); bridge also gets slot and port (`:101-102`). `HOME`, `USERPROFILE`, `APPDATA`, `TEMP` pass through because the filter does not name them.
- engine: bridge's environment plus agent folder, keeper and heavy-slot folders, guard entries (`host/omo-bridge/bridge.ts:117-127`).
- updater: `serviceBase` of the gateway's environment plus `serviceEnvironment` with `config.env` (`src/supervisor/commands.ts:59`, `:423`, `src/cli/launchd.ts:201-206`). handoff: the updater's whole environment (`src/update/cli.ts:159-160`). new supervisor after success: through `launch.ts` again (`src/supervisor/commands.ts:495-499`).
- keeper: its launcher applies `serviceBase` (`host/omo-bridge/command-keeper-launch.ts:11`), so it has no `ZIGMINI_HOME`; its folder is an argument (`:9-10`).

### 2. Ports: SEPARATE (`ZGW_PORT`, `ZGW_OMO_PORT`, `ZGW_LAN_PORT`, `ZGW_LAN_TLS_PORT`, `ZGW_STT_PORT`, `ZGW_TTS_PORT`)

- Defaults web 8700, app 8701, bridge 18990, stt 8787, tts 23245 (`src/runtime/paths.ts:16`); encrypted app = app+1 (`:145`); slot b = base+1 (`:92-93`). App ports open only with `ZGW_LAN_PORT` (`src/config.ts:63`).
- Supervisor control and keeper control take a free port (`src/supervisor/control.ts:71-73`, `src/keeper/record.ts:44`). The engine uses a pipe, not TCP.
- Taken web or plain app port: `Bun.serve` is unguarded (`src/main.ts:1605-1608`), the gateway exits and is restarted no sooner than every 10 s (`src/supervisor/core.ts:227-234`). Taken encrypted port: recorded, gateway runs on (`src/phone-ports.ts:93-97`). Taken bridge port: `Bun.serve` unguarded after the engine was started (`host/omo-bridge/bridge.ts:188-189`, `:512`).
- Danger: with the web port not separated, `<cli> update` and `doctor` talk to the real gateway (`src/cli/main.ts:196`, `src/cli/doctor.ts:459`).

### 3. Pipes and sockets: SEPARATE (home; keeper names are random)

- Engine socket path `<home>\run\omo-rpc[-b].sock` (`src/runtime/paths.ts:132`); the Windows pipe is derived from that path and a secret in `<socket>.secret` (`src/engine/rpc-socket.ts:46-49`, `src/engine/ready.ts:30-33`). Two homes give two paths. The derivation itself is engine code: UNSURE.
- Keeper pipe `\\.\pipe\zgw-keeper-<4 random bytes>`, not derived from the home (`src/keeper/client.ts:47`, `:71`).
- Engine drain folder and daemon variables are under `<home>\run` (`src/engine/windows-stop.ts:33-41`). Sub-task host pipes: UNSURE (see (e)).

### 4. Account settings

- Run entry: SEPARATE. Name = `ZIGMINI_LAUNCHD_PREFIX` (`src/supervisor/commands.ts:159-165`, `src/supervisor/account.ts:78-84`); the default is the same for both (`src/runtime/paths.ts:141`).
- Start menu: SEPARATE only through `APPDATA`; the file name is fixed (`src/supervisor/account.ts:183-192`, `src/supervisor/commands.ts:179`). Written by `start` (`:196`), a changed gateway on `restart` (`:285`) or update handoff (`:461-464`, `src/update/handoff-system.ts:243`).
- `<home>\bin`: SEPARATE (home). User PATH: SHARED; the folder is put first (`src/supervisor/account.ts:64-76`, `:95-102`).
- Firewall rule: SHARED, fixed name (`src/cli/firewall.ts:17`, `:80`, `:87-101`).
- Scheduled tasks: none found in `src/` or `host/omo-bridge/` (search for `schtasks|ScheduledTask`).
- NOT TOUCHED by `launch.ts`, supervisor, `setup --engine-only`, update helper, handoff, `stop`, `status`, plain `doctor`: PATH, Run entry, firewall. The account writers are called only from `startServices`, `stopServices --uninstall`, `install-command` and `doctor --fix` (`src/supervisor/commands.ts:141`, `:164`, `:183`, `:253`). `doctor` only inspects (`src/supervisor/account.ts:144-157`). Exception: the handoff can write the menu entry (above).

### 5. Engine: SEPARATE (settings in (b)); engine-internal paths UNSURE

- Agent folder: `ZGW_OMO_AGENT_DIR` else `<HOME or homedir>\.omo\agent` (`src/model-accounts.ts:8-9`, `src/engine/ready.ts:66-68`), handed to the engine as `OMO_CODING_AGENT_DIR`/`SENPI_CODING_AGENT_DIR` (`src/engine/omo-ai.ts:132`). In it: `auth.json` (`src/model-accounts.ts:16`), engine store `gateway\` (`src/update/engine-store.ts:623`), `rpc-host-daemon\` (`src/engine/left-parks.ts:12`).
- Sessions `<home>\sessions` (`ZGW_OMO_SESSION_DIR`, `src/runtime/paths.ts:139`). Gateway database `<home>\data`. Compile cache `<home>\cache` (`src/runtime/compile-cache.ts:24-25`).
- Memory: `OMO_MEMORY_HOME` else `<USERPROFILE>\.omo\memory` (`src/security/git-guard.ts:1295-1306`). Engine working folder is `homedir()` (`src/engine/ready.ts:72`).
- `omo.jsonc`: a new engine rewrites it on session open, and a failed update puts it back (`src/update/engine-store.ts:28-30`, `:617-621`). With a shared profile this changes the real settings; hence `HOME`, `USERPROFILE`, `OMO_HOME`.
- Stop/drain: the bridge acts on its own child and pipe (`src/engine/windows-stop.ts:149`, `host/omo-bridge/bridge.ts:153-157`); the updater asks this home's supervisor and pipes (`src/update/engine-store.ts:546-586`).
- Cleanup: Windows host list is filtered by this home's `omo` folder and never says `stop` (`host/omo-bridge/rpc-host-gc.ts:252-266`, `src/engine/omo-ai.ts:49-53`). Parked sessions are dropped only for this socket (`src/engine/left-parks.ts:17`, `:27-33`).
- A shared store would let the update copy and restore the other's data; another process holding it only makes the update refuse (`src/update/engine-store.ts:475-479`, `:558-560`). Separate agent folder required.
- Temp: `tmpdir()` (`src/engine/schema-guard.ts:113`); old `zgw-*` temp folders are cleanup candidates (`src/housekeeping/collectors/temp-dir.ts:12-18`), hence own `TEMP`.
- Smoke engine uses a scratch home under `<home>\omo` (`src/engine/install.ts:340-343`, `:359`).

### 6. Bun global folder: SEPARATE (`BUN_INSTALL*`, `USERPROFILE`)

- The updater takes the root above `install\global\node_modules\zigmini` of the running package, else `BUN_INSTALL`, else above `bun.exe` (`src/cli/launchd.ts:131-134`), and passes only `BUN_INSTALL` on top of the inherited environment (`src/update/helper.ts:155-157`, `src/update/cli.ts:150-151`, `:229`).
- npm/checkout detection honors `BUN_INSTALL_GLOBAL_DIR` first (`src/runtime/install-kind.ts:8-11`); a value inherited from the account would point at the real one.
- Bun documentation (Context7 `/oven-sh/bun`): `BUN_INSTALL_GLOBAL_DIR` and `BUN_INSTALL_BIN` place packages and bins; `~/.bunfig.toml` can set them; the cache is `BUN_INSTALL_CACHE_DIR`, else the configured one, else `<BUN_INSTALL>\install\cache`. So with all four set and no real bunfig in reach, `add -g` stays in `T`. PATH/registry side effects on Windows: UNSURE.
- `bun pm pack` writes into `<home>\update` (`src/update/helper.ts:196`); the engine's `bun install` runs inside `<home>\omo` (`src/engine/artifact-install.ts:214-224`).

### 7. Processes: NOT TOUCHED (by supervisor, `stop`, update, handoff on Windows)

- Supervisor ends only its saved pids, adopted ones only with the same start time (`src/supervisor/core.ts:287`, `:298-314`); `taskkill /PID /T`, no image-name kill (`src/runtime/windows-process.ts:22-23`).
- Keepers come from records in `<home>\run\keepers`, matched by start time (`src/keeper/record.ts:65-95`).
- Command-line matching: Windows list is read-only and home-filtered (question 5). Mac-only `ps` paths get nothing on Windows: `stop` returns early (`src/cli/launchd.ts:632`), `systemDeps` lists no process (`:921-927`).
- `doctor` runs the host list with `list` only (`src/cli/doctor.ts:482`).
- The two supervisors cannot collide: lock, control file and token are per home (`src/supervisor/main.ts:184-191`, `:217-222`).
