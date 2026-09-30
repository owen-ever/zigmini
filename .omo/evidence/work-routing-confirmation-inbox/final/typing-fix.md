# Final gate B1 correction

The browser test now imports `web/decisions.js` through its adjacent
`web/decisions.d.ts`, reusing the server's decision DTOs and request union.
The declaration covers the exported state, reducers, request builders,
presentation and speech helpers. HTTP interpretation promises only the
structural checks performed by the JavaScript, not a parsed DecisionInfo.
No compiler settings, runtime JavaScript, test assertions or APK changed.

- RED: removing the suppression alone produced TS7016 at the real browser
  import. `mon_SPHMHC9BSXD932FE` / `bash_169`, exit 1.
- An initial declaration overconstrained raw HTTP result objects to an index
  signature; the compiler rejected two existing expected DecisionInfo values.
  This failed attempt is retained as `mon_EV3D08NJ0ZN53A36` / `bash_170`.
- GREEN: `bun run typecheck && bun test test/unit/decisions-web.test.ts &&
  git diff --check`, `mon_7WPME6ZCQSG244RW` / `bash_172`, exit 0:
  **16 pass, 0 fail, 99 assertions**. LSP adapter remains unavailable.

Hashes:

```text
75b333036d228395452bb506a4f45734e24fb3ae32de940664e101070f730265  web/decisions.d.ts
bfc03b43968266b27b5c8a903ef3ddb9b18db5840ea843d853d36eb1aed91870  test/unit/decisions-web.test.ts
7bb821a536fcb3e7c743391b3b53e1f94cad6e644cdf7f7766188b9dc8cf2e87  web/decisions.js (unchanged)
```

The identical two-file delta is present in the locked final reviewtree.
Parent also corrected A5's count to 17/17 from the actual trace and recomputed
the task20 screenshot hash as
`0e67f0d4d7ea4a66c136767b5e203af6a07bfe84429394d47f3b12d3fc1fc754`.
The PNG itself was not changed. Final gate re-review remains required.

Verified increment: `23d0091`, pushed to the acceptance branch.
Remote CI completed successfully for this commit:
https://github.com/owen-ever/zigmini-gateway/actions/runs/36787564283
(`mon_VR8RPRQY9TER7SEH` / `bash_175`, exit 0).
The existing reviewer has not yet resumed: its two resume requests were
rejected by task capacity. The separate maintenance reviewer `st_01a0f47c`
is still the live resumption channel; retry the bounded B1 review when it ends.

Final disposition: the same reviewer resumed after capacity became available
and **APPROVED** B1 with no blockers. Its fresh typecheck, 16 tests / 99
assertions and diff checks passed; `review.md` and `compliance.md` retain the
initial rejection and contain the superseding approval.
