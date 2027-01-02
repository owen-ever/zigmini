# Zigmini web UI contract

## 1. Scope
Every web page of zigmini: the app, the setup steps at `/setup` and the installer page of `zigmini setup`. The look was
approved by the operator on 2026-12-29 (work 52664c6d): one flat page divided by lines, one violet accent, buttons of clear
glass, a light and a dark theme, and a low-spec switch that turns the glass into plain buttons. A feature added later uses the
names, the materials and the places below before it adds one of its own.

## 2. Colours, shapes and materials
`web/theme.css` is the only place for them; `style.css`, `insight.css`, `logo.css` and `onboarding-bootstrap/style.css` use its
names. A colour is one line with a light and a dark value (`light-dark()`).
- Surfaces: `--page` (flat, the same behind every area), `--card`, `--bar`, `--chip`, `--bubble`, `--field` (only for a field to
  write in, white on a light page), `--pop` (menus), `--hover`, `--press`. `--bubble-line` is the 1px line around the user's own
  message in the colours of the logo: a pale dark red on the light page (3.3:1), violet on the dark one (3.5:1), quieter than the
  words. The app has the same values.
- Ink: `--ink-strong` (headings), `--ink`, `--ink-soft`, `--icon`. Lines: `--line`, `--line-strong`.
- Meaning: `--accent`, `--ok`, `--warn`, `--danger`, each with `-ink` for words, `-wash` for a tinted surface and `-line` for its
  edge. `--claude` and `--chatgpt` belong to the subscription usage. A state is never told by colour alone.
- Shapes: `--r-chip` 8, `--r-control` 9, `--r-row` 11, `--r-card` 12, `--r-bubble` 14, `--r-composer` 17. The font is `--font-ui`,
  Pretendard first.
Buttons have three roles: plain, main (the one way on, and the chosen row of the menu) and stop (stop, and the confirmation of a
removal). Their classes are listed once in theme.css. A list to choose from (`select`) is drawn as a button, a field to write in
is not, so a press and a text field can be told apart. The edge of a button is an inner shadow: no state changes its size.
Areas are divided by lines. A card stands only around one thing to answer or to set: a question, a group of settings.

Font: all normal text uses `var(--font-ui)`, defined only in `font.css`: the default is Pretendard, then Noto Sans KR and the
system fonts. No other sheet names a font, except `--mono` for code. The gateway serves Pretendard itself
(`vendor/pretendard-1.3.9`, unmodified, with `font-display: swap`), so no outside font server is used and text is never invisible.
A font file that the browser does not have yet loads after the app is up, so it does not share a slow line with the page's own
files. A script behind the Pretendard link in `index.html` turns that link off in such a browser, and `fonts.js` (`appReady`)
turns it on again; an uploaded font waits the same way. A browser that has the file (`localStorage` `zgw.fonts.default` for
Pretendard, `zgw.fonts.inUse` for the user's font, each written only after the file has loaded) shows it from the first paint.
Only `fonts.js` changes `--font-ui`, to put the user's font in front.

Theme: Light, Dark or the device's (Settings, Display and language). `web/look.js` keeps the choice in this browser and marks
the root with `data-theme`; `web/look-boot.js` does it before the first paint, so no page flashes in the other theme. Without a
choice there is no mark and the page follows the device. A stylesheet never asks `prefers-color-scheme` by itself. The work status
drawing is dark in both themes.

Screen effects (Settings, Display and language; each browser has its own): low-spec, standard or high-spec, one choice switch like
the theme's. Low-spec: the root gets `data-lite`. The same classes at the same places and sizes get one opaque colour and a 1px line.
Nothing blurs, and the send buttons and the logo stand still. The work status drawing moves as always (operator, 2026-12-29), but
while it holds no work Zig sleeps there without a move (operator, 2026-12-31; bug 950).
High-spec: the root gets `data-high`, and only the logo changes. The choice is kept where the switch before it kept its own
(`zgw.lite`), so a browser that had low-spec mode on stays in it.

## 3. Layout
Three columns, divided by lines: the menu (260px), the screen, and the side column (416px). `web/pages.js` shows one screen at a
time: the chat (menu name 딸깍 / Chat), the inbox, the work status and the settings. The menu row of the open screen carries
`aria-current="page"` and stands on the one mark of the menu, which glides to it when the screen changes (6).
- Menu: the logo, the connection line, the four screens, the registered agents (locked, "업데이트 예정"), then the user's card with
  the default agent's under it.
- Side column, beside the chat and the inbox: the subscription usage, the work status drawing, and the tickets of what waits in
  the inbox. It folds to a strip of 72px with the three numbers. The usage number there is about the account that the default
  agent's model uses, and its tooltip names that account. While an account of any provider has used all of its five-hour limit,
  a 14px `triangle-alert` in `--warn` stands in the upper right corner of that tile, 3px from its two edges, and the tooltip and
  the tile's name say after their own words which accounts they are and when each resets (improvement 1062). The chat takes its
  new width at once and the column glides to its place (6): what the column holds stands still and only its left edge moves.
- The work screen has the one drawing and the one usage panel moved into it, never a copy. The detail of the chosen work takes the
  place of the side column, and the event log takes it beside the chat.
- The first line of the usage always ends with the fold button, in every language. The title and the switch stand before it; the switch
  goes under a title that leaves it no room, as with large text. The app follows the same rule (`switchBeside`).
- The line across a usage bar is where an even use until the reset would stand now. It has no legend: a pointer on it, a press or the
  keyboard's focus shows a tip with the suggested usage in percent. The line stays 2px wide; what a pointer finds is 24px (44px on a
  phone) and stops before the next account's. The app takes a press on the whole bar (improvement 904).

| Width | Menu | Side column |
|---|---|---|
| 1280px and more | 260px | beside the screen, folds by the user's choice |
| 1024 to 1279px | 260px, or 76px with icons beside a whole column | folded at first; opening it is kept as the choice |
| 901 to 1023px | 260px (76px beside the detail of a work) | the strip; opened, it lies over the chat and is not kept |
| 641 to 900px | 76px | the same; the detail of a work is 300px |
| 640px and less | a bar at the bottom | none: the usage stands on the work screen, the detail of a work covers the screen |

A browser zoomed in to 150 or 200% is one of the narrower rows, so a page that opens there starts folded whatever was chosen on
a wide one. Below 1024px a whole column beside the chat would leave the words one narrow column; that is why it lies over it.
The message list is the only vertical scroll owner of the chat. The two scroll buttons stand at the lower right over the
messages: answers end before them, and the last row scrolls to above them.
The list follows its end (`web/follow.js`, for the main chat and for a work's conversation). By hand the direction decides: the first
step up lets go, however small, and a step down that comes within 40px of the end follows again (bug 895). A press on a scroll button
decides at once by where the move goes: up never follows, down follows when the goal is the end. No step of that smooth move is read,
so an answer that comes meanwhile cannot pull the list back (bug 894). A wheel, a touch, a press or a key on the list ends the move.
A list that moves because its text or its height changed goes on as it was; the page itself moves it only through `place` and `toEnd`.

## 4. Typography and spacing
Headings 18 to 22px/800, text 13 to 15px, quiet lines 12px and never less. A name gets an ellipsis before it pushes a control
away; a wide control in a settings row goes under its words before it leaves them a narrow column. Every text is checked in
English and Korean at 1440, 1024, 720, 641 and 390px. On a phone every press has 44x44px: a control that looks smaller has a
transparent `::after` of that size.

## 5. Components and states
Reuse `text-btn` buttons and the existing memo panel/textarea.
The image section has an add button, a 0/2 through 2/2 count, up to two
previews, and an explicit remove button per preview. Adding/saving disables
conflicting image actions. A third image is rejected with a visible reason.
Error text uses a live status region; retained images remain visible on failure.
The accepted inbox retains its header badge, independently scrolling panel,
decision revision and delivery states, keyboard focus containment and
responsive full-width phone layout. Memo and inbox controls coexist.
Every inbox item shows its question and choices inside the panel: a live or
resumable item as the answer form (option buttons carry their description as
12px `small` text), any other item under a 12px muted "원래 선택지" label as
read-only outlined tags (13px muted text, 12px description, the 1px `--line-strong`
8px-radius tag outline) that are never buttons. 원문 보기 stays a secondary
link; it is not required to read the question.
Every item except one in transit (전달 중) has a neutral 삭제 button before 원문 보기. It opens an inline
confirmation inside the item (no dialog), focused on 그대로 두기: a danger 삭제 for an answered or ended item, and
for a question that still waits a danger-outlined box saying the asker is told it was cancelled and may continue
without an answer or stop, with a danger 질문 취소하고 삭제.

The user's card shows the nickname (double-click edits it: Enter or leaving saves, Esc cancels); the gateway keeps it
(`GET/PUT /api/profile`, `profile.updated`) and the same name labels the user's chat messages, their avatar letter and the 작업 상태
user card. The card under it shows the agent's (gateway main) name with its icon and the same editing (`agentName` in the same API;
the gateway stores the default name of its language once at first start, and the name is never translated afterwards (bug 271); at
most 20 display-width units, Hangul/CJK 2 and ASCII 1; a name too wide stays red and is not saved). The main session reads the name
at the start of each turn, and the 작업 상태 hub shows it when WebGL is unavailable.

The built-in picture of the agent is Zig of the BI (`zigmini-profile.svg`, improvement 933): body `#A99CFF`, face `#1E1838`, bolt `#FFD02E`,
or `#F5B700` on a light ground. The one file has three views, and style.css and workchat.css pick one by the place and its ground. The two ground views take the
bolt that fits the `color-scheme` of their place, so no rule asks for the theme (section 2). A picture the user chose has
another address (`/api/profile/icon?v=…`), so no rule reaches it. app.js tells the two apart by that address too: keep the file's name.

