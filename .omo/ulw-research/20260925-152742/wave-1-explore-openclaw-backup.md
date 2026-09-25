# wave 1 explore lane-openclaw-backup (haiku fallback) - digest
- OpenClaw state: openclaw.json single-file SoT (+ many .bak/.clobbered), state/openclaw.sqlite + per-agent sqlite (WAL), memory/*.sqlite, credentials/discord-allowFrom.json (owner allowlist), discord-pairing.json, devices/paired.json, secrets.json (gateway token, Discord bot token, Gemini key - plaintext, redacted in report).
- .gitignore whitelist tracks only openclaw.json + agents/*/agent/*.json.
- Pain points (user's own history): absolute /Users/janos paths throughout config (agentDir, workspace, memorySearch.extraPaths, qmd command) -> reinstall needs sed; SQLite WAL => must stop gateway to back up consistently; config clobbered twice 2026-04-29 (concurrent writes); Discord token key renamed (auth.profiles -> channels.discord.token) requiring doctor cleanup; backup 07-28 missed later zigrix/heartbeat/tools migrations (live ~/.openclaw/backups/20260913-*).
- Gateway loopback 127.0.0.1:18709, tailscale mode off; remote UX came only via Discord threads.
- Contamination: lane claims "Discord token not portable / requires app re-registration" -> WRONG in general (bot token is reusable on any host; only one gateway connection per shard should run). Down-weighted.
## EXPAND (verbatim summary)
- LEAD: path-locked state, no export CLI, SQLite WAL backup pain, config drift between backups.
- DEAD END: automated path rewriting; openclaw export command.
