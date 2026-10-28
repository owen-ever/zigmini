# Focused ordinary security-web receipt

- Workspace: `~/Developer/zigmini-diagrams-dev-78cbbf36`
- Branch: `feat/chat-diagrams-180-integration`; base: `4097bb6e`.
- Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/security-web.test.ts`
- Monitor: bounded to 180000 ms.
- Result: exit 0; 48 passed, 0 failed; 25 `expect()` calls; 29 ms.
- The file runs every existing security-web guard and its existing renderer tests.
- Guard diff whitespace check: exit 0.
- LSP diagnostics unavailable: workspace TypeScript 7.0.2 has no `tsserver.js`. No dependency or tooling changes were made. Parent owns final typecheck/security/review gates.
