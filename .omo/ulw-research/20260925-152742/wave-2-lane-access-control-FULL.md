Ask: reliability-and-access-control review for a single-owner home assistant (Discord bot now, companion app later, agent CLI on an M4 MacBook) - wanted: a cited research report with two designs per area, one recommendation each, and closing CLAIMS/EXPAND sections. For you: 8/9 done; the report below is the deliverable. It was built from 58 official pages fetched this session, every cited URL was machine-checked against the fetched set (56/56 present), and zigmini is treated strictly as a black box per the relayed steering. One housekeeping note: I briefly wrote a paraphrase of that steering into my memory `boundaries.md`; the lead has since replaced it with the user's verbatim words and I made no further memory writes. Now: Deliver final report with CLAIMS and EXPAND. Next: none.

---

# Reliability and access-control review: single-owner home assistant on a Mac

## 0. Architecture surveyed (contract level)

```
[Discord DM] ─┐                       ┌─> [brain: zigmini]  (black box; untrusted for authz)
[companion app, later] ─> [gateway on Mac] ─┤
                (channel adapters,           └─> [actor: omo host daemon / agent CLI]
                 principal, policy, audit)          (executes tools on the Mac)
```

Blast radius: whoever can talk to the gateway as "owner" can drive the actor; the actor runs with the owner's macOS user rights. So the security boundary is the **gateway envelope** (who is speaking) and the **actor policy** (what may run), not the brain. Everything below hangs off two contract fields the gateway must stamp on every inbound message and every outbound action request:

- `principal = {channel, id, verified: true|false}` - set only by the channel adapter, never by the brain.
- `taint = true|false` - set once a session has ingested any non-owner content (web page, file, tool output from the internet, message from another user).

---

## 1. Owner-only access for the Discord bot

### What the platform gives you (facts)

