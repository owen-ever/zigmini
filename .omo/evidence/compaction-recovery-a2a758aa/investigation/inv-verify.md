# Investigation report verification

Verification date: 2026-10-29.

Method: Checked the first 15 distinct file:line citations in each report, including that the cited file and line range exist and that representative claim-critical lines support the attached claim. This is a sample, not an exhaustive audit of every citation. Checked report text for absolute home paths and secret-looking values.

## Per-report results

### inv-a.md — PASS

- Citations checked: 15. All files and cited line ranges exist in the report's stated `W` and `E` roots. The reviewed lines support the cited prompt ordering, input persistence, and turn accounting claims.
- Citation mismatches found: none in the checked sample.
- Home-folder absolute paths: none. Home paths use `~`.
- Secret-looking values: none found.

### inv-b.md — PASS

- Citations checked: 15. All files and cited line ranges exist. The reviewed Hub lines show `rotationHeldFor` is checked before native busy checks; the report also explicitly states that the historical button response cannot be established from the available logs.
- Citation mismatches found: none in the checked sample.
- Home-folder absolute paths: none. Home paths use `~`.
- Secret-looking values: none found.

### inv-c.md — PASS

- Citations checked: 15. All files and cited line ranges exist in the report's stated installed-engine `D` root. Reviewed compaction lines support the distinction between the hard-limit, threshold/speculative, and idle paths.
- Citation mismatches found: none in the checked sample.
- Home-folder absolute paths: none. Home paths use `~`.
- Secret-looking values: none found.

### inv-d.md — PASS

- Citations checked: 15. All files and cited line ranges exist in the report's stated installed-engine `E` and worktree `W` roots. The reviewed failure projection code supports the stated structured failure fields and allowlist behavior.
- Citation mismatches found: none in the checked sample.
- Home-folder absolute paths: none. Home paths use `~`.
- Secret-looking values: none found.

### inv-e.md — PASS

- Citations checked: 15. All files and cited line ranges exist in the stated worktree. The reviewed installer lines support candidate verification and publication behavior.
- Citation mismatches found: none in the checked sample.
- Home-folder absolute paths: none. Home paths use `~`.
- Secret-looking values: none found.

## Cross-report contradictions

- No direct factual contradiction found among the five reports.
- `inv-a.md` and `inv-d.md` distinguish a provider-local account-pool refusal from proof that the gateway input was not accepted or that the full summary operation sent no earlier request. These claims are compatible because they refer to different boundaries and scopes.
- `inv-b.md` leaves the historical manual-rotation response unconfirmed. The other reports do not assert a conflicting observed response.
- `inv-c.md` and `inv-d.md` discuss different retry mechanisms and are compatible: `inv-c.md` says the installed idle retry module is inactive, while `inv-d.md` proposes preserving the producer's separate bounded transient retry.

## Overall

All five report files were present. Each report passes the sampled citation check. No home-folder absolute path or secret-looking value was found in report text. These results do not establish that unchecked citations are valid.
