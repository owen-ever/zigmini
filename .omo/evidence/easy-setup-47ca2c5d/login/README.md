# Sign-in panel of the model accounts (work 47ca2c5d, lane "login")

The same panel stands in step 1 of `/setup` and in Settings > Model accounts (`web/accounts.js`). This file holds the brief
and the state table written before the code, then what was run and what the captures show.

## Brief

- **Primary action.** Exactly one per state: the button that opens the provider's sign-in page; after the press there is
  none, because the user waits; after a failure it is "Sign in again"; in `/setup` after a sign-in it is Next.
- **Information priorities.** 1. What to do now (the numbered steps, or "waiting, nothing to press"). 2. The one control
  for it. 3. The ways out for when it does not work (the address itself, the spare field, Cancel).
- **Left out on purpose.** The address as the first thing to read. The engine's English option names where the page
  knows the option. A second main button. A progress bar (the page cannot know how far the user is on the provider's
  page). A helper sentence under the method question (each method now carries its own reason). A button in the
  "signed in" state.
- **Required content.** The method choice with every option the engine sends; the word Recommended with one reason on
  the browser method; three numbered steps; the button that opens the address in a new tab; the address itself; the
  spare code field; Cancel; the engine's own question and its progress line where it sends one; "Signed in"; one sentence
  and "Sign in again" for a failure, a cancel, the time limit and an interruption; the terminal help of a device code
  method.
- **Layout.** `Layout: the sign-in panel inside a provider card (Settings > Model accounts, step 1 of /setup) - keep the
  line, the numbered steps, the one button and the secondary ways in one readable column with a steady rhythm -> stack
  (https://github.com/changeroa/StyleGallery/blob/main/patterns/stacking/stack.md), the steps as step-nav
  (https://github.com/changeroa/StyleGallery/blob/main/patterns/stacking/step-nav.md); scroll owner: .settings-main in
  /setup, .settings-body in Settings (both unchanged); anti-patterns: a scroller inside the panel, a fixed height that
  cuts a long address, two columns that squeeze the steps on a phone.`

## State table

What decides a state is the gateway's login view (`GET /api/accounts`, `GET /api/accounts/login`) and, for two rows, what
this page itself saw. Nothing is kept in the browser. "Watching" means this page saw the login running.

| State | What decides it | What is shown | Next action offered | Must not show |
|---|---|---|---|---|
| No sign-in | no login view, or an ended one that a page has shown (`seen`) | the provider with "Sign in"; it has the main look only while no account can answer yet | Sign in | an old result |
| Starting | `phase: starting`; or running with neither a question nor an address | turning mark, "Starting the sign-in…" | Cancel sign-in | a button to open a page |
| Choose a method | running, open question of kind select | "Choose how to sign in"; the browser method first, as the main button, with "Recommended" and its reason; the other methods plain, each with its reason; a device code method opens the terminal help | one of the methods; Cancel | a method chosen for the user; the engine's English name of a known method |
| Open the page | running, an https address, nothing to type (no question, or only the spare one), not opened | "How to sign in", steps 1 to 3, the one main button "Open the sign-in page"; folded: the address and the spare field | Open the sign-in page; Cancel | the address as a link in the main flow; an open code field |
| Waiting | as above, and opened: the gateway's view says `opened`, or this page was pressed for this address | turning mark, "Waiting for you to finish in the other tab", "nothing to press here, it changes to Signed in by itself"; quiet "Open the page again"; the same fold | nothing (wait); Open the page again; Cancel | the numbered steps; a main button |
| Answer a question | running, open question of kind input that is not the spare one (a code to paste, the name of another account) | with an address: steps (open, sign in, answer below) and the button; the engine's question, the helper line, the field | Open the sign-in page, then Submit; Cancel | the waiting words |
| A question the page cannot answer | running, open question of another kind | the engine's question and that this page cannot answer it | Cancel sign-in | a field |
| Signed in | `phase: done`, and watching or not yet shown by a page (`seen` unset) | check mark, "Signed in"; the account in the list; in `/setup` Next, the main button of the step, turns on and "Skip for now" goes; no provider's "Sign in" has the main look | Next (setup); none (settings) | the waiting words, the address, Cancel, a button in the end box, a second main button |
| Cancelled | `phase: failed`, `error: cancelled` | alert mark, one sentence | Sign in again | a spinner |
| Time limit | `phase: failed`, `error: deadline` | alert mark, one sentence | Sign in again | a spinner |
| Failed | `phase: failed`, any other error | alert mark, one sentence, the engine's own message after it | Sign in again | "Signed in" |
| Interrupted | `phase: interrupted`; or watching and the gateway has no login any more (it restarted) | alert mark, one sentence | Sign in again | a spinner |
| Refused start | `POST /api/accounts/login` answers a refusal | the reason as an error line under the provider | the provider's own button | a panel |
| Unknown | the list or the status could not be read | the reason and Retry (unchanged) | Retry | an empty list, "not signed in" |

