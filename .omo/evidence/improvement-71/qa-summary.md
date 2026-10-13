# Improvement 71 real-surface QA (isolated, work bbbd1dbb)

Isolated gateway: `bun src/main.ts` from the worktree, own temp ZGW_HOME/data (/tmp/zgw-qa71-*), port 43290, fake voice servers on temp ports (qa/out/ports.txt). Production ports and DB untouched.

| Step | Evidence | Result |
| --- | --- | --- |
| 1 on (voice.sh on) | qa/out/api-1-on.txt | health voice "on"; /api/tts 200, /api/transcribe 200, /api/voice 200 (fake STT/TTS called); /api/tts/summary 502 omo_not_connected (no OMO in QA, not a voice server) - PASS |
| 2 off by ./voice.sh off | qa/out/api-2-off-by-voice-sh.txt, qa/out/voice-sh.txt | fakes stopped; 4 voice APIs 503 {"error":"voice_disabled"}; zero fake calls; same gateway PID 33000 (no restart) - PASS |
| 3 on by web PUT + watch.sh | qa/out/put-on.txt, qa/out/watch.log, qa/out/api-3-on-by-web-put.txt | PUT 200 {"enabled":true}; watcher started the 3 fakes; APIs 200 again; same PID - PASS |
| 4 off by web PUT + watch.sh | qa/out/put-off.txt, qa/out/watch.log, qa/out/api-4-off-by-web-put.txt | watcher stopped the 3 fakes; APIs 503 voice_disabled; zero fake calls; same PID - PASS |
| Web off, desktop 1440 / mobile 390 | qa/shots/off-desktop.png, off-mobile.png | only #toggle-voice "음성 꺼짐" shown; mic, wake, clap, voice-reply hidden - PASS |
| Web toggle click -> on | qa/shots/on-desktop.png, on-mobile.png | file "on", GET {"enabled":true}; all four controls shown again; stored clap/wake choices restored - PASS |
| Host file -> off while page open | qa/shots/off-live-desktop.png | page hid the controls via voice.updated without reload - PASS |

Browser: owned headless Chrome 155 with a fresh temp profile, --use-fake-ui-for-media-stream --use-fake-device-for-media-stream, emulation only on its own tab; killed and profile deleted after the run. Screenshots (*.png) are git-ignored and stay local.
