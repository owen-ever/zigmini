# Security execution environment correction

Work command 2 supplies the correction. No scanner, allowlist, private list,
old evidence or Git history was changed. No private-list content or finding
value was opened.

## Preserved initial results

- 2026-10-23 11:06:35 KST: `test:all` ran with a minimal `env -i` environment
  containing PATH/HOME/TMPDIR and the explicit immutable `.8` binary, but not
  USER/LOGNAME. Typecheck passed. Unit result: 2477 pass, 2 fail, 6240 assertions,
  2479 cases across 155 files, 206.72 seconds. The contract stage did not run
  because the command uses `&&`.
- The failures were the tracked-file and reachable-Git-object checks in
  `test/unit/private-strings.test.ts`.
- 11:12:10 KST: the fixed tracked-file test alone reproduced the failure:
  7631 `private-list` findings. Its output showed only the first 50 locations.
  The 17 distinct displayed files had `git diff --quiet 55fd077a` exit 0.
  Their contents were not inspected. This did not prove a real data leak,
  an allowlist defect, or that all findings had the same cause.
- The new/changed source, current evidence and debug APK independently passed
  the existing fixed `scripts/secret-scan.ts --pack` command: exit 0,
  total/failing/secret/personal all 0. See `security-current.json`.

## Command 2 diagnosis

Main reported a read-only comparison with the same Bun 1.4.2 runtime.
Without USER/LOGNAME, `userInfo().username === "unknown"` was true and the
home-name comparison was false. Preserving the parent's real USER/LOGNAME
reversed those results. No account name was printed.

The public `withUser()` function adds `userInfo().username` to the private-term
set. `findPrivate()` classifies substring matches as `private-list`. Both failed
fixed tests use this function. The missing environment therefore admitted the
ordinary word `unknown` as a private term. The diagnostic comparison itself
does not replace the security tests.

## Corrected fixed checks

Keep the other original inputs and obtain USER/LOGNAME from the parent, never
from a hardcoded account name:

```sh
env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" \
  USER="$USER" LOGNAME="$LOGNAME" \
  ZGW_OMO_BIN=/tmp/zgw-tps-4e82ccb4/omo/5.1.35-zgw.8/node_modules/.bin/omo \
  env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- \
  bun test test/unit/private-strings.test.ts -t "every file git tracks|every commit, tag"
```

Run the previously unexecuted `bun run test:contract` with the same environment
and heavy test slot. Already-passed same-source unit and real-client checks are
not repeated because of this environment correction.

Corrected run: **1 pass, 1 fail**, 56.80 seconds. The tracked-file check passed.
The 7631 `private-list` findings disappeared. The original input's Git-object
check still reported four `credential-assignment` locations in the old blob
`982bc44a9e455bf82364b858c8e643098adb655e` of
`test/fixtures/request-rules-provider-mock.ts` (lines 155, 171, 173 and 178).
No finding value was read or recorded.

The only containing reference is
`refs/remotes/origin/docs/shared-writing-d7b6cc2e`, copied from the preparation
repository when this working clone was made. Commit `6ff50fd3` is not an ancestor
of the working HEAD `55fd077a` (ancestor check exit 1). The actual GitHub origin
returned no such branch (query exit 0). The original clone/reference/failure
remain untouched.

## Command 3: actual-origin verification input

Main authorized a new unfiltered `git clone --mirror` directly from the actual
GitHub origin. It did not authorize deleting the copied reference or rewriting
history. `remote-history-input.json` records the complete before/after remote
inventory and exact mirror correspondence: 173 lines including HEAD and peeled
tag pseudo-refs, 92 branch refs, 36 tag refs and 21 other refs. None were filtered
out of the mirror. The before/after inventories are identical.

Working HEAD still equals actual remote dev `55fd077a29e5084f84123f5c6cd498918d93a984`.
The mirror's dev contains that HEAD and all its ancestors. There are no new local
commits. Uncommitted files and generated artifacts are checked separately in the
working tree by the existing fixed scanner.

The same fixed Git-object test now uses
`ZGW_PRIVATE_SCAN_GIT_DIR="$HOME/Developer/zigmini-diagrams-history-78cbbf36.git"`
with USER/LOGNAME preserved. This is a corrected actual-origin input, not a
waiver, exclusion list, new scanner or relabelling of the original failed input.
Actual-origin result: **0 pass, 1 fail**, 59.66 seconds, **14922 findings**.
The fixed test prints only its first 50 locations and the total. Those displayed
locations include `private-term`, `private-list` and `user-home-path` in existing
commit messages and blobs. No actual value or unrelated incident-file body was
read. This is a different, complete remote input; the original four-location
failure remains a separate preserved result.

The full-remote history gate is not cleared. No source change, rule exception,
ref deletion or history rewrite was made to conceal it. This prevents claiming
the repository is ready for dev integration/publication. It does not change the
successful local diagram behavior, contract checks or changed-file scan.

## Command 4: prior release input is separate

Main independently compared the prior
`~/Developer/zigmini-release-history-52ea26a7.git` input. It has 39 actual refs:
three heads (`dev`, `main`, `release`), 36 tags and no remotes/other refs.
Its prior pass covers that release-scope repository, not every reference of the
actual GitHub origin. The new input has 92 heads, 36 tags and 21 other refs, plus
HEAD/peeled-tag inventory entries. Do not expand the old pass into a full-origin
claim. Do not infer that this diagram change introduced the 14922 findings or
that all findings share the environment cause of the first run.

Command 4 authorizes completing the local feature review and handoff while
retaining this separate unresolved history gate. It authorizes no remote
deletion, history rewrite, rule relaxation or product-scope expansion.
