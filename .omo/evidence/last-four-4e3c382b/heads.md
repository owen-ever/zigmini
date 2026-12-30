# Lane heads: improvements 936 and 937, and the face with the mouth in the web conversation

Branch `feat/last-four-heads-4e3c382b`, base `4a54ea0ba`. Times are KST, 2026-12-30.

## What changed and why

- `web/rows.js` (`groupReplies`): words inside a reply have a heading again when the time they show is not the time in the heading above.
- `web/workchat.js` (`placed`): a question card has no heading of its own, so it gets a name row when its minute is not that of the name above.
- `web/workchat-state.js`, `core/WorkChat.kt`: a live answer has the time of its first piece by the gateway's clock, and its finished row keeps it.
- `core/Chat.kt` (`rebuiltFrom`): an answer seen being written keeps that time also when an older page is loaded.
- `web/style.css`: the phone block no longer hides the picture, narrows the head or moves the start of the line. The rule for `#small` is gone,
  so the rows of the chat show the file alone, which has the mouth.
- `web/workchat.css`: the rows of a work show `#ground`, the same face with the bolt for a light ground, because they stand on white.
- `web/zigmini-profile.svg`: the view `#small` and its drawing are gone, because nobody uses them any more; the description says what is left.
- `ui/ChatScreen.kt`: `rowPlaces` takes the shown times and which rows are steps, and says the time of each head or null (`RowPlace.head`).
  `repliesOn` says which rows go on in a reply. `ReplyRow` draws the gap, the line and the head apart from each other, so the line runs beside a
  head. `PICTURE_MIN_WIDTH` and the `picture`/`pictures` parameters are gone, and with them `BoxWithConstraints` around the messages (a `Box` now).
- `ui/WorkTalkPage.kt`: `joinsReply` feeds `rowPlaces` and no longer filters its result, because the time above starts again with each reply.
- `ui/Profile.kt`, `res/drawable`: one drawing at every size, the one with the mouth. `zigmini_profile_small.xml`, `builtInPicture` and its two
  test classes (`BuiltInPictureGuardTest`, `BuiltInPictureMutationTest`) are gone with the size switch they tested.
- `web/DESIGN.md`, `android/DESIGN.md`: the rule, the sizes and the views.

## Decisions

- App picture: 26dp. The mouth can be made out from 24dp on and reads at once at 26dp; 28dp adds height and little else. The head is 26dp high
  (19dp before on a phone, 22dp in a wide chat).
- The rule is the one of 21:50: a head right above words of another minute, with their own time; steps and thinking never make one; the line breaks
  behind finished messages only, 18dp or 18px, with a head or without.
- Web: the line has a gap as high as the heading. App: the line runs beside the head.

## The time of a live answer

| Where | While it is written | When it is done, before | Now |
| --- | --- | --- | --- |
| Main chat, web | time of its first piece (gateway) | the row stays and keeps that time | unchanged, tested (D10) |
| Main chat, app | time of its first piece (gateway) | kept; but loading an older page gave it the time of its end | kept there too |
| Conversation of a work, web and app | the clock of the device when it was first drawn | the gateway's row with the time of its end: a head could appear or jump | the gateway's time of its first piece, kept by the finished row |

Its place in the list still goes by the gateway's order, so a text sent meanwhile stays above it. After a reload of the page or a new connection of
the app's main chat only the stored event is there, and it has the time of the end. The gateway does not store when an answer began.

- Web, size of the picture: 24px instead of 22px. At a device scale of 2 the mouth shows at 22px already. At a scale of 1 the 22px picture has a blurred
  mouth in the chat, and in the rows of a work, whose picture has a 1px edge, both eyes run into grey. At 24px eyes and mouth are clear in both, light and
  dark; 26px looks no better at a scale of 1 and leaves 4px before the name. The picture stands over the middle of the heading (`margin-top: -1px`), whose
  line stays 22px high. Sheets: `web-picture-sizes.png` and `web-picture-before-after.png`.
- Web at 640px and less: the button "refer" is 44px high there and made the heading of an answer 44px high, so the picture stood over the name. It reaches
  over the heading now (`margin-block: -11px`), and every heading is 22px high.

## Where the app shows the picture (part B, point 4)

| Place | Size | Now |
| --- | --- | --- |
| Head of a reply, chat and conversation of a work (`ReplyRow`) | 26dp | the drawing with the mouth, at every width |
| Gateway row on the work page (`GatewayLabel` in StatusGateways.kt) | 24dp | was the small drawing without a mouth, now has one |
| Gateway row in the list of gateways (`GatewayLabel` from Pairing.kt) | 24dp | the same |
| Large icon of a notification (ReminderNotifier.kt) | set by the system | unchanged, it used the large drawing already |

A picture chosen by the user stays as it was in all of them.

## Who uses which view on the web (part C, point 3)

The file alone: the head of the page and the rows of the chat. `#ground`: the picture editor and the rows of a work. `#small-ground`: the menu at
the bottom left. `#small`: nobody, so it was removed.

## Runs

