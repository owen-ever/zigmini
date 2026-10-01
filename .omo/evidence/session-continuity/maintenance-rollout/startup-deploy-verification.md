# Startup deployment boundary

The existing gateway LaunchAgent invokes `start.sh`. Its container step formerly
called `docker compose up -d --build` directly, bypassing the project-required
`deploy.sh` validation, backup and rollback path. The maintenance startup now
calls `./deploy.sh`; no native or admission code changes.

`test/unit/startup-deploy.test.ts` executes the actual shell script in isolated
temporary roots. Existing-service probes are deterministic, the Docker adapter
accepts only `info`, and the deployment adapter records invocation and controls
its exit. Both successful delegation and propagation of exit 23 pass. This
tests startup routing, not a claim that a real deployment occurred.

`bash -n start.sh && bun run typecheck && bun test
test/unit/startup-deploy.test.ts && git diff --check` passed:
`mon_BD7JQ3G8W85M7C4E` / `bash_223`, exit 0,
**2 tests, 4 assertions, 0 failures**. Both temporary roots were removed.
No real Docker, launchd, native, model or production state was changed.

The patch writer also dropped the source executable bit. The test now preserves
that real mode and invokes the copied script directly instead of through Bash:
`mon_F05YJ5RGCJW4WCW9` / `bash_226` reproduced two EACCES failures. Restoring
the original mode 755 then passed typecheck, both direct-entry tests and diff
checks (`mon_AD37QA29WJSM1RD4` / `bash_228`, exit 0, 2 tests / 4 assertions).
