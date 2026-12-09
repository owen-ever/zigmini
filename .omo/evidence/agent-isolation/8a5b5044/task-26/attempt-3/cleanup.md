# Attempt 3 cleanup
- Heavy commands via the slot launcher, perl alarm 3600, clean env, foreground. g4 expired its alarm in the slot queue (exit 142, never ran) and was run again (g4b, g4c).
- QA gateway, engine double and aside repl stopped (qa.json cleanup, OPEN 0, viewport 1440x900, dark false).
- Removed after the scan: ~/Developer/zigmini-gateway-wt/.t26-root and this worktree's node_modules clone. Kept: evidence, fail-first/bytes.
