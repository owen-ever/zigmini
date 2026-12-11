# Mutation runs before the dev merge (work c9818246)

Tree: c17e8160 (this branch with origin/dev e258cfd7 merged). Each run drew a fresh random seed. Raw files are in this folder.

## Web: bun run heavy mutation --clean-env -- bun run test:mutation

Selection: the 16 files that watch a file changed since origin/dev (web/accounts.js, web/app.js, web/style.css) plus
accounts-api (targets unknown). Anchor check of every file: checked=3138 missing=0.
Result: MUTATION_RUN files=16 passed=16 failed=0 timedOut=0 notRun=0 (123 s). No survivor.
The removed head guards took their two anchors (web/accounts.js `export function headView(` and
`export function mountAccountsHead(`) with them: both functions are gone, so nothing is left to mutate there.

## Android: bun run heavy mutation --clean-env -- ./android/build.sh mutation

- AccountsMutationTest (watches AccountsSettingsKt, the changed file): seed 13307790232349, 207 mutants, 37 excluded,
  40 chosen, survivors=0. Two accountsNoticeText mutants were drawn and killed by the new guard guardNoticeText.
- 42 other Android mutation records: no survivor.
- ManualMutationTest (not touched here): seed 13318162542937, 1 survivor `manualResultOf$default@ICONST_4#0:4to3`.
  This is bug 266 (open since 2026-11-02, same `$default` bridge method). Manual.kt and its tests are unchanged on this
  branch (`git diff origin/dev...HEAD -- android` lists only the accounts files). Gradle ended BUILD FAILED, exit 1, for this
  test only. Recorded as a new observation under bug 266.

## New tests and mutation share

- Newly written test cases (3): Android theChatHeaderShowsNoAccountsNoticeAndSendingStaysOpen,
  theModelAccountsEntryCarriesTheNoticeWithAnAccountThatMustSignInAgainFirst, and the mutation guard
  theEntryNoticeNamesKnownProvidersByTheirShortLabel (guardNoticeText, also part of every accounts mutation run).
  Mutation guards: 1 of 3 (33 percent).
- Existing tests changed because the row is gone (4): Android theAttentionEventNamesTheProviderOnTheSettingsEntryAndNeverInTheChat
  (was theAttentionEventShowsTheHeaderNotice...), theSettingsEntryLeadsToTheScreenWhereAClaudeSignInEndsWithThePastedCode
  (was theBannerLeadsToTheScreen...), anOlderGatewayShowsNoAccountsEntry, and the web header tests in accounts-web.test.ts
  and cli-setup.test.ts. Removed with the code: the two web head guards and the Android banner and attention screen tests.

## Merge decision for the Manual survivor

Main decided (work command 9) that the ManualMutationTest survivor does not block this merge. Reason: the global rule runs
"the mutation tests that watch the changed source files". This branch does not change Manual.kt or its tests
(`git diff --name-only origin/dev...HEAD -- android | grep -i manual` finds nothing), and the test that watches the changed
file, AccountsMutationTest, killed all 40 chosen mutants (seed 13307790232349). The Manual survivor (seed 13318162542937,
`manualResultOf$default@ICONST_4#0:4to3`) stays recorded under bug 266.