One main button: while a sign-in runs, while the end of one that failed stands, and once an account can answer, no
provider's own "Sign in" has the main look, whoever the provider is. The one thing to press is then the panel's own button
(the recommended method, "Open the sign-in page", Submit), "Sign in again", or Next.

Re-entry: a reload in any running state shows the same state again, because the view and `opened` come from the gateway.
A login that ended while no page looked is shown once, as Signed in or as its failure, by the first page that reads it;
that page then tells the gateway (`seen`). An end stays on the page until the user's next action in the section, or until
the page loads again.

ChatGPT: its sign-in has no method question here (another work, 60a70beb, takes the choice between its two routes out), so
it goes from Starting straight to Open the page. The page names and recommends a method only for Claude; every other
option of every provider is shown as the engine sends it.

Requests: a press on "Open the sign-in page" sends `POST /api/accounts/login/opened` once; "Open the page again" sends
nothing and starts nothing. Showing an end sends `POST /api/accounts/login/seen` once. Neither starts, answers or cancels a
login.

## Hooks for a guide

Data attributes in the style the page already uses (`data-part`, `data-action`, `data-stage`). They are stable names; the
guards of `test/unit/accounts-web.guards.ts` and `test/unit/onboarding-web.guards.ts` hold them.

| What | Selector | Visible in |
|---|---|---|
| A provider and its sign-in button | `[data-provider="<id>"]`, `[data-provider="<id>"] [data-action="sign-in"]` | always; the button is off while that provider's sign-in runs |
| The running sign-in and its state | `[data-part="login"]` with `data-stage` = `starting`, `choose`, `open`, `waiting`, `ask`, `other` | while a sign-in runs |
| The line of the state | `[data-part="login"] [data-part="login-line"]` | every running state |
| The recommended method | `[data-part="login"] [data-option][data-recommended="true"]`; the word `[data-part="recommended"]`, a reason `[data-part="method-reason"]` | `choose` (Claude) |
| Any method | `[data-part="methods"] [data-option="<the engine's label>"]` | `choose` |
| The main button that opens the provider's page | `[data-part="login"][data-stage="open"] [data-part="login-link"]` | `open`; also `ask` while its address is not opened yet |
| The numbered steps | `[data-part="login-steps"]` | `open`; `ask` with an address not opened yet |
| The waiting line and its note | `[data-part="login"][data-stage="waiting"] [data-part="login-line"]`, `[data-part="login-wait"]` | `waiting` |
| Open the page again (quiet) | `[data-part="login"][data-stage="waiting"] [data-part="login-link"]` | `waiting`; `ask` once its address was opened |
| The fold with the address and the spare field | `[data-part="login-more"]`, `[data-part="login-address"]` | `open`, `waiting`, `ask` with an address |
| The question and its answer | `[data-part="prompt-form"]`, `[data-action="answer"]`, `[data-part="prompt-title"]` | `ask` |
| Cancel | `[data-action="cancel-login"]` | every running state |
| The done line | `[data-part="login-end"][data-stage="done"] [data-part="login-end-line"]` | after a sign-in, until the user's next action in the section |
| The failed line and the button to try again | `[data-part="login-end"][data-stage="failed"] [data-part="login-end-line"]`, `[data-action="sign-in-again"]` | after a failure, a cancel, the time limit or an interruption |
| The next step of setup | `#setup-next[data-action="setup-next"]` | in `/setup`; it is the way on whenever it is not disabled |

## What was run, and on what

Two commands, each in one heavy slot, from the worktree:

- `bun run heavy test --clean-env --limit 60 -- sh .omo/evidence/easy-setup-47ca2c5d/login/checks.sh`: the draft guard of
  the frontend skill on the changed styles and texts, the guards before and after the change (`red.ts`), 61 unit files,
  the contract file `test/contract/accounts-api.contract.test.ts`, and the captures with their checks (`shots.ts both`).
- `bun run heavy mutation --clean-env --limit 70 -- bun run test:mutation`: the mutation files that watch the changed
  lines, each with a fresh seed, after the check that every mutation file still finds its anchor lines.

