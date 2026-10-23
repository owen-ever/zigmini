# Release preparation QA matrix

Scope: uncommitted metadata and documentation only. This is not a new runtime
implementation review or release-SHA validation.

| Scenario | Action | Observed result | Evidence |
| --- | --- | --- | --- |
| Source identity and full scope | Check remote refs, merge parents/tree, review actual main..dev | Exact expected dev; 77 commits; all product domains accounted for | source.json, inventory.md |
| Current version allocation | Read official npm registry, GitHub releases and local/remote tags | latest beta.6; next candidate beta.7/code26 | scope.md, handoff.md |
| Package/Android metadata agreement | Existing package-shape and release-pack tests | 37 pass,0 fail,exit0, including actual CLI version and mismatched-version rejection | checks.md |
| Untagged/dirty release boundary | Existing release-pack guards and canonical source read | Guards reject dirty/missing-tag inputs; real final packaging not run | checks.md, evidence.md |
| Actual package engine inputs | npm pack dry-run and required engine path comparison | 209 files; all15 required engine files present; revision8/11patches | package-inputs.json |
| Engine selection and reuse | Read updater/installer code; compare manifest/input hashes | Selects .8 through manifest, not stale compat-only revision; exact limits retained | evidence.md |
| Included/excluded features | Compare source delta with both release notes and patch notes | Diagnostic and diagrams excluded;180 targets0.9.0-beta.1 but remains unimplemented;184/185 open | inventory.md, documentation.md, handoff.md |
| Tracked/new files and npm/APK sources | Fixed private-strings tests, new files included with intent-to-add | 2 pass,0 fail,exit0; final appended reports receive final fixed scan | checks.md |
| English/Korean content agreement | Lead reads paired release notes, README/operator changes and remaining paired guides | Same shipped behavior, versions, limitations and migration meaning | documentation.md, source.json |
| First review findings | Correct only listed inventory/docs errors; preserve FAIL report | I-1/I-2 corrected; seven patches; missing-object ancestry clarified | lane-review.md, lane-findings-resolution.md |

No browser or phone QA is needed for these prose/version-only preparation
changes. The unchanged UI and implementation proof is reused as described in
evidence.md. LSP is unavailable; no LSP pass is claimed.

No package, engine or Android implementation source was changed except the two
version metadata values. No new tests, scanner, rule exception or dependency
were added. Final reviewer must inspect the current delta, not assume the
first lane PASS/FAIL verdict remains current.
