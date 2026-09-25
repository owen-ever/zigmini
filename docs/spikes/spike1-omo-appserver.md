# Spike 1: gateway container -> host omo app-server
Env: Docker Desktop (desktop-linux context), oven/bun:1, omo 5.0.0-0.beta.90, temp OMO_CODING_AGENT_DIR=/tmp/zgw-spike/omo-agent (user ~/.omo/agent untouched)
omo app-server --listen ws://127.0.0.1:18991 --ws-auth <tokenfile>
- host bun client: OK
- container client ws://host.docker.internal:18991 + Bearer token: OK (initialize, thread/start)
- container client with wrong token: REJECTED (no 101)
Verdict: CONFIRMED. On Docker Desktop, host.docker.internal reaches loopback-only host services; bearer token is the actual access control (any container on this Mac can reach the port).
