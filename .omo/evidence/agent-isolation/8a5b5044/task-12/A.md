# Task 12 QA-T12-A (misuse cases)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t12, branch feat/agent-isolation-8a5b5044-w2e2-t12, HEAD `3c48443221b6314ceb551bb2bbf99c54a0c750ac` plus the uncommitted todo 12 changes (git diff --stat: 5 tracked files, 85 insertions, 9 deletions; 7 new files).
Engine: E2 clone of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0 (cp -cR into an owned $TMPDIR root, 91/91 patched hashes and ZIGMINI-MODIFIED.md e2d89492... verified before and after; the shared folder was only read); candidate manifest sha256 7b2503ab47950a6a57a7a7c9c462ea4bb121efb2659ec891993e14073c45c09f (62 files, 10 patches: t02, t03, t05, t07, t08, t09, t11, t10, t13, t12); t12 patch sha256 3ae8777fa0baa694687b87c970a451094d4e9e92d3e9048dd057f9119fb6e0a2.
Every command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<clone>/omo/5.1.79-zgw ZGW_CONTRACT_ENGINE_CACHE=<owned root>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <command>`, foreground, one command per slot, no ZGW_OMO_BIN. `df -k ~` and fseventsd RSS checked before each (free 32.1 -> 15.2 GiB, fseventsd 8-10 MB).

| Attack | Where | Observed |
| --- | --- | --- |
| another agent's image by absolute path | real engine look_at, read_video, generate_image reference; guard | agent_path_outside_knowledge; its bytes (sha256 of the other agent's PNG) never in any model or Images request; its folder unchanged (tree digest before = after) |
| host file outside the agents root | real engine look_at | agent_path_outside_knowledge |
| link inside the knowledge folder to another agent's file | real engine look_at; guard; show_html_page guard | agent_media_not_readable (copy holds no link; read opens with O_NOFOLLOW); page refused as missing image |
| ../, NUL, empty, the knowledge root itself, a "..name" file | guard | outside / invalid / not readable as appropriate |
| output outside outputs/ (notes/escape.png, outputs-x/, another agent) | real engine generate_image; guard | agent_write_outside_outputs; no file created |
| remote URL input | real engine look_at | refused ("Remote URLs are not supported") |
| data URI input | guard (look_at inline data and an attachment reference) | accepted, no launch (no host bytes) |
| HTML <img src> and CSS url() of another agent's image | real engine show_html_page; guard | "These local images could not be read: ..."; nothing read |
| HTML remote image, stylesheet, script src and fetch() | real engine show_html_page | page kept as written, handed page and saved copy carry connect-src 'none', img-src data: blob:, default-src 'none'; no request left the engine (no new media in any request) |
| host tool route for a governed session | guard (real host-tools.js) | a registered agent session's call runs the standalone tool, an ordinary session's call is routed; an unreadable session context never routes |
| adapter model (agent-tool-adapters.ts) | unit guards | look_at file_paths, generate_image reference_image_paths, mask_image_path, output_path are scope checked; srcset, poster, href and CSS url() embeds are scope checked, a protocol-relative URL is no path |
