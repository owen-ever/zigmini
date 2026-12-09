# Todo 20 attempt 3 progress (last attempt)

Input: verify-attempt-2.json (needs-fix 0.85) and verify-attempt-2/task-20-manual-qa.md. Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t20, HEAD 3d7344f8, uncommitted.

## Status
- [x] V2-1 one name source (Host guard names -> Aside protected set)
- [x] V2-2 label/submitter destination binding
- [x] V2-3 tailscaleBin standard install locations
- [x] V2-4 3 s bound for a hanging wrapper (whole child tree)
- [x] V2-5 malformed DNSName names nothing, startup survives
- [x] V2-6 click landing on a protected page closes the owned tab with a receipt
- [x] V2-7 sentinel for a dropped app/bridge/STT/TTS port
- [ ] Final gates once on the final bytes, DoneClaim, cleanup

## Info items (record only)
- V2-8: `<a ping>` to the gateway is page-initiated (like page JS); not an agent action, not changed.
- V2-9: see verify-attempt-2.json; recorded, no change.

## Incident (2026-12-01, attempt 3)
- One unit run of my new V2-3/V2-4 guard executed this Mac's real `tailscale status --json` once (read-only; output parsed in memory and
  discarded, nothing written). Cause (confirmed with a `Bun.which` check that runs no CLI): `Bun.which(cmd)` without options uses the PATH the
  process started with, so the guard's runtime PATH change did not apply and /opt/homebrew/bin/tailscale was found. Fixed at the cause in
  tailscaleBin (`Bun.which("tailscale", { PATH: process.env.PATH })`); every later run uses a PATH without the real CLI and
  ZGW_TAILSCALE_ROOT pointing at an owned stand-in root. No `tailscale serve`, no config change.

## Fixes (all at the cause)
- V2-1: src/gateway-hosts.ts gatewayHostNames() splits the Host guard's names into local (loopback, listener hosts, interface addresses,
  machine name, .local) and front (Tailscale DNS name, access.json host, minus local names). GatewayHostGuard.agentTargets(ports) gives
  the agent's protected set from its cached names (same 30 s TTL): local names x gatewayPortList(ports), front names as any-port entries
  (aside-targets ANY_PORT). isProtectedUrl matches gateway origins by host+port on http and https. agent-control has no list of its own: it
  uses a GatewayHostGuard and reads the Tailscale name before an Aside call when older than 60 s (freshTailscale, one shared read).
- V2-2: in-page bind: a label binds through its control (label.control); a submitter's formaction/formtarget/formmethod override the
  form's; the method is a 6th bind field so a changed method is stale. Simulator models label.control and redirects on click.
- V2-3: tailscaleBin() also looks in /opt/homebrew/bin, /usr/local/bin, then the app bundle; Bun.which gets the current PATH explicitly.
  ZGW_TAILSCALE_ROOT (tests only) roots these locations in a stand-in folder so no test runs the real CLI.
- V2-4: systemTailscaleAsync spawns the CLI in its own process group and SIGKILLs the group at the limit (and after it ends).
- V2-5: tailscaleName() accepts only a plain host name (no path, query, fragment, user); refreshTailscale() never rejects.
- V2-6: act(): a click whose post page is protected closes an owned tab with receipt clicked_to_protected (as V20-3's navigate).
- V2-7: the port list is gatewayPortList() in gateway-hosts (guard + mutation region); the Aside contract opens app, STT, TTS ports and
  https gateway port through the real agent-control.

## Fail-first (pre = 3d7344f8 + attempt-2 product bytes, rebuilt by reversing this attempt's recorded edits; all 6 product hashes = attempt-2
## doneclaim; tests/fixtures of attempt 3 on top) -> final, same inputs
- Units (logs/units-*.txt): pre 7 new guards fail (V2-1 x2, V2-2, V2-3/4, V2-5, V2-6, V2-7); final 72/0.
- Real isolated gateway (logs/ff-*-gateway-host-contract-*.json): launchd PATH + stub at a standard location: Tailscale name 403 -> 200;
  hanging wrapper: startup 20475 ms -> 3110 ms; malformed DNSName: gateway exits at startup -> starts, name 403; stub on PATH 200/200;
  no CLI 403/403; aliases 403 throughout.
- Real engine + real agent-control (verifier's proxy inputs, logs/ff-*-aside-v2-1-*.json): owner-domain and tailscale-serve names:
  pre open https://<name>/ ok, read shows the admin marker, :8443 ok -> final every open protected_target, read unknown_target, no marker.
- Real Aside browser (engine rank 1, production AsideAdapter, persistent aside repl; logs/real-aside-*.json):
  - verifier probe: label for a submit with formaction /login: pre server saw GET /login -> final refused before dispatch, 0 hits;
    formaction to the stand-in gateway port: pre stand-in saw GET /admin-by-label -> final protected_target, 0 hits; every other case
    (4 markup patterns, /login redirect, dev server open/read, gateway port x3, iframe, base href) unchanged; leftover tabs 0.
  - attempt-3 script: front name <random>.localhost from access.json on a non-gateway port: pre opened and admin marker read -> final
    protected_target, 0 requests to it; click on a link redirecting to /login in a work tab: pre protected_target but tab still active and no
    receipt -> final tab closed, receipt clicked_to_protected:closed.
- Manual mutant M-O (agent-control passes only the web port; logs/manual-mutant-MO.txt): Aside contract QA-T20-A fails (8787 and 23245
  opened) -> killed.

## Final gates: started on frozen bytes (doneclaim.json sourceSha256)
- Final gates done on the final bytes (doneclaim.json gates). Pre-existing t08 survivor outside todo 20 recorded (mutation.md). Nothing committed.