The page is the real one: `bun src/main.ts` of this checkout over the contract harness (the real bridge and engine with
the fake sign-in providers), with a temporary home, its own ports, launchd names and Bun folder (`world.ts` prints the
four values beside the installed gateway's and stops on a match). For the captures before the change the same gateway
serves the `web` folder of the base commit, taken out of git.

The browser is a Chrome the script starts itself (`chrome.ts`): headless, without sound, with a fresh temporary profile.
It is used because the check needs fixed widths and both colour schemes. Every host name but this Mac's is unresolvable in
it, so a sign-in address that a press opens never leaves the Mac, and nothing reads or writes the clipboard.

What answers the page:

- **State captures and probes** (`cases.ts`, `probes.ts`): the accounts routes and the language setting answer from a
  script (`stub.ts`), so each state can be held for its pictures. Every other request goes to the gateway.
- **Real sign-ins** (`real.ts`): nothing of the accounts routes is scripted. The gateway's own accounts service runs the
  fake OAuth provider of `test/fixtures/fake-oauth-provider.ts`: the `opened` mark over a reload, an end that came while
  no page was open and is told once, "Signed in" with the account listed, Cancel, and "Sign in again".
- **Not run:** a sign-in to a real provider. The fake provider always ends with a pasted code, so waiting that turns to
  "Signed in" by itself is shown with the scripted routes only.

Results beside this file: `facts-after.json` and `facts-before.json` (what each capture shows, the measures at 1024, 720,
641 and 320 px, the probes, the real sign-ins), `red-before.json`, `checks-log.txt`, `mutation-log.txt`, and the pictures
under `shots/` (`.omo/**/*.png` is not tracked by git, so the pictures stay in the worktree).

## Results (2027-01-01)

The test command waited 52 minutes for a slot (14:58 to 15:50 KST) and ran 8 minutes; the mutation command waited 60
minutes and ran 137 seconds. Free disk space and the memory of the file event service: 86.0 GiB and 3.3 MB before, 86.3 GiB
and 6.4 MB after the test command, 86.2 GiB and 2.6 MB after both.

| Step | Result |
|---|---|
| Draft guard on the accounts part of `web/style.css`, `web/accounts.js`, `web/i18n/accounts.js`, `web/onboarding.js` | clean, exit 0. The whole stylesheet has 4 findings, at lines 277, 463, 466 and 1500 (approval card, diagram nodes, tour ring): none in the accounts part (lines 962 to 1028), all there before this work |
| Guards before and after the change (`red.ts`, `red-before.json`) | 25 guards fail on the base commit `8de3a14ff` and 0 on the checkout: 19 of accounts-web, 1 of onboarding-web, 2 of accounts-service, 2 of accounts-api, 1 of accounts-sign-in-language |
| Unit, 61 files | 1352 pass, 0 fail, 23.7 s |
| Contract `accounts-api` | 8 pass, 0 fail, 36.8 s (with the new test of the two marks) |
| Captures after the change | 86 pictures (74 of `/setup`, 12 of Settings), 152 measures, 5 probe and 7 real sign-in pictures. 7 failures, all of the capture tool: 6 Settings cases (the press came before the page had bound its settings button; the lead corrected `cases.ts`) and one check of `real.ts` (see below) |
| Captures before the change | 24 pictures, 0 failures |
| Mutation, 7 files that watch the changed lines | 7 pass, 515 mutants recorded, 0 survived. Anchors: 5828 checked, 0 missing, 73 files asked, 0 unread |

Seeds: `accounts-api` 2123223789 (141 mutants), `accounts-change-notice` 1594082305 (17), `accounts-service` 1394398109
(252), `accounts-sign-in-language` 2009525451 (15 of 30), `accounts-web` 1669807295 (64: accounts 30 of 355, setup 24 of
49, route 10 of 14), `chat-overflow-web` 1002780354 (10), `zig-picture-web` 2098335610 (16). The records are under
`.omo/evidence/mutation/`. No equivalent mutant was added to an exclusion list.

What the probes read (`facts-after.json`, `probes`): one press of Tab reaches the main button, which shows a ring (solid
2 px, 2 px offset, `:focus-visible`), and Enter opens the address in one new tab and turns the panel to waiting;
"Open the page again" opens the address again and sends no request; the turning mark has the animation `account-turn`,
and `none` with reduced motion and in the low-spec look; in the done state Next is enabled, has the main look and carries
`data-action="setup-next"`; the one scroll owner at 390 px is `div.settings-main`, and at 1440 px nothing has to scroll.

What the real sign-ins showed (`real.checks`): 10 of 11 checks held. A provider the page does not know keeps the engine's
labels and recommends none; a code to paste beside an address shows three steps and the one main button; the press marks
the gateway's view `opened`, and a reload still knows it; a wrong code that ends the sign-in while no page is open is told
once, with the engine's message and one button, and not again after another reload; the right code ends as "Signed in"
with the account listed and Next on; Cancel and "Sign in again" work. The one check that did not hold was the check's own
fault: for "the code is nowhere in the page" it counted every input of the page that has any value (the checkboxes of the
settings always have "on"). `real.ts` now looks for the code itself in the markup, the fields and the browser storage. The
corrected check has not run here; it runs in the lead's play-through.

Left behind: nothing. The gateway of the captures ended with its temporary home removed (both phases), and the run's
temporary folder went with the command. When the tool closed the browser it printed `browser processes left=2`: it counted
helper processes that were still leaving. Afterwards no process named this run's folder, and `chrome.ts` now waits for
them before it counts.

### Three changes after these runs

Looking at the pictures led to three late changes. They are in the code, not in the pictures:

1. `web/accounts.js`, `lead`: once an account can answer, no provider's "Sign in" has the main look (the done picture
   showed it beside Next).
