# Work 31cfd47a: improvement 819, the old app port of "Home Wi-Fi only" stays closed

Branch `feat/close-plain-port-819-31cfd47a`, from origin/dev 47a8a2aa6. All gateways ran with isolated homes, free ports and their own launchd prefix.

## Ports by access method (seen with lsof on real gateway processes; Windows only with unit tests)

| Access method | Mac before: app port / encrypted port | Mac after | Windows before and after |
| --- | --- | --- | --- |
| Own domain | open / closed (*) | open / closed (*) | open / closed (*) |
| Tailscale | open / closed (*) | open / closed (*) | open / closed (*) |
| Home Wi-Fi only | open / open | **closed** / open | closed / open |
| Nothing chosen | open / open | open / open | closed / open |
| App port off | closed / closed | closed / closed | closed / closed |

(*) open while a phone enrolled there is registered or waits to be allowed.

From Home Wi-Fi only to an own domain, a listener of its own (`DomainCheck`) stands on the app port for the check, at most 5 seconds. It answers only the
question with the one-time word of this check, and every other request gets an empty 503. What it cannot prevent: a phone that tries again in this time
sends its request, with its old credential, before it gets the 503. That credential is worth nothing on the encrypted port.

## Files

| File | What it shows |
| --- | --- |
| `gateway/red-summary.txt` | the new tests on the code of 4.1.0-beta: 10 fail |
| `gateway/red-without-two-fixes-summary.txt` | without the setup fix and the end of open chats, only their two tests fail |
| `gateway/green-summary.txt` | the finished gateway: 705 tests of the changed parts, then 95 with the last test and the manuals, and the type check |
| `gateway/answers.txt` | real answers of the 4.1.0-beta gateway and of this one to an enrolled phone |
| `gateway/compatibility.txt` | the apps 4.0.0-beta and 4.1.0-beta read the new gateway, the new app reads the 4.1.0-beta gateway |
| `gateway/domain-host-before.jsonl`, `domain-host-after.jsonl` | bug 1000: choosing a domain is refused when the proxy passes the domain as Host. Script: `domain-host-31cfd47a.ts` |
| `mutation/` | the mutation run of the changed lines with new seeds (16 suites) and every mutant of the changed functions (73, none survives). Script: `gateway/changed-mutants-31cfd47a.ts` |
| `android/README.md`, `android/results.txt` | the app: red and green runs, the screen of a phone that was not enrolled again, the two buttons and the line under them, the mutation run (231 mutants, none survives) |

## Not checked

- No real phone, no real Windows PC, no real proxy (Caddy) and no NAS.
- The full test (`test:all`) and the full app test run once for the whole bundle, not here.
