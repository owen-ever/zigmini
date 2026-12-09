# Todo 10 recovery cleanup

Historical recovery checkpoint. Current implementation, test results and safe-point cleanup are in `progress.md`, `doneclaim.json` and `logs/safe-point-cleanup.json`.

This attempt started no engine, gateway, LSP fixture, browser, heavy command or mutation job. It created no test temp root or engine cache. Test processes left: 0. Test launchd labels created: 0. Test temp folders left: 0.

A temporary index under an owned `zgw-t10-e2-scan-*` folder and a completion-monitored local `zigmini scan` validate this recovery evidence. This is a security check, not a Todo 10 behavior test. Its final receipt and Trash cleanup must be reported separately; the test-resource counts above do not claim the scan has finished.

The LSP tool attempted initialization for a reference lookup and returned a missing-TypeScript error; it did not return a running server handle. No LSP installation or settings change followed.

No runtime test was run, so no test marker or before/after production-home listing was taken. This is not evidence that runtime tests have no home side effects. The required isolated-home guard and before/after listing remain mandatory when tests resume.

Disk probe at recovery: `df -g "$HOME"` returned Available 27 GiB. No heavy command was started. The next executor must recheck before each heavy command and pause below 15 GiB.

The shared E2 tree was verified read-only against all 91 shipped hashes. No cache symlink was needed or created. When testing resumes, the owned cache folder must contain `zgw-contract-engine` pointing to the engine ROOT `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine`, not its `5.1.79-zgw` child.
