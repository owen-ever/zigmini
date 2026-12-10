# Todo 19 attempt 3 cleanup

## Removed (chmod -R u+w, then rm -r, after checking the absolute path and the OWNER marker "owned by agent-isolation todo 19 attempt 3 (8a5b5044)")
Owned root ~/Developer/zigmini-gateway-wt/.t19c-root: 210026 entries, 4.2G (APFS clones); both commands exit 0/0; the folder no longer exists.
| Item | Entries | What it was |
| --- | --- | --- |
| OWNER | 1 | scratch file |
| zgw-contract-engine | 140588 | own ZGW_CONTRACT_ENGINE_CACHE: rev-3 and rev-7 builds from the read-only shared stock |
| pre-code | 17255 | clone of the final tree without the peer code-write check (fail-first) |
| manifest-attempt2.json | 1 | scratch file |
| typescript | 156 | TypeScript 6.0.3 copy (T10_TYPESCRIPT_PACKAGE) |
| patches3 | 76 | patch folder (rev-3 build input) |
| patchwork | 94 | engine files before/after the t19 patch |
| mut-M3 | 17252 | F2-R scratch mutant copy (librarian dropped) |
| qa-copy | 17257 | fresh scratch copy (plan QA, task-16 probes, publisher hand mutant) |
| mut-M5 | 17252 | F2-R scratch mutant copy (show_html_page dropped) |
| manifest.new.json | 1 | scratch file |
| logs | 81 | full run logs (filtered copies in logs/ here) |
| manifest.check.json | 1 | scratch file |
| scripts | 5 | run.sh, build-engine.ts, state.ts, rederive.ts |
| ast | 4 | ast-grep 0.45.0 from the skill install.sh in an isolated home (T10_AST_GREP_SG) |
| t19-attempt2.patch | 1 | scratch file |

## Checked, not removed
- Processes naming the owned root or the worktree: 0. No monitor, background shell or detached cell left.
- Shared engine folder ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine (read-only): fe02032d9c0e04aa / 63344 files after, same as before.
- $TMPDIR: 41 zgw-contract-* / zgw-t10-ast-* folders, 0 of them newer than this attempt's owned root, so none is from this attempt; not removed.
- ~/.zigmini (data/ pruned and not opened), files newer than the owned root: heavy-slots 2 (slot pid files), logs 2 (gateway.log, bridge-b.log of the production services), git-guard/state/pass 5 (estimated to be the production guard's markers for git calls; not proven).
- Worktree: no probe or scratch file left in test/ (the task-16 probes ran only in the scratch copy).
