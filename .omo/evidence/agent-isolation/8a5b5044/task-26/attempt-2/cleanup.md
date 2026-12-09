# Todo 26 attempt 2: cleanup

- Every heavy command: own scratch heavy.sh -> the shared slot launcher, perl alarm 3600 s, clean env -i (HOME, PATH, USER, LOGNAME, SHELL, TMPDIR, LANG, PI_SESSION_FILE + own engine paths), waited in the foreground (blocking Python cells). Each log has `pre:`/`post:` (free disk, fseventsd RSS/CPU) and `exit:`. Two runs shared the two slots at a time at most (QA with a mutation run; g7 with g8 run 1; g1 with g2).
- Free disk stayed between 53.9 and 55.9 GiB (56472852 to 58591132 KiB; always above 28 GiB). fseventsd RSS 8.8 to 15.3 MB; after real-engine runs its CPU read up to 139%; the next heavy command started only after it fell below 50% (bounded settle wait).
- QA gateway, engine double and `aside repl`: stopped in the script's finally (qa.json "cleanup", "aside repl", "browser cleanup": 1440x900, dark false, OPEN 0). Contract fixtures: processesLeft 0.
- Removed after the scan (absolute path checked inside ~/Developer/zigmini-gateway-wt/.t26-root or this worktree): ~/Developer/zigmini-gateway-wt/.t26-root (engines, attempt-1 snapshot a1 with its node_modules clone, QA homes, scan copy, scripts; the QA script is kept here as qa-run2.ts.txt) and this worktree's node_modules (APFS clone of the int worktree's).
- Not removed: evidence, all code and test changes (uncommitted). The shared read-only engine was only copied from.
- Production: no write under ~/.zigmini except the slot launcher's heavy-slots; ~/.zigmini/data never opened; the production gateway was only asked by `zigmini scan` for its baseline revision.
