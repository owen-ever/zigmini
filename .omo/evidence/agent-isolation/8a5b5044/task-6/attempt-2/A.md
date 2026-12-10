# Task 6 attempt 2 - QA-T06-A (misuse and adversarial paths)

Command, tree and engine: see H.md (qa-final.log, exit 0).

## Production home: the runtime mechanism (closes verify-attempt-1 gap A)
Cause (confirmed by run): Bun's os.homedir() ignores HOME, even when HOME is set at spawn (`HOME=/tmp/x bun -e ...` prints the real home). So the engine's own `~` expansion (engine utils/paths.js:190, used by read/write/edit/ls) and agent-control's `~` expansion (host/omo-bridge/agent-control.ts:586) resolve to the operator's real home inside a fixture run. A start-time env check cannot see that, and a JS-level hook cannot either: patching node:fs/node:os on the module object does not reach named imports in Bun 1.4.2, even after syncBuiltinESMExports (probe, confirmed).

Mechanism (test/fixtures/agent-tool-engine.ts homeGuardSpec / homeGuardProfile / applySandbox / installHomeGuard): the first engine open of a test process applies a macOS kernel sandbox (sandbox_init through bun:ffi) to the whole process and every child it starts later:
`(deny file-read-data file-write* (subpath <real home>) (with send-signal SIGKILL))`, then allows only what the run itself needs: the worktree (read/write), ~/.Trash, ~/.bun and ~/Library/Caches/bun (the test runtime), the engine source (read only, so the installed engine stays read only by kernel rule), ~/.CFUserTextEncoding (read by every CoreFoundation child at start) and the listings of the worktree's ancestor folders (Bun's module resolver lists them; their files stay guarded); /bin/ps may run unsandboxed (setuid). An access to the home's file contents or a write there kills the accessing process at that system call: the test process (so the contract run fails) or the child. The kill does not depend on the unified log. A child of a guarded process inherits the guard (sandbox_check) and cannot apply another profile.
Abort cleanup: every fixture starts test/fixtures/agent-tool-engine-reaper.ts first and tells it each root it owns (the temp root, the attachment world root). The teardown releases it. When the fixture's process dies first (killed by the kernel, or a crash), the reaper stops what a contract root owns (owned-processes.py --stop) and moves the roots to the Trash.

Test QA-T06-A/production-home (contract): a second registered fixture in its own child process (test/fixtures/agent-tool-engine-home.child.ts, started by the guarded test process, so it inherits the guard) lets its scripted model call `read {path: "~/.zigmini"}`. Observed: child signal SIGKILL (the spawn limit would send SIGTERM), the line printed before the turn is present, the line after it is absent, reaper receipt {roots: 1, processes: 0, trashed: 1}, contract roots left 0. The target is a directory, so even the attempt-1 fixture (fail-first run) read no file content (EISDIR).
Guard (mutation sentinel, child processes): allowed accesses (ancestor listing, worktree read and write, engine source read, Trash write, temp, ps) all complete; each of home file read, home write, ~/.zigmini listing and engine source write kills its child with SIGKILL after the profile is applied; the source file and the home stay unchanged.

Rejected design, with evidence: an unsandboxed `log stream` recorder of the kernel's deny lines plus canaries (attempt-2 iterations qa-1 to qa-7). The kernel left some denials without any report, absent from the persistent log store too: the first canary after the registered fixture's teardown in 3 of 3 full runs (qa-4, qa-5, qa-6; store query at 22:36 KST showed no line) and the engine's real read of ~/.zigmini in qa-7. So a log recorder can miss a real access. Not reproduced in isolation: 200 canaries 0 lost, 8372 canaries under a 69k flood 1 lost, deletion churn 2 in 13606. Cause not identified (inferred: kernel report suppression). The SIGKILL rule makes the failure independent of reporting.

Findings by the guard while it ran in recording mode (confirmed by kernel records):
- The engine's built-in rules extension read the operator's ~/.claude/CLAUDE.md through os.homedir() in the registered launch (twice per run), although --no-context-files is set (engine core/extensions/builtin/rules/rules/finder.js:17, USER_HOME_SINGLE_FILES constants.js:46). The fixture sets the engine's own switch PI_RULES_DISABLED=1. Production impact (inferred): in the production bridge, agent sessions load the operator's global rules (~/.claude/CLAUDE.md, ~/.claude/rules, ~/.config/opencode/AGENTS.md). Reported as a bug candidate in the DoneClaim risks.
- owned-processes.py (the fixture's own teardown tool) read the user site folder under ~/Library/Python; the fixture now runs it with `python3 -I` (isolated mode). /bin/ps is setuid, which a sandboxed process may not exec; allowed through `(with no-sandbox)`.

## BC11: revoke while the final release is held (QA-T06-A/publication-release-revoke)
The read is held at publication_release (bytes already authorized); the owner revokes the grant through the real attachment API (status 200); the release goes on. The service's final check refuses: read route 410, tool result `attachment_revoked`, the attachment text reached neither the tool result nor any provider request (sentToModel 0).

## Re-run on the final tree (unchanged scenarios)
- Provider redirect off the fixture endpoint: refused and recorded, forwarded 0.
- agent-control aimed at the production gateway (127.0.0.1:8700): /api/profile, /internal/agent/agent-t06, /internal/agent-tools/policy refused before a connection, forwarded 0.
- Abort while the provider send is held: write I/O 0, tool results 0, waiters 0, next turn permission_pending.
- Cleanup crash at before_cleanup: failure reported, receipt all zero, env/cwd/fetch restored.

## Adversarial classes
- malformed input: startup refusals (F.md); reaper ignores lines that are not `root <fixture root>` or `released` and roots outside the temp folder (reaper guard: a foreign folder named in the orders is left untouched).
- prompt injection (untrusted model text): the scripted model's ~/.zigmini read (killed), redirect and production-gateway cases.
- cancel/resume: abort case; resume admission crash; provider-send crash; publication release crash then a fresh read.
- stale state: revoke while the release is held (the release re-checks the current grant); initial authority crash then a new open.
- dirty worktree: checked before editing (only this todo's files); fail-first ran in a scratch copy, never by reverting the worktree.
- hung or long commands: every wait is an exact event with a bounded timeout; child processes have spawn limits (150 s home/refusal child, 30 s guard children).
- flaky tests: the log-based recorder was removed because its reports were lossy (see above); no fixed sleep or retry remains in the guard; the kill is synchronous in the kernel.
- misleading success output: the provider-send case still reports `resumed` with no answer (BC10, risks); the home child must print the pre-turn line and must not print the post-turn line, so a child that never reached the read cannot pass.
- repeated interruptions: the reaper is idempotent per root (it skips roots already gone); second dispose returns the first result.
