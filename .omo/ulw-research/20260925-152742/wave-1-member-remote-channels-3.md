# remote-channels A6 interim (Fable)
- WS = control/text/approvals/HUD state; WebRTC = media. LiveKit self-host ports 7880/7881/UDP 50000-60000; SDKs JS/Swift/Android/Flutter/RN. Pipecat RTVI client protocol = voice event vocabulary.
- APNs token auth (paid dev program); Live Activities via ActivityKit push-to-start = outside HUD on Lock Screen; PushKit requires CallKit ('JARVIS calling').
- PWA: iOS Web Push only for Home Screen apps (16.4+); no CallKit/Live Activities/App Intents -> PWA for home HUD, native for outside voice.
- App Intents June 2026 (Apple Intelligence schemas); AppShortcut 'Ask JARVIS', Control Center control, Watch via WatchConnectivity (no Tailscale on watchOS).
- Tailscale (P2P WireGuard, UDP ok, Serve tailnet-only, Funnel 443/8443/10000 TLS only; iOS one VPN at a time) vs Cloudflare Tunnel (outbound-only, HTTP/WS only, WebRTC needs TURN; CF Realtime TURN free with Realtime SFU). Recommend Tailscale for app+home; CF Tunnel only for must-be-public webhooks.
