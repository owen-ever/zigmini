# Todo 22 verify attempt 2: code-path notes (summary in ../verify-attempt-2.json)

## Bytes
- The 16 files of attempt-2/doneclaim.json: sha256 equal in the worktree and in the scratch `final2` copy (git archive 4810fd63 + those 16
  files); `final2` equals the worktree byte for byte (diff -rq without node_modules/.git/.omo).
- Attempt-1 bytes: the scratch `final` copy of attempt 1 (its 14 files equal attempt-1 doneclaim.json sha256; re-checked this attempt).
- `pre2` = `final2` with host/omo-bridge/agent-control.ts and agent-tool-adapters.ts from attempt 1 (adapters = the 4810fd63 blob); the
  other product files equal attempt 1 (sha256). It is the V22-F1 fail-first tree for the executor's new tests.
- `post` = attempt-1 bytes + my probes; `post2` = `final2` + my probes (same probe file in both).

## V22-F1 fix (code read of the final bytes)
- runCode takes `fileBoundary?.peerOutputs()` once and, for a peer, gives CodeProject a `fill` that runs `peerScanCopy({ ..., paths: [root],
  bytes: true })`: the same rule copyIn and startScan use. There is no second selection rule.
- CodeProject.copy with `fill`: fills the copy and takes the launch baseline (`before`) from the copy itself (`codeFiles(into)`), so apply's
  change detection compares the copy before and after the launch.
- Closed or retired request: peerOutputs() throws (binding_missing / read_only_continuation / assertWritable) before any copy, so the code
  call is refused. Non-peer: unchanged (`fill` absent, whole-folder copy with per-file checks).
- Peer writes: check(path, true) still throws PEER_CODE_WRITE_REASON for every peer write, in apply's admitAll before the first byte. This
  refusal is the only barrier between a peer code edit and the knowledge folder. With `fill`, the copy's outputs/ holds the request's own
  outputs, but apply maps copy paths onto knowledge/outputs (public). Observed: a peer lsp_rename of its own output is refused, and neither
  the public folder nor the request folder changes (probe row peerRenameOwn).
- Code tools are not refused outright: peer document symbols of its own output and of source/ answer (rows peerOwn, T22-A peerSource).

## The removed check() (V22-F2 / mutation run 1)
- runRestrictedCode is async, but its body runs synchronously up to its first await: mkdtemp, mkdir, then `input.prepare(project)`. In
  runCode, `peerOutputs()` is captured, then prepare runs `check(root, false)` and then `project.copy(copy)` (fill) with no await in between.
  A check inside the fill branch would run in the same tick against the same state, so it is truly redundant and opens no race.
- The per-file checks that the whole-folder path does are not needed for the fill. peerScanCopy reads through the descriptor core from the
  agents root, never follows a link (folder walk skips links and hardlinks, naming one refuses), and copies only PEER_READABLE plus the request
  folder. pathDenial(read) would even refuse the request folder, which lies outside the knowledge root.

## ast_grep (code flow; no pinned sg binary on this Mac)
- mcp__ast_grep_* run through the same runCode -> CodeProject (fill) copy. codeCallArgs maps workdir/paths/ruleFile into the copy with
  intoCopy relative to the knowledge folder, so `outputs/...` names the request's own outputs inside the copy, and a public output is absent.
  The executor's unit guard "AST paths map into it" covers the mapping. Not observed on the real engine.

## Test change in T19-A peer code write
- With the old fixture (files in outputs/), the final bytes give the peer an ENOENT on outputs/a.ts (not in the peer copy), so the
  todo-19 refusal is never reached (probe v22-t19old: fails on the final bytes with ENOENT, nothing written). With the files in source/ the
  peer reads them and the rename reaches agent_code_peer_write_refused. The assertions are unchanged. The test keeps its intent, and it was
  the only way to keep reaching the refusal.
- A peer edit of a public output can no longer be expressed (the file is not in the peer copy). The class it stood for (peer code edits
  nothing) is still asserted by T19-A on source/ and, for the request's own outputs, only by the executor's unit guard ("a peer edit is
  refused before any write"). A real-engine case for a peer rename of its own request output is recommended (finding V22A2-F1). My probe
  shows that it holds today.