| What | Old behaviour | New code |
| --- | --- | --- |
| rows-web, workchat-web, workchat-state, day-lines-web, zig-picture-web on a copy of the base commit (about 21:55) | 14 fail, 97 pass | see below |
| 46 web test files that read these files (first run) | | 1036 pass, 1 fail: R03, whose fixture had an answer that began after it had ended; the fixture was corrected |
| `core`: ChatStateTest, WorkChatTest, TurnStatsTest | 1 of 43 fails: the time an answer began with | pass |
| `ChatRows*`, ChatThreadScreenTest, `WorkTalk*` (app) | 14 of 58 fail | pass but for the two below |
| the same with ScreensTest, SendModeScreenTest, AgentProfileScreenTest, StatusGatewaysScreenTest (until 22:07) | | 166 of 168 pass |
| `ZigPicture*` and all `*Screen*` (21:32, first rule, picture code unchanged since) | the mouth fails | pass |
| WorkChatTest and `WorkTalk*` again with both tests corrected (until 22:17) | 3 of 30 fail: the kept time (2), the head of the later answer | pass |
| the 46 web test files again (22:12) | | 1037 pass, 0 fail; type check passes |

The screen test `noHeadComesWithTheEndOfAnAnswer` passes on the old behaviour too, because the old rule puts no head inside a reply at all. What fails
there is `anAnswerKeepsTheTimeItBeganWith`, on the web G06 and the guard of workchat-state with the same case.

The two of 22:07 were faults of the tests: a fixture whose step and answer were a minute apart, which gives the answer a head now, and a new test
that looked for the exact words of an answer that still has the mark of writing behind it.

The old behaviour of the app was a copy of `android/` with the new signatures and the old rule (a head only at the start of a reply, the finished row
with the time of its end): the new tests do not compile against the base commit. The copy, the preview data with fixed times and a copy of
`build.sh` that takes several test classes were temporary and are deleted.

Expected values changed on purpose: K08 (an answer behind steps of an earlier minute has a name now), D05 (the same for a live answer), the phone's
pictures in ScreensTest and AgentProfileScreenTest (none before). R11, R03 and the first test of the rows in WorkTalkScreenTest got other times and
kept what they expect.

Commands: `bun test <files>`, `bun run typecheck`, Gradle in the container of `android/build.sh`, `./android/build.sh mutation <seed> <class>`, all in
the heavy slot.

## Mutation

| Target | Seed | Result |
| --- | --- | --- |
| `web/rows.js`, every mutant | 1736834871 | 62 of 62 killed, 1 excluded as equivalent (as before, its line is new) |
| the picture, its views and rules, every mutant | 1961539907 | 39 of 39 killed |
| the changed lines of `placed()` and the kept time in `workchat-state.js`, every mutant | none, no sample | 16 of 16 killed |
| the work's conversation on the web, sample | 1771042375 | 20 of 20 killed (146 candidates) |
| `ChatRowsMutationTest`, every mutant | 1419368801 | 125 of 126 killed |
| the same again | 2102253110 | 125 of 125 killed, 6 excluded |
| `WorkTalkMutationTest`, every mutant | 32599332 | 316 of 316 killed |

The survivor of the first run is `repliesOn@ICONST_1#0:1to2`: the `true` of an `&&` goes at once into `Boolean.valueOf`, which only asks whether the
value is zero, so 1 and 2 give the same Boolean. It is listed with that reason. The two regions of `workchat-state.js` are part of
`test/mutation/workchat-web.test.ts` from now on. The records are in `mutation/` beside this file. The one of
workchat-web is shortened: the security scan read three of its quoted source lines as an internal host, so it holds places and results only.

## Pictures

In `~/Documents/zigmini-output/tmp/last-four-4e3c382b/heads/`: the app at 390, 416 and 932dp in light and dark, a long name at 1.5 times, an own picture, a
notice with its answer four minutes later, the line at the left, the sizes. The web at 1440 and 390px in light and dark, the sheets of
part C. Aside opened the four web pages first, in a tab of its own, and measured every heading there: picture, name and time on one line, 22px high. Its
picture of a page that is higher than its window repeats the first screen, and it has no device scale of 1 without an override. So the saved
web pictures and the sheets are from a headless Chrome of its own, muted, with a fresh profile.

## Suggested CHANGELOG lines

- **Zig's messages show the picture, the name and the time again when the minute changes (improvement 936, web and app).** While Zig went on
  speaking, only its first message said when it was written. Now every notice, answer and question of another minute than the head above it has a
  head of its own with its own time. Those of the same minute stay together. An answer keeps the time it began with when it is done, also in the
  conversation of a work, which took the clock of the device before. On the web a phone shows the picture too.
- **The app shows Zig's picture beside its messages at every width (improvement 937).** A phone and a closed fold showed the name alone. The
  picture has Zig's mouth now, in the heads of the app, in its list of gateways and in the conversations on the web. A picture you chose stays as it is.

## Patch notes, entry 937

Add: on 2026-12-30 at 21:09 the operator decided that the small picture in the web conversation gets the face with the mouth as well. Scope: the
rows of the chat and of a work's conversation, also at 640px and less. The menu at the bottom left, the browser tab, the notifications and the app icon stay as
they are. This also answers the open question of the entry, whether the web shows the picture at phone width: it does. State of 936 and 937: done in
this branch, waiting for the merge.

## Open points

- On the web an answer behind a question card has a name even in the same minute, as before this change. In the app it goes on without one.
- With the steps hidden, the first heading of a work's reply can show a later time than with them, because the name above a leading step goes with it.
- The one-colour icons of the notifications (`ic_notify_zig`, `ic_notify_zig_call`) and of the launcher have eyes and no mouth. They were out of scope.