| View | For | Where |
| --- | --- | --- |
| the file alone | a ground that is dark in both themes | the head of the page (38px) and the rows of the chat (24px), both on `--badge` |
| `#ground` | the same drawing on the page's own ground | the picture editor (64px); the rows of a work's conversation (24px), on white in both themes, so they set `color-scheme: light` |
| `#small-ground` | the page's own ground, for the smallest place: a larger face and bolt, no mouth | the menu (20px) |

The icon of the browser's tab is `zigmini-tab.svg`, named by both pages (`index.html` and the setup page, `onboarding-bootstrap/index.html`): Zig
without a mouth on the deep violet of the BI (`#4F3AA0` to `#322566`). A tab may be light or dark, and without a ground of its own the bolt is lost on
a light one. The body is wider than in the BI's icon and the pupils stand on the middle of a pixel at 16px, else both eyes blur. It is always Zig,
also with a picture of the user's own, and it does not change with the state.

Head of the chat: the agent's icon and name, then the model, its thinking level, New session and "…" without boxes, divided by thin lines.
The level stands right after the model and only where the model has at least two. What a change of the model means is one line under the
controls, never beside them. Up to 900px New session shows only its icon while the level stands there; its name stays for a screen reader. "…" holds
voice, the subscription usage, the event log and the agents. The composer shows Send alone; while an answer is written Stop stands
beside it. The clip opens a menu: images, a file of this computer, a message to refer to, a skill or command. The menu starts where the clip
starts (`--button-left`, `web/menu.js`), on a phone at the edge of the composer. The replies to one
message are one group under one name; a step of the work is one row with an icon and its state in words.

Reply (`groupReplies` in `web/rows.js`, improvement 918): the thin line at the left (`--thread`, 2px) has one piece for each message that is
one of its own: an answer that can be referred to (`data-ref-seq`) and a question or permission card (`data-asks`). Its paragraphs, lists,
tables, diagrams and statistics stay on that piece. Behind it the line stops for 18px and the words stand 18px apart instead of 10px. A
notice and a step can't be referred to, so they go with the message behind them, or with each other while it has not come yet. The gap
belongs to the first row that shows behind the message (`.apart`): a hidden step or a hidden thinking neither takes it away nor doubles it,
also with every step hidden (`.messages.no-steps`). It comes together with that row, so nothing that is being read moves. In a work's
conversation an answer that ends a turn is followed by a new name, and two question cards in a row have the same 18px between their pieces.
Inside a reply the picture, the name and the time stand again above words whose hour and minute are not those of the heading above them
(improvement 936), also between a notice and its answer. A heading always says the time of the words under it. A step has none, and its minute
counts for nothing; neither does the thinking. A heading breaks no piece of the line, it only takes the room of its own height. Behind a finished message
the 18px are there with a heading and without one (`.msg.apart`). The mark "answered" stays at the first heading of the reply. In a work's
conversation a question card has a name above it when it was asked in another minute than the name above says, and the turning mark goes to the
newest name. An answer keeps the time it began with when it is done, in both chats, so no heading comes or goes with its end. A phone shows the picture
too, in the same place as a wide page.
Inside a piece the line has no hole: above a step it is as long as the room it crosses (`--row-under` and `--step-gap`), in both chats.
Verification: test/unit/rows-web.test.ts and day-lines-web.test.ts (guards doubling as mutation watchers).

What came out of a tool (`.progress-output`, `web/tidy.js`, improvement 1115): the text of the tool in the box, font and ink of its line, with its lines and
indents in order. JSON is laid out as prettier does it; all else stays to the letter. One step further in is 16px (`--step`), for the JSON and for a
tab in code. Each line has a box of its own, and what doesn't fit goes on one step further in than the line starts. No colours for the syntax, no fold
and no limit to the height: the operator chose the order of the text alone.
Verification: test/unit/tidy-web.test.ts (guards doubling as mutation watchers), with the table that the app reads too; `?tools=1` of
test/preview/pages-server.ts.

Day line (`.day-line`, `drawDays` in `web/rows.js`, improvement 901): above the first row of each day, in the main chat and in a work's
conversation. The date stands in the middle, 12px/600 in `--ink-soft`, with a 1px `--line-strong` line at both sides and 14px above and
10px below: "오늘 · 12월 30일", "어제 · 12월 29일", else the date with its weekday, and with its year when that is not this year. The day is
the device's. Every row with a time can begin a day (`data-at`: a message, a notice, a step, a line of the gateway, a question, an answer
that is being written, a text on its way); a line that only this page writes has no time and stands under the day above it. The line is an
element of its own and no row: whoever walks the rows of a box goes through `rowsOf` or `placeRows`. A day begins only after the days
above it, so a text that waits since yesterday brings no second "어제" under "오늘". No timer runs: the words are written again with every
new row and when the page is looked at again. It is a level 3 heading for a screen reader, a selection leaves it out, and ▲▼ stop at
the line above a message (`lineAbove`). Verification: test/unit/day-lines-web.test.ts and rows-web.test.ts (guards doubling as mutation
watchers); `?days=1` of test/preview/pages-server.ts shows three days.

A question before something is removed (`.inbox-dismiss`) is one part everywhere: its words on their own line, the answers beside each
other under them, the one that removes filled in the danger colour. A list of values (`.security-allowed-item`) has the value with its
note under it, and its buttons, or the lock of a value nobody can take out, at the right. The weekdays of a scheduled run are
checkboxes that look like buttons and are pressed while they are checked (`.schedule-day`).

Chat details (Settings, Display and language, the card right under Screen; improvement 923): two `set-row` switches, one for the steps of the
main chat and one for those of a work's conversation. Both are off by default (improvement 954), and `web/index.html` comes that way, so no
step shows for a moment while the page opens. Each browser has its own choice (`readSteps` in `web/look.js`, `zgw.steps.main` and
`zgw.steps.work`), which its other tabs follow at once. The word for on is "on". 4.0.0-beta had them on by default and wrote "1", which
counts as off now, so each of its browsers starts with them off once. The second row shows only where the gateway
offers the conversation of a work. With the steps on nothing differs: the main chat shows only the newest of several steps in a row while the
event panel is closed, and a work's conversation shows them all. With them off every step goes, running, done or failed, with the event
panel open too, whose list still has them. Nothing of a hidden step stays: no gap, no name without a text, no day line over a day with
nothing to see. The text being read keeps its place (`keep` in `web/follow.js`), and a list at its end stays there. The Stop button and
the turning mark over the composer still say that somebody works. The main chat hides by a class (`.messages.no-steps`), the
conversation of a work leaves the rows out. Verification: test/unit/chat-steps-web.test.ts, and the guards of follow-web, look-web and
workchat-web (all of them mutation watchers).

Subscription usage (`web/usage.js`, `GET /api/usage`): one row for each limit with one cell for each account: the number of the
account, the percent, the bar, the time left in words. "사용 / 남음" turns every value and every bar. The mark on a bar is the even
pace: the share of the time that has passed. Each other state has its own words: reading, no account, a read that failed, a value
kept from an earlier read, a sign-in that ended, a limit that has reset. The gateway gives the numbers, which are the places of the accounts in the settings.
It keeps what it read for 10 minutes; a page nobody looks at does not ask. After `accounts.updated` a page that is looked at asks at once.
A limit that resets is read once more (bug 1065). From its reset until the new value comes, its cell says "초기화됨" with an empty bar and no mark,
because the old percent is no fact any more; in the details a line says that the new value has not been read yet. The page asks five seconds after
the reset (`usageAgainAt`), and the gateway looks again for it at most once a minute (`RESET_LOOK_MS` of src/usage.ts), whatever the providers name.
The rows of a provider: its five-hour limit ("Claude · 5시간"), which an account reaches first, its weekly limit, then the week of each model.
The five-hour row and those of the models stand only while an account has that limit, and an account without it keeps an empty place there.
Nothing says that a limit does not exist (improvement 1060): it would take room and tell nothing to do. The weekly row always stands and
says why an account shows no value. The number of the folded strip is the weekly limit alone. An account at 100% of its five-hour limit
is one mark on the tile of that number instead (`usageReached`, improvement 1062): every provider counts, an account without a value to
show does not, and a limit counts until its reset. The mark is out of the tile's flow and does not move, so nothing in the tile moves when
it comes or goes. One timer of the page (`watchReset`) draws the panel and the strip again at the reset that comes first, so the mark goes at
that moment without a new read, and then waits for the time to read again; a strip without such an account is the markup it was before the mark.

Detail of a work (`web/workpage.js`, `GET /api/works/<id>`): the state and since when, the title, the reason, who and which model
does it, the start, the last activity, the id with a copy button, the newest reports, and the other works with a problem. While the
inbox holds a question about that work, "확인함에서 조치하기" goes to that question; a broken work's question is the gateway's own
card, which names the work in its payload (`askedWork` in web/decisions.js).

Conversation of a work (`web/workchat.js`, `web/workchat.css`): a press on a card of the drawing opens it in the place of the drawing, and
the detail of the same work stands beside it. The head has the way back, the title and the state. Rows, tool lines, pictures and question
cards are drawn by the functions of the main chat; the rows the work wrote carry "지그미니(작업 ID)" and the product's own picture, whatever
picture main has. A reply goes to the answer that ended a turn. A tool line shows what came out in one line, a press all of it. Sizes and
colours are the `--wc-` properties of one block, taken from the page's variables; the view follows its own width, not the page's. What ends
a work ("작업 전체 멈추기", "칸 비우기") stands in the detail, whose second tab "할일" is the work's own to-do list (`web/worktodo.js`). On a
phone the conversation has the whole screen, and the detail is a sheet over it. While the conversation shows, the drawing is hidden and
stands still, and the detail leaves out the way to the inbox and the other works with a problem.

