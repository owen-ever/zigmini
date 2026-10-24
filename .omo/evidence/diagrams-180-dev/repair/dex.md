# DEX metadata guard repair

The existing `dex-source-metadata-keeps-private-registrations-and-ordinary-hosts`
guard now checks exact findings independently for metadata-only and ordinary DEX
content. It retains the original combined registration-count assertions.

## Verification

- Focused command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/private-strings.test.ts`
- Focused result: exit 0; 20 pass, 0 fail.
- Replay command: `env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_SEED=1796865103 ZGW_MUTATION_COUNT=20 ZGW_MUTATION_EVIDENCE_DIR=~/.omo/evidence/diagrams-180-dev/repair/replay bun run heavy mutation -- bun test test/mutation/private-strings.test.ts`
- Replay result: exit 0; seed `1796865103`; sample 20/20; killed 20/20. The equality-flip at `scripts/private-strings.ts:167` was killed by the DEX metadata guard.
- Replay receipt: `replay/2026-10-24T021716.495Z-private-strings-seed1796865103.json`.
- Fresh command: `env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_COUNT=20 ZGW_MUTATION_EVIDENCE_DIR=~/.omo/evidence/diagrams-180-dev/repair/fresh bun run heavy mutation -- bun test test/mutation/private-strings.test.ts`
- Fresh result: exit 1; seed `527056262`; sample 20/20; killed 19/20.
- Fresh receipt: `fresh/2026-10-24T021816.896Z-private-strings-seed527056262.json`.

## Fresh survivor

The fresh sample found this non-equivalent survivor outside the DEX guard scope:
`scripts/private-strings.ts#relational-flip#0#index < lines.indexOf("") && /^(?:author|committer|tagger) /.test(line) ? "" : line).join("\\n")) : body;`
The mutation changes `<` to `<=` in the Git object header-line boundary check.
No source or test change was made for this survivor.

The original failure receipt remains at
`../mutation/2026-10-24T020605.407Z-private-strings-seed1796865103.json`.
Replay and fresh receipts use separate directories and did not overwrite it.

The mutation runner removed its temporary mutant directories, and each heavy
command exited and released its slot. No command from this task remains running.
