# Bug 261: failing-before reproduction

CONFIRMED on the assigned branch before production changes.

Command (clean environment):

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-migration.test.ts
```

The fixture creates an isolated old-shape database with `persona_id` and no
`agent_id`, plus `personas/aaaaaaaa/persona.md`. Both stores open that home.
The fixture moves to macOS Trash when the test exits.

Failing output (paths and definition content omitted):

```text
AssertionError: Expected values to be strictly deep-equal
actual:   { bindings: [["legacy", null]], agents: [] }
expected: { bindings: [["legacy", "aaaaaaaa"]], agents: [["aaaaaaaa", <original definition>]] }
FAIL agent migration guard: old-install-conversation-and-definition-are-visible-after-open
0 pass
1 fail
Ran 1 test across 1 file.
exit code 1
```

Source: `test/unit/agent-migration.guards.ts:45`.

The expanded guard run also failed before production changes:
`0 pass, 6 fail, exit code 1`. It covered migration reopen, database collisions,
duplicate conversation refusal, full folder migration and file collisions.

CONFIRMED: `git show -m --find-renames 4b2fa910 -- src/agent/fields.ts src/persona/fields.ts`
shows only exported type/constant names and documentation changing in the field
registry. YAML field names remain identical. Migration must preserve file bytes.
