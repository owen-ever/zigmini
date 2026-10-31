# Security check after the revision 3 commit (work ad0b0974, command 2)

- Tree: branch `fix/compaction-model-sonnet55-fallback` commit with all evidence files; Git object scope = this branch HEAD,
  local `dev`, `origin/dev` and tags (docs/security-check.md).
- Command: `env -i HOME USER LOGNAME TMPDIR PATH bun run heavy test -- bun test` private-strings, secret-scan,
  private-git-scope, security-check, security-check.backend, private-dex.
- Result: exit 0. 190 pass, 0 fail.
