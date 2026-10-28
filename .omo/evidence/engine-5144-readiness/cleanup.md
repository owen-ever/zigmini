# Owned execution cleanup

- After the runtime, contract, mutation and package commands, an lsof cwd census
  found no process under this work's `/tmp/zgw5144-*` roots or owned candidate lab.
  macOS `/private/tmp` paths were normalized to `/tmp` for the comparison.
- Removed only the ten explicitly named owned temporary run roots, plus the
  later `submitted-security-final` root. No wildcard directory deletion was used.
- The interrupted invalid-index invocation also had no remaining owned fixture
  processes before its disposable root was removed.
- The existing harnesses and installer smoke method closed their bridges,
  native engine children, local fake providers, sockets and temporary fixtures.
- The full remote mirror, original preflight/lab, installed engine, owned source,
  candidate copies, logs and JSON receipts remain available.
- No browser tabs, production services or live database connections were opened.
- Cleanup briefly raised fseventsd CPU to 131.2% at approximately 17 MiB RSS.
  The next heavy check was held until an event monitor observed 0.3% CPU.
  The later final observation was 0.6% CPU / approximately 18 MiB RSS.
  Available disk space remained approximately 42-43 GiB.
- Command 2's additional document-only security check also left no owned process;
  its explicitly named temporary root was removed.
- The single read-only final reviewer has completed. It wrote no source or
  evidence file; the lead preserved its returned report in `review.md`.

Any last evidence-only security invocation must remove only its new owned run
root when it completes. Source, candidate and evidence files must remain.