The 작업 상태 region (`web/workstatus.js`, after the user's reference reel) is drawn in one place at
a time: in the side column between the usage and the tickets, or on the work screen; nothing overlays or leaves it. A head
row (title + one hide/show chevron button at the right: hiding takes the rest away in
220ms, or at once with reduced motion, until only the head row is left and the tickets move up; a hidden drawing does not move; the choice is kept in `localStorage` `zgw.workStatus.folded`; the work
screen always shows everything and has no fold button), one fixed 488x412 SVG drawing on a dark
space canvas (the user's card "<nickname> / 사용자" with a 3x3 dot grid on top, fixed and never a slot; the Zig
hub (r 62) is the main session, with two orbit rings and faint stars drawn by `web/workstatus-gl.js` (WebGL); SIX fixed work
slots in three rows left/right of the hub, 148x107 glass cards 121 units apart with glowing frames, dotted curved links that
leave the hub 72 units from its middle, outside Zig, and coloured ports), then a caption pill (latest change: title · state · relative time) and a dashed "+N 대기" tag for
started works waiting for a slot. The gateway owns the slots (shared with the app): a work keeps its slot
until it has completed or been cancelled and the user empties it. Where the conversations of works are open, a press on such a card
opens its conversation, and "칸 비우기" in the detail empties the slot; without them the press itself does (Enter/Space on focus,
too). A new work takes the lowest empty slot in start order. Other cards never clear: a broken card (bug 597) and a failed card (bug 624)
stay until the work moves on. An empty slot is a dashed box
reading "빈 칸". A work waiting between turns on its sub-tasks (gateway `waitingFor: "children"`) reads
"하위 작업 대기"; the gateway already holds its short running/unknown flips as that one state. A work that finished its last
instruction and is still open (gateway `waitingFor: "instruction"`, bug 767) keeps the plain "대기 중" and starts the reason line of
its tooltip and its spoken text with "다음 지시를 기다립니다"; one whose remaining work another work took over (`waitingFor: "work"`, bug 931) reads "다른 작업 대기" above the gateway's reason line; a `waitingFor` value the page does not know reads as a plain "대기 중".
An unresponsive work with
`stopped: true` (bug 765: it stopped before it finished, and nothing of it runs) reads "멈춤" in the unresponsive color. A card shows its mini
at the left, its title beside it on up to three lines, under it the state (one line, or two at the full size where one would be
shortened or drawn small, as "Waiting for input"), then the model lines and the relative time (completed or cancelled, where a
press empties the slot: "· 눌러 비우기"); hovering or focusing it shows the full title in a tooltip kept inside the region.
The lines are broken by estimated widths, so a line that the page still draws wider than its room is set closer (`keepInside`)
and ends 4 units before the card's edge or the heavy slot tag, in every language and with a font of the user's own.
The colour of a card belongs to its slot, the six colours of the brand in slot order (#4FD18B #4FB8FF #FF93B5 #7FE0D8 #FF8A7A
#E0B8FF): the mini, the frame, the link and the port share it. A card has a state dot + monospace state word (never colour alone).

Zig and the minis (`web/zig.js`, the one drawing of the brand's figures; `web/workstatus-zig.js` gives them their poses, approved
by the operator 2026-12-30). The mini of a card stands in the pose of its state, the same table as the app
(`android/core/src/test/resources/zig-states.json`): running works (the bolt darts in a zigzag), waiting for sub-tasks hands work on (two small
minis beside it), any other wait rests the bolt over its head, waiting for input stands upside down as an exclamation mark,
completed smiles, broken and failed hold a broken bolt, cancelled closes its eyes, and unresponsive, stopped and unknown lose
their colour. Zig at the hub takes the pose of the first rule that holds: no connection, then a question of a work, a broken
work (a failed one does not count: its card stays until main has seen to it), main at work, a work that runs or waits for its
sub-tasks (Zig hands work on), main unknown, an open work that waits, and otherwise rest. With the built-in agent icon the hub
shows this Zig as 2,773 dots that walk to each new pose in 0.7s, from where they are seen; without WebGL (or after its GPU
context is lost) the flat Zig of `web/zig.js` stands there instead. With a picture the user chose for the agent the hub shows
that picture gathered from dots, as before, and without WebGL the SVG hub with its dashed ring and the agent's name; changing
the picture switches at once. The figures take no pointer events: a press on a mini is a press on its card.
A card whose session holds or waits for a heavy slot (`bun run heavy <kind>`, improvement 371) carries one
small tag (`ws-heavy`): 10 units high, a 700 8px monospace label naming the kind of the first slot it holds and "+N"
for its other uses. The tag is filled with the card's hue (label in the canvas colour) while the session holds a slot,
and is a dashed outline (label in the hue) while it only waits, dashed like the "+N 대기" tag and the empty slots, so
the two never differ by colour alone. On a work card it is right-aligned on the line of the relative time, 8 units in from the
card's right edge and under the model lines. The hint "눌러 비우기" of a finished work then stands alone in the line above the
time, or, where a second model line stands there, only in the spoken label. The hub is the main session, so the main session's tag hangs centred under the hub: 20
units under the hub circle, just under the particle figure, in the hub ring's tint (#a3acff). It stands beside the hub
group and takes focus; the user card never changes. The tooltip adds one line for each use (slots or kind · command ·
relative start; improvement 514: then the expected end or start with its basis, and `input changed` or `operator
priority`; a wait starts with its place in the queue) and one line for the heavy slots in use, the current limit and its
reason (improvement 993: below the most slots, that they can come back or what is lacking, and with more commands than slots, that
the running ones go on). The main session's detail has that last line too. The same lines end the spoken label of the card or of the hub's
tag. Without a use nothing new is drawn. The tag has no motion.
The drawing keeps its aspect ratio, so updates never resize the region or shift the page. Before the first snapshot the
drawing dims and the caption says it is checking. When the connection is lost the last board stays in view at 55%, every card
reading "확인 중", its mini and Zig without colour, and the caption says it is checking; the next snapshot draws the board anew.
Where the conversations of works are open, a press on any card opens its conversation, a finished one too. Without them a press on the
work screen opens the detail beside the drawing, one in the side column opens the work screen with that work, and one on a finished
card empties its slot.

The connection line stands under the logo. A menu of icons (`rail`) has room for its dot only, and a phone shows it at the right end
of the chat's head. When the connection breaks on such a page, the same words get a line of their own at the top of the screen
(`#conn-lost`, improvement 827): 28px high, 13px text in `--danger-ink` on `--pop`, a 1px `--danger-line` rule under it. The line covers nothing: `--lost` is its height, and the page and
every layer that fills the screen (the settings dialogs, the tour's drawer) begin under it. A new layer of that kind does
the same. The line goes when the page is connected again, and the messages scroll by its height both times, so the text
being read stays where it is on the screen. A page that connects for the first time has no line, and neither has the open
inbox, which says it is disconnected itself. Wider pages show the sidebar's line alone. A screen reader reads the line once
per lost connection.

## 6. Motion and interaction
The head Zig stands still, also while the gateway is connected and while Zig works (user, 2026-12-26, bug 814).
While a page rests only three things move: the logo, the two send buttons while they show (13), and the 작업 상태 drawing. Only the two
send buttons blur what is behind them. test/unit/look-web.test.ts holds both rules.

Opening and closing (operator, 2026-12-29; work 52664c6d). Every part that opens or closes takes one quiet pace: opening
240ms, closing 180ms, both slowing down to their end (`cubic-bezier(0, 0, 0.58, 1)`). `web/theme.css` holds it once, as
`--move-open`, `--move-close` and `--move-ease`. Both times are 0 there with the low-spec switch, with `prefers-reduced-motion`
and in a browser that cannot keep a closing part out of reach (`interactivity`); then every part changes at once, as all did
before. No part repeats these exceptions.
- The state changes at once, as before: `hidden`, `open`, `aria-expanded`, a class, the keyboard focus. Only the picture
  glides, so a second press turns a part back from where it stands.
- A part that closes takes no press and no key from its first moment, and a screen reader passes it: its closed state sets
  `pointer-events: none` and `interactivity: inert`. A part that opens is whole and takes the focus at once, so only the way
  out may wait with `visibility` or `content-visibility`: on the way in either would leave the part out of reach for its first
  moment.
- A part moves only while it opens or closes. Afterwards nothing is drawn again: no running animation, no `will-change`, no
  timer. Nothing blurs.
- A part over the page glides on `transform` and `opacity`. A fold-out, whose room opens with it, glides on its height. A
  width never glides: the page takes its final layout at once, so no text is laid out again on every frame. The mark of a
  choice switch is the one exception (see "Switches" below).
- A part fades as a whole: `opacity` stands on the part itself, so its edge and its shadow fade with it and never stand
  there before it. Nothing fades over a picture of another tone: half way, a dark picture on a light page is a grey band.
  Such a part slides, or is uncovered by an edge that moves (the side column). Look at every move in both themes.

What glides, and how (style.css: "Opening and closing", and the rules of the side column, the event log and the last-sent line):
- The side column. The chat has its final width at once. The column keeps the box of its whole width and that box moves
  (`transform`), while its body and its strip move against it, so both stand still on the screen and only the column's left
  edge moves; the fold button and the unfold button never travel. Nothing of it fades, because the work status drawing is
  dark in both themes: the strip is a window with the page's colour that comes in from the page's right edge over the body,
  and what it holds stands still. That window opens and shuts in a quarter of the time: it has 72px to go and the column's
  edge 344, and at one pace pieces of the strip stood beside the column all the way. Below 1024px the same box glides over the chat, which keeps its width, and begins under
  the line of a lost connection (5), as the event log does. Folded, the body is no part of what the page draws
  (`content-visibility`), so the drawing in it rests as it did while it had no box.
- The event log: it glides in from the right over the column, and out again.
- The menus under a button (the head's "more", the clip), the slash menu and the @ file menu: they fade and come from the
  side of their button (`--from`). The @ file menu closes at once, because its rows are taken out as it closes.
- The memo; the manual and the agents (the shade fades, the card rises 8px); the held new session (the dialog and its backdrop).
- The button to the bookmark over ▲ (18): it fades and comes from the side of ▲.
- Every `<details>`, the last-sent line, and in the settings the cleanup log, the questions before a removal and the question
  of an update: their height opens and closes.
- In the conversation of a work (workchat.css) the question before the whole work stops and all of what came out of a step: their
  height opens and closes. They close with a class and keep their box, because the page draws the detail around the question again
  and a change of screens hides both.
- On a phone the detail of a work: it comes in from the right and leaves there. Beside its conversation it is a sheet, which fades
  with the shade around it and rises 8px. It keeps what it shows until it is gone
  (`whenGone` of web/motion.js, the script of this rule for what a stylesheet cannot do: here a part that closes and then
  shows something else).

What does not glide: a change of screens (only the mark of the menu travels, see below) or of a pane of the settings, a new message, a toast, a tooltip, the tour, a notice
or a line that follows a state (the trays of the composer, a QR code), a field that a choice of its form adds, a native
`<select>` (the browser draws its list), and a part that is drawn anew as a whole when it opens or is taken out of the page
when it closes (the inbox's delete question, the form and the recent runs of a scheduled run, the terminal help of an
account, the accounts of one provider in the usage panel, the editor of the agent's icon). The work status fold (220ms),
the send buttons and the scroll buttons keep the moves they had.

Switches (operator, 2026-12-30; work 2a31df47). Every switch of the page slides like the page bar of the phone app: in
`--move-open` with `--move-ease`, both ways. With the low-spec switch and with reduced motion it changes at once, as the
three names say. So the low-spec switch itself changes at once when it is turned on, and slides when it is turned off: the
page takes the look before the switch is drawn.
- An on/off switch (`.switch`): the knob slides (`transform`) and the track's colour goes with it. The colour itself does
  not glide. `--on`, a registered number from 0 (off) to 1 (on), glides, and the track is mixed by it from the theme's own
  two colours (`color-mix`). So a new theme recolours every switch at once, also one that is on its way. A colour that
  glided would show the old theme's colour on the new page for the length of a move, on every switch of the page.
- A choice switch (`.segments`): one mark, the ground of the chosen segment, slides sideways to the segment that is chosen
  next. It is the `::before` of the chosen segment, so at rest it stands right by the layout alone: a new language, font or
  width of the window puts it in its place at once, and nothing has to follow it. On a change `slideMark` of web/motion.js
  reads where the mark stands on the screen, also when it is on its way, and lets the mark of the new segment go from there
  to its place: its left and its right edge move. The segments have different widths, so the mark has to get another width
  on the way, and `transform` alone cannot do that: `scaleX` would squash its round corners, its edge line and its shadow.
  This is the one width that glides. The mark is an empty box out of the flow, so no text is laid out again while it moves,
  which is what the rule about widths is for. The script starts the move (`Element.animate` on the `::before`, with the
  page's pace) because a stylesheet cannot name the place the mark comes from: the new segment's place is known only after
  the browser has laid the new choice out, and by then it has drawn the mark at rest, so `@starting-style` comes too late.
  The words and the icons of the segments follow by `--on` in the theme's own colours, as the track does, so every word
  stays readable while the theme changes under a mark that slides.
- The state changes at once, as everywhere: `aria-checked`, `aria-selected`, the order of the Tab key, the focus. A second
  press on the way turns the knob or the mark back from where it stands.
- A switch slides only when its value changes on a page the user looks at. A new element does not slide, so a part that is
  drawn again keeps its switch and changes it (`keep` of web/motion.js): the usage panel and the detail of a work keep
  their head, the scheduled runs, the tools of the formal checks and the tool grants of an agent keep their rows, and a
  switch in the editor of an agent stays when its own value is cleared.
  Nothing slides when the page, the settings or a dialog opens, or when a pane of the settings changes. The first value the
  gateway tells stands at once (`arrive`): until then the switch showed a placeholder, which is no place to come from. A
  later value slides, also one that another device set.
- A switch of the gateway moves when the gateway has answered, not when it is pressed. The switch for public networks (External access
  on Windows) shows a rule of Windows, so it moves only after a yes in the approval window, and the line under it says when it was a no.
- At rest nothing runs: no animation, no `will-change`, no timer, no listener.

The mark of the menu (operator, 2026-12-30; improvement 939). The screen changes at once and only the mark of the menu
travels, as in the page bar and the rail of the phone app: from the row it leaves to the row of the new screen, down or up
the column and the icons, and sideways in the bar of a phone. It is the mark of a choice switch again: the `::before` of the
row that carries `aria-current="page"`, under the words of all rows (`.side-nav` isolates, the mark has `z-index: -1`), in
the main button material. theme.css gives what a material draws two names, `--material` and `--material-edge`, so the mark
wears the material of its row with every state of it (the pointer, a press, the low-spec look), and the row itself draws no
ground. The words and the icons take `--ink-main` by `--on`, as those of a segment take their ink.
- `slideMark` moves all four edges of the mark, so one code serves the column, the icons and the bar: in a row the upper and
  the lower edge stand, in a column the sides. The rows of the menu are no siblings, because the chat's stands in its list,
  so web/pages.js names the menu as the group in which the row before is looked for.
- Only another screen moves the mark (web/pages.js): `slideMark` gets the control of the screen that shows, and where that is
  the one that has the mark already nothing is measured. So the first drawing, a new layout (another width of the window,
  the menu as icons, the bar of a phone), a new language and a row that is drawn again leave the mark in its place, where
  the layout alone puts it. A change of screens that narrows the menu as well, as the work screen does below 1280px, lets
  the mark glide inside the new layout, from where the row it leaves stands now.
- The chat's row is made once and changed after that (`renderConversations` of web/app.js, with `keep`): a row that is built
  anew would lose the mark on its way to it.
- With the low-spec switch and with reduced motion the pace is 0, and the mark changes at once. The chat of an agent has no
  row, so the mark leaves the menu and comes back at once.
- The row of the open screen shows the pointer on its mark, in the material's own way. Until this work the flat `--hover`
  ground took the place of the material there.

A new part uses the rule like this. A part over the page that the `hidden` attribute closes joins the two lists of "Opening
and closing" in style.css and says where it comes from; its script only sets `hidden`, as before:

    :is(.menu, .slash-menu, .host-file-menu, .memo, .layer, .new-part) { … }  and the same list with [hidden]
    .new-part { --from: translateY(8px); }

A part with states of its own takes the three names, and makes its closed state unreachable in the same rule:

    .new-part { transition: opacity var(--move-open) var(--move-ease), transform var(--move-open) var(--move-ease), display var(--move-open) allow-discrete; }
    .new-part.closed { display: none; opacity: 0; transform: translateY(8px); transition-duration: var(--move-close); pointer-events: none; interactivity: inert; }
    @starting-style { .new-part:not(.closed) { opacity: 0; transform: translateY(8px); } }

A part that a change of screens hides as well does not close with `display`: it would glide in again when its screen comes
back. It stays in the page and is taken out of what is drawn (`visibility`, `content-visibility`), as the event log is. A
part that rests beyond the page's edge is cut off by the frame, which clips and cannot be scrolled (`.app`).

Verification: test/unit/motion-web.test.ts (guards doubling as mutation watchers in test/mutation/motion-web.test.ts), and in
a real browser .omo/evidence/ui-renewal-52664c6d/motion/motion-check.ts, which holds each move at its start, its middle and
its end. The switches: the same guards for web/motion.js, and those of each part that keeps its switch (settings-i18n-web,
heavy-slots-web, usage-web, workpage-pane-web, scheduled-runs-web, agent-tool-blocked-web). In a real browser: .omo/evidence/switch-slide-2a31df47/ (measure.ts holds every switch at its start,
its middle and its end; films.ts makes the films, closeups.ts the close pictures of a switch on its way).
The mark of the menu: the guards G11 to G14 of web/motion.js and P10 to P13 of web/pages.js (test/unit/pages-web.test.ts, with
test/mutation/pages-web.test.ts, which also watches `renderConversations`). In a real browser: .omo/evidence/last-four-4e3c382b/nav.md.

The logo (`web/logo.js`, `web/logo.css`; the letters of the brand and their states approved by the operator 2026-12-30) is the word
zigmini at the top left, 138px wide: its first i is Zig, its other two are minis. There are three drawings of it, and the screen
effects of the settings choose one (low-spec, standard or high-spec; `web/look.js` marks the root with `data-lite` or `data-high`).
The state and the colours of the page go on over every change. Standard: the letters of the brand (`web/logo-bi.js`), built from the
shapes of `web/zig.js`: dark letters and a deep yellow bolt on a light page, light letters and a bright yellow bolt on a dark one
(the colours `night`, `boltDay`, `day` and `bolt` of that file). High-spec: the word in glass over the water of the send buttons
(`web/logo-liquid.js`), violet over Ultra's water. The letters and the bodies are holes in a still cover of the page's colour, so the
glass stands on the flat page only. Low-spec: one still picture for each state, from the same file. That file is loaded only where one
of the two is chosen, and where it cannot be loaded or drawn the letters of the brand stand. The weekend rule is the glass logo's alone: on
Saturday and Sunday, by the time zone of the browser, the glass is red over Swarm's water. The whole rule and its colours stand in one
marked part of `web/logo-liquid.js`, from "The weekend" to "The end of the weekend", and in `weekendLook` of `drawLiquid`; without
them the glass is violet every day. Zig shows what happens in the open menu (`web/logo-state.js`; the states are those of
`web/zig.js`). The chat, and every menu that has nothing of its own to tell: Zig waits (`wait`), listens once the user has sent words
(`listen`), works while a tool runs and in a turn nobody spoke for (`work`), talks while the answer comes (`talk`), and rests after
five quiet minutes (`rest`). The inbox: Zig calls while a question waits for the user (`call`), and works from an answer until what
follows it is over and while a turn runs. The work status: while a work runs or waits for its sub-tasks Zig has thrown each mini a
bolt, and both are awake, the first green and the second blue (`hand`); when only finished works are left Zig is done (`done`). A
state stays at least 0.8 seconds, so quick changes do not flicker; a question that waits shows at once. What stands still when:
`web/logo.js` owns the only clock. It asks for a frame only while the drawing says that it moves, and draws at the drawing's own pace
(30 pictures a second for the letters, 24 for the glass, the pace of its water) in whole steps of the page's timeline. A waiting Zig
moves for a blink only, and one timeout waits for the next blink. Resting and done stand still about 1.6 seconds after they began.
The other states move as long as they last. With reduced motion and on a low-spec page every state is its still picture, and no
clock runs. A covered page and a logo that is not on the screen ask for nothing. Under the glass only the water moves by itself:
reduced motion holds it still, and a covered page pauses it. The name stays in the page as text: it is read out once, it shows until
a drawing is ready. The installer page always has the standard logo. A page without a title at
the top left (a phone, a menu of icons) gets none.
Approved exception (user, 2026-10-03): the 작업 상태 drawing may move for real events only — a
packet travels a link (0.9s) and the chip frame pulses when that item's state/time changes, and the hub
ring turns slowly while anything runs. Added 2026-10-04 (user): the hub shoots a small glowing dot along
the link of every RUNNING card (never finished or empty slots) and a ripple opens where it lands; one shot
per card every 2.4s, several running cards taking turns (card k of n offset by k/n of the period), drawn
with SVG SMIL. Added 2026-10-04 (user), a bolt since 2026-12-30 (operator): when main publishes a work's report to the user
(the work's `reported` event seq rises; observations never count), the yellow bolt flies back along that work's link into the
hub (0.62s, turning); Zig keeps its pose while it flies and then shows the finished work for 1.7s. The card sends no packet
then. A picture of the user's own flares instead (warm hub flash). A new card that runs or waits for its sub-tasks gets a
bolt from Zig: 0.7s after it shows Zig throws it along the link (0.62s), several cards 0.18s apart, and the mini sleeps until
it catches its own; Zig hands work on meanwhile. A card that shows in another state stands in its pose at once. A lost
connection takes away every bolt on its way and every pose that waits, and neither the first list nor the first list after a
reconnect throws a bolt or replays a report. When the user sends main a message (a live `message.user` event of the
`main` conversation), a light #e3e8ff chevron runs down the feed line from the user card into Zig (0.8s,
light hub flash). The drawing keeps one <svg> whose layers are redrawn, so these signals survive updates. A report of a work waiting for a slot rises into the hub from below the drawing, where
"+N 대기" sits. A first render never replays reports. A change of the main session pulses the hub only.
Particle hub (user, 2026-10-04, confirmed in the design preview `test/preview/work-status-server.ts`): the dots gather into
the hub (1.8s, only for a viewer). With the built-in icon they are Zig: 2,773 dots sampled from the still pose of each state,
58 drawing units to a unit of `web/zig.js`, drawn at twice the pixels of the drawing on every display; a new pose is a walk of
the same dots in 0.7s, and only the bolt and Zig's hop follow the figure in between. With a picture of the user's own about
3200 dots of that picture gather as before. While main works they shimmer and the two orbit rings turn clearly (bright arcs
travel with them); when main is idle every ring stands completely still. The figures (`web/workstatus-zig.js`) draw at most 30
pictures a second, and while everyone only breathes and blinks they nap between pictures without asking for display frames,
about ten a second; nothing is drawn and no timer runs while the region is folded, the page is covered or the drawing is out of
sight. The low-spec switch stops them in one case only (2.): Zig asleep over a board without works is the still picture of his rest,
and the clock waits for a work, an answer of main or other screen effects. A signal reaching Zig makes the formation flare outward in the signal's tint and
gather again. Every signal (shot, report, user message) is a comet: its head and a seven-particle tail that shrinks
and fades, 28ms apart. Running links flow (dash offset). The render loop runs only while the region is shown, the
page is visible, the canvas is on screen and something moves; steady motion is capped at 30fps; otherwise one still
frame is drawn. three.js 0.186.1 (MIT) is vendored as a subset bundle (`web/vendor/three.points.min.js`).
prefers-reduced-motion removes all of it (the formation, Zig and the minis stand still in the pose of their state).
Verification: test/unit/work-figures-web.test.ts (guards doubling as mutation watchers in test/mutation/work-figures-web.test.ts),
with the card lines in work-state-line-web, work-heavy-web and work-status-web.
Memo image controls do not introduce decorative motion. File selection
uses the native picker; preview links open the authenticated original.

## 7. Accessibility
Use native buttons, named file input, descriptive image alternatives and
image-specific remove labels. Keyboard focus remains visible. Closing or
reopening the memo must not lose saved text or image references.

## 8. Verification and retained debt
Security confirmation reuses the same inbox item, text buttons and inline delete
confirmation. Chat and inbox share the held identity. Pending, processing, sent,
cancelled, failed and unconfirmed states have text labels; only confirmed sent
uses `--ok`. Canonical values preserve whitespace and wrap at narrow widths.
Allowed values remain inside the existing security settings section. The list
uses 12px metadata, 8px spacing, 4px radii and existing border/muted tokens.
Loading, offline, empty, error, retry and busy states use live status regions.
Delete confirmation focuses the keep action and explains future-check effects.
`bun test/preview/pages-server.ts` draws every screen with invented data in both themes, both languages and the low-spec mode.

Exercise empty/one/two/full/uploading/error/remove/reopen/remote-update states
at narrow and wide sizes. Preserve the existing theme and unrelated controls.
Existing broad application-script size is outside this feature; extract only
the memo concern into its own module as it is touched.

## 9. Message references (backlog 28, web)
A right-click on a stored message of the open conversation adds it at once as a tag in the reference tray above the
image tray (`web/reference.js`). Sources are the user's own messages (text, images or both; an image-only message reads
`[이미지 N장]`) and finished zigmini replies; a reply becomes a source only when its final text arrives (`message.final`).
Streaming, thinking-only, empty, system, progress and question/permission rows are never sources. The identity of a
source is its stored event seq (`data-ref-seq` on the row); nothing is copied into the draft. Each source row carries a
참조 button at the right of its head row (the `msg-tag` outline, shown on hover/focus-within and always where there is no
hover) as the keyboard route; the context-menu key on it does the same as a right-click.
At phone widths (640px and below), the reference button stays visible and both it and the remove control have
at least a 44px square hit area.
A tag is one 13px chip with the 1px `--line-strong` 8px-radius tag outline: the 11px muted role label (나 / zigmini), the text on
one clipped line (240px, ellipsis) with the full text as the chip's title, and a 참조 빼기 `icon-btn`. Chips are focusable
(Delete or Backspace removes; focus moves to the next chip, else the input) and keep the `--focus` ring. At most
four distinct messages; the same message again, a fifth, or a change during an image upload is refused with a 12px
muted note in the tray's live status region, which the next change clears.
Sending adds `data.references` (the seqs) beside `data.text`, which stays the user's typed text; a send with only
references is allowed; a web command (`/tts on` …) typed with references goes out as text instead of running locally.
Tags clear only when the socket accepted the send or another conversation is opened; an offline send leaves the draft
and the tags. The gateway forwards the tagged sources' images with the new attachments and admits at most four in one
message, so a send whose distinct referenced image names plus new attachments exceed four is refused before any upload
with the same kind of note, keeping the draft and tags. While attached images upload, the snapshot of conversation and
references taken at the start is what goes out, the chips are locked, and a failed upload keeps them.
File selection, paste and drop cannot add attachments during upload, so the attachment set cannot outgrow the
combined-image preflight while an upload response is pending.
A picture that is not sent yet (`.attach-picture` in style.css: the input of the chat, that of a work's conversation, and a text on
its way to a work) shows all of itself in its own shape, at least 36px wide and at most 240x80px, never a part cut out of it. It has
a 1px edge in `--icon`, and `--see-through` lies behind it: two greys on which black and white lines both stand 3:1 or more. Its ✕
stands beside it and never over it, 28px wide and 44px on a phone. The app draws the same at most 200x60dp (`WholePhoto`,
ui/Composer.kt), and its memo gives each photo half of the row.
A sent message shows the references it carried above its text as quotes: the 1px dashed #4e5058 4px-radius box,
12px muted, bold role label, one clipped line with the full text
as the title; reference text is set as DOM text only, never HTML. No new tokens or motion; autocomplete, IME, autocopy,
마지막 보냄 includes the reference count, including a reference-only send. ArrowUp still recalls typed text only,
as it already does for image-only messages.

## 10. Inline chat diagrams (180)
Only complete top-level, unindented triple-backtick `zigmini-diagram` fences
become diagrams. Invalid and unfinished fences retain the existing source view.
The figure uses `--card`, `--field`, `--line`, `--ink` and `--ink-soft`.
Native node text inherits the message font and stays selectable. Nodes use
8px/12px padding, a 4px radius and a 1px border; the figure uses an 8px radius.
Top-to-bottom levels use intrinsic max-content columns, 24px column gaps and
48px row gaps. A 24px right gutter carries edges that skip a level; their
horizontal segments stay in the row gaps, never through intermediate labels.
Labels never scale down or truncate, including at enlarged text.
The diagram viewport alone owns horizontal and vertical diagram scrolling,
bounded to the message width and 24rem height. The transcript retains normal
scroll chaining. At phone widths up to 640px, the figure leaves 48px on its right
for the existing transcript navigation buttons, keeping its source and scroll
controls clear without changing those buttons or other message layouts.
The viewport is a named keyboard-focusable region with a visible
text-colour focus outline. A native details/summary source foldout follows it,
with a 44px minimum summary target and selectable complete fence source.
The title and a native text list describe every directed edge for assistive
technology; SVG connectors are inert and hidden from it. Disconnected nodes
remain visible. No animation of its own (the source foldout opens and closes as every fold-out does, see 6), no network,
remote fonts, new settings or exports.
Source foldouts retain their local open state across streaming updates.
Desktop/phone light/dark, enlarged text, source/copy and reference QA belong
to the parent integration lane; local unit checks do not claim visual approval.

## 11. Agent collaboration cards and targets (292, C-10)
Brief. Primary action: none by default; 요청 취소 is the one prominent (danger) control and appears only while a request
can still move. Priorities: 1) who asked whom and the request text, 2) the state word, 3) the result and its files.
Left out on purpose: a per-request avatar row, a progress bar, a duplicate state badge in the head of the transcript,
and any success wording for an action the gateway refused.
Layout: one `collaboration-card` per request (`data-request-id`), a block in the message list aligned with message text
(68px left, 640px max; 16px/8px margins and full width at 640px and below); the message list stays the only scroll owner.
The card is drawn at the first stored event that names the request (`message.collaboration`) and is updated in place by
later events (`agent.collaboration.status`, the reply, blocked/delivery notes) and by the owner listing
(`GET /api/agent-collaboration/requests?conv=`), which is the gateway's truth for kind, state and revision; a replayed
event never adds a second card. web/collaboration.js decides, app.js draws.
Tokens: the existing `--card`, `--field`, `--line`, `--ink`, `--ink-soft`, `--ok`, `--warn`, `--danger`, the
1px `--line-strong` line and 4px/6px radii; no side stripe. The state is a dot plus a monospace word, never colour alone:
ok (완료), busy (대기 중, 진행 중, 다른 에이전트의 답 대기, 결과 준비 중), warn (내 답 대기, 취소 요청됨, 전달 미확인, 정의
변경으로 미실행, 상태 미확인), danger (실패, 중단됨, 취소됨). An unknown or unconfirmed state never reads as done.
Head: title (보낸/받은 협업 요청), kind tag (작업/질문, from the listing), state, time. Parties: 보낸 쪽 → 받는 쪽; the
sender of a received request is its actor, the recipient of a sent request reads 다른 에이전트 until the gateway names it.
Body: the request text as DOM text; 요청과 함께 보낸 파일 and the 결과 files as rows (`data-artifact-id`, name, size,
내려받기); the result text or 회신에 본문이 없습니다; 회신 보냄 on the answering side; notes for waiting owner, blocked,
unconfirmed delivery and definition change. A status line (`role=status`) under the body carries the last action's
answer. Actions: 요청 취소 (`data-action=collaboration-cancel`, needs the listing's revision), 다시 확인
(`collaboration-recheck`), 내려받기 (`collaboration-download`, saved only when the gateway's sha256 header and the
browser's digest match the manifest). Owner actions answered 503 `owner_auth_unavailable` by the gateway are shown as
"not available yet", never as success. Controls keep 24px (44px on phones) targets and the `--focus` ring.
Agent editor: the gateway's `collaboration` group and `collaboration.targets` rows are drawn (the registry marks them
hidden for older webs) as a check list of the other agents by name (`pe-skills pe-targets`, the skills list's shape),
never the agent itself; a saved id the list no longer carries stays checked with a 없음 tag. Knowledge files: a source/
file carries its origin tag (직접 올림 or 협업 사본, the latter in the accent ink) and the copy's delete confirmation says
only this copy goes. Dictionaries: `collab.*`, `agents.targets.*`, `agents.file.origin.*` in web/i18n/agents.js.
Verification: test/unit/agent-collaboration-web.test.ts (guards doubling as mutation watchers in
test/mutation/agent-collaboration-web.test.ts) and the Aside browser QA test/fixtures/agent-collaboration-web-qa.ts at
1440x900 and 390x844 in both themes.

## 12. New session of main and its held card (work 6f7ef2d9)
Brief. One New session button; a separate forced-change button is left out on purpose (operator decision 2026-12-18). Primary
action of the card: Change anyway, the one danger button, on a card that first says why the plain new session is held, then
what the forced change moves and what it stops. Also left out: a close "×" (Cancel and Esc do it), progress inside the card,
and any wording of its own in app.js.
Entry: the header's New session button (`#rotate-session`). An agent conversation asks its question and rotates at once. Main
first asks the gateway what holds its session (`conversation.force.preview`), and only the answer to that press counts, while
main is still the open conversation. No `blockers`: the plain question, then the plain request. Blockers: the card. Not
available: the card with only its reason. A plain request that the gateway holds after all (error code `turn_running` or
`rotation_held`) keeps its error line in the chat and asks the gateway again; that answer can only open the card, it never
repeats the plain question.
Card: the page's one native `<dialog>` opened with showModal, so the browser keeps focus inside and Esc cancels; a click on
the backdrop cancels too. It opens and closes at the page's one pace (6). The dialog is only a frame: the card inside is a
`settings-card` (440px, 8px radius, the settings
shade as backdrop, full screen at 640px and below) and every colour is a page token, so the browser's light or dark dialog
defaults never show. Title: New session is held. Body: the intro as an `update-note`, then four `settings-section` groups
with the standard `section-label` titles (Why it is held, When, Moves to the new session, Stops when the old session closes)
and 13px `update-line` rows. Why it is held has one row per kind of the gateway's `blockers`, in the gateway's order; a kind
the page does not know shows as Other background work. A count row names up to three items and ends in "…" when there are
more; a goal is clipped to three lines. Under the last group the wait note is muted and the note about state the gateway
could not read uses `--warn`. An unavailable preview is titled New session and shows only its reason and Cancel. Footer:
Change anyway (`text-btn danger`), then Cancel; the card opens focused on Cancel, like the other confirmations, and the
buttons are 44px high on phones. If the request cannot be sent, the card stays open and says Disconnected in a live status
line.
Status: `session.force` frames reuse the header's `transition-status` line (`#session-transition`, `--warn`): scheduled, or
waiting with the local end time. Done and failed clear it, a running session change shows its own label instead, and a lost
connection clears it because the frames are never stored. These texts are far longer than the session-change label, so with
them the line may shrink and wrap (`.transition-status.forced`) and the header buttons keep their room on a phone.
Texts: `head.forceStatus.*` and `force.*` in web/i18n/main.js, composed by web/force-session.js; app.js
sets them as DOM text only. Verification: test/unit/force-session-web.test.ts (guards doubling as mutation watchers in
test/mutation/force-session-web.test.ts). Desktop, phone, light and dark browser QA belongs to the integration lane.

## 13. Radial skill buttons (work 8f3d9769; Ultra send and Swarm send: work 013ff0d3; moving glass: work 270511de)
Approved 2026-12-30: a press on the send button turns it into Plain and opens Swarm and Ultra around it (`#send-modes`, a menu in the
box of `#send`); the next press sends. Swarm and Ultra are a second and a third way to send the draft: main starts a new work with
it, and that work runs with `mass-ulw` or `ultrawork`. A skill command typed into the chat is not a mode: main runs it itself.
web/sendmode.js holds every decision and web/sendwaves.js the water; app.js only connects them.
Why a press: the two used to stand beside the composer for as long as a text was written, over what waits in the side column, and over
the messages on a phone. Whoever presses send has finished the text.
Presses: two quick ones on the same spot are a plain send, also while the ring is still on its way: a button is in its place from the first
moment, and only its face (`.send-face`) comes flying. One opening sends once. A press beside the buttons lands on `.send-outside`,
which cannot be seen, and only closes; Escape does the same. The draft and the caret stay. The stop button lies above it and works.
Keyboard: Enter, Cmd/Ctrl+Enter (Ultra) and Option/Alt+Enter (Swarm) send at once, without the ring. Enter or Space on the send button
opens it with the focus on Plain; the arrows and Tab walk Plain, Swarm, Ultra, and Tab the stop button too. A held Enter sends nothing.
Place: everything is measured from the middle of the send button, so it is the same at every width. Radius 124px, Swarm at 102 degrees
(90 is straight above), Ultra at 138; one skill alone takes 102. Buttons of 60px, Plain 54px, all with corners of 14px. They stand on a
band of 76px, 7% dark or light, which ends with the chat so that the side column stays free. The page behind is not dimmed.
Layers: a side column that lies over the chat 25, the ring 28, the stop button 29, dialogs 30. `.send-outside` begins under the notice of
a lost connection, like every layer that fills the screen (section 6).
Low windows: `leanFor` turns both buttons down the ring, up to 42 degrees, so that Swarm keeps 8px to the top of what is on the screen,
also over the keyboard of a phone. The two scroll buttons step up while the ring is open, and only where Swarm would lie on them;
web/sendmode.js measures the way (`--step`), and without the room for it they are away until the ring closes (`no-room`).
Low-spec mode: plain buttons with the same places, sizes and words; no picture is drawn and nothing blurs.
Opens: the draft holds words and does not start with "/", no slash or @ menu is open, no session change, upload or document
preparation blocks the send button, it counts no voice auto send, the gateway takes modes, no registered agent owns the conversation, and
its command list has one of the skills (each mode on its own). Otherwise one press sends. The ring closes when one of these ends or
another screen opens. A shortcut for a mode the conversation lacks sends nothing and says so.
Tour: its step holds the ring open (`show`), with an empty composer too, and nothing it holds open can send.
Colours: custom properties on `.send-modes` (`--ultra-*`, `--swarm-*`, `--rainbow`). They belong to these buttons only, are not
page tokens, and none needs a dark page behind it: the words stand on the button's own dense centre. The colours of the water
are in web/sendwaves.js, because a picture cannot read a custom property. Text is white on Ultra and #ffe6e3 on Swarm. The
sent message's tag keeps its own colours.
Glass: `backdrop-filter` blur everywhere; the SVG lens (`#send-lens`) bends the rim only where the browser is Chromium (class
`refract`). Inside `.mat`, from the back: the glass tint, a soft dense centre (`.core`), for Ultra a denser plate right behind
the words (`.dense`), the water (`.waves`), Ultra's two rainbow rings (`.ring`) or Swarm's glow (`.glow`), and the light that
follows the pointer (`.glint`). At rest that light lies on top; while it follows the pointer it shines from below the dense
centre, so the rim lights up and the words keep their contrast. Only `.mat` cuts to the button's shape.
Contrast: every text keeps at least 4.5:1 on a white page at every moment of the water, measured over the whole box of the
name and the icon (2026-12-30, over the text of an answer, both looks: names 6.46, icons 5.5). The plate exists for this; the rim, the rings and the see-through edge stay clear of it.
Motion at rest (approved exception): finished pictures only, painted once and then moved. The water, which the logo shares, is three layers, and a
fourth under the pointer, the focus or a press; each layer slides by exactly the width of its picture and bobs. A ring is a
painted rainbow that turns once in 7s behind a picture of the ring. Every step is on one clock of 24 a second (`steps()`),
only `transform` and `translate` move, and the two motions of a layer use different properties. Softening and see-through are
painted into the pictures and masks (the rim in `--rim-line` and `--rim-soft`, the soft one's glow in
`--rainbow-bright`, the water's see-through in its mask), so the browser joins few layers on each frame (wave reuse study,
2026-12-23). A way of making the water that paints again on every frame is not allowed here.
Start of the water (improvement 871): the two buttons never move alike. At each opening the first one's water starts anywhere
in a minute, and the second one's 40 to 69 steps of the clock further (1.7 to 2.9s). In that range every slide and every bob
of every layer is at least a quarter of its round apart. web/sendwaves.js draws the two starts while the group is closed and
sets them as `--start`, the negative `animation-delay` of both motions of a layer. A start is a whole number of steps, so all
pictures still change in the same frames; a start between two steps would make the browser join the layers up to twice as often.
The browser counts an animation from the frame that first draws it. The logo always moves and the ring opens at any moment, so
`runWater` (web/sendwaves.js) moves every start to the nearest whole step of the page's timeline, by a 48th of a second at most:
the logo and the buttons keep one clock. Half a step apart, typing costs half as much again.
The rainbow starts where it always did.
Other motion: the ring opens in 320ms, closes in 200ms, and in 340ms after a choice, when the chosen button swells once and goes last. This is the
app's pace (`--ring-open`, `--ring-away` on `.chat`), and no time at all where the page's own pace is none (section 6). Plain grows out of
the send button by `scale`, so nothing is laid out again. A button grows to 1.035 under the pointer or the focus and shrinks to 0.96 on a
press, and a press pushes the water up; a message sent with a mode rises from the text field (420ms).
Stops: nothing moves unless the ring is open; a hidden button is not drawn; a covered page (`document.hidden`, class `away`,
set by web/sendwaves.js) holds every picture where it is. With `prefers-reduced-motion` the buttons are plain colours, there and gone at
once: no picture is drawn, and neither the pointer nor a press moves anything. `prefers-reduced-transparency` gives solid fills
(`--ultra-solid`, `--swarm-solid`) without `backdrop-filter`; the words stay on the dense centre.
Help: the page tooltip, with what the button does and its shortcut: above Swarm (`data-tip-above`) and left of Ultra (`data-tip-beside`),
because the other button and the text lie at their other sides. Screen readers hear Plain send, Swarm send, Ultra send, in this order.
The bubble tag (icon and short name) comes from the stored `mode` only, so history, a reload and other clients show the same,
and a typed skill command stays as it was typed, without a tag.
Verification: test/unit/sendmode-web.test.ts (guards doubling as mutation watchers in test/mutation/sendmode-web.test.ts).

## 14. Texts waiting for the gateway (bug 717)
A sent text leaves the composer at once and shows as an ordinary message row of the user, after every stored message, until the
gateway confirms it; the stored message then takes its place. web/outbox.js holds the queue; app.js draws it (`.outbox`).
The state is a word in the row's `msg-tag`, never colour alone: 보내는 중 (the text at 72% opacity), 전해지지 않음 (the
gateway refused it) and 전해졌는지 모름 (it left on a connection that broke, and the gateway now connected gives no receipts). The last two
use `--warn` and carry two `text-btn` actions under the text, 다시 보내기 and 지우기 (44px high on phones); either one returns the
focus to the text field. The rows are part of the message list's live region, so a screen reader hears each state once.
A row counts its references instead of quoting them. No motion. The rows come back after a reload, in
the order they were written: each has a copy in this browser (`zgw.outbox.<id>`) until the gateway confirms it or it is removed. A page that knows it is offline still
keeps the draft in the composer.
Verification: test/unit/outbox-web.test.ts (guards doubling as mutation watchers in test/mutation/outbox-web.test.ts).

## 15. Phone connection in the settings (work 56d17a48)
Brief. The home Wi-Fi connection is encrypted, and the settings say what that changes, where the user already looks. Nothing
new to press. Left out on purpose: a badge that says encrypted, a dialog for a phone that has to enroll again, and any button
on such a row besides the one it has.
Device enrollment: under a version 2 QR code a second `enroll-message` (`#enroll-note`) quotes the fixed sentence an older app
answers and says what to do; it stays while the line above it reports a copy. A token the gateway refuses because the
encrypted connection is not open has its own error line, which points at External access.
Registered devices: the row of a phone enrolled before the encrypted connection takes the needs-attention outline of an
account card (the `--warn` hairline) and a further 12px `--warn` line that wraps (`device-reenroll`): the words Enroll again
and the reason. While any row has it, one muted `enroll-message` above the list (`#device-reenroll`) says what to do.
External access: the line shows the address of the gateway's answer. A problem of the encrypted connection is its own
`enroll-message error` line under it (`#access-problem`), in the gateway's own sentence. Under the form a muted line says what Home Wi-Fi only does
(`#access-note`); it shows while that method is in the field and describes the field to a screen reader.
Download the app: the QR code of a GitHub release has its own line (the phone's own camera opens it, and the phone needs the
internet). A release that is missing, is another file or cannot be checked has its own error line and keeps Create.
Allowing a new phone (contract 6). Brief: a phone that scanned the QR code of the encrypted connection only asks; somebody at
the computer answers. Primary action: Allow, the one green `btn ok`; Deny is the `btn danger` beside it, as on the approval
cards of the chat. Priorities: 1) the number to compare, 2) which phone, 3) the two answers. Left out on purpose: a dialog over
the page, a sound, a lock after wrong answers, and a focus that jumps to the request.
In the settings the request takes the place of the QR code (`#enroll-requests`, one `enroll-request` card each: the look of
a `device-row` with the `--warn` hairline). Name and model are `device-name` and `device-sub`; the time left is 12px muted
with tabular digits; the number is 44px/800 in `--warn` with 0.2em spacing, the largest thing in the card; one 13px line is
the question, the wait after Allow, or in the error colour why an answer was not taken; the two buttons are centred. While a
request shows, the QR code, the Create button and the line of the area are hidden; a QR code that no phone has used comes
back afterwards. After Deny, after a request that is over, and when the phone is enrolled, Create is back with a line that
says which. Several requests are several cards.
Above the chat (`#device-requests`) the same request is a `device-request` row, for a user who has the settings closed: who
asks, the number, the question, and that the request ends 10 minutes after the scan; after Allow only that it waits for the
phone. At 640px and below the two buttons go under the text.
The buttons are off while an answer is on its way. A request keeps its node while it is drawn again, so a button keeps the
keyboard focus. When its button goes off, the focus stays on the request (`tabindex="-1"`, the `--focus` ring); when the request
goes, it moves to Create, else to the title of the settings, and above the chat to the message field. A new request never
takes the focus; a screen reader hears it once from `#device-request-alert` (`role="alert"`, the number digit by digit).
Buttons are 44px high on phones. The buttons read Allow / 허용 and Deny / 거절 on every surface, because the phone names the
button of the computer. The request screen a browser showed before the app existed (web/boot.js) is gone with its styles.
At 640px and below the settings take the width of the screen and no more (an English device row made the card wider before).
No new tokens and no motion. Texts: `enroll.*` (web/i18n/enroll.js), `appDownload.*` (web/i18n/app-download.js), and
`settings.access.*`, `device.request`, `device.requestEnds`, `device.allow` (web/i18n/main.js).
Verification: test/unit/enroll-web.test.ts, app-download-web.test.ts and enroll-page-web.test.ts (guards doubling as mutation
watchers in test/mutation/enroll-web.test.ts, app-download-web.test.ts and enroll-web-page.test.ts). Looked at with
test/fixtures/enroll-web-server.ts at 1280 and 390 wide, English and Korean, on the chat page and in `/setup`.

