# The last four changes before the release (work 4e3c382b)

Improvements 936, 937 and 939 and bug 938, built by four lanes on 4a54ea0ba (test/bundle-f4f8f4e3 at b8ae08870 with origin/dev f6f993597) and
merged into feat/last-four-4e3c382b. Times are KST, 2026-12-30.

| Lane | What | Handoff |
| --- | --- | --- |
| names | bug 938, the English names of the states of a work | names.md |
| rail-app | improvement 939 in the app | rail-app.md |
| nav | improvement 939 on the web | nav.md |
| heads | improvements 936 and 937, and the face with the mouth in the web conversation | heads.md |

## On the merged commit da9a45ef8

- Type check: exit 0. The related web unit tests: 103 files, 1985 pass, 0 fail (22:23).
- The related app tests did not run on the merged commit: the whole app suite of work f4f8f4e3 runs them. The lanes ran them on their own commits.
- Mutation of the work conversation on the web, every candidate, a new seed 432313726: 146 of 146 killed. It stands in for the shortened
  record of that target in mutation/. No file that the lanes mutated was changed by a merge.
- The pictures of the app ran as 12 captures in the test runtime and passed. The debug APK was built from the same tree.
- Buttons after the two new names in web/theme.css: 16 pictures of the web page before and after lane nav, light and dark, 1440 and 390 px.
  Outside the clock times, the moving drawings and the English state names of bug 938 no pixel differs. Hover and press were not compared.

## Seen in the pictures

- Phone 390dp, closed fold 416dp and open fold 932dp: a head for each new minute, also between a notice at 22:16 and its answer at 22:18.
- English work cards at 390dp and 932dp: In progress, Done and Not responding, nothing cut off.
- Text at 1.5 times on the open fold: the count of the inbox covers the end of its name. 72 px at a density of 2 is 36dp, which is the theme's line
  height of 24sp at 1.5 times. Recorded as bug 940.
