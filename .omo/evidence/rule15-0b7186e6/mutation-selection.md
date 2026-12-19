# Mutation selection (work 0b7186e6)

- Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation --clean-env -- perl -e 'alarm shift; exec @ARGV or die "exec failed"' 1800 bun run test:mutation --list`, exit 0 (log: mutation-list.txt).
- Result: base a5e5c1d98, selected=1 (accounts-api.test.ts, selected only because the reader marks its targets "unknown"), anchors checked=3323 missing=0.
- accounts-api.test.ts regions (test/unit/accounts-api.guards.ts:32-44) target src/accounts/api.ts and src/model-accounts.ts only; "unknown" comes from the `region(anchor, file = API)` default parameter.
- No mutation file watches assets/agent/gateway-rules.md or CHANGELOG.md, so no mutation run was made (the work instruction runs mutation only when a watcher of a changed file exists).
