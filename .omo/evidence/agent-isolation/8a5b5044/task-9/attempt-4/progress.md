# Todo 9 attempt 4: progress (R1, R2, G)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t09, branch feat/agent-isolation-8a5b5044-w2e2-t09, HEAD e80fe5af (uncommitted).
Engine: owned APFS clone of the shared E2 root under an owned temp root (91/91 patched hashes verified against
host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json), ZGW_CONTRACT_ENGINE_CACHE=<temp root>/zgw-contract-engine,
AGENT_TOOL_ENGINE_SOURCE=<clone>/omo/5.1.79-zgw, no ZGW_OMO_BIN.

The attempt-3 patch is kept as attempt-3-t09.patch in this folder (the verifier could not find the attempt-2 patch last time).

## Done

- Fail-first unit: logs/unit-red.log (new guard fails on the attempt-3 patch: hidden extraArgs sent).
- Fail-first real engine: logs/process-red3.log (attempt-3 patch, new probe modes). logs/process-red.log and
  logs/process-red2.log are the two runs that hit timeout:session_start before the ready signal was fixed (see H.md).
- Fix: see F.md.
</content>
</invoke>
- Gates, mutation, cleanup: H.md, mutation.md, cleanup.md. Status: done (not paused); disk stayed above 15 GiB (lowest 46 GiB).
