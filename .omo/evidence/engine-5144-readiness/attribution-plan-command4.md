# Command 4: bounded read-only attribution

## Scope and completion

The approved engine code, candidate bytes and completed runtime evidence remain frozen.
The previous rewrite-first proposal is withdrawn. No rewrite, remote write, support
submission, credential change, migration, deletion or new final reviewer is authorized.

Completion for this step means:

1. Preserve and identify the captured full mirror and its complete ref manifest.
2. Establish whether its rule hits can be attributed to PR-only history, using
   existing receipts and native Git reachability first.
3. If the receipts cannot prove the whole set, run exactly one existing canonical
   Git-object check against a separate heads/tags diagnostic input from that mirror.
4. Produce a local Support draft with proven affected PRs and existing cleanup
   metadata, or explicit missing prerequisites.
5. Check new submitted prose with the existing file-security check and clean only
   this work's new temporary execution environment.

The lead owns Git attribution and the single diagnostic run.
One independent collection track searches existing cleanup artifacts for
First Changed Commit(s). It is not a new reviewer and does not run any scan.
The lead combines the receipts into the draft.

## Fixed inputs

- Source checkout: `~/Developer/zigmini-engine-5144-readiness`.
- Approved code/evidence tree: `0426993888ac37005c7801bd24017213d3e62dc9`.
- Baseline commit: `55fd077a29e5084f84123f5c6cd498918d93a984`.
- Authoritative mirror: `~/Developer/zigmini-engine-5144-history.git`.
- Original remote inventory: 173 rows, including HEAD and peeled tag rows;
  149 actual refs = 92 heads + 36 tags + 21 PR refs.
- `for-each-ref` still matches every captured actual ref name hash and object ID.
- Full canonical result remains 14,922 overlapping rule hits, exit 1.
  This full gate is not rerun or replaced by a subset.
- Diagnostic target: `~/Developer/zigmini-engine-5144-heads-tags-diagnostic.git`.
  It starts empty and receives only the 128 heads/tags from the captured local
  full mirror. No ref is removed from the authoritative mirror.

Existing output preserves the first 50 hit entries and complete rule totals,
not a full finding-to-ref attribution. Five known offending objects prove PR
reachability for those examples only.

The native object inventories must also compare shared object path labels:
the canonical scanner uses Git's first object path to apply scoped allowances.
A subset zero alone must not conceal a different path label for a shared blob.
Per-PR exclusive-object sets and known offending-object reachability identify
which PRs are proven affected and which merely contain old exclusive objects.

## Exact diagnostic check

Command:

```sh
bun test test/unit/private-strings.test.ts -t "every commit, tag"
```

Use the unchanged source scanner, rules, allowlist and registered hashes.
Explicitly preserve the actual private-list path and USER/LOGNAME in an isolated
HOME. Set `ZGW_PRIVATE_SCAN_GIT_DIR` to the separate diagnostic mirror.
Use the existing `heavy test` slot and a monitored 10-minute execution bound.
The canonical test itself has a 300-second bound.

Compare all input hashes with `security-history-initial.log` before execution.
Preserve both ref inventories and output/exit receipts. A diagnostic zero proves
only that captured heads/tags input; the full-mirror gate remains failed.
If hits exist, retain rule and sanitized location, never the value.

## Documentation and cleanup

Use the current official GitHub removal documentation for request prerequisites
and consequences. Do not fabricate First Changed Commit(s) from sample offending
commits or rerun a rewrite to generate missing metadata.
The draft must identify the repository, affected PR scope, prior cleanup,
remaining unknowns, requested cache/reference cleanup and possible PR-diff loss.
Acceptance is GitHub's decision; migration is not an automatic fallback.

Only local attribution/handoff prose changes. Reuse passing code tests and the
single final review. The final submitted-file scan includes the new prose and
does not claim full-history clearance.