## 16. Copy buttons of code blocks and quotes (work 08397c67)
Every code block and every quote of a chat message, the user's and zigmini's, has a 복사 / Copy button (`web/blockcopy.js`). It is
the 참조 button's shape: 11px muted text in the 1px `--line-strong` 8px-radius outline, 24px high. It is always visible, because a touch
screen has no hover, and it never lies on text: beside a code block it has a column of its own, so the code scrolls sideways next
to it, and in a quote it floats at the top right with the text running around it.
At 640px and below the code keeps the whole width of its block: the button, 20px high, moves into a low row above it. A quote
keeps the floating button, because only its first line gets shorter and a row would make every quote longer. There the button
takes a press on 44x44px around it (a transparent `::after`), so it stays small to the eye and takes no room from the text.
It copies the source, not the drawn text. Code comes without its fence and language. A quote comes without its `>`, so its
numbers, lists, tables, blank lines and Markdown marks stay, ready to be passed on. A code block in a quote has its own button
and also stays, with its fence, in the quote's text. A quote in a quote has no button: the outer one holds it with its own `>`,
which tells whose words they are. Drawn diagrams, inline code and empty blocks have none.
While an answer is written (`.msg-text.streaming`) the button keeps its place and stays hidden until the answer ends. Each part of
the text draws the message again, so a button shown earlier would flicker and lose a press or the focus.
The notice is the one of the drag copy (`autocopy.*`, one toast for both), and the copy path is `copyText` of web/app.js, which
also works on a plain-http address. The button's word is no part of a text selection. Its accessible name says what it copies
(코드 복사 / Copy code, 인용 복사 / Copy quote).
The user's own message is Markdown too, with fewer marks (`web/typed.js`): headings, `- ` bullets, `**bold**`, code, quotes, tables
and web links. Everything else stands as typed, with its spaces and blank lines, because it was written by hand. A heading there is
17, 16 or 15px beside the 15px text, and a wide table or code block scrolls inside the bubble.
Only chat messages have the buttons. The question cards have none, since an answer option is a button itself and cannot hold
another one, and the manual has none. No new tokens and no motion.
The memo has one copy button for all of its words (improvement 955): a `text-btn` at the end of its head, beside 이미지 보관 / Keep
an image, off while the memo has no words. It uses the same `copyText`. The button itself says 복사됨 / Copied for 1.5 seconds, as in
the app, so the notice only tells of a failure. It is always as wide as that longer word, so nothing beside it moves. A press keeps
the focus and the cursor in the memo's text. In a memo too narrow for its head the buttons go to a second line.

