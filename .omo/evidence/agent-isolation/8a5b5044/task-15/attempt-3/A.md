# Task 15 attempt 3: verifier inputs

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t15, HEAD fb53d08f (uncommitted attempts 1-3). Own revision-3 build in
`$TMPDIR/t15c-root` (91/91), own ZGW_CONTRACT_ENGINE_CACHE (bug 449: never the shared cache). t15 patch sha256 ea524596081771f293705f3f8e3e0450653ad2f81b9666681da8be27ae343d35; candidate manifest sha256 a141dc0925a3cb5841c6d2ddcef05f037c214c927c7023518c8f15830822275d;
omo-task.js 88246bc1 -> 6affce40 (re-derived on a fresh clone, 64/64). Shipped manifest revision 3 and compat.json unchanged.
| Case | Before | After |
|---|---|---|
| V2-S5 (verifier file, `-t 'V2-(S5|L|U)'`): skill removed, parent reopened; plain retry + dependent after amend | FAIL (body sent) logs/v2-pre.log | PASS logs/v2-post.log |
| V2-L legacy: run stored by the attempt-1 engine, upgraded | upgrade to attempt 2: FAIL logs/v2-legacy-pre.log | upgrade to attempt 3: PASS logs/v2-legacy-post.log |
| V2-U ungoverned, V2-X session scope | pass | pass |
| round-1 V15-A4/A4q | (attempt 2 pass) | 2/0 logs/round1-A4.log |
The attempt-1 candidate for V2-L was rebuilt from the current patch's first three hunks and verified by its recorded hash (0915aea2...).
Each verifier scratch file was copied in for its run and moved to the Trash after it.
