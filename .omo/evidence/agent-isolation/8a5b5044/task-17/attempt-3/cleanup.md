# Todo 17 attempt 3 cleanup
- Removed with rm after absolute-path checks (my own): $TMPDIR/t17c-root (engine builds, derived files, logs; logs copied to attempt-3/logs with ~ and
  $TMPDIR), ~/Developer/zigmini-gateway-wt/.t17c-pre-<id> (attempt-2 copy), .t17c-fix-<id> (fixed-tree probe copy), .t17c-dev-<id> (clean origin/dev copy).
  The verifier's ~/Developer/zigmini-gateway-wt/.v17b-post-ff393e was only read.
- Shared engine folder hash before = after: same.
- ~/.zigmini names newer than attempt-3/progress.md (data/ and heavy-slots/ not read): {"~/.zigmini/cache/node-compile-cache":4899,"~/.zigmini/git-guard/state":19,"~/.zigmini/agents/3f7c5635":1,"~/.zigmini/logs/gateway.log":1,"~/.zigmini/logs/bridge-b.log":1}. Inferred: the running gateway, bridge,
  installed CLI compile cache and git guard (the 1.4.1-beta update ran on this Mac in this window); tests use isolated homes. Nothing deleted there.
