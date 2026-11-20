# Pre-merge security scans (work b072ff6e, improvement 393)

Tree: work branch after `c174c312` (test:all ran on `bc2b0f65`; the later commits are docs only). Values are not recorded.

## Branch scanner (`<worktree>/bin/zigmini scan <worktree>`)

Exit code 0.

```
SECURITY_SCAN_SUMMARY {"type":"summary","status":"complete","didScan":true,"source":"baseline","revision":6,"freshness":"verified","counts":{"total":0,"byRule":{}},"allowedRepo":0,"hashes":16}
```

## Installed scanner 1.1.0-beta.5 (`~/.bun/bin/zigmini scan <worktree> --json`)

Exit code 1. Summary: `{"type": "summary", "status": "complete", "didScan": true, "source": "baseline", "revision": 6, "freshness": "verified", "counts": {"total": 178, "byRule": {"ipv4": 120, "ipv6-internal": 30, "internal-host": 22, "email": 6}}, "allowedRepo": 0, "hashes": 16}`

- 178 findings, all in `src/security/secret-scan.allow.json`: 89 in the working file and 89 in its git blob (`blob src/security/secret-scan.allow.json`). No other file.
- Distinct (rule, line) pairs: 89 (ipv4 60, ipv6-internal 15, internal-host 11, email 3).
- The (kind, rule, line) set equals the set of `.omo/evidence/bug392-c1f330d6/scan-final-installed.jsonl` (178 = 178), and the allow file blob is the same object (`e01d5f90cde8`) at `9eb4c1d2`, at this branch HEAD and at origin/dev. The distinct counts by rule equal `byRuleDistinct` of `scan-dedup-command10.json`.
- This is the version skew the operator allowed for bug 392 (the installed scanner bundles the old allow list path).
