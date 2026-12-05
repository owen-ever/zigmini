# task-29 verify attempt 2: cleanup

- **Worktree.** I made no edit to product, test or doc files in the worktree. I wrote only the evidence: `task-29/verify-attempt-2.json` and `task-29/verify-attempt-2/`. I made no commit and no push, and changed no hook or scan rule.
- **Scratch.** All scratch work was under ~/Developer/zigmini-gateway-wt/t29-verify2-root, outside $TMPDIR:
  - the git clone and its node_modules APFS clone;
  - the attempt-1 web copy;
  - the QA homes;
  - my own temp folder from the discarded first mutation run;
  - the scan index.
  The final line below records its removal.
- **Gateways.** Every isolated gateway the QA script started was stopped: each qa.json ends with `gatewayStopped: true`, and the engine double was stopped in-process. A process check after the runs shows no process with the scratch root in its command line. The only gateway left is the production service, which I did not touch.
- **Browser.** The Aside CLI used one persistent `aside repl` per run, with its own tab. Each run closed its tab (OPEN 0), restored the viewport to 1440x900 and cleared the colour-scheme emulation (dark false). The repl exited 0. Bun.WebView and WebKit were not used.
- **Heavy commands.** Every heavy command ran in a dev heavy slot (`heavy-slot.ts run test|mutation`) and finished before the next one started; exit codes and measurements are in logs/*.log and gates/measure-heavy.txt.
- **Temp folders.** $TMPDIR and /tmp have no zgw-*, zigmini-*, t29-* or qa-home-* entry newer than this run. The mutation fixtures removed their own temp folders.
- **~/.zigmini.** I did not open ~/.zigmini/data. New files since this run started:
  - 2 production logs, written by the production services;
  - 52 entries under ~/.zigmini/cache/node-compile-cache. These match the known bug 536 (the heavy slot passes NODE_COMPILE_CACHE). I cannot attribute them to my processes alone, so I left them in place.
  - The `git fetch` that the brief asked for may also add git-guard records, which the production gateway owns.
- **Production.** The only production contact was the scan's read-only baseline revision check (status 200).
- **Privacy.** This evidence was checked before the scan: 0 home paths, 0 user names, 0 IPv4 or loopback literals, 0 emails, 0 dashes. Cookie and nonce values are redacted in the curl transcripts, and the only matches are template expressions in the probe source.
- Scratch root ~/Developer/zigmini-gateway-wt/t29-verify2-root removed after the second scan (absolute-path check passed; absent afterwards). This line was appended after the second scan.
