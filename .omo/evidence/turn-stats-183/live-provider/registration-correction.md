# Probe registration and managed-auth correction

`../auth-diagnosis.md` preserves the independent read-only diagnosis.
The native final loader runs file extensions before builtin factories.
The builtin subscription registration can replace the probe stream while its
separate module instance does not share the probe's auth/SDK overrides.

The parent uses the existing `startInboxServer.prepare` settings pattern
(`cold-session-controls.contract.test.ts`) to append `claude-sdk-oauth` to the
isolated agent's disabled builtins. The existing MCP exclusion remains. Only
the test home changes; the original subscription module is still called by the
probe, with its in-memory managed account store and SDK budget wrapper.
The candidate and product files are unchanged.

The probe rejects an empty managed-account list before registering the provider.
It emits finite stream-owner and native-store-read markers. The live utility
requires both markers, the actual query budget marker, the final assistant and
equal native/gateway statistics before declaring success.

## Offline actual-loader regression

Monitor `mon_RQ91ZYZB5D8CFEGN` passed tsc and both tests in
`test/contract/turn-stats-live-boundary.contract.test.ts`: 2 passed, 0 failed,
exit 0. A preceding attempt failed at tsc because the parent used the wrong
socket helper name; no test or provider query ran in that attempt.

The new regression starts the actual candidate-8 engine/bridge/gateway, loads
the file extension through the real final loader, selects the subscription
model and sends a synthetic test input. It uses a public managed-account fixture,
not the shared auth file. Its explicit offline mode throws before calling the
underlying SDK query.

Observed markers: stream owner `tps_probe`, managed accounts 1, native store reads
1, memoryOnly true, query-boundary count 1, output cap 512, maxTurns 1, tools 0.
The assistant ends with the exact machine sentinel `TPS_OFFLINE_QUERY_REACHED`.
This proves the intended final registration and auth module reach the protected
SDK boundary without a provider query. The fixture also rejects flat OAuth
data with zero managed accounts. Owned processes, sockets and fixture files
are cleaned in finally.

The third actual attempt uses this corrected isolated configuration and retains
USER/LOGNAME in both parent and engine child environments. It is the final
reservation in the original three-attempt allowance; its result is recorded
separately, not assumed here.