### The copy of a drag (improvement 956, work 2d9848ce)
Text that the mouse selects is copied when the button is let go, on every screen and in every window over it. `web/autocopy.js`
listens on the document, so a new screen needs nothing of its own; the page of the first installation loads the same file. In a
text field only a drag counts: a double click picks a word to type over. A key's selection, a masked field and the name of a button
are not copied. The notice (`.copy-toast` in theme.css, 1.5 seconds) is a popover, because only the browser's top layer lies over
an open `<dialog>`. `user-select: none` stays where a selection over several messages would take in what nobody wants to pass on:
the line of a day, the numbers under an answer, the word of a copy button, and the names at the foot of the sidebar.

## 17. Font in the settings (work 2818469f)
Brief. The user picks the font of the web and of every app in the Display card of the settings (Display and language), as one
`set-row` directly under Low-spec mode. Theme and low-spec mode belong to the browser; the font belongs to the gateway, and the
summary of the row says so. Primary action: Use this font. Priorities: 1) which font is in use, 2) how the shown one looks, 3) the three buttons. Left out on
purpose: a font size, a search, drag and drop, a font for one conversation, and a preview of the whole page.
The list (`access-input`) has Pretendard (default) and the uploaded fonts; the one in use carries `· In use` in its name.
Choosing an entry changes only the sample under the list: one paragraph with Korean, Latin letters and digits on `--page` with a
1px `--line` edge and `--r-control` corners, at the size and in the ink of a chat message (15px/1.55), because that is where the
font is read. `fonts.js` sets the sample's font, and its file loads only then. The page keeps its font until Use this
font is pressed.
The buttons are `text-btn`: Use this font (`primary`, the way on; off while the shown entry is in use), Upload a font (the file dialog for `.ttf` and
`.otf`) and Delete (only for an uploaded font). Delete opens the `inbox-dismiss mode-cancel` box of the other deletes in the
settings: what goes, Confirm deletion as `text-btn danger`, and Keep, which has the focus. Keep hands the focus back to Delete;
after a delete it goes to the list.
A `role="status"` line (`enroll-message`, with `.error` for a refusal) says what happens: checking the file, uploading, added
and not in use yet, already in the list, in use, deleted, and one sentence for each refusal of the gateway. It is cleared when
another font comes in use, so it never contradicts the list. A muted `update-note` under it gives the limits the gateway sent
(file types, megabytes, number of fonts) and asks for fonts the user is allowed to use. A font's name comes from its file and is only ever written as
text. All controls are off during a change. At 640px and below the buttons are 44px high.
The rules of the row stand at the end of `font.css` under `#font-settings` and use only names of `theme.css`, so the row moves as
one piece. No new tokens and no motion of its own: the box of the delete question opens and closes as every fold-out of the
settings does (6). Texts: `fonts.*` (web/i18n/fonts.js); the app and the manual use the same words.
Verification: test/unit/fonts-web.test.ts (guards doubling as mutation watchers in test/mutation/fonts-web.test.ts). Looked at
with an isolated gateway at 1440 and 390 wide, liquid and low-spec, light and dark, in English and Korean: upload, sample, use,
back to the default, delete.