2. The same line: while the end of a sign-in that failed stands, no provider's "Sign in" has the main look, whoever the
   provider is (the failed picture showed ChatGPT's beside "Sign in again").
3. `web/i18n/accounts.js`, `accounts.intro` and `accounts.intro@windows`: "The account details are stored on this Mac."
   instead of the sentence with the engine's agent folder.

The guard `panel-the-providers-own-button-steps-back-…` holds all three conditions of `lead`: without any one of them it
fails (1, 1 and 3 guards). Run directly after the changes, in a clean environment: `accounts-web`,
`accounts-sign-in-language`, `onboarding-web`, `look-web`, `ui-language` and `settings-i18n-web`, 130 pass, 0 fail
(`direct-guards-log.txt`). The
mutation run above ran after change 1 and before changes 2 and 3; the unit step and every picture are from before all
three. So every `/setup` picture still has the old first sentence, and the done and failed pictures still show ChatGPT's
"Sign in" with the main look.

### Pictures

All 122 pictures were looked at: the 74 of `/setup` after the change (19 states at 1440 and 390 px in Korean and light;
the six main states also dark, and in English light and dark), the 5 probe and 7 real sign-in pictures, the 24 before the
change, and the 12 Settings pictures this run still took. The states read as meant: the recommended method is the one
main button with its word and its reason; the open state has the three steps and one main button; the waiting state has
the turning mark, its own words and no main button; done has the check mark and "Signed in"; a failure has the alert mark,
one sentence and "Sign in again". Nothing is cut or overlaps at either width, in either scheme or language. A button
under the resting pointer shows its hover look in a few pictures (for example Cancel in the English waiting picture).
The Settings pictures of the report come from the lead's run, with the corrected tool.

### WCAG 2.2 AA, for the panel in `/setup`

| Item | Result | Evidence |
|---|---|---|
| Contrast (1.4.3, 1.4.11) | PASS for text; the marks were not measured on their own | the page lint of the frontend skill on 20 snapshots (5 states, 2 widths, 2 schemes): no finding inside the accounts section. Marks and control edges use the theme's tokens that the existing buttons and status chips use |
| Focus (2.4.7, 2.4.11) | PASS for the main button | `probe-focus-main-button-…png`: solid 2 px ring with 2 px offset, not covered. The other controls are the page's existing buttons with the same shared ring; they were not pictured one by one |
| Target size (2.5.8) | PASS | 390 px: every target of six states is at least 44 px. 1440 px: all at least 24 px but the two fold lines (`summary`, 19 px high), which pass by their spacing: 12 px to the next target above and below |
| Keyboard (2.1.1, 2.1.2) | PASS for the main path | Tab reaches the button, Enter opens the page and the panel waits; no trap was met. Not every control was walked |
| Reflow and text spacing (1.4.10, 1.4.12) | PASS | 152 measures (19 states, 2 languages, 1024, 720, 641 and 320 px): no sideways scroll, nothing cut or outside. With the forced spacing in three states at both widths: nothing cut or outside |
| Dragging, authentication, help, entry (2.5.7, 3.3.8, 3.2.6, 3.3.7) | N/A | nothing is dragged; the sign-in itself is the provider's page; nothing is asked twice |
| State-stable controls | not measured | the button that opens the page changes its role on purpose, from the main button of "open" to a plain one in "waiting" |
| System and surfaces | PASS | the accounts part uses 25 tokens, all defined in `web/theme.css`, `web/icons.css` or the stylesheet itself, no raw colour and no `backdrop-filter`; the new classes reuse the page's own buttons and notes |

### Not verified

- The type check: the lead runs it on the merged tree.
- After the three late changes: the heavy unit step, the `accounts-web` mutants of the two later conditions of `lead`,
  and new pictures. The lead runs the mutants again on the merged tree.
- The Settings pictures and the corrected check of `real.ts`: the lead's play-through.
- `test/e2e/web-onboarding.ts`: two lines follow the new page; it needs the Aside browser and was not run.
- A sign-in to a real provider, and so waiting that turns to "Signed in" by itself on the real engine.
- The Android app: not touched; it has its own screen and texts.

Follow-up, not changed here: a question of a kind the page cannot answer (`other`) still shows the helper line "paste the
code" for Claude and ChatGPT (`helperKey` in `web/accounts.js`, so before this work too). No provider asks such a question
today. The fix is one condition: a helper line only for a typed prompt.
