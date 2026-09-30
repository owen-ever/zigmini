# Original worktree preservation

Retirement completed after the beta.2 artifact handoff and both successful CI
runs. No code, evidence, task record or runtime candidate was deleted.

Both original source heads are ancestors of release `0b5c53c`:

| Original tree | Head | Planned complete archive |
| --- | --- | --- |
| work-routing-confirmation-inbox-foundation | e531e94 | /Users/janos/Developer/zigmini-gateway-artifacts/confirmation-inbox-foundation |
| work-routing-confirmation-inbox-integration | 6e00a20 | /Users/janos/Developer/zigmini-gateway-artifacts/confirmation-inbox-integration |
| work-inbox-final-review | fb395f8 plus reviewed overlays | /Users/janos/Developer/zigmini-gateway-artifacts/confirmation-inbox-final-review |

Read-only inventory found no process whose cwd is either original tree or a
descendant. Both archive destinations were unused.

Foundation has three tracked changes, all under `.omo`: the plan and two task
records. Its 5.3 MB `.omo` includes untracked and ignored verification evidence.
Integration has no tracked changes; its 593 MB `.omo` contains the approved
Task7 isolated runtime and raw evidence. Ignored files outside `.omo` consist
of worktree-local `node_modules`.

Preserve the **entire directories**, not just tracked files, by a same-volume
archive move. Retire only their Git worktree registrations, retaining branch
refs and source history. Preserve the former Git pointer as archive metadata.
Keep original paths as symlinks to the complete archives so existing evidence
references and the isolated Task7 runtime path still resolve. No code, APK,
runtime candidate, task record or verification evidence is to be deleted.

Retirement must follow release handoff and be verified by directory identity,
resolved original paths, preserved runtime/evidence, and the Git worktree list.
The current acceptance source and active continuity trees remain worktrees.

## Executed checks

- Same device `16777230` and unchanged directory inodes before/after archive:
  Foundation `163039228`, integration `163038923`, final review `164766684`.
- `git worktree remove` ran only after the complete directory had moved away;
  it removed metadata for the absent original path, without force or pruning.
- Former `.git` pointer files remain as `.archived-worktree-pointer`.
- Original paths are symlinks to the intact archives. Source files and
  Foundation `task-2/store.log`, integration `task-6/recovery.log`, and the
  executable Task7 candidate remain accessible at their original paths.
- Original branch refs retain `e531e94` and `6e00a20`; both are ancestors of
  release `0b5c53c`.
- Final `git worktree list --porcelain` contains none of the three retired
  registrations. Other worktrees were not removed or reset.
