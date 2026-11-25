# Task 12 QA-T12-F (failure cases)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t12, branch feat/agent-isolation-8a5b5044-w2e2-t12, HEAD `3c48443221b6314ceb551bb2bbf99c54a0c750ac` plus the uncommitted todo 12 changes (git diff --stat: 5 tracked files, 85 insertions, 9 deletions; 7 new files).
Engine: E2 clone of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0 (cp -cR into an owned $TMPDIR root, 91/91 patched hashes and ZIGMINI-MODIFIED.md e2d89492... verified before and after; the shared folder was only read); candidate manifest sha256 7b2503ab47950a6a57a7a7c9c462ea4bb121efb2659ec891993e14073c45c09f (62 files, 10 patches: t02, t03, t05, t07, t08, t09, t11, t10, t13, t12); t12 patch sha256 3ae8777fa0baa694687b87c970a451094d4e9e92d3e9048dd057f9119fb6e0a2.
Every command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<clone>/omo/5.1.79-zgw ZGW_CONTRACT_ENGINE_CACHE=<owned root>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <command>`, foreground, one command per slot, no ZGW_OMO_BIN. `df -k ~` and fseventsd RSS checked before each (free 32.1 -> 15.2 GiB, fseventsd 8-10 MB).

| Case | Where | Observed |
| --- | --- | --- |
| renamed image (text named .png) | real engine look_at; guard | "Error: renamed.png does not hold the image/png its name says."; no vision request |
| renamed PDF / plain .txt | guard | renamed.pdf refused; plain.txt accepted as text/plain |
| renamed video | real engine read_video; guard | "\"notes/renamed.mp4\" does not hold the video/mp4 video its name says."; container table (webm/mkv EBML, AVI, FLV, MPEG PS, QuickTime atoms, ftyp) checked in the guard |
| empty video | guard | "is empty." |
| oversized input (11 MiB PNG) | real engine look_at | "agent_media_not_readable: notes/big.png" (the descriptor copy leaves files over MEDIA_MAX_BYTES out); no request |
| size limit inside the copy | guard | read over the limit -> agent_media_too_large |
| output collision | real engine generate_image output_path outputs/taken.png; guard | "outputs/taken.png already exists"; existing file unchanged; no Images request |
| failed publish (write grant revoked) | real engine show_html_page and generate_image; guard | "agent_output_not_published: agent_exec_write_not_granted" / "the generated image could not be saved: agent_exec_write_not_granted"; outputs unchanged |
| read grant revoked | real engine look_at | copy empty -> "agent_media_not_readable: notes/pic.png"; no new bytes sent |
| abort | guard (real engine dispatch.js and look_at) | aborted signal -> agent_exec_aborted before any launch; 0 launches, 0 roots |
| managed session without executor | guard | agent_exec_restricted_unavailable |
| temp resources | real engine and guards | every media launch released (zgw.agent_exec phase released, kind media) and its root is gone; guards: launches == releases, roots 0 |
