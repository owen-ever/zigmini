# Temporary nightly auto-apply hold

At 2026-10-01 03:03 KST, the coordinator inspected the scheduled checker.
`host/omo-check/check.ts` treats three ordinary `health.busy=false` observations
as sufficient for a native bridge restart. That does not prove current goals
or children are idle and could defeat the newly deployed session protection.

The inactive LaunchAgent `com.zigmini.omo-check` was changed from:

```text
bun redacted/Developer/zigmini-gateway/host/omo-check/check.ts latest --nightly
```

to the existing supported check-only command:

```text
bun redacted/Developer/zigmini-gateway/host/omo-check/check.ts latest
```

The 04:00 calendar schedule is unchanged. Plist syntax passed `plutil -lint`;
the inactive agent was booted out and bootstrapped; `launchctl list` confirmed
the arguments and absence of a running PID. No native process, pin, auth,
model setting or currently running gateway was changed.

Without `--nightly` or `--accept`, the existing CLI runs tests and stores the
report but never calls `pin`, `upgrade` or `restartAndVerify`.
Monitor `mon_QK32E7TCCTRWGMT3` (`bash_90`) watches its next result.

## Required restoration

This is a temporary active-work protection, NOT a new nightly preference.
Task11 operational-guard completion must either install and verify proper
unfinished-work gating before restoring `--nightly`, or restore the original
schedule after the current protected work is safely complete and explicitly
record the remaining guard limitation. Never silently leave the user's
automatic update policy disabled.

After the observed check finishes, stop the owned log monitor and inspect
cleanup of any checker-created test infrastructure. Preserve reports.
