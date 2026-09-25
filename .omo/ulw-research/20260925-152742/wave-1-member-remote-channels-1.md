# remote-channels interim (Fable) - Discord facts
1 MESSAGE_CONTENT privileged but approval only for verified apps (100+ guilds); DMs/@mentions exempt -> DM JARVIS needs no privileged intent.
2 3 s initial response, 15-min token; defer immediately; long turns post new messages. User logs: 932 'already acknowledged'.
3 2000 chars, 10 embeds; upload limit 20 MiB for bots since 2026-09-03 (was 10); Components V2 up to 40 components, 5 buttons/row.
4 100 global slash commands. 5 threads auto-archive 60/1440/4320/10080 min; OpenClaw threadBindings canonical.
6 user-installable apps -> DM without shared server.
7 no documented per-edit quota; '5 edits/5 s' is folklore; edit >=1 s cadence, honor headers.
8 DAVE: E2EE-only from 2026-03-01; @discordjs/voice 0.19.2 (2026-03-13) + davey: receive works per maintainers (#11419 closed, #11449); unofficial API. Python: discord.py 2.7 send-only; voice-recv #64 OPEN -> broken; Hermes decrypts via private discord.py internals (fragile).
9 Voice messages: IS_VOICE_MESSAGE flag; one audio attachment w/ duration_secs + waveform; OGG Opus 48k; bots can send and receive in DM without intent. OpenClaw handles inbound voice messages, voice.agentSession binding.
10 discord.js needs Node 24.17+; Bun ok for text, @discordjs/voice on Bun still issue #11313 (opus native).
11 change-log: Age Assurance 2026-09-22; channel obfuscation 2026-08-12.
UX parity: outside voice now = Discord voice messages (STT on Mac, reply as bot voice message + transcript); voice channel = feature-flagged stretch on Node worker; later app WebRTC.
