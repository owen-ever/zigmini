# Attempt 2 cleanup

## Final safe point, main command_seq 71

The resumed APFS-clone runs were stopped at the requested restart boundary. Two active commands exited 130; one queued focused check was cancelled before testing.

Three owned roots moved to Trash: the resumed root (including the cloned engine and four socket/kernel folders), the temporary scan-index root, and the reinstalled node_modules. Exact destinations and ps evidence are in `progress.md#safe-point-cleanup`.

Final counts: processes 0, running/queued commands 0, browser tabs 0, launchd test labels 0, temporary roots left 0, owned socket folders left 0. Shared E2: 91/91 hashes, modified-notice content and mtime unchanged. No code was committed, stashed or reverted.

The remaining text records cleanup of the earlier infrastructure checkpoint, before the orchestrator authorized resumption.

- Processes left: 0. Each of the three real-process runs stopped two owned engine hosts and reported unexited 0 / processesLeft 0. The final process inventory contained only the inventory command itself.
- Running/queued commands: 0. All test and typecheck monitors delivered terminal exit events.
- Browser sessions/tabs: 0; none launched.
- Launchd test labels: 0; none created.
- Temporary roots left: 0. The owned root `/private/tmp/zgw-t09-attempt2-st01a2005c`, including retired session fixtures, cache link and socket/lock folders, moved to `~/.Trash/zgw-t09-attempt2-st01a2005c-fbaaf988-112a-4e46-8ef0-a4efa1acc304`.
- Installed test dependencies moved to `~/.Trash/zgw-t09-attempt2-node-modules-b0186469-150b-446f-b082-aefa353edc50`. They were absent at entry and installed with `bun install --frozen-lockfile --ignore-scripts`; no manifest or lockfile changed.
- The three real-process roots were already moved to Trash by the test, as recorded in their logs.
- No attachment model-logs were created. The tracked collaboration f3 receipts are unchanged.
- Shared engine: all 91 hashes match before/after; no engine-cache build was invoked.
- Non-data production-home name comparison: no newer entries under ~/.senpi. Four newer entries under ~/.zigmini were the git-guard pass directory/receipt and the gateway/bridge logs. These are not claimed to be test-created or counted as zero. The data subtree was pruned and never opened.
- No production service, provider account, vendor endpoint or subscription model was invoked for testing.
