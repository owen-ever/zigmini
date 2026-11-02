# Bug 265: fresh-install nickname reproduction

Renumbered on 2026-11-02: this bug was recorded as 260; dev took 260 first (work 599504c1), so it is 265. Test names in this file use the new number; raw run logs keep the old one.

CONFIRMED on base commit `5d6aed30`, before implementation, 2026-11-02.

Working directory: `~/Developer/zigmini-gateway-wt/agent-list-cc2bb606-a`.

Command:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/profile-prompt.test.ts
```

Each scenario creates an isolated temporary HOME and ZIGMINI_HOME with no
`rules.md` and no `.omo/agent/AGENTS.md`. The extension receives only
`BASE_FIXTURE` as its starting system prompt. A fake gateway on an ephemeral
loopback port serves `/api/profile` and `/internal/agent/fixture`. Agent rule
toggles are both off. No installed gateway or model runs.

Observed failing assertion in `test/unit/profile-prompt.test.ts:91`:

```text
expect(prompt).toContain(JSON.stringify(profile.nickname));
error: expect(received).toContain(expected)
Expected to contain: "\"PROFILE_NICKNAME_FIXTURE\""
```

Observed failing scenarios:

```text
FAIL bug 265: fresh-install main receives the profile nickname without rules hints
FAIL bug 265: fresh-install agent receives the profile nickname without rules hints
FAIL bug 265: fresh-install work receives the profile nickname without rules hints
0 pass
3 fail
9 expect() calls
Ran 3 tests across 1 file.
exit code 1
```

CONFIRMED: main's returned prompt contained the assistant-name fixture but no
nickname fixture. Agent's returned prompt contained the base, daily memory rule
and role fixture but no nickname fixture. Work's returned prompt contained its
role instructions and package rules but no nickname fixture. Full prompt dumps
are omitted because only the missing fixture data is relevant.

Every fake server stopped in `finally`. Each temporary home moved to macOS Trash.

## Additional reproduction: agent's own definition name

CONFIRMED before adding agent-name injection, after the user-nickname fix.
The same fresh-install fixture serves distinct gateway assistant and agent
definition names. Rules toggles remain off.

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/profile-prompt.test.ts --test-name-pattern 'definition name|renamed definition'
```

```text
FAIL bug 265: fresh-install agent receives its own definition name
error: expect(received).toContain(expected)
Expected to contain: "OWN_AGENT_FIXTURE"

FAIL bug 265: an existing agent receives its renamed definition next turn
error: expect(received).toContain(expected)
Expected to contain: "RENAMED_AGENT_FIXTURE"

0 pass
2 fail
Ran 2 tests across 1 file.
exit code 1
```

CONFIRMED: both returned prompts already contained the user-nickname fixture
but neither contained the requested agent definition name.