## 18. The bookmark (improvement 996, work f264ccd4)
Brief. The user marks the message where he stopped reading and comes back to it after others have pushed it away. One bookmark, in
main's chat alone. Left out on purpose: more than one, a name, a list, a note.
Everything the user and main say there has a bookmark button: a message of the user, a finished answer, and a notice before longer work
(bug 1105). The last one can't be referred to (9) and has this button alone, at the right end of its heading. On the others it stands
behind the 참조 button. It has the same outline, with the `bookmark` icon at 13px. An answer that is still written has none yet, and
neither have cards, steps and the lines of the gateway. The row of a message that can be marked carries `data-mark-seq`, apart from the
`data-ref-seq` of one that can be referred to: that one also decides where the line of a reply breaks (web/rows.js).
The button shows on hover and focus, and always where nothing can hover and at 640px and below, where it has a 44px press. On the
marked message it always shows, filled and in `--accent-ink`, and says `aria-pressed`. The heading of a later row of a reply lies over
its words while the pointer is on it. Without a pointer the button stands alone there, in the room that the lines of an answer leave at the
right (32px, 48px on a phone): on the marked row, and on every later row where the button always shows. Its press ends 8px over it
there, under the button of the row above. A finger that pressed the button leaves the rest of the heading away, too; a touch of the
words brings it, with the 참조 button.
A press on another message moves the bookmark there without a question, and a press on the marked one removes it. No word of the chat
moves with that, also not at its end: whoever marks a message reads it.
The way back is a third `nav-btn` over ▲ (`#nav-mark`), only while there is a bookmark and main's chat shows. ▲ and ▼ keep their
places. Its ground is `--page` at 40%, the density the operator chose for these buttons (improvement 919): the words behind it show
through. The picture has the `--accent-ink` of the mark on the message, so it doesn't look like one of their letters. ▲ and ▼ have no
ground here. The list has 40px more room under
its last row then (50px on a phone), so that row ends above all three at the end of the chat. Marked at the very end, the chat goes there
with the next message or the user's hand. The button brings the start of the message to the top, where ▲ puts a message too,
at once and not as a smooth move, because the way can be thousands of messages long. The message takes the focus. An older one is
fetched in pages of 500 (`locate`, web/app.js, the same way as to the original card of a question). Then the list stands still
(`jumpTo`, web/follow.js), also where the message is one of the last, until the user scrolls to the end himself.
The gateway keeps the bookmark (src/bookmark.ts), so the app shows the same one. It tells a marked notice apart (`notice`, in the snapshot
`bookmarkNotice`), because an app from before bug 1105 can't find one. The page draws what the gateway says and nothing
before that. No new tokens. Texts: `bookmark.*` (web/i18n/bookmark.js).
Verification: test/unit/bookmark.test.ts and F32 to F34 of follow-web.test.ts (guards doubling as mutation watchers in test/mutation),
test/contract/bookmark.contract.test.ts, and for the later rows chat-overflow-web.guards.ts.