- Every Discord interaction carries the invoking user's snowflake ID: `member` (with nested `user`) when invoked in a guild, `user` when invoked in a DM ([receiving-and-responding](https://docs.discord.com/developers/interactions/receiving-and-responding)). Gateway message events carry `author.id`. IDs are stable; usernames are not.
- Bot DMs are exempt from the privileged Message Content intent: "Apps without the intent will receive empty values ... with a few exceptions: ... Content in DMs with the app" ([gateway intents](https://docs.discord.com/developers/events/gateway#message-content-intent)). A DM-only bot therefore needs **no privileged intents**; a guild bot needs Message Content (and Server Members if you resolve names) ([Hermes Discord setup](https://hermes-agent.nousresearch.com/docs/user-guide/messaging/discord)).
- `bot_public: false` means "only the app owner can add the app to guilds" ([application object](https://docs.discord.com/developers/resources/application)). Combined with not enabling User Install ([user-installable apps](https://docs.discord.com/developers/tutorials/developing-a-user-installable-app)), the set of people who can even open a DM with the bot is bounded by the guilds *you* installed it in.
- Interactions must be acknowledged within 3 seconds; the interaction token lives 15 minutes ([receiving-and-responding](https://docs.discord.com/developers/interactions/receiving-and-responding)). Buttons carry a developer-chosen `custom_id` (1-100 chars) that is echoed back in the click interaction ([components reference](https://docs.discord.com/developers/components/reference)).
- If you use an HTTP **Interactions Endpoint URL** you must expose a public endpoint and verify `X-Signature-Ed25519`/`X-Signature-Timestamp` on every request ([interactions overview](https://docs.discord.com/developers/interactions/overview)). Gateway (websocket) mode needs no inbound endpoint at all, which is what keeps the Mac off the internet in section 2.
- Bots that open many DMs get rate-limited or blocked ([Create DM warning](https://docs.discord.com/developers/resources/user#create-dm)); notifications and approval prompts should reuse the owner's existing DM channel.

### How the two assistant frameworks implement default-deny

**OpenClaw** ([Discord access control](https://docs.openclaw.ai/channels/discord/access-control), [Pairing](https://docs.openclaw.ai/channels/pairing), [Security](https://docs.openclaw.ai/gateway/security)):
- `channels.discord.dmPolicy`: `pairing` (default) | `allowlist` (needs ≥1 `allowFrom`) | `open` (only valid when `allowFrom` contains `"*"`) | `disabled`. "If DM policy is not open, unknown users are blocked (or prompted for pairing in `pairing` mode)."
- Pairing: unknown sender's message is **not processed**; they get an 8-char code (no `0O1I`), codes expire after 1 hour, max 3 pending requests per channel account; approve via Control UI or `openclaw pairing approve discord <CODE>`.
- Ownership is separate from chat access: first CLI approval bootstraps `commands.ownerAllowFrom` (e.g. `discord:123...`); later approvals only grant DM access. Owner-only commands and **exec approval prompts** are routed to that owner.
- Guild side: `groupPolicy` default `allowlist`; guild must be listed by ID; `users`/`roles` by ID; name/tag matching is off unless `dangerouslyAllowNameMatching: true`; adding one channel entry turns the channel map into an allowlist; guild messages are mention-gated by default; access-group lookups **fail closed** on `Missing Access`.
- Discord action gates: `moderation`, `roles`, `presence` are disabled by default.
- State (pending requests + approved senders) lives in `~/.openclaw/state/openclaw.sqlite`, which the docs tell you to treat as sensitive "because these rows gate access to your assistant."

**Hermes Agent** ([messaging security](https://hermes-agent.nousresearch.com/docs/user-guide/messaging/), [Discord](https://hermes-agent.nousresearch.com/docs/user-guide/messaging/discord)):
- "By default, the gateway denies all users who are not in an allowlist or paired via DM. This is the safe default for a bot with terminal access."
- Allowlist by ID: `DISCORD_ALLOWED_USERS=284102345871466496`; allow-all requires an explicit `GATEWAY_ALLOW_ALL_USERS=true` ("NOT recommended for bots with terminal access").
- Pairing alternative: unknown DM senders get a one-time code; `hermes pairing approve discord <CODE>`, `hermes pairing revoke discord <id>`; codes expire after 1 hour, are rate-limited, and use cryptographic randomness.
- A second layer, `allow_admin_from` vs `user_allowed_commands`, splits "can reach the bot" from "what can they run", per scope (DM vs guild).

Both converge on the same shape: **authorization by stable platform ID, evaluated in the gateway before the model sees the message, with a human-approved pairing step as the only way in.**

### Design A - DM-only, single-ID allowlist (recommended)

- `dmPolicy: allowlist`, `allowFrom: ["<owner snowflake>"]`, `groupPolicy: disabled` (or no guild block at all), `bot_public: false`, User Install off, gateway websocket mode (no interactions endpoint).
- Unknown senders: drop silently (or a single fixed "not authorized" reply with no model call). No pairing queue to babysit after bootstrap.
- Owner == the only principal; the actor additionally re-checks `principal.id == OWNER_ID` for every tier ≥ 2 action (complete mediation, see section 3).

Trade-offs: smallest surface (no privileged intents, no guild membership drift, no other bots/webhooks in the room); no topic separation except DM threads; adding a second trusted person means a config change (fine for single owner). Failure mode: compromise of the owner's Discord account = full chat access, which is why section 3 pushes irreversible actions to an out-of-band confirmation.

### Design B - Private guild, role/channel allowlist

- Own guild, bot invited by you only, `groupPolicy: allowlist` with `guilds.<id>.users: ["<owner>"]`, one always-on channel (`requireMention: false`), DMs `disabled`.
- Gains: per-topic channels/threads, a dedicated `#approvals` channel, in-Discord audit trail, presence.
- Costs: needs Message Content intent (privileged, review-gated above thresholds); guild invites/integrations/webhooks become part of your attack surface; the "channel map becomes an allowlist" and mention-gating rules are easy to misconfigure into silence or over-exposure ([OpenClaw notes exactly this surprise](https://docs.openclaw.ai/channels/discord/access-control)).

### Recommendation

Design A for control, plus (optionally) a private guild used **write-only** as an audit mirror (bot posts summaries to `#audit`, never reads there). Reasoning: least privilege at the platform level, no privileged intents, no inbound endpoint, and the OpenClaw/Hermes defaults already encode this pattern; you keep pairing mode only for the first bootstrap, then flip to `allowlist`. Assumed boundary: the gateway is the only component that talks to Discord. Risks: owner-account takeover (mitigated in section 3), bot-token leak (section 4: the token is a bearer credential that lets anyone impersonate the bot to you), and DM rate-limits if the bot spams new DM channels.

---

## 2. Private remote reachability for the home Mac

### Tailscale (facts)

- A tailnet is "your private space, inaccessible from the public internet"; each device gets a CGNAT-range Tailscale IP ([tailnet](https://tailscale.com/kb/1136/tailnet)). MagicDNS (on by default for tailnets created after 2022-10-20) gives `machine.tailnet-name.ts.net` names ([MagicDNS](https://tailscale.com/kb/1081/magicdns)).
- Connections are WireGuard end-to-end; direct UDP when NAT traversal succeeds, otherwise relayed via DERP (or a peer relay). "Any device that can open an HTTPS connection to an arbitrary host can build a tunnel using DERP relays" ([connection types](https://tailscale.com/kb/1257/connection-types)). DERP servers cannot decrypt traffic because private keys never leave the device ([DERP](https://tailscale.com/kb/1232/derp-servers)).
- **Serve** = share a local port with the tailnet only; TLS via `tailscale cert`; ACLs apply to Serve like any service; it injects `Tailscale-User-Login` / `-User-Name` identity headers and strips spoofed ones; the docs recommend the backend listen on localhost only so the headers can't be forged from the LAN ([Serve](https://tailscale.com/kb/1312/serve)). **Funnel** = public internet ingress via Tailscale's TCP-proxy relays; TLS only; ports 443/8443/10000 only; non-configurable bandwidth limits; "on macOS, you must use one of the open source variants"; a port is either Serve (private) or Funnel (public), whichever was configured last ([Funnel](https://tailscale.com/kb/1223/funnel)).
- Policy: the engine is deny-by-default, **but** a fresh tailnet ships an allow-all policy file and "in the absence of an `acls` section, Tailscale applies the default allow all policy" ([ACLs](https://tailscale.com/kb/1018/acls)). Grants add `src`/`dst`/`ip`/`app` with app capabilities that Serve can forward as a `Tailscale-App-Capabilities` header ([Grants](https://tailscale.com/kb/1324/grants), [Serve](https://tailscale.com/kb/1312/serve)). `autogroup:self` = "a user's own devices from their own devices" ([policy syntax](https://tailscale.com/kb/1337/policy-syntax)).
- HTTPS caveat: enabling certs publishes `machine.tailnet.ts.net` in Certificate Transparency logs; "Do not enable the HTTPS feature if any of your machine names contain sensitive information" ([Enabling HTTPS](https://tailscale.com/kb/1153/enabling-https)).
- Reliability knobs: node keys expire after 180 days by default and "connections to/from the given endpoint will stop working"; disable key expiry for the Mac in the admin console ([key expiry](https://tailscale.com/kb/1028/key-expiry)). macOS has three variants: Standalone (system extension, recommended), App Store (sandboxed, runs as the local user, known Screen Time conflicts), and open-source `tailscaled` (CLI-only, "only recommended for unattended installs managed by experienced macOS system administrators", and the only one that supports Funnel); never install two variants at once ([macOS variants](https://tailscale.com/kb/1065/macos-variants)). The iOS app installs a VPN configuration and uses push notifications to warn about key expiry ([iOS install](https://tailscale.com/kb/1020/install-ios)).

### Cloudflare Tunnel + Access (facts)

- `cloudflared` makes **outbound-only** connections; no public IP or inbound port on the Mac; you can firewall all inbound ([Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/)).
- Publishing a hostname without an Access application makes it "available to anyone on the Internet"; Access is deny-by-default and a user must match an Allow policy; the origin must validate the `Cf-Access-Jwt-Assertion` JWT (or enable "Protect with Access" in cloudflared) so misrouted requests are rejected ([self-hosted app](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/), [validate JWTs](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)). Policy actions: Allow / Block / Bypass / Service Auth ([policies](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/)). For one owner you can use One-time PIN to your email instead of an IdP ([OTP](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)); machines authenticate with `CF-Access-Client-Id`/`CF-Access-Client-Secret` service tokens with a chosen duration ([service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)).
- WebSockets: proxied on all plans, no extra config; Cloudflare closes idle WebSockets and says to implement a client heartbeat; custom idle timeout is Enterprise-only ([WebSockets](https://developers.cloudflare.com/network/websockets/)). Plain HTTP responses hit a 125 s proxy read timeout (524) that is adjustable only for Enterprise zones ([connection limits](https://developers.cloudflare.com/fundamentals/reference/connection-limits/)).
- Non-HTTP/UDP: published hostnames are HTTP(S)/WebSocket; "private network routes can expose both HTTP and non-HTTP resources", but then "end users must connect their device to Cloudflare" with the Cloudflare One (WARP) client ([private networks](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/private-net/), [WARP-to-Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/private-net/cloudflared/)). Cloudflare's TURN relay for WebRTC is a separate product: free only with their SFU, otherwise $0.05/GB egress ([TURN](https://developers.cloudflare.com/realtime/turn/)).

### Which keeps the service off the public internet?

| | Tailscale Serve | Cloudflare Tunnel + Access | Tailscale Funnel |
|---|---|---|---|
| Mac IP hidden / no inbound port | yes | yes | yes |
| Service resolvable from public DNS | no (tailnet-only names) | **yes** (public hostname, Access login page for the world) | yes |
| Unauthenticated packet reaches your process? | never (needs a tailnet node key) | never (edge stops it), but your hostname is a public target | yes, TLS-terminated by tailscaled |
| Identity you can trust at the origin | node key + `Tailscale-User-Login` headers | JWT with `aud` you validate | none |

Only Tailscale Serve keeps the service *non-existent* to the internet. Cloudflare keeps it *unreachable without auth* but publicly addressable.

### What each means for a phone app (WebSocket / WebRTC)

- **WebSocket**: works on both. Over Tailscale, connect to `wss://jarvis.<tailnet>.ts.net` (Serve) or straight to the tailnet IP; no edge timeouts. Over Cloudflare, implement ping/pong or the idle close will bite; keep long LLM turns on WS/SSE with periodic frames because of the 125 s HTTP read timeout.
- **WebRTC**: over Tailscale the phone and Mac share one L3 network, so ICE host candidates on 100.x addresses connect directly and **no STUN/TURN is needed**; Tailscale does the NAT traversal/relay underneath. Over Cloudflare, media (UDP) does not ride a published hostname; you need either WARP on the phone (a VPN client anyway) or a TURN relay (paid), plus your own signaling over the WS.
- Both require an agent on the phone: Tailscale app (VPN profile) vs. Access login in a webview (+ WARP if you need UDP).

### Design A - Tailscale-only (recommended)

Mac runs the Standalone variant, key expiry disabled, gateway bound to localhost and exposed via `tailscale serve` on 443; phone runs Tailscale. Policy file: replace allow-all with one grant `src: ["autogroup:member"] -> dst: ["tag:jarvis"], ip: ["tcp:443", "udp:*"]` (or `autogroup:self` if the Mac stays user-owned) so a future shared/guest device can't reach the gateway. Trust `Tailscale-User-Login` only because the backend listens on localhost. No Funnel.

Failure modes: iOS VPN not up (user-visible, recoverable); Tailscale account compromise (your SSO identity is the root of trust - protect it with hardware 2FA; my recommendation, not a doc claim); machine name in CT logs (pick a bland name); App Store variant quirks. Cost: none beyond your existing plan; migration cost: install + `tailscale up` on the new Mac, re-tag.

### Design B - Cloudflare Tunnel + Access + TURN

`cloudflared` as a launchd service, hostname `jarvis.example.com`, Access app with Allow = your email (OTP) and a Service Auth policy for the app's service token, JWT validated in the gateway, WebSocket heartbeat, TURN for WebRTC. 

Failure modes: public hostname is a standing target (scanners, Access login abuse, CT-visible); embedded service token is a long-lived bearer credential on the phone; proxy timeouts; third-party TURN cost; two vendors (Cloudflare + your DNS) in the reliability path. It earns its place only if you later need **third-party ingress** (e.g. a Discord Interactions Endpoint URL or external webhooks) - and even then Funnel or a tiny public relay can cover that without moving the app path.

### Recommendation

Design A. It is the only option that meets "keep the service off the public internet" literally, WebRTC works with zero extra infrastructure, and the identity story (node key → user → headers) is simpler than JWT validation. OpenClaw's own mobile pairing already fails closed on plaintext tailnet routes and expects "Tailscale Serve or another `wss://` URL" for full access ([Pairing](https://docs.openclaw.ai/channels/pairing)), which fits this design directly.

---

## 3. Human-in-the-loop approval design

### Design references (facts)

- OWASP LLM01:2025 prevention includes "Enforce privilege control and least privilege access", "Require human approval for high-risk actions", and "Segregate and identify external content" ([LLM01](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)).
- OWASP LLM06:2025 names the root causes as excessive functionality, permissions, and autonomy; prescribes minimal extensions, avoiding open-ended ones ("run a shell command, fetch a URL"), least-privilege downstream identities, human-in-the-loop for high-impact actions, and "Implement authorization in downstream systems rather than relying on an LLM to decide if an action is allowed"; logging/monitoring and rate limiting are listed as damage limiters, not preventers ([LLM06](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/)).
- Willison's lethal trifecta: private data + untrusted content + external communication ⇒ exfiltration; "Guardrails won't protect you"; the only robust move is to avoid the combination, and quoting the design-patterns paper: "once an LLM agent has ingested untrusted input, it must be constrained so that it is impossible for that input to trigger any consequential actions" ([lethal trifecta](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/), [design patterns](https://simonwillison.net/2025/Jun/13/prompt-injection-design-patterns/)).
- Implemented reference: OpenClaw exec approvals - `mode: deny | allowlist | ask | auto | full`; "If the companion app UI is not available, any request that would normally prompt is resolved by the ask fallback (default: `deny`)"; approvals bind "canonical execution context: cwd, exact argv, env binding when present, and pinned executable path"; a node exec waits for the decision inside the originating tool call and "a late approval cannot restart it"; chat surfaces offer allow-once / allow-always / deny ([exec approvals](https://docs.openclaw.ai/tools/exec-approvals)).

Your assistant *is* the trifecta by design (it reads your Mac, it will read web/email/tool output, it can send Discord messages and HTTP). You cannot remove private data or external comms, so the design has to (a) narrow untrusted content (section 1), (b) make external communication and destruction gated actions, and (c) tighten the gate once a session is tainted.

### Tiers (deterministic, classified by the actor, never by the brain)

| Tier | Definition | Examples | Policy (clean session) | Policy (tainted session) |
|---|---|---|---|---|
| T0 read-only | no state change, no egress | read files, calendar read, local search, status | auto, logged | auto, logged |
| T1 reversible | local change with an undo handle | write in workspace, git commit on a branch, timer, draft | auto, logged with undo ref | **approve** |
| T2 external-effect | leaves the Mac or touches the world | send Discord/email, HTTP POST, webhook, home-device action, purchase | approve (button) | approve (button) + destination must be allowlisted |
| T3 irreversible | destroys or changes trust | delete outside workspace, `rm -rf`, `sudo`, spend money, edit allowlists/policy/audit log, rotate credentials | approve + typed confirmation + out-of-band | **deny** (re-issue from a clean session) |

Rules that make the tiers hold:
1. Tier is computed from `(tool, args)` by allowlist/pattern in the actor; the brain may *request* a higher tier, never a lower one (OWASP LLM06: authorization downstream).
2. Prefer narrow tools over `shell`: a `send_owner_dm` tool is T2 with a fixed recipient; a generic `http_fetch` is untrusted-content ingestion and flips `taint`.
3. Any egress destination not on the owner allowlist (your own DM, your own email, named devices/domains) is T3 regardless of what the brain says - this is the trifecta's exfiltration leg.
4. `askFallback = deny`: if no approval surface is reachable, the action fails closed.

### Approve/deny mechanics on Discord

- Approval request = message with the **exact canonical action** (tool, args, cwd, hash) and two buttons: Approve (`style: 3`) / Deny (`style: 4`), `custom_id = "appr:<random single-use id>"`.
- On click: verify `interaction.user.id == OWNER_ID`, the id is pending and unexpired (≤10 min; well inside the 15-minute token, and tied to the originating request like OpenClaw's "pending authority"), then respond `DEFERRED_UPDATE_MESSAGE` (type 6) within 3 s, execute, and edit the message with the outcome and `disabled: true` on both buttons. Anything else → 401-equivalent "not authorized", logged.
- T3 adds a modal text input (type the action name) and, when the companion app or a local macOS prompt exists, an **out-of-band** confirmation - because a stolen Discord session would otherwise both request and approve.
- "Allow always" only for T1/T2 with a bounded TTL or an explicit allowlist entry; never for T3 (mirrors OpenClaw's allow-once/allow-always/deny split with the always option scoped).

### Audit log

Append-only JSONL/SQLite owned by the actor, written **before** (intent) and **after** (result): `ts, request_id, session, principal, taint, tool, args_redacted, args_hash, tier, decision (auto|approved|denied|expired|fallback-deny), approver_id, approver_surface, result, duration, error`. The log file is itself T3-protected (no tool may write it), rotated, and backed up encrypted (section 4). Mirror one-line summaries to the write-only `#audit` channel from section 1 so you see activity where you already look. Add per-tool rate limits (OWASP LLM06 damage limiter) so a runaway loop can't burn through T2 approvals or API budgets.

### Design A - policy in the actor (recommended) vs Design B - policy in the brain

B (brain decides when to ask, channel renders buttons) is simpler to build and reads naturally, but an injected brain can simply not ask; it violates both OWASP's "authorization downstream" and the design-patterns principle. A costs a small policy module in the actor plus the `principal`/`taint` fields in the contract, and is testable without any model in the loop. Choose A; let the brain propose, let the actor dispose.

---

## 4. Secret storage on macOS that survives moving to a new Mac

Secrets in scope: Discord bot token, LLM/API keys, Tailscale auth key (if pre-authorised), the gateway's pairing/allowlist store (sensitive per OpenClaw), the audit log, and the root key of whichever scheme you pick.

### macOS Keychain via `security` (facts)

- `security add-generic-password -a <account> -s <service> -w` (put `-w` last to be prompted), `-T <appPath>` to trust a specific binary, `-A` = "Allow any application to access this item without warning (insecure, not recommended!)"; `find-generic-password -w` prints only the password; partition lists further restrict access by code signature and require the keychain password to change ([security(1)](https://keith.github.io/xcode-man-pages/security.1.html)).
- The keychain is an SQLite database on the file system; items are AES-256-GCM encrypted with keys that round-trip through the Secure Enclave; "This device only" classes are "useless if it's restored to a different device" ([keychain data protection](https://support.apple.com/guide/security/keychain-data-protection-overview-secb0694df1a/web)). Third-party items do **not** sync to iCloud Keychain unless the app sets `kSecAttrSynchronizable` (the `security` CLI has no such flag) ([secure keychain syncing](https://support.apple.com/guide/security/secure-keychain-syncing-sec0a319b35f/web)). The login keychain's security rests on your login password ([Keychain Access guide](https://support.apple.com/guide/keychain-access/what-is-keychain-access-kyca1083/mac)); Migration Assistant transfers user accounts, files and settings from a Mac or Time Machine backup ([Migration Assistant](https://support.apple.com/en-us/102613)).

Trade-offs: zero extra tooling and no plaintext at rest; but access prompts break unattended daemons unless `-T` is set for the exact binary (and re-prompts after that binary updates, which is a silent-outage vector), nothing is git-versioned, and portability depends on Migration Assistant/Time Machine carrying the login keychain - not on something you can `git clone`.

### 1Password CLI (facts)

- `op run -- <cmd>` loads `op://vault/item/[section/]field` references into the environment "only for the duration of the subprocess" with stdout/stderr masking; `op inject -i tpl -o file` renders config files (default mode 0600, delete when done) ([op run](https://developer.1password.com/docs/cli/reference/commands/run/), [op inject](https://developer.1password.com/docs/cli/reference/commands/inject/), [secret references](https://developer.1password.com/docs/cli/secret-references/)).
- Interactive auth via the desktop app (Touch ID) ([app integration](https://developer.1password.com/docs/cli/app-integration/)); manual sessions "expire after 30 minutes of inactivity" ([sign in manually](https://developer.1password.com/docs/cli/sign-in-manually/)); unattended use needs a **service account** token scoped to specific vaults, with usage reports ([service accounts](https://developer.1password.com/docs/service-accounts/)).

Trade-offs: best portability (new Mac = install `op`, sign in) and a real audit trail; but a daemon needs a service-account token that is itself a bootstrap secret you must store somewhere (Keychain), and you take a vendor/network dependency on the startup path.

### sops + age in git (facts)

- sops encrypts only leaf values of YAML/JSON/ENV/INI and uses the tree structure for an integrity check, so keys stay readable and diffs are meaningful; `--age <recipient>` or `SOPS_AGE_RECIPIENTS`; identities are read from `~/Library/Application Support/sops/age/keys.txt` on macOS, `SOPS_AGE_KEY_FILE`, or `SOPS_AGE_KEY`; `.sops.yaml` `creation_rules` with `path_regex` pick recipients per file; `sops updatekeys` re-wraps the data key for new/removed recipients; `sops exec-env file 'cmd'` passes secrets to a process "so the plaintext secrets never touch the disk" ([sops README v3.9.4](https://github.com/getsops/sops/blob/v3.9.4/README.rst)).
- age: `age-keygen`, multiple `-r` recipients (every recipient can decrypt), SSH keys usable as recipients/identities, passphrase mode, YubiKey plugin ([age](https://github.com/FiloSottile/age)). Secure Enclave plugin exists, but "The private key is bound to the secure enclave of your machine, so it cannot be transferred to another machine ... make sure you also encrypt any long-term data to an alternate backup key" ([age-plugin-se](https://github.com/remko/age-plugin-se)); the Enclave's UID "isn't available for access or storage by Apple" and ties data to one device ([Secure Enclave](https://support.apple.com/guide/security/secure-enclave-sec59b0b31ff/web)).

Trade-offs: the repo *is* the backup, offline, vendor-free, reviewable; but the age identity is a single root secret (protect and back it up), old encrypted values persist in git history (a leaked secret must be **rotated**, not just re-encrypted), and `exec-env` needs the identity readable at launch.

### Design A - sops+age repo, identity escrowed (recommended)

- `secrets.enc.env` in the private config repo, `.sops.yaml` with two recipients: the Mac's age key and a **backup recipient** (a passphrase-protected key kept in 1Password, or a YubiKey/SSH key). Launch: `sops exec-env secrets.enc.env 'gateway'` from launchd.
- Age identity at rest: either the sops default path (0600, FileVault-protected) or fetched at boot from Keychain (`security find-generic-password -s age-identity -w` → `SOPS_AGE_KEY`), which keeps it off disk at the cost of the `-T` re-prompt risk.
- Rebuild on a new Mac = clone + restore one identity (from 1Password or the passphrase file) + `sops updatekeys` if you rotate to a fresh per-Mac key. Pairing store and audit log get backed up with `age -r` in binary mode on a schedule.

### Design B - 1Password as source of truth

Service account scoped to a `jarvis` vault, token in Keychain, `op run --env-file=jarvis.env -- gateway`. Cleanest rotation story and usage reports; higher fit if you already run everything through 1Password. Costs: bootstrap secret still lives in Keychain; startup depends on 1Password availability; secrets are not versioned alongside config.

### Design C - Keychain-only + Migration Assistant

Fine for a single machine you never rebuild from scratch; fails the "clean reinstall to another MacBook" goal because nothing about the secret set is reproducible from a repo.

### Recommendation

Design A, with 1Password holding the backup age identity. It matches a portable, git-versioned setup best; it works offline; and the only thing you must never lose is one small key you keep in two places. Rules that make it safe: rotate rather than re-encrypt after any suspected leak; never encrypt only to a Secure-Enclave key; keep Discord token and API keys in the sops file, not in launchd plists or shell history.

---

## Cross-cutting reliability notes

- Run gateway/actor/tailscaled/cloudflared under launchd with keep-alive; Discord Gateway mode auto-resumes and needs no inbound port; reuse the owner DM channel for prompts.
- Disable Tailscale key expiry on the Mac; choose one macOS variant and stick to it.
- After a reboot with FileVault, nothing runs until you log in; auto-login trades secret-at-rest safety for availability - decide explicitly. (Operational judgment, not from the fetched docs.)
- Every "unknown state" path must fail closed: unknown sender → drop; no approval surface → deny; identity lookup error → unauthorized (as OpenClaw does).

## CLAIMS
- CLAIM: OpenClaw's Discord `dmPolicy` defaults to `pairing`, and unknown senders' messages are not processed until approved (8-char codes, 1 h expiry, 3 pending per account). - RISK: normal - SOURCES: https://docs.openclaw.ai/channels/discord/access-control ; https://docs.openclaw.ai/channels/pairing - COUNTER: container images default to an exposed bind and need auth ([security](https://docs.openclaw.ai/gateway/security)); defaults may shift between releases. - PRIMARY: docs.openclaw.ai (vendor docs)
- CLAIM: Hermes Agent denies all users not in an allowlist or paired via DM by default; allow-all requires an explicit `GATEWAY_ALLOW_ALL_USERS=true`. - RISK: normal - SOURCES: https://hermes-agent.nousresearch.com/docs/user-guide/messaging/ - COUNTER: email channel ignores unknown senders instead of pairing; the admin/user split only gates slash commands today. - PRIMARY: hermes-agent.nousresearch.com
- CLAIM: Discord bot DMs are exempt from the privileged Message Content intent, so a DM-only bot needs no privileged intents. - RISK: normal - SOURCES: https://docs.discord.com/developers/events/gateway#message-content-intent - COUNTER: guild messages still need the intent unless the bot is mentioned; Hermes' setup guide assumes guild use and enables it. - PRIMARY: docs.discord.com
- CLAIM: The invoking user's ID is present on every interaction (`member` in guilds, `user` in DMs), interactions must be acknowledged within 3 s, and tokens last 15 min. - RISK: normal - SOURCES: https://docs.discord.com/developers/interactions/receiving-and-responding - COUNTER: none found. - PRIMARY: docs.discord.com
- CLAIM: `bot_public: false` restricts adding the app to guilds to the app owner, bounding who can DM the bot. - RISK: normal - SOURCES: https://docs.discord.com/developers/resources/application - COUNTER: user-installable apps can be DM'd by whoever installs them; keep User Install disabled ([tutorial](https://docs.discord.com/developers/tutorials/developing-a-user-installable-app)). - PRIMARY: docs.discord.com
- CLAIM: Tailscale Serve exposes a service to the tailnet only and adds `Tailscale-User-Login` identity headers; Funnel exposes it to the public internet on ports 443/8443/10000 with bandwidth limits and, on macOS, requires the open-source variant. - RISK: high - SOURCES: https://tailscale.com/kb/1312/serve ; https://tailscale.com/kb/1223/funnel - COUNTER: Funnel is labelled beta and its limits can change; identity headers are absent for tagged devices and for Funnel traffic. - PRIMARY: tailscale.com/kb
- CLAIM: A new tailnet ships an allow-all policy; the engine is deny-by-default only once an `acls`/grants section exists. - RISK: high - SOURCES: https://tailscale.com/kb/1018/acls ; https://tailscale.com/kb/1337/policy-syntax - COUNTER: the docs describe access control as deny-by-default in principle; the default file is what allows all. - PRIMARY: tailscale.com/kb
- CLAIM: Tailscale traffic is end-to-end WireGuard; DERP relays cannot decrypt it and work anywhere HTTPS works, so WebRTC between two tailnet nodes needs no separate TURN. - RISK: normal - SOURCES: https://tailscale.com/kb/1257/connection-types ; https://tailscale.com/kb/1232/derp-servers - COUNTER: relayed paths have lower throughput/QoS than direct; the "no TURN needed" inference is mine, derived from both peers sharing one L3 network. - PRIMARY: tailscale.com/kb
- CLAIM: Enabling Tailscale HTTPS publishes machine and tailnet names to Certificate Transparency logs. - RISK: normal - SOURCES: https://tailscale.com/kb/1153/enabling-https - COUNTER: access remains gated by Tailscale; only names leak. - PRIMARY: tailscale.com/kb
- CLAIM: Tailscale node keys expire after 180 days by default and connections stop; key expiry can be disabled per device. - RISK: normal - SOURCES: https://tailscale.com/kb/1028/key-expiry - COUNTER: the period depends on the tailnet setting; iOS pushes warnings before expiry ([iOS](https://tailscale.com/kb/1020/install-ios)). - PRIMARY: tailscale.com/kb
- CLAIM: Cloudflare Tunnel is outbound-only with no inbound port, but a published hostname without an Access app is reachable by anyone; Access is deny-by-default and the origin should validate `Cf-Access-Jwt-Assertion` against the app's `aud`. - RISK: high - SOURCES: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/ ; https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/ ; https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/ - COUNTER: cloudflared's "Protect with Access" can validate for you; Bypass policies can disable enforcement if misconfigured. - PRIMARY: developers.cloudflare.com
- CLAIM: Cloudflare proxies WebSockets on all plans but closes idle ones (custom idle timeout Enterprise-only) and enforces a 125 s proxy read timeout on HTTP responses (Enterprise-adjustable). - RISK: normal - SOURCES: https://developers.cloudflare.com/network/websockets/ ; https://developers.cloudflare.com/fundamentals/reference/connection-limits/ - COUNTER: exact idle value is unpublished; heartbeat mitigates. - PRIMARY: developers.cloudflare.com
- CLAIM: UDP/WebRTC media does not traverse a Cloudflare published hostname; it needs private-network routes with the WARP client on the phone, or a TURN relay (Cloudflare TURN is $0.05/GB unless used with their SFU). - RISK: normal - SOURCES: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/private-net/ ; https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/private-net/cloudflared/ ; https://developers.cloudflare.com/realtime/turn/ - COUNTER: `cloudflared access tcp` covers arbitrary TCP, not UDP; pricing can change. - PRIMARY: developers.cloudflare.com
- CLAIM: OWASP LLM01/LLM06 (2025) prescribe least privilege, human approval for high-impact actions, avoiding open-ended tools, and authorization enforced downstream rather than by the model; logging and rate limits only limit damage. - RISK: normal - SOURCES: https://genai.owasp.org/llmrisk/llm01-prompt-injection/ ; https://genai.owasp.org/llmrisk/llm062025-excessive-agency/ - COUNTER: OWASP states no fool-proof prevention exists for prompt injection. - PRIMARY: genai.owasp.org
- CLAIM: Willison's lethal trifecta (private data + untrusted content + external communication) is exploitable regardless of guardrails; the mitigation is structural constraint after ingesting untrusted input. - RISK: normal - SOURCES: https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/ ; https://simonwillison.net/2025/Jun/13/prompt-injection-design-patterns/ - COUNTER: the design-pattern paper trades away "arbitrary task" capability; vendors sell guardrails claiming high catch rates. - PRIMARY: simonwillison.net (author's post); arXiv 2506.08837 via that post
- CLAIM: OpenClaw exec approvals fail closed when no approval UI is reachable (`askFallback` default `deny`), bind approvals to canonical argv/cwd/executable, and invalidate late approvals. - RISK: normal - SOURCES: https://docs.openclaw.ai/tools/exec-approvals - COUNTER: gateway/node hosts default `security: full`, so the safe behaviour depends on configuring `mode`. - PRIMARY: docs.openclaw.ai
- CLAIM: macOS keychain items created by third-party tools do not iCloud-sync unless `kSecAttrSynchronizable` is set; "This device only" classes are useless on another device; `security -A` grants any app access and is documented as insecure. - RISK: normal - SOURCES: https://support.apple.com/guide/security/secure-keychain-syncing-sec0a319b35f/web ; https://support.apple.com/guide/security/keychain-data-protection-overview-secb0694df1a/web ; https://keith.github.io/xcode-man-pages/security.1.html - COUNTER: Migration Assistant moves user accounts/settings wholesale ([102613](https://support.apple.com/en-us/102613)), which in practice carries the login keychain; Apple's page does not name the keychain explicitly. - PRIMARY: support.apple.com; security(1) man page
- CLAIM: `op run` scopes secrets to a subprocess with masking; manual CLI sessions expire after 30 min inactivity; unattended use needs a vault-scoped service account. - RISK: normal - SOURCES: https://developer.1password.com/docs/cli/reference/commands/run/ ; https://developer.1password.com/docs/cli/sign-in-manually/ ; https://developer.1password.com/docs/service-accounts/ - COUNTER: desktop-app integration (Touch ID) avoids manual sign-in for interactive use ([app integration](https://developer.1password.com/docs/cli/app-integration/)). - PRIMARY: developer.1password.com
- CLAIM: sops encrypts only leaf values, reads age identities from `~/Library/Application Support/sops/age/keys.txt` on macOS or `SOPS_AGE_KEY(_FILE)`, supports `.sops.yaml` creation rules and `updatekeys`, and `exec-env` keeps plaintext off disk; age supports multiple recipients; Secure Enclave age keys are non-transferable. - RISK: normal - SOURCES: https://github.com/getsops/sops/blob/v3.9.4/README.rst ; https://github.com/FiloSottile/age ; https://github.com/remko/age-plugin-se - COUNTER: sops docs have moved to getsops.io (JS-rendered, not fetched); README cited at v3.9.4 tag; current behaviour could differ. - PRIMARY: getsops/sops README (tagged); FiloSottile/age README

## EXPAND
- LEAD: Tailscale tailnet lock - WHY: it removes the coordination server from the trust path (a compromised Tailscale account could otherwise add a node to your tailnet). - ANGLE: fetch tailscale.com/kb/1226/tailnet-lock and check whether a single-user, two-device tailnet can run it without losing recoverability.
- LEAD: iOS Tailscale on-demand/always-on VPN behaviour and coexistence with other VPNs - WHY: the companion app's reliability depends on the tunnel being up when the app opens. - ANGLE: Tailscale iOS KB pages on VPN On Demand and "conflicting VPN" troubleshooting; test cold-start latency to first WebSocket frame.
- LEAD: Discord DM channel reuse and per-route rate limits for a notification-heavy bot - WHY: approval prompts and audit mirrors are chatty; hitting Create DM limits would silently break approvals. - ANGLE: docs.discord.com rate-limits topic and the `X-RateLimit-*` headers; design a single cached DM channel ID.
- LEAD: launchd + FileVault + auto-login on an unattended Mac - WHY: after a reboot nothing runs until login, which is the availability/secret-at-rest trade-off the whole stack inherits. - ANGLE: Apple docs on auto-login with FileVault and on LaunchAgents vs LaunchDaemons for user-keychain access.
- LEAD: Keychain ACL re-prompt after binary updates (`-T` and partition lists) - WHY: it is a silent-outage vector for a daemon reading the age identity from Keychain. - ANGLE: test with a code-signed wrapper binary and `set-generic-password-partition-list`; compare with keeping the identity on disk under FileVault.
- LEAD: Cloudflare free-plan tunnel constraints (upload size, TOS on non-HTML traffic) if any public ingress is ever added - WHY: relevant only for a future webhook/Interactions Endpoint path. - ANGLE: developers.cloudflare.com tunnel "useful terms"/limits pages and the Delivering-videos policy referenced by the private-network doc.
- LEAD: Taint-aware tiering implementation patterns (Dual-LLM / CaMeL) for the brain-actor contract - WHY: section 3's `taint` flag is the load-bearing control; a quarantined-LLM pattern would let tainted sessions still do useful read-only work. - ANGLE: simonwillison.net CaMeL write-up (2025-04-11) and the arXiv 2506.08837 pattern definitions; map each pattern to which tier it unlocks.
- LEAD: 1Password offline cache and outage behaviour for `op run` at boot - WHY: if Design B (or the backup-identity escrow) is on the startup path, an outage becomes an assistant outage. - ANGLE: developer.1password.com CLI docs on caching (`OP_CACHE`) and service-account rate limits.