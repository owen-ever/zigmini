# Spike 2: 뱅크 시스템 omo 확장이 omo app-server에서 로드되는가
Env: zigmini aa906e8 (source build, senpi pinned 2026.9.8 in zigmini), omo 5.0.0-0.beta.90 with senpi "version": "2026.9.24-3",; temp OMO_CODING_AGENT_DIR (user ~/.omo/agent untouched); fake OpenAI-compatible model on 127.0.0.1:18994; logging proxy in front of the bank host (ZIGMINI_ENDPOINT).
Setup: zigmini integrations install --tool omo -> settings.json extensions=[.../dist/integrations/omo.js], mcp.json mcpServers.zigmini; env ZIGMINI_HOME/SCOPE/CONNECTION inherited by `omo app-server --listen stdio://`.
Results:
- turn completed with fake model: yes
- bank host requests seen from inside the omo app-server process during the turn:
{"t":1790337178672,"m":"POST","p":"/v1/client/lifecycle","status":200,"len":291}
{"t":1790337179619,"m":"POST","p":"/v1/context","status":503,"len":59}
{"t":1790337179619,"m":"POST","p":"/v1/client/lifecycle","status":200,"len":291}
{"t":1790337179621,"m":"POST","p":"/v1/client/lifecycle","status":200,"len":304}
{"t":1790337179648,"m":"POST","p":"/v1/requests","status":202,"len":170}
{"t":1790337179656,"m":"POST","p":"/v1/requests","status":202,"len":170}
{"t":1790337179658,"m":"POST","p":"/v1/client/lifecycle","status":200,"len":304}

- mcpServerStatus/list: zigmini MCP server registered (tools listed as empty object before first use)
- zigmini-context present in model request messages: False (because /v1/context returned 503 retrieval_not_ready in this temp bank home)
Verdict: PARTIAL-CONFIRMED. The extension loads under `omo app-server` (no omo plugin needed) and its hooks fire on the newer senpi (client/lifecycle + context calls at turn start). Actual knowledge injection was not observed because the temp bank home's retrieval index never became ready (`search reindex` -> temporarily_unavailable after model prepare + GBrain install); this is a bank-side setup issue, not an omo loading issue.
Notes found on the way:
- `bun dist/cli.js` fails with 'Module not found' on Bun 1.3.x (needs ./ or absolute path).
- `init` hangs when stdin is a PTY without data; works with ZIGMINI_SETUP_JSON / non-TTY stdin.
- `retrieval model prepare` rejects a home under a symlinked path (/tmp -> /private/tmp) with `asset_path`; use the realpath.
- Agent dir omo app-server also loaded the OmO system prompt in the model request.