## 19. Sign-in of a model account (improvement 1032, work 47ca2c5d)
Brief. A person who never signed in to another company through a program has to see at each moment what to press, that there is nothing to
press, or that it is over. The same panel stands in step 1 of `/setup` and in Settings > Model accounts (`web/accounts.js`).

- One main button for each state (`loginStage`): the recommended method, "Open the sign-in page", "Submit", "Sign in again". While the page
  waits it has none: the mark turns, and the words say that nothing has to be pressed. "Signed in" has a check and no button; in `/setup` Next
  is the main button then.
- The recommended method comes first with the word Recommended and one reason. The others keep their own reason and a plain button. A method
  the page does not know keeps the words of the engine.
- The address itself and the spare field for a code stand in the fold "If it does not work", never in the main flow.
- What the page did (opened the address, showed the end) is kept by the gateway, so a page that loads again shows the same state.
- Left out on purpose: a progress bar (the page cannot know how far the person is on the other page), and words about which of two ChatGPT
  routes to take (work 60a70beb decides that).

## 20. Guide of the first setup (improvement 1033, work 47ca2c5d)
Brief. It shines on the one thing that matters now and says which kind of moment it is. It draws the spotlight of the tour
(`web/spotlight.js`, `web/setup-guide.css`) and differs from the tour in what it must never do: it takes no press and no key from the page.

