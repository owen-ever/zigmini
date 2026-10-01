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
