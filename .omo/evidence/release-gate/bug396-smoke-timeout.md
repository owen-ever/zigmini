# Bug 396 evidence: engine smoke timeout in the isolated update check (work b072ff6e)

All runs: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run heavy test -- bun scripts/fresh-install-check.ts --release-gate --candidate <tgz>` from the work branch, isolated temp home under `/tmp/zigmini-qa-32-<id>`, ports 18640-18645, launchd prefix `com.zigmini.qa-32.<id>`. Baseline for the update part: 1.1.0-beta.5 from npm. Times are UTC.

| Run (UTC) | Candidate | Fresh install | Update engine step | Update result |
| --- | --- | --- | --- | --- |
| 01:50-01:53 | published 1.1.0-beta.6 (sha256 87a7dd86c134) | pass | pass (11 s) | fail at the generation handoff, bug 392 (`Cannot find module '../../scripts/secret-rules.ts'`) |
| 04:25-04:27 | dev tree with the bug 392 fix, packed as 1.1.1-qa.b072ff6e (sha256 bb3e894d4d0d) | pass | fail, `engine_smoke_timeout` (45 s) | rolledBack=true |
| 04:28-04:29 | same as above | pass | fail, `engine_smoke_timeout` | rolledBack=true |
| 04:30-04:31 | tag v1.1.0-beta.6 tree packed the same way, 1.1.1-qa.b072ff6e (sha256 335136fd6ba7) | pass | fail, `engine_smoke_timeout` | rolledBack=true |
| 04:32-04:33 | published 1.1.0-beta.6 (sha256 87a7dd86c134) | pass | fail, `engine_smoke_timeout` | rolledBack=true |
| 04:34-04:35 | published 1.1.0-beta.6, process sampling | pass | fail, `engine_smoke_timeout` | rolledBack=true |
| 04:36-04:37 | published 1.1.0-beta.6, process sampling | pass | fail, `engine_smoke_timeout` | rolledBack=true |
| 04:38-04:39 | published 1.1.0-beta.6, process sampling | pass | fail, `engine_smoke_timeout` | rolledBack=true |

Load average during the 04:28 run: 1.9 to 2.4 (14 cores).

Process sampling (04:35 and 04:39 runs):

- The updater runs `bun <new package>/src/cli/main.ts setup --non-interactive --engine-only`. It uses about 100% CPU for 4 s (engine install), then starts the smoke engine.
- The smoke engine `senpi/dist/cli.js --extension <engine>/node_modules/omo-ai/plugin --mode rpc --listen unix://<smoke folder>/rpc.sock --session-dir <smoke folder>/sessions -e <smoke folder>/smoke.ts` uses CPU for about 1 s, then 0% until it is killed at the 30 s limit. It has no child process.
- `lsof` on the smoke engine shows the listening socket and one accepted connection on `<smoke folder>/rpc.sock`, so the "listening" line was printed and the smoke client connected. The stop is in the handshake after the connection (`smokeEngine` in `src/engine/install.ts`).
- Environment variable names of the smoke engine in the update (values not recorded): BUN_INSTALL DO_NOT_TRACK HOME LOGNAME OMO_BIN OMO_CODING_AGENT_DIR OMO_MEMORY_HOME OMO_NATIVE OMO_REINSTALL_COMMAND PATH SENPI_BIN SENPI_BRAND SENPI_CODING_AGENT_DIR SENPI_RUNTIME SHELL SSH_AUTH_SOCK TMPDIR USER XPC_FLAGS XPC_SERVICE_NAME ZGW_LAN_HOST ZGW_LAN_PORT ZGW_OMO_PERMISSION_PRESET ZGW_OMO_PORT ZGW_PORT ZGW_STT_PORT ZGW_TTS_PORT ZIGMINI_HOME ZIGMINI_LAUNCHD_PREFIX ZIGMINI_UPDATE_SOURCE.

Not confirmed: why the handshake stops, and why the 01:51 run passed. Every run cleaned up (cleanup step pass: labels, plists, processes, ports and folders 0).