- What just ended well and has a way on (signed in, a phone connected, the setup) has the green check and words of done, with the light on the
  button. A wait and an end must not look alike: people pressed on while they had to wait.
- Kinds: press (one control), choose (several that are all right; the sentence says which fits most people and why), wait (no control; the
  mark turns; a wait over its limit says so and what to do), read (a text first; nothing urges), done (green), none (with the reason).
- A state is one entry in `GUIDE` (`web/setup-guide.js`) and its words in `web/i18n/setup-guide.js`, never code of its own. A new stage of a
  sign-in, state of the access method or step without an entry fails `test/unit/setup-guide-steps.test.ts`.
- The bubble never covers what it shines on, and keeps off everything that can be pressed or filled in; with no free place it takes the one
  that covers the fewest. A guide that hides Cancel leaves a stuck person without a way out.
- The consent and the license are read states: the light is on the text, both answers stay in sight, nothing is typed or passed.
- A time stands nowhere as a promise. The limits of `slow` are several times what was measured.
- It comes only in the first setup, can be closed with its button or Escape, and comes back with the next kind of thing to do.

## 21. Windows a phone shows while the app is installed (improvement 1035, work 47ca2c5d)
Brief. People stop at windows this page cannot point at, so it shows them beforehand (`web/install-steps.js`), in the settings, in `/setup`
and on the page the QR code opens on the phone (`GET /app/install`).

- Each window is a drawing of its own shape with the real words of its buttons, the button to press marked with a dot, one sentence why it
  comes and one what to press. No picture of a real phone: it would hold somebody's status bar and grow old with each Android.
- Play Protect: "Scan app" is the marked one. The page never tells anyone to turn a protection off, and says how to take back what was allowed.
- The page on the phone has one main button, its sheet and its icon inside itself, no script and no cookie.
