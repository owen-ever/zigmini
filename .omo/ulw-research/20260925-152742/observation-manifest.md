# Observation manifest
| obs_id | source | layer | group | independence | observer | observed_at | valid_at | artifact | anchor | contamination |
|---|---|---|---|---|---|---|---|---|---|---|
| O1 | gh api repos/owen-ever/zigmini | first-party API | G-github | direct | lead | 2026-09-25 | 2026-09-25 | /tmp/zig-scope.txt | "This repository is empty." private:true size:0 | none |
| O2 | omo --help (local v5.0.0-0.beta.90) | local binary | G-local | direct | lead | 2026-09-25 | 2026-09-25 | /tmp/zig-scope3.txt | app-server / host / --mode rpc | none |
| O3 | /Users/janos/openclaw-backup-20260728 | local files | G-local | direct | lead | 2026-09-25 | 2026-07-28 | /tmp/zig-scope2.txt | discord/ dir, workspace-*-zig | none |
| O4 | senpi docs/app-server.md L1-30,L140-150,L493-510 | vendor docs (local) | G-local-docs | package docs | lead | 2026-09-25 | beta.90 | /tmp/zig-verify2.txt | approval_policy always never; approvals flow | none |
| O5 | live omo app-server stdio probe | executed | G-exec | independent of docs | lead | 2026-09-25 | omo 5.0.0-0.beta.90 / senpi 2026.9.24-3 | verify-omo-app-server.md | config/read never/danger-full-access | none |
| O6 | senpi docs/security.md | vendor docs (local) | G-local-docs | | lead | 2026-09-25 | beta.90 | /tmp/zig-verify2.txt | 'No built-in sandbox'; permissionPreset full-access default | none |
| O7 | lane-omo-surface (haiku) report | agent read of package | G-lane | read same package | explore lane | 2026-09-25 | beta.90 | wave-1-explore-omo-surface.md | four surfaces | paths said ~/.senpi (actual ~/.omo); approval response shape unverified |
| O8 | /Users/janos/openclaw-backup-20260728 (openclaw.json, state/, credentials/) | local files | G-local-openclaw | user's own install | explore lane | 2026-09-25 | 2026-07-28 | wave-1-explore-openclaw-backup.md | absolute paths, sqlite WAL, secrets.json | lane asserted token non-portable (wrong) |
| O9 | brain-actor member lead 1 | agent read of package | G-member-A2 | independent read by different model | brain-actor | 2026-09-25 | beta.90 | (message) | omo = launcher over @code-yeongyu/senpi 2026.9.24-3; storage all under ~/.omo | none |
| O10 | discord.com gateway + interactions docs | primary docs | G-discord-docs | first-party | lead | 2026-09-25 | 2026-09 | wave-1-lead-discord-primary.md | MESSAGE_CONTENT privileged; 3s/15min | none |
| O11 | docs.discord.com voice-connections | primary docs | G-discord-docs | first-party | lead | 2026-09-25 | 2026-03-01 | same | E2EE-only calls from 2026-03 | none |
| O12 | github issues openclaw#24825, voice-recv#64, xhepi.dev | community | G-community | 3 independent projects | lead | 2026-09-25 | 2026-03..05 | same | bot voice receive broken | may be fixed later -> counter-search needed |
| O13 | lead web sweep (snippets) | search snippets | G-lead-web | | lead | 2026-09-25 | various | wave-1-lead-web-sweep.md | see file | snippets only |
| O14 | prior-art member: backup forensic counts (gateway.err.log) | local files | G-member-A3 | independent re-read by different model than O8 | prior-art | 2026-09-25 | 2026-07-28 | wave-1-member-prior-art-1.md | counts per error class | none |
| O15 | brain-actor member: senpi dist file:line approvals chain | package source | G-member-A2 | independent model read | brain-actor | 2026-09-25 | senpi 2026.9.24-3 | wave-1-member-brain-actor-1.md | approval-bridge.js:81-128 etc | none |
| O16 | lead sed of launcher.js/config.js/index.js/approval-bridge.js/daemon-launch-spec.json | package source | G-lead-src | lead direct read | lead | 2026-09-25 | beta.90 | /tmp/zig-verify3.txt | verbatim lines | none |
| O17 | browse lane rendered pages (30 screenshots) | rendered DOM | G-browse | independent render path vs fetch | lane-browse-2 | 2026-09-25 | live except FAQ snapshot 2026-01-28 | assets/screens/ | verbatim quotes | FAQ = archive snapshot |
