# test:all failure on 07fb05961 (work 0b7186e6)

- Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- perl -e 'alarm shift; exec @ARGV or die "exec failed"' 10800 bun run test:all`
- Ran 2026-12-19 22:30-22:41 KST on 07fb059618e1aa6306bcd006e10ae401a59eedab (origin/dev d98414612 + this branch). Exit 1.
- Unit: 1 failing test, every other unit file passed (`TEST_SPLIT result shared=436 alone=5 failed=shared`). The contract stage did not start because the unit stage failed.

## Failing test

`test/unit/doc-links.test.ts` "every `zigmini <command>` in the public README and setup guide exists in `zigmini --help`":

    Expected: "agent"
    Received: "missing: agent"

## Cause (confirmed by code flow)

- The test collects every `zigmini <lowercase word>` in README.md and docs/setup.md (test/unit/doc-links.test.ts:101-102) and requires each word to be a CLI command (:106).
- README.md:3 on origin/dev has the image alt text `Zig, the zigmini agent icon`. The regex reads it as the command `agent`, and `zigmini --help` has no `agent` command.
- That line came in with d5a41cc72 (work cb41408a, README pictures, docs only), merged into origin/dev in fee4968b1. That merge ran `zigmini scan` only (docs only), so test:all never ran on it.
- This branch changes only assets/agent/gateway-rules.md and CHANGELOG.md. It does not touch README.md, docs/setup.md or the test. The failure is on origin/dev itself.
- No local or origin branch has a README.md commit after d5a41cc72 that is not in origin/dev (checked 2026-12-19 22:4x KST), so no other work is fixing it yet.

## Status

Merge into dev held. Not fixed in this work: the work instruction limits the scope to rule 15 and its CHANGELOG line.
