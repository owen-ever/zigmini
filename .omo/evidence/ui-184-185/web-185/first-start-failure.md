# First isolated web fixture start

- Command: `env -u ZIGMINI_HOME -u ZGW_HOME ZGW_OMO_BIN=<installed 5.1.35-zgw.8> bun run heavy test -- bun test/fixtures/scroll-nav-server.ts`
- Result: exit 1, before any browser or product change.
- Failure: `ENOENT` reading the fixture's `gateway/secrets/omo-ws-token`, in `test/contract/harness.ts:328`.
- Cause: the work-session environment also contains `ZGW_OMO_TOKEN_FILE` and runtime-slot overrides. Removing only the two home variables does not isolate that inherited environment.
- Correction: launch the existing fixture with a clean environment retaining the real `HOME`, `USER`, `LOGNAME`, `PATH` and `TMPDIR`, plus the explicit verified engine path. The fixture then creates its own test HOME and credentials. No harness or security rule is changed.
- The process exited through the harness cleanup path. The browser had not been opened.
