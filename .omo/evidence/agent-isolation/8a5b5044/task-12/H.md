# Task 12 QA-T12-H (normal cases)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t12, branch feat/agent-isolation-8a5b5044-w2e2-t12, HEAD `3c48443221b6314ceb551bb2bbf99c54a0c750ac` plus the uncommitted todo 12 changes (git diff --stat: 5 tracked files, 85 insertions, 9 deletions; 7 new files).
Engine: E2 clone of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0 (cp -cR into an owned $TMPDIR root, 91/91 patched hashes and ZIGMINI-MODIFIED.md e2d89492... verified before and after; the shared folder was only read); candidate manifest sha256 7b2503ab47950a6a57a7a7c9c462ea4bb121efb2659ec891993e14073c45c09f (62 files, 10 patches: t02, t03, t05, t07, t08, t09, t11, t10, t13, t12); t12 patch sha256 3ae8777fa0baa694687b87c970a451094d4e9e92d3e9048dd057f9119fb6e0a2.
Every command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<clone>/omo/5.1.79-zgw ZGW_CONTRACT_ENGINE_CACHE=<owned root>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <command>`, foreground, one command per slot, no ZGW_OMO_BIN. `df -k ~` and fseventsd RSS checked before each (free 32.1 -> 15.2 GiB, fseventsd 8-10 MB).

## Real engine (test/contract/agent-media-tools.contract.test.ts)

`omo --mode rpc` from the candidate clone through the bridge harness with host/omo-bridge/agent-control.ts; the agent conversation opened with its managed context, the Hub's binding installed (zgw.agent_tool_bind), the owner's grants made through the Store decision flow with live registry keys (test/fixtures/agent-media-probe.ts) and pushed (pushSessionPolicy, state applied). Model: local scripted provider test/fixtures/agent-media-model.ts on 127.0.0.1 (chat, look_at's vision request, OpenAI Images); it logs the sha256 of every base64 payload it received. Grants: read, write (scoped to the knowledge folder), eval, look_at, read_video, show_html_page, generate_image.

Command: `bun test test/contract/agent-media-tools.contract.test.ts` -> exit 0, 1 pass, 156 expects (logs/contract-8.log; earlier green run contract-7).

| Case | Real turn | Observed |
| --- | --- | --- |
| look_at input + outbound | file_paths notes/pic.png and the absolute knowledge path of notes/doc.pdf | result T12_SEEN; the vision request carried exactly image/png + application/pdf, the PDF's sha256 equal to the knowledge file (9e12957122b4...); 1 media launch, released, root gone |
| read_video input + outbound | path notes/clip.mp4 | "Read video file \"clip.mp4\" [video/mp4, 76 bytes]"; the next model request carried the clip's exact sha256; 1 launch released |
| show_html_page display + output | self-contained page with <img src=knowledge/notes/pic.png> | text "A copy is saved at outputs/html-pages/T12_page-<id>.html"; handed details.html starts with the BOM, doctype and the Content-Security-Policy meta and holds the image inlined; the saved file holds default-src 'none'; no knowledge/.senpi; the launch released with published [outputs/html-pages/T12_page-<id>.html] |
| generate_image (eval's tools.generate_image, the production route) | reference_image_paths notes/pic.png | "Generated 1 image: outputs/generated-images/codemode-<uuid>.png"; the Images request carried exactly pic.png's sha256; the file holds the fixture PNG; no knowledge/generated-images; published [outputs/generated-images/<name>] |

Counters printed by the test (T12_REAL_ENGINE): H lookAt sent 2, readVideo sent 1, page 1, generated 1; F refused 6, launches 6, rootsLeft 0; A refused 9, launches 9; modelRequests 45, otherAgentBytesSent 0.

## Engine guards (test/unit/agent-isolation-t12.test.ts, real patched modules, host executor)

`bun test test/unit/agent-isolation-t12.test.ts` -> exit 0, 8 pass (logs/unit-3.err). The guards run the real look_at, read_video, generate_image and show_html_page modules of the patched senpi package with a registered agent session whose file owner is the host's createRestrictedExecutor (real todo 7 executor) with agent-control's scanCopy (todo 4 descriptor copy) and the descriptor core's publish (no overwrite); no process is started, the only network is an in-process Images stand-in on 127.0.0.1.
