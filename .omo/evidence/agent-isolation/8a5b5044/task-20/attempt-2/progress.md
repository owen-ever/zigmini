# Todo 20 attempt 2 progress

Verifier st_01a22b7a: needs-fix (0.8), task-20/verify-attempt-1.json. Scope: V20-2, V20-3, V20-4, V20-5, V20-7. V20-1 unchanged (plan only, below).
Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t20 (branch feat/agent-isolation-8a5b5044-w4-t20, HEAD 3d7344f8, nothing committed).
Model: claude-opus-5-5. Resumed 2026-12-01 after the anthropic-subscription usage limit of 11-30 (no attempt-2 run had started then).
Owned scratch root: ~/Developer/zigmini-gateway-wt/.t20-root (OWNER marker). attempt1/ = frozen copy of the attempt-1 final bytes
(doneclaim.json sourceSha256) for fail-first.

## Status
- [ ] V20-2 click binding  - [ ] V20-3 navigate redirect  - [ ] V20-4 login forms  - [ ] V20-5 hashes  - [ ] V20-7 sentinels
- [ ] real Aside fail-first/pass  - [ ] light units, tsc, targeted contracts

## Done so far (2026-12-01)
- V20-2: page-side bind by localName/getAttribute/xlink:href resolved against document.baseURI, nearest link ancestor, <base target>,
  element holding a link or submitter or unresolvable destination = "unbound" (host clickRefusal -> target_identity_unclear).
  Simulator extended: XHTML (lower-case tagName), SVG (href object, xlink), base target, parent/children, redirects.
- V20-3: navigate script catches the goto error and still reports the tab; a landing on a protected page suspends and closes the owned
  tab (receipt navigated_to_protected) and answers protected_target.
- V20-4: credentialPath(pathname + hash) accepts .html/.htm/.php/.asp(x)/.jsp/.cgi/.do, ;params and #/ routes (one rule, host and in-page).
- V20-7: zgw_aside execute moved to asideExecutor() in agent-aside-tool.ts (held-guard region + guard; fixed always-run mutant drops the
  signal); Aside mutation suite gets a fixed always-run set of script-text mutants (PRELUDE/BODY).
- Real Aside browser (engine rank 1, production AsideAdapter, pages on the LAN address): fail-first on the attempt-1 bytes and pass on the
  fixed tree, logs/real-aside-attempt1.json, logs/real-aside-fixed.json.
- Unit fail-first: the 5 attempt-2 guards fail on the attempt-1 bytes (same inputs), pass on the fixed tree.

## V20-1 (operator decision 2026-12-01, card b2f72acf; supersedes the earlier "plan only")
- (b) src/gateway-hosts.ts: hostAllowed/originHosts (tool-permissions and attachments now call it; same exact host:port behaviour as before)
  and GatewayHostGuard on both listeners in src/main.ts (web sockets go through the same fetch). Names from existing config only:
  loopback spellings, ZGW_HOST/ZGW_LAN_HOST (not wildcards), every current interface address, os.hostname() and <name>.local,
  access.json url host. Refreshed every 30 s and once more before a refusal.
- In-repo clients checked (all send an allowed Host, no setup step): CLI pair/doctor/update/migrate/rotate-main/security-import/launchd and
  `zigmini scan` revision probe -> http://127.0.0.1:<web>; update handoff -> 127.0.0.1:<generation port>; bridge extensions
  (agent-control, agent-collaboration, attachment-read, git-guard, task-control) -> ZGW_WORK_URL or 127.0.0.1:<ZGW_PORT>; web UI same-origin;
  Android app -> its enrolled URL = access.json url (Tailscale name, home LAN or owner domain) or the Mac's private IPv4 (enroll.ts accessUrl);
  Android unit tests use their own local servers.
- NOT covered (no in-repo client; a deployment path in docs/operator.md:698): Tailscale Serve or another reverse proxy in front of the
  127.0.0.1 web port passes its own Host (*.ts.net or a custom domain). Unless that name is access.json's host it now gets forbidden_host.
  Options for the orchestrator: (1) accept and document; (2) add the Tailscale DNSName from `tailscale status --json` (existing
  systemTailscale/parseTailscale) to the names; (3) honour an operator-set extra name.
- (a) aside-targets.ts isProtectedUrl: loopback/local spellings protected only on a gateway port (the ports of gatewayOrigins); gateway
  origins and credential pages stay protected. agent-control passes every machine name x every gateway-owned port:
  web (ZGW_PORT, default 8700), app (ZGW_LAN_PORT, 8701), bridge slots (bridge-1, bridge, bridge+1; default 18990), STT (8787), TTS (23245),
  plus the gateway base origin; refreshed every 30 s. A dev server on 127.0.0.1:3000 is now listed/opened/read by a registered agent.
- Only registered agents: isProtectedUrl/AsideAdapter are used only by agent-control (agent sessions) and agent-tool-adapters (agent tool
  governance, where protectedHost still refuses every loopback/private address for webfetch). Main and work sessions do not load them.

## Final gates (2026-12-01, on the final bytes; table in doneclaim.json, raw results in logs/gate-runs.json)
- Copies without .git fail tests that need git (no-real-trash, the agent-tool-engine wrappers, agent-collaboration-fixture): those files
  were run in the worktree (= final bytes, hashes checked) and pass. This also explains attempt 1's "8 pre-existing" engine wrapper failures
  (verifier V20-6): they came from my scratch copy, not from the product.
- Mutation survivors of the first runs fixed by guards (mutation.md); final runs 0 survivors.
- Scratch root removed (cleanup.md). DoneClaim: doneclaim.json. Nothing committed.

## Tailscale amendment (orchestrator option 2)
- Tailscale DNS name added to the Host guard names through the existing parseTailscale; read off the request path (startup + 60 s timer). docs/operator.md and .ko.md Security notes updated together.
- Fail-first/pass on the real isolated gateway with a stub tailscale (logs/amend-*-gateway-host-*.json). Delta gates in doneclaim.json amendmentTailscale; final hashes in doneclaim.json sourceSha256.
