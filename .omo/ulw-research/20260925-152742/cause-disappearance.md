# Cause disappearance
| cause | expected truth | previous obs | last_seen | disconfirming obs | replacement | status | no longer observed |
|---|---|---|---|---|---|---|---|
| K1 | reinstall on new Mac is easy (I8) | OpenClaw config hardcodes /Users/janos paths (O8) | 2026-07-28 | - | design: env-rooted JARVIS_HOME | open (design target) | n/a |
| K2 | backup while running (I7) | SQLite WAL needs gateway stop (O8) | 2026-07-28 | - | VACUUM INTO / sqlite .backup or JSONL SoT | open | n/a |
| K3 | bot can receive Discord voice (I1) | receive broke with DAVE (O12, 2026-03) | 2026-03-09 (#11445) | @discordjs/voice 0.19.2 padding fix + #11419 closed | JS path works unofficially; Python still broken | partially disappeared (JS) | yes for JS, no for Python |
