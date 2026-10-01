# Shared provider-account cache correction

`senpi-2026.9.27-shared-auth.patch` targets `@code-yeongyu/senpi`
2026.9.27 inside the gateway's OMO 5.0.1 **task7 staged runtime**. It is an
offline dependency patch, not a bridge extension, account alias, private auth
copy, or change to the user's credentials.

## Cause and correction

`AuthStorage.create()` reuses the process's shared file read state. On a matching
revision its constructor returns before populating its separate `data = {}`
snapshot. Native account commands use that empty synchronous snapshot, while
model authentication uses the populated asynchronous read state. Thus model
requests can work while `/gpt-account` reports no accounts.

The patch makes synchronous storage access use the same read state as async
credential resolution. Synchronous writes invalidate its file revision.
Account enumeration first refreshes metadata through `list()`, so external CLI
changes are visible without resolving API-key commands or exposing credentials.
The normal account implementation still validates IDs and atomically changes
only the requested pin.

## Exact tested artifact

The runtime used by the live native process was:

```text
~/Developer/zigmini-gateway-artifacts/confirmation-inbox-integration/
  .omo/runtime/omo-5.0.1-task7
```

Its `node_modules/omo-ai/bin/lib/package-paths.js` deliberately selects
`dist/cli.js`, **not** `dist/bundle/cli.js`. Relative RPC workers also load the
unbundled graph. The stock `~/.zigmini-gateway/omo/current` link pointed at
5.0.1 but was not the active executable override. Do not patch that unused copy
and claim activation.

SHA-256 under `node_modules/@code-yeongyu/senpi`:

| File | Original | Patched |
| --- | --- | --- |
| `dist/core/auth-storage.js` | `4c27638123474a1331e35ac8d1c2a068c11db20b6258f0898516c584bd8dfbb7` | `33fd2b866540625979033a685ff7512e21fb52aa940a5a1780d78ce40da94824` |
| `dist/core/credential-accounts.js` | `50b990a46fbc175efb6446034140f9590a028a3044f2547b9986604808340cf2` | `bc42d034cd9b8290cae07b331881e647257a893adfd4750bb3f833714c9bb468` |

The patch's forward check passes against the original; its reverse check
passes against the tested candidate. No live package was modified.

## Integration and later activation

1. Merge the verified feature commit into current `dev`, then run
   `ZGW_OMO_BIN=<candidate>/node_modules/.bin/omo bun run test:all` there.
   Promote verified `dev` to `main` under the repository's normal policy.
2. Stage a new package-only copy of the **active task7 runtime**, preserving its
   existing gateway patches. Never overwrite the loaded runtime directory.
   Check the original hashes above. From the staged
   `node_modules/@code-yeongyu/senpi` directory, check and apply this patch:

   ```sh
   git apply --check /absolute/main/host/omo-check/patches/senpi-2026.9.27-shared-auth.patch
   git apply /absolute/main/host/omo-check/patches/senpi-2026.9.27-shared-auth.patch
   ```

   Check the patched hashes. Keep the tested unbundled launcher selection.
   A stock bundled package requires the equivalent upstream TypeScript fix
   and a rebuilt bundle; this two-file patch alone does not fix that bundle.
3. Run the complete contract suite with `ZGW_OMO_BIN` pointing explicitly at
   the staged executable. The runtime acceptance gate now includes
   `provider-accounts.contract.test.ts`, so an uncorrected candidate cannot
   silently pass the old account-blind acceptance check.
4. Activation is a separate, currently unauthorized operation owned by main
   orchestration. Use its guarded native maintenance procedure only after
   real quiescence. Restore the same conversation/session paths, Goal/history,
   Astra/high selection and peer sessions. Do not use `stop.sh`, a blind kill,
   or restart voice services. Deploy gateway code only through `deploy.sh`
   from the main checkout if a gateway replacement is needed.
5. A session-only extension reload cannot replace a cached core AuthStorage
   module. A guarded native replacement is required. Afterwards verify
   `/gpt-account` metadata without pinning anything merely to test it.

No push, merge, release, deployment, pin change, or native activation was
performed for this fix.

## Selection scope

`/gpt-account pin <id>` changes the provider's pin in shared global
`~/.omo/agent/auth.json`. It is **not session-local**. Other gateway sessions
and CLI processes using that file see the preference on subsequent account
resolution. The existing pool prefers an available pinned account over
session affinity; a blocked pin can still fall back according to pool policy.
An in-flight request is not interrupted by this metadata change.

Before any real production switch, explain that global impact and confirm the
desired existing ID. The isolated tests use synthetic credentials only; they
do not switch the user's account, log in, log out, reorder credentials, or
create/delete real accounts.
