English | [한국어](manual.ko.md)

# zigmini user manual

## 1. Introduction

zigmini is a personal AI agent gateway that runs on your computer, a Mac or a Windows PC. You talk with the agent, give it work, and get notifications. The default agent is called "Zig". You can change that name in the profile. The name stays the same when you change the screen language.

zigmini has two surfaces.

| Surface | Description |
| --- | --- |
| Web screen | Open it in a browser on the computer. It has chat, the inbox, work status and settings. |
| Android app | Use it on your phone. It has chat, the inbox, work status and notifications. Register the phone with the gateway first. |

### 1.1 Getting started

When the installation is done, the "zigmini setup" page opens in the computer's browser. Follow these steps and you're ready to go.

1. **Sign in to a model account.** zigmini answers with this account. Press **Sign in** in the Claude or ChatGPT row. The steps for each kind of account are in [2.8 under "Model accounts"](#model-accounts). Once you're signed in, press **Next**. You can press **Skip for now**, but zigmini can't answer until you sign in.
2. **Connect your phone (optional).** To use zigmini on your phone, too, choose how the phone connects, install the app and enroll the phone. A QR code shows only after you click **Create**. With **Home Wi-Fi only**, you then allow the phone on the computer. The steps are in [2.8 under "Device enrollment"](#device-enrollment). You can also do this later in Settings. Press **Next**.
3. **Start chatting.** Press **Start chatting**. The chat opens and the guided tour begins. It shows you the main buttons one by one.
4. **Send your first message.** Type a question or a job in the input box at the bottom and press **Send** twice in the same spot. On a computer you can press Enter once instead. Example: "Will it rain this weekend?"
5. **Hand over big jobs as works.** Type your text and press **Send** once, and the radial skill buttons open. Press **Ultra** for a job whose result has to be right. Press **Swarm** for a big job with several parts. You'll find more in [2.2 under "Ultra send and Swarm send"](#ultra-send-and-swarm-send).
6. **Watch the progress.** Each work shows as a slot in the work status drawing on the right. Press **Work status** in the menu to see it large. Press a slot to see that work's conversation and details.
7. **Answer questions.** When zigmini needs an answer or your permission, a number shows on **Inbox** in the menu. Press it to answer.
8. **Install the Aside browser (recommended).** If you want zigmini to open, read and click websites, it's a good idea to install Aside. The steps are in [5.5, "Aside browser, recommended"](#55-aside-browser-recommended).

Here's where to find the things you'll look for most.

| What you want to do | Where to open it | More about it |
| --- | --- | --- |
| Sign in to a model account | Settings > Model accounts | [2.8 Model accounts](#model-accounts) |
| Use zigmini on your phone | Settings > Phone and access | [2.8 Device enrollment](#device-enrollment), [4.2 Device registration](#42-device-registration) |
| Give work at a set time | Settings > Automatic runs | [2.8 Scheduled runs](#scheduled-runs) |
| Set your nickname | Double-click your name at the bottom left | [2.8 Profile](#profile) |
| Change the screen language | Settings > Display and language | [2.8 Language](#language) |
| Switch between the light and the dark screen | Settings > Display and language | [2.8 Theme and screen effects](#theme-and-screen-effects) |
| Change the font of the screen | Settings > Display and language | [2.8 Font](#font) |
| Hold the phone in your left hand | App: More > Preferred hand | [4.12 Chat screen](#412-chat-screen) |
| Update zigmini | Settings > Update and cleanup | [5.3 How to update](#53-how-to-update) |
| See the tour again | Settings > Display and language > Show the tour again | [2.8 Guided tour](#guided-tour) |
| Open this manual | Web: Settings > Manual. App: More > Manual | [2.10 Viewing the manual](#210-viewing-the-manual) |

## 2. Web screen

### 2.1 Layout

The web screen has three parts.

- Menu on the left: **Chat** (the chat with the default agent), **Inbox**, **Work status** and **Settings**. One of them fills the middle of the screen at a time. Under the logo, a line shows the gateway connection. When the agent engine isn't ready, that line says so, too. Below the menu are your agents, your profile and the default agent's profile. While an agent conversation is open, the profile shows that agent's name and icon instead.
- The screen in the middle: the chat has a header, the message list and the input box.
- Side column on the right, next to the chat and the inbox: your AI subscription usage, the work status drawing, and **Items to check** with the questions that wait for you. **Fold** turns the column into a narrow strip with three numbers. Press one of them to open the column at that part. The usage number belongs to the account that the default agent's model uses. Point at it to see which account that is. A small warning triangle at its upper right means that an account has used all of its 5-hour limit; point at the number to see which account and when the limit resets.

On a smaller window, or when you zoom in with the browser, the screen makes room by itself.

- Below 1280 pixels the side column starts folded.
- Below 1024 pixels an opened side column lies over the chat. Press **Fold** to see the whole chat again.
- Up to 900 pixels the menu shows icons.
- At phone width the menu is a bar at the bottom: **Chat**, **Inbox**, **Work** and **More** (the settings). There is no side column, so the usage stands at the top of **Work**. When the connection breaks, a "Waiting to reconnect" line comes up at the top of the screen, and it goes away once the page is connected again.

The header of the chat has these items.

| Item | What it does |
| --- | --- |
| Model picker | Shows this conversation's model. A dedicated model has "(designated model)" beside the locked picker, so the designation stays visible even when a long name is shortened. In main, a change sets the global model. In an agent conversation without a designated model, a change applies to that conversation only, and **Follow global model** drops that conversation's own choice so it follows the global model again. A pending switch is shown separately and applies after compaction on the next message. |
| Thinking level | Chooses how long main thinks before it answers. It's beside the model and offers only the levels the current model can use. A higher level makes answers more careful, but they take longer and can use more of your allowance. It doesn't stop an answer that is being written and applies from the next request. If a new model doesn't have the old level, the engine picks another one, and the new level is shown beside it. You don't see it in other conversations, or with a model that has fewer than two levels. |
| New session | Starts a fresh agent session for this conversation. A confirmation comes first. The history on screen stays, and part of the recent conversation is handed to the new session. In an agent conversation whose definition changed, the button is highlighted and reads "Apply with new session". In main, when something holds the change, a "New session is held" card shows instead. It lists why it is held (for example "A turn is running" or "Subtasks are running"), when the change happens, what moves to the new session (part of the recent conversation, open works and decisions, an unfinished goal, unfinished todo items, subtasks that keep running) and what stops when the old session closes. Click Change anyway or Cancel. Change anyway schedules a forced change: a running turn finishes first, open confirmations or questions must close first, and the gateway waits up to 5 minutes for background work before it closes the old session. |
| **…** (More) | Opens a small menu with the four items below. |
| … > Voice | Opens the voice settings. See [2.9 Voice on the web](#29-voice-on-the-web). |
| … > AI subscription usage | Goes to the usage panel. |
| … > Events | Opens the event panel in place of the side column. The panel lists every tool the agent uses. While it's open, the chat also shows the agent's thinking. If you turned on the tool lines in [Chat details](#chat-details), the chat shows all of them too. The panel's **Clear** button clears the events shown. |
| … > Agents | Opens the Agents window. In this version it shows only a notice that agents are coming in an update. |

The input box has **Memo**, the clip, the mic and Send. The clip opens a menu: attach images, attach a file of this computer, refer to a message, or pick a skill or command. While the agent writes its answer, **Stop** shows beside Send. If the browser can't use a microphone, the mic doesn't show.

Notice lines can also show up under the header.

- Schema notice: the agent engine's data format is newer than the gateway's.
- New version notice: click it to open **Update and cleanup** in the settings.
- "Switching session": a session switch is running. You can't send messages meanwhile.
- "Forced change scheduled": a forced change waits for the running turn to end.
- "Forced change: waiting for background work (until {time})": the forced change waits for background work. At that time the gateway closes the old session anyway.

The ▲ button beside the message list jumps to your previous message. The ▼ button jumps to your next one. Double-click ▼ to jump to the bottom. An answer that is still coming doesn't move the list away from where you jumped or scrolled to. At the bottom, the list follows new text again.

You can bookmark the place where you were reading. In the chat with your default agent, you can bookmark your own messages and the agent's, and also the short **Notice** it posts before longer work. Point at a message and a bookmark button shows. On a narrow screen such as a phone, or one you use with your fingers, it always shows. Press it, and that message keeps a filled bookmark. A bookmark button also appears above ▲. It takes you back to the start of the marked message. If that message is older than what the list has loaded, the list loads back to it. After that, new messages don't move the list away from there. There's only one bookmark. Bookmark another message and it moves there; press the button of the marked message again to remove it. The gateway keeps the bookmark, so the web and the app show the same one.

A thin line with the date in the middle stands above the first message of each day: "Today · December 30", "Yesterday · December 29", then "Monday, December 28", with the year when it isn't this year. The day is the one of your device's time zone. When you load older messages of the same day, the line moves up to the first of them. ▲ and ▼ stop at that line, and it isn't copied with a selection. A work's conversation has the same line.

### 2.2 Chat

1. Type a message in the input box.
2. Press Enter, or click **Send** twice in the same spot. The first click opens the [radial skill buttons](#ultra-send-and-swarm-send).

Shift+Enter starts a new line. Enter pressed during Korean IME composition doesn't send.

#### Seeing whether a message arrived

A message you send shows **Sending** until the gateway has stored it, which usually takes no time. If the connection breaks in between, the message stays and goes out when the connection is back: once each, in the order you wrote them. It also stays on that device when you reload the page or close the app.

| Label | Meaning | What to do |
| --- | --- | --- |
| Sending | The gateway hasn't stored it yet. | Wait. |
| Not delivered | The gateway didn't take it. | Use **Send again** or **Remove**. It never goes out by itself. |
| Delivery unknown | The gateway you're connected to now is an older version and can't confirm it. | Check whether the message is in the chat, then decide. |

Your newest message that the gateway has stored shows **Read**. It doesn't mean the agent has started to answer.

Messages you send one after another reach the agent in that order. A message you send while the conversation is being summarized goes to the agent when the summary ends.

#### When an answer is cut off

If the agent's engine stops in the middle of an answer, the chat says so and the agent goes on by itself. What it had written stays in its place.

| What the chat says | What it means | What to do |
| --- | --- | --- |
| Continuing the work a restart interrupted (1/2). | The answer was cut off and goes on. Your message isn't sent again. | Wait. |
| The work was interrupted. It was continued automatically 2 times but did not finish. Check it, then give the instruction again. | It went on twice, was cut off again and stopped. | See how far it got, then send a message. |
| The answer was cut off and could not be continued. Check what is already done, then give the instruction again. | The engine didn't take the request to go on. | See how far it got, then send a message. |

An answer you stopped doesn't go on. If you send a new message in the meantime, the agent answers that one. When it goes on, the agent is told to check first what is already done. Still, if it was cut off while doing something you can't undo, such as sending a mail, check that it didn't happen twice.

If you click **New session** while the agent goes on by itself, that answer stops and the new session starts. It doesn't go on with the answer.

#### Markdown in your messages

Your own messages are drawn as Markdown, like the agent's answers. This is the same on the web, in the Android app and in the conversation with a work. A message that is being sent or didn't arrive looks the same, and so does an old one when you open it again.

| What you type | What it shows |
|---|---|
| `# Heading` (one to six `#`) | A heading |
| `- item` | A list |
| `**bold**` | Bold text |
| Text between backticks (`` ` ``) | Code in the line |
| Text between two lines of three backticks (the first line may name a language, such as `sh`) | A code block |
| `> quote` | A quote |
| A table with a head and a `\|---\|` line | A table |
| `[name](https://example.com)` | A link |
| `![name](https://example.com/a.png)` | A picture |

Every other character stays as you typed it: line breaks, blank lines, spaces at the start, tags such as `<div>`, `~/path`, `a_b_c`, `#953`, numbers such as `1.` and lines that start with `*`. A code block without its closing line, or a table with more cells than its head, stays as typed too.

A wide table or a long line of code scrolls sideways inside the message. The agent always gets the text as you typed it, and references and recalled messages use it as well. In the app, selecting all the text of a message copies what you typed, and selecting a part copies the words you see.

#### Ultra send and Swarm send

Type your text and press **Send**, and the **radial skill buttons** open. The button you pressed turns into **Plain**, with **Swarm** and **Ultra** around it. Nothing shows while you type.

- **Plain** sends your text to the chat as it is. Use it for something simple. Two quick presses on **Send** in the same spot are a plain send.
- **Swarm** and **Ultra** start a new work with your text.
- A press anywhere else, or Esc, closes the buttons and sends nothing. Your text stays.
- While the agent is answering you can still press **Stop**, even with the buttons open.

The keyboard sends at once, without opening the buttons. Enter is a plain send, and the two shortcuts in the table are Ultra send and Swarm send. Point at a button to see what it does and its shortcut.

| | Ultra send | Swarm send |
| --- | --- | --- |
| How it works | It first sets what counts as done (pass criteria), then works until that is checked. | It splits the job into parts and does them at the same time. |
| When to use it | A job whose result has to be right | A big job with several parts |
| Example | "Check whether the totals in this table are right and fix what's wrong." | "Look into ten laptops and compare them in a table." |
| Shortcut | Cmd+Enter or Ctrl+Enter | Option+Enter or Alt+Enter |
| Skill it uses | `ultrawork` | `mass-ulw` |

Ultra and Swarm don't make main run the skill. Main starts a new work with your text, and that work runs in the chosen way. Typing the skill command into the chat is different: main runs it itself. After the start, main tells you which work it started. That work's reports come like those of any other work. Both use more tokens than a plain send. Your message shows the tag "Ultra" or "Swarm" with the button's icon, followed by the text you typed.

The buttons don't open in the cases below. If **Send** works at that moment, one press is enough to send.

- The text starts with "/".
- The slash menu or the @ file menu is open.
- The session is being replaced, or a file is being uploaded.
- Voice auto send is counting down.
- The chat offers neither skill, or you're in a registered agent's conversation.

If the chat offers only one of the skills, only that button shows. If you press a shortcut and the chat doesn't offer the skill, nothing is sent and the chat says why. Voice auto send is always a plain send. No setting turns the buttons on or off.

The Android app has the same two buttons, without shortcuts. With an older gateway, the app shows no buttons. An older app shows such a message without a tag.

While the agent works, the **Stop** button shows. Click it to stop the running work.

The small text under an answer shows the answer speed (TPS), the model time and the cache hit rate. Only the values the gateway received show.

#### Conversation summaries

Compaction summarizes older conversation content so the same session can continue. When a summary blocks your work, chat shows one start notice and one completion, cancellation or failure notice for that request. Background preparation alone does not add chat notices. Applying a prepared summary while the session is idle doesn't ask you to wait either, so it adds no chat notice. A manual summary keeps its start and terminal notices. Reconnecting replays the stored notices, not a new summary request.

No new setting is required. With `compaction.model` absent or set to `"auto"`, the engine selects an eligible summary model from the current session's provider. The selected model must fit the input. Existing explicit `provider/model` settings stay in effect. An explicit model from another provider sends the conversation being summarized to that provider. The engine does not silently replace an invalid or unavailable explicit model. Existing global, trusted-project and runtime setting precedence stays in effect.

Your requests are kept word for word. The gateway marks each message you send (and each instruction main sends to a work) as an original, and the engine puts those originals in a fixed block before every summary. The summary model only summarizes the rest; it never rewrites your requests, and a later instruction is added after the earlier ones instead of replacing them. Conversations started before this change begin with an empty block, and their earlier summary text stays as it was.

If the summary model fails (empty answer, abnormal stop, timeout, cut stream or too much input), the engine applies a plain shortened checkpoint instead: it keeps your original requests and the newest messages and drops older detail. It does not send the same large summary request again for the same failure. If the cause is a login, usage limit, permission or refusal problem, the engine keeps the previous working context and stops. The notice tells you what to do: check the model setting, log in to the summary provider again, wait for the usage limit to recover, or check account and organization permissions. Then explicitly continue or retry. The gateway does not resend the previous input or start a new session. A cancellation is separate from a failure. A successful summary is not a guarantee that every detail survives; check critical requirements when you continue.

To summarize on demand, send `/compact` in a gateway chat (main or another web or app chat). The gateway asks the engine to summarize that chat's session right away, and the text never goes to the model as a prompt. Add text after the command to give extra instructions for the summary, for example `/compact focus on the decisions`. The gateway refuses `/compact` while an answer is running, a summary is already running, the engine is retrying a model request, the session is being replaced, or the engine is disconnected. A one-line warning says why and what to do. A refused `/compact` isn't queued, so send it again later. You get the usual start notice and one completed, cancelled or failed notice. If the engine refuses before a summary starts, for example with no model selected, chat shows one error that keeps the previous content. A very short or already summarized session shows the usual failure notice. A failed `/compact` doesn't count toward the rule that two failed summaries in a row open a fresh session. It works even with automatic compaction off. Work sessions don't get `/compact`. With a quoted message or an image attached, `/compact` is ordinary input.

The gateway opens main and work sessions in the engine's existing app mode, so replies are shaped for the chat screen rather than a terminal. You don't need to change any setting. App mode doesn't guarantee that every model answer follows a requested format such as valid JSON, and it doesn't change the summary recovery above.

The menu lists only the main conversation and one conversation per agent. For another role conversation, create an agent (see Agents). Conversations made with the "+" button of earlier versions no longer appear anywhere; the gateway keeps their data.

#### Slash command menu

Type `/` in the input box to open the command and skill menu. Keep typing to narrow the list. The menu holds skills, commands, templates and web Zig commands.

While the slash menu is open, Enter that confirms an IME composition doesn't select a command or send the message. Press Enter or Tab separately after confirming the composition to select the highlighted command.

Web Zig commands:

| Command | What it does |
| --- | --- |
| `/tts on`, `/tts off` | Turns spoken answers on or off. |
| `/wake on`, `/wake off` | Turns wake word listening on or off. |
| `/clap on`, `/clap off` | Turns clap detection on or off. |
| `/voice on`, `/voice off` | Turns the voice feature (voice servers) on or off. |
| `/옵션` | Shows the state of voice, spoken answers, wake word and clap detection. |
| `/read` | Reads the whole last answer aloud. |
| `/기기` | Lists registered devices. On the computer only. |
| `/기기 삭제 <number>` | Deletes the registered device with that number. On the computer only. |

With voice off, the voice commands leave the menu. Typed by hand, they get the reply "Voice is off".

The menu also has commands that the gateway answers right away. `/version` shows the gateway and engine versions, and `/usage` shows the usage of the model accounts you're signed in to.

The menu also lists the gateway command `/compact`, which summarizes the conversation on demand. See Conversation summaries above.

### 2.3 Attachments and references

#### Flow and structure diagrams

Web and Android chat render complete `zigmini-diagram` fenced blocks as diagrams.
Labels remain readable on narrow screens: scroll inside the diagram to reach
off-screen nodes. Open its source control to select and copy the original JSON.
Referencing the message sends its original text, not an image or a local path.
History and reconnect use the same stored text. No upload or external renderer is needed.

Agents write version 2. Version 1 blocks still render as before. Put the complete
block in the assistant's message body:

````markdown
```zigmini-diagram
{"version":2,"title":"Request check with a retry","groups":[{"id":"gw","label":"Gateway"}],"nodes":[{"id":"request","label":"Request"},{"id":"check","label":"Check the input","group":"gw","changed":true},{"id":"store","label":"Store","group":"gw"},{"id":"reply","label":"Reply"}],"edges":[{"from":"request","to":"check"},{"from":"check","to":"store","label":"valid"},{"from":"check","to":"request","label":"retry"},{"from":"store","to":"reply"}]}
```
````

This example has a group (Gateway), two edge labels, a changed node (Check the input)
and a loop (retry goes back to Request). The format is a small directed graph, not
Mermaid or arbitrary SVG/HTML. Nodes appear top to bottom. Nodes at the same depth
follow their input order. Each group is a lane with its own columns.

- Root keys: required `version: 2`, `nodes`, `edges`. Optional `title` and `groups`.
- Group keys: exactly `id` and `label`. Group IDs are unique among groups.
- Node keys: required `id` and `label`. Optional `group` (the ID of a defined group)
  and `changed` (`true` marks the node as changed).
- Node IDs are unique and match `[A-Za-z][A-Za-z0-9_-]{0,31}`.
- Edge keys: required `from` and `to`, naming two different existing nodes. Optional
  `label` and `bidirectional` (`true` draws arrowheads at both ends).
- No other keys are allowed anywhere. Leave out optional keys you don't need: the same
  picture costs the same characters in version 1 and version 2.

In the source repository, the format source is the JSON Schema
`docs/zigmini-diagram.schema.json`. Tests check that the web and Android renderers,
the agent rule and this section match it.

Limits:

| Item | Limit |
| --- | --- |
| Nodes | 1 to 16 |
| Edges | 0 to 24 |
| Groups | 0 to 8 |
| Title | 80 characters |
| Group label | 32 characters |
| Node label | 48 characters |
| Edge label | 24 characters |
| Whole JSON body | 16,384 UTF-16 code units |

Characters here are Unicode code points. Title and labels are nonblank plain text
with no control characters (U+0000 to U+001F, U+007F). The same `from` and `to`
pair can't appear twice. A reversed pair is also rejected when either edge is
`bidirectional`. Use one bidirectional edge for a two-way link.

Loops are allowed. An edge that goes back up the flow is drawn as a dashed line
along the right side, so the main flow still reads top to bottom. A bidirectional
edge has an arrowhead at each end. A changed node gets a warning-color border and a
bar on its left edge. Version 1 has no groups, edge labels, changed nodes or loops.

Use unindented triple backticks and the exact language name shown above. An
unfinished block (still streaming) stays visible as source. A complete block that
breaks a rule shows the notice "Can't draw this diagram" with the reason, for example
`edges[2].label must be 1 to 24 characters of plain text.` The original source stays
available under the source control. Diagram text can't run scripts, load URLs or
read files.

Click or tap a node to highlight it, its edges and the nodes it connects to. The rest
dims. Click or tap an edge (or its label) to highlight that edge and its two ends. With
the keyboard, focus a node or edge and press Enter or Space. Press Escape, activate the
same item again or click empty diagram space to clear the selection. Screen readers
announce the selection, for example "Selected: Gateway. Goes to: Store, Reply. Comes
from: Request." Highlighting only changes colours. The layout and scroll position never
move, and text in nodes stays selectable.

An Android app older than this change shows a version 2 block as a plain code block.
Update the app to see the diagram.

The per-request instruction says that people understand faster when they can see it.
When a reply explains a flow (order, steps, state changes), a structure (components
and their relations) or a cause and its result, the agent adds a diagram in this
`zigmini-diagram` format. Other replies don't require a diagram. When a reply
compares or summarizes several items by the same criteria (for example current
state, problem, fix direction), the agent uses a table.

#### Images

- Click **Image** to pick images.
- Paste images into the input box.
- Drop image files on the message list or the input area.

You can send up to 4 images at once: PNG, JPEG, GIF or WebP. Images upload when you send. Big photos are made smaller first, and GIFs upload as they are. Each uploaded image can be up to 10 MiB.

#### Files on this Mac

Type `@` at the start of the input box or after a space. There's no separate button for files. The **Files on this Mac** picker lists files on the Mac that runs the gateway. It never lists files on your browser's computer or on your phone. There's no extra folder or device to set up. An `@` inside a word, such as an email address, stays plain text, and so do `\@` and `@@`.

On a Windows PC, file attachments don't work yet. The file row of the attach menu is dimmed. It tells you so when you press it, and when you drop or paste a file. Photos do work. You can also tell Zig in words where the file is.

The list works like the `/` command menu. `@` alone lists your home folder (`~`). Type a path to list a folder, for example `@Documents/`. The text after the last `/` keeps only the names that start with it. Pick a folder to add it to the path and list it. Pick a file to attach it. Names that start with `.` show only when you type the `.`. Links can't be selected.

| Item | Limit |
| --- | --- |
| Formats | `.html`, `.htm`, `.md`, `.markdown`, `.txt`, `.pdf` |
| File size | 10 MiB per file, not empty |
| PDF length | 300 pages |
| One message | 4 different documents, counting documents from referenced messages |
| Selected but not sent | 16 files and 64 MiB per web or phone client |

Images keep using the separate image button.

The gateway saves a private copy of the file the moment you select it. That copy can't change, so editing the source file afterwards has no effect on it. To send a newer version, select the file again. The gateway never moves or changes the source file.

Each file shows its progress on a chip above the input box. Send waits until every file is **Ready**. If one fails, retry it or remove it. A text file that isn't UTF-8 asks you to **Choose encoding**.

Selecting a file gives no agent access. **Send** lets only the receiving conversation's agent read it. Other conversations and agent clones get nothing, and the file isn't copied into an agent's knowledge or memory. Agents read it with a narrow tool, `zgw_attachment_read`, which can open only the files granted to that conversation. It can't take a path, so an agent can't use it to browse the Mac.

How a PDF reaches the model depends on the model in use. The gateway decides this for you and doesn't switch models:

| Model route | What the model receives | Chip label |
| --- | --- | --- |
| Public OpenAI or Anthropic API with PDF input | The PDF itself | **PDF input** |
| ChatGPT or Claude subscription | Page text plus page images | **Page images** |
| Text-only model | Page text plus OCR on this Mac | **OCR text** |

The gateway keeps your original copy, and a sent file's name in the message downloads it. HTML is only downloaded, never opened as a page.

To revoke a sent file, press **Revoke** on that file in your sent message and confirm. The file then shows **Unavailable**, whether its delivery was still pending, and what revocation does not take back. Revoking a sent file denies future reads and future downloads. It can't erase what a model has already read, files you've already downloaded, or anything made from the file. Cleanup happens only when you ask for it and moves the files to the macOS Trash. Nothing is deleted automatically.

If a row or chip says **Mac access denied**, macOS privacy protection blocked that location. Other locations keep working. See 5.4.

An older gateway shows **This gateway does not support Mac file attachments.** An older app that receives a sent file shows its name as `[Attached: name]` text.

#### Referencing earlier messages

Right-click a message to attach it as a reference tag above the input box. The message's **Reference** button does the same. You can add up to 4 references. Images from referenced messages plus new attachments can't go over 4 in one send. To drop a tag, click its button, or focus it and press Delete or Backspace.

#### Memo

The **Memo** button opens and closes the memo. Keep frequent prompts or notes there. It saves on its own. **Keep an image** keeps up to 2 images in it. **Copy** copies the words of the memo, not its images. You can't press it while the memo has no words. A click outside the memo closes it too.

In the phone app the open memo takes the whole chat area and hides the chat input and the **New app version** row. Close it with its **Close** button or Back. Press an image in the memo to save it to the phone's photos (`Pictures/zigmini`). Only the ✕ on the image removes it from the memo. What you write without a connection stays on the phone, and the app saves it once it's connected again. If another device changed the memo meanwhile, both texts stay and yours goes below.

#### Auto copy

Drag over text with the mouse on any screen and it's copied right away. This works in the chat, the memo, the settings, the inbox, the work status, the manual and windows that open over a page. A short "Copied" notice appears.

In places where you type, such as the memo or the input box, only a drag copies. A word you pick with a double click isn't copied, so you can replace it with something you copied earlier. Text you select with the keyboard (Cmd+A or Ctrl+A, Shift with an arrow key) and text in hidden fields, such as an API key, is never auto copied.

Code blocks and quotes in messages have a **Copy** button that copies only that block. Code comes without its backtick lines and language name, and a quote comes without the `>` in front of its lines. A quote inside a quote has no button of its own. Copy the outer quote and you get both. The buttons stay hidden while an answer is being written and appear when it ends.

### 2.4 Last sent strip

A line under the chat's header shows the last message you sent in this conversation. Image and reference counts show too. Click the line to expand the full text. Click again to collapse it.

### 2.5 Recalling sent messages

In the input box, ArrowUp brings back earlier messages you sent. ArrowDown walks forward again. Past the newest one, your unsent draft comes back.

It only works under these rules.

- ArrowUp works only with the caret on the first line.
- ArrowDown works only while recalling, with the caret on the last line.
- With Ctrl, Cmd, Alt or Shift held, it does nothing.
- With text selected, or during IME composition, it does nothing.
- While the slash menu is open, the arrows move in the menu.

### 2.6 Inbox

The inbox collects the questions and approval requests the agent sends you. Open it with **Inbox** in the menu or Ctrl+C. The badge counts items that need you. The side column lists the same questions under **Items to check**, and **Check** on a ticket goes to that question.

Each item shows some of these buttons, depending on its state.

| Button | What it does |
| --- | --- |
| Primary button (for example Send the answer) | Sends the answer you picked. |
| Send again | Resends the same answer when delivery is uncertain. |
| Check the current situation | Rechecks where the asking work stands now. If the work doesn't need the answer anymore, the card closes. |
| Check the latest content | When the question changed, review the latest version so you can answer again. |
| Delete | Removes the item from the inbox. A second confirm step follows. **Keep** keeps it. |
| View original | Jumps to the original question card in chat. |

When a question has related chat, its card shows **Conversation context**. Expand it to read that chat. Deleting a question that's still waiting sends a cancel to the work that asked it. With a long list, click **Show more**.

Tool access and security check cards have their own buttons. A tool access card has **Allow this tool** and **Do not allow**. A security check card has **Send the original and remember the values** and **Cancel this transfer**.

You can also answer from the question card in chat. Both places show the same state. **Cancel** on the chat card cancels the question.

A question card shows its text like a chat message, on the web and in the Android app. The question, the detail and each choice's description use Markdown: lists, bold, inline code and tables. A wide table scrolls sideways inside the card. The card title, the [header] tag and the choice names stay plain text. A permission request shows its command as plain text, exactly as written.

Each question on a card takes one of two answers: a picked choice or an answer you type. When you pick a choice, that question's typed-answer box turns off. When you type an answer, that question's choices turn off. Undo the pick or clear the text, and the other way turns back on. A short line under the question tells you why. The note box at the bottom of the card stays on in both cases, so you can always add a note. A question without choices only has the typed-answer box. This works the same on the web and in the Android app.

### 2.7 Work status view

The work status drawing stands in the side column, and large on the **Work status** screen. Zig is in the middle, and each work you gave out shows as a slot. Zig and a small figure in each slot change their pose with the state: the bolt darts while a work runs, two small figures stand beside one that waits for its sub-tasks, an exclamation mark asks for your input, a smile means done and a broken bolt a problem. When Zig hands out a new work, it throws a bolt to its slot; a report flies back to Zig the same way. If you chose your own picture for the agent, that picture stands in the middle instead of Zig. When the connection is lost, the last slots stay grey and read "Checking" until the gateway answers again. A slot shows the work title, state, the assigned model (the model id and thinking level the work session got when you gave the work out) and time. Changing main's model later doesn't change it. There are 6 work slots. If there are more works, a badge such as "+2 waiting" shows how many wait for a free slot. An empty slot reads "Empty". A work that started before the gateway kept model records shows "No record" instead of a model.

A second model line shows up only when there is more to tell:

- "now" and a model: the work session moved to another model or thinking level after it started, for example after a fallback.
- "sub" and models: the work's sub-tasks that are running now, and the model each one runs on. "×2" means two of them run on that model. A sub-task's model leaves the line when the sub-task ends.

For example, `claude-opus-5-5 · high` and under it `now claude-sonnet-5 · sub gpt-6.2-astra ×2`.

- Point at a slot, or focus it with the keyboard, to see the work's full name and its whole model line, for example "Assigned model: claude-opus-5-5 · high · sub gpt-6.2-astra".
- A quiet work has one of four states. Point at the slot to see why.
  - "Waiting": the work waits for something else. For example, it finished its part and waits for the work it is bundled with to go in. A work that is still open because it finished its instruction, or because main told it to wait, says "Waiting for the next instruction". The slot says what it waits for.
  - "Waiting on work": another work took over the rest. The slot names that work. When it's done, this one turns to "Done" too.
  - "Stopped": the work stopped without saying that it was done, and nothing of it runs now. The slot says when it stopped and what it last reported. The gateway tells main after ten minutes and again after an hour. If nothing happens, it closes the work as "Failed" after three hours. A new instruction opens a closed work again.
  - "Not responding": the work runs, but it hasn't left a record for a while. The slot says for how many minutes. If that goes on, the slot turns to "Broken".
- Heavy command tag: agents run heavy commands (full tests, builds, mutation runs) in heavy slots through `zigmini heavy`, or `bun run heavy` in the gateway's own repository. When a work runs one, its slot shows a small tag with the kind, for example `test`. When main runs one, the tag shows under Zig. A filled tag means the command holds a slot. A dotted tag means it waits for one. Point at the tag's slot to see the slots, the command, when it started, the expected end or start and the queue position. See [Heavy slots](#heavy-slots). An install that doesn't use heavy slots never shows the tag.
- Click a slot to open that work's conversation on the **Work status** screen, with the work's details beside it. With the keyboard, focus the slot and press Enter or Space. See [Talk to a work directly](#talk-to-a-work-directly).
- To clear a **Done** or **Cancelled** work's slot, use **Empty the slot** in the work's details. A **Broken** slot stays until the work moves on; answer its "Broken work" card in the inbox instead.
- A **Failed** slot stays too, so a failure can't vanish before someone deals with it. Ask Zig to cancel the work or to send it a new instruction. The slot then shows the work again, and you can clear it once it reads **Cancelled** or **Done**.
- Right-click a work's slot to copy its work ID.
- The fold button in the side column hides and shows the drawing.
- The gateway keeps the slots, so the web and the app show the same board.

At phone width, press **Work** in the bar at the bottom. Press a slot and the conversation fills the screen; the arrow at the top left or the browser's Back closes it.

#### Talk to a work directly

A work does what Zig gave it in a conversation of its own. You can read that conversation and write to the work yourself, without going through Zig.

1. Click a slot in the work status drawing. The work's conversation opens in the middle.
2. Read it. What Zig told the work is marked **Instruction from main**, and what you wrote is marked **Written directly**. The work's own rows are named "zigmini (the first eight characters of the work ID)". To see which tools it used, turn on **Tool lines in the chat with a work** in [Chat details](#chat-details). A tool line shows what came out in one line at its right; click it to see all of it.
3. Write in **Write to this work** and press **Send**. **Picture** attaches up to four pictures.

- When your message and Zig's instruction differ, the work follows yours. Zig reads what you wrote on its next turn. If the goal, the scope or the end time of the work changes, the work tells Zig right away.
- Under your message you see how far it got, such as "Waiting for delivery" or "Delivered".
- A question the work asked you also shows in the conversation. Answer it there or in the inbox.
- **Stop this answer** stops only what the work is writing now. The work stays, and goes on when you write to it.
- **Stop the whole work** is in the work's details. It asks once, and then the work is cancelled, with its background jobs and its sub tasks.
- A finished work that you write to answers and stays finished. To give it more to do, write the message and press **Reopen**.
- A work whose folder was deleted can only be read.

The work's details have two tabs:

- **Info**: **Stop the whole work** or **Empty the slot**, the owner, the model, when it started, the work ID with **Copy**, and the recent activity.
- **Todo**: the to-do list the work keeps for itself. Each task reads "Done", "In progress", "To do" or "Dropped". When the work changes its list, the screen changes too. Some works have no list.

At phone width, the button at the top right of the conversation opens the details.

Without a conversation open, the **Work status** screen shows the details of the most urgent work at its right. If the inbox holds a question about that work, **Handle it in the inbox** goes straight to it. Other works with a problem are listed below.

#### AI subscription usage

The usage panel stands at the top of the side column (on a phone, at the top of **Work**). It has a row for each limit of your Claude and ChatGPT accounts, and in it a cell for each account: its number, a percentage, a bar and the time until the limit starts over.

- The accounts have the same numbers and the same order as in **Settings > Model accounts**. The account at the top there is number 1. When you move one with **↑** or **↓**, the web, the app and the answer to `/usage` follow at once. The providers aren't asked again for that.
- If an account has a 5-hour limit, a row such as "Claude · 5-hour" stands above the weekly one. You reach this limit first, so an account can be stopped while much of its week is left. If none of your accounts with that provider has such a limit, as with Claude Ultra, the row isn't there.
- **Used** and **Left** switch every number and every bar between what you have used and what is left.
- Point at the line across a bar to see the **suggested usage**: how much would be used by now if you used the same amount every hour until the limit starts over. On a phone's web page, press the line. In the app, press the bar. In the "Used" view, a bar that ends before the line lasts until the limit starts over.
- Press **Details** at the end of a row to see all limits of those accounts.
- An account that needs a new sign-in, or whose limits couldn't be read, says so in its cell. When a provider doesn't answer, the panel keeps the last values it saw and says how old they are.
- The gateway asks the providers at most once every 10 minutes. So the panel can be a few minutes behind. When a limit starts over, the gateway asks once more. Until the new value is there, the cell says **Reset**.

### 2.8 Settings

Press **Settings** in the menu. The list on the left has eight groups, and the chosen one shows beside it. On a phone, press **More** at the bottom, then a group. Esc or another menu item leaves the settings.

| Group | What is in it |
| --- | --- |
| Display and language | Theme, screen effects, chat details, language, guided tour, this manual |
| Voice | Voice, clap detection, wake word, spoken replies, voice install |
| Notifications and chat | Notifications, main conversation |
| Model accounts | Sign-in and accounts of the models |
| Phone and access | External access, device enrollment, the app, registered devices |
| Security check | Security check, remembered values, security baseline |
| Automatic runs | Scheduled runs, heavy slots |
| Update and cleanup | Update, cleanup |

#### Theme and screen effects

**Colour theme** picks the **Light** or the **Dark** screen, or lets it **Follow the device**. Follow the device is the default.

**Screen effects** has three choices. It starts at **Standard**. The buttons keep their places and work the same with each of them.

- **Low-spec** turns the see-through buttons and their waves into plain buttons. The logo doesn't move: its picture only changes with the state. Choose it when the computer is slow. The work status drawing keeps moving while there are works, because its movement tells you what they do. When there's no work and Zig rests, the drawing stands still too.
- **Standard** has the see-through buttons and their waves, and the Zig in the logo moves with the state.
- **High-spec** changes only the logo: glass letters with moving water, violet from Monday to Friday and dark red on Saturday and Sunday. The buttons and everything else stay as in **Standard**.

The Zig in the logo shows what happens in the open menu. In **Chat** it listens, works or talks. In the **Inbox** it becomes an exclamation mark while a question waits for your answer. On **Work status** its two minis wake up in green and blue while works run.

Parts that open and close, such as the side column and the menus, glide into place. With **Low-spec**, or when your computer asks for less motion, they change at once. In Safari and Firefox they always change at once.

Both choices belong to this browser only. The phone app has its own.

#### Chat details

Each time the agent uses a tool, the chat can show a line such as "Run code · Done". Two switches show these lines:

- **Tool lines in Chat**: the lines in the main chat.
- **Tool lines in the chat with a work**: the lines on the screen where you [talk to a work directly](#talk-to-a-work-directly). You see this switch only when your gateway offers that screen.

Both are off by default. To see the lines, open **Settings > Display and language > Chat details** and turn on the switch you want. It stays on until you turn it off. In **Chat**, while the event panel is closed, only the newest of several tool lines in a row shows.

In 4.0.0-beta both switches started on. When you update from that version, they turn off once, even if you had turned them on yourself. Turn them on again if you want the lines.

While a switch is off, only its tool lines are hidden, also those that are running or have failed. Answers, questions, thinking and errors stay. The text you're reading stays where it is. You can still tell that the agent is working, because the **Stop** button is there. To see every step, open the event panel with **… > Events**.

The choice belongs to this browser only. The phone app doesn't have these lines.

#### Language

The Language selector picks the screen language for the whole gateway: English or 한국어. The default is English. The choice changes the web screen text, its tooltips and the app screen text, and the web and the app switch together. The manual opens in the selected language. Fixed messages from the gateway (chat notices and errors, update messages, `/version` and `/usage` replies, notification titles) also use it from the next message on; messages already in the chat keep their language. Agent replies and your own content aren't translated.

#### Font

The web and the app show their text in Pretendard. It comes with zigmini, so it also works without the internet. You can add your own font and use it instead. The choice applies to the web and to every phone of this gateway.

1. Click **Upload a font** and choose a font file on the computer. zigmini accepts TrueType (`.ttf`) and OpenType (`.otf`) files up to 20 MB, and keeps up to 10 fonts.
2. Look at the sample text. The new font isn't in use yet.
3. Click **Use this font**.

To look at another font, choose it in the list. To go back, choose **Pretendard (default)** and click **Use this font**. **Delete** removes a font you uploaded. zigmini asks once more, and **Confirm deletion** deletes it. If that font is in use, the default font comes back.

- Letters that your font doesn't have come from Pretendard, and then from the fonts of the device. On Android 8 and 9 they come straight from the device.
- Code keeps its fixed-width font.
- In the app, open **More > Language and notifications**. The fonts stand under the theme. Tap one to look at it, and tap **Use this font** to use it. You add and delete fonts on the web.
- Your fonts and your choice stay after an update. They are kept on this computer only.
- Upload only fonts that you're allowed to use.

#### Guided tour

A short guided tour begins when you open the chat for the first time. It starts by itself once per browser. **Show the tour again** plays it from the start.

The tour shows the input box, the Aside recommendation, the radial skill buttons, Work status, your name, New session, the Inbox and Settings. Then it opens the settings and shows Model accounts, Heavy slots, Scheduled runs and the Manual button. It opens the screen of each step by itself.

- When you see **Next**, press it to go on. A step without **Next** goes on when you press the highlighted button.
- At the input box step, typing one character also goes on. Nothing is sent.
- At the step with your name, you can double-click the name to set a nickname. Enter saves it and Esc keeps the old one.
- Buttons that would really start something, such as Ultra send, New session and Sign in, can't be pressed during the tour.
- The tour opens the radial skill buttons for you, even when the input box is empty. In a chat that can't start works it points at **Send** and explains them there.
- **Read more in the manual** ends the tour and opens that part of this manual.
- **Skip** or Esc ends the whole tour.

The Android app has no tour.

#### Profile

The profile sits at the bottom of the menu. On a phone it stands under the list of the settings.

| Target | How | Rules |
| --- | --- | --- |
| Your nickname | Double-click your profile. | Up to 20 characters. Blank shows the default of the screen language ("Me" in English). |
| Default agent name | Double-click the default agent profile. | Up to 10 Korean or 20 Latin characters. Too long and it isn't changed. Blank shows the default of the screen language ("Zig" in English). A name you set stays as you wrote it in both languages. |
| Default agent icon | Double-click the default agent icon. | PNG, JPEG or WebP, 1 MB at most. The center is cropped to a square. You can go back to the default icon. |

In a name field, Enter saves and Esc cancels. Leaving the field also saves. Names are stored on the gateway. If that fails, only this browser shows the new name.

The gateway tells main, work and agent sessions your nickname at each turn, so every session calls you by it from the next turn. Main also learns the default agent name, and each agent learns the name you gave it in the Agents screen.

#### Security check

"Message check before the engine" and "Output check" are switches. Each item shows a one or two line summary. For the full description, hover over or focus the info icon (i) on the web, or tap the info icon in the app to open a dialog. The Android settings screen has the same switches.

- "Message check before the engine" turns the check of your messages on or off. It is on by default and the gateway keeps the choice.
- "Output check" turns the check of work output on or off. On (the default), `zigmini scan` looks for secret-like values and your baseline values, and new sessions get the rule to run it before a merge. While on, the git security guard below also checks git commits and pushes. Off lets git pass without a check, makes `zigmini scan` stop without scanning (exit code 4) and removes that rule. The message check has its own switch.

#### Git security guard

The git security guard keeps private values from leaving with a commit or a push (improvement 389). It works while "Output check" is on.

```zigmini-diagram
{"version":1,"title":"Git security guard","nodes":[{"id":"git","label":"Session runs git commit or git push"},{"id":"guard","label":"Guard checks the command (PreToolUse)"},{"id":"scan","label":"zigmini scan checks the new files"},{"id":"run","label":"Clean: git runs"},{"id":"card","label":"Finding or check failed: git stops, inbox card"}],"edges":[{"from":"git","to":"guard"},{"from":"guard","to":"scan"},{"from":"scan","to":"run"},{"from":"scan","to":"card"}]}
```

- What it covers: every `git commit` and `git push` that a gateway main or work session runs, in any repository, also git inside eval scripts. Git commands you type in your own terminal and other uploads such as npm publish are not checked.
- What it leaves out (improvement 398): the engine's own memory store, where agents keep their memory notes. Its commits and pushes pass without a check, so the engine's automatic fact notes no longer stop on a card. The store is the folder the engine uses for memory: `OMO_MEMORY_HOME` when it is set, else `~/.omo/memory`. A repository counts as the store only when its real folder and its git folder are both inside that folder, after symbolic links are resolved. A link, a `..` path, a copied folder name or a worktree of another repository placed there is still checked. When the store's folder can't be worked out, the guard checks as before. Risk: memory stores have no remote today. If one later gets a remote, its push sends values out without a check. A setting for your own exception folders is planned separately.
- What it scans: a commit checks the files it records. A push checks the files that each pushed commit changes, with the content of that commit, so a value added in one commit and removed in the next is still caught. Older history is not scanned. The same content is scanned only once. In JavaScript, TypeScript and Python files, the name of a property or a module isn't taken for the name of an internal server.
- When it refuses: on a finding, or when the check cannot finish (scan error, no security baseline, no progress for 60 seconds, or 15 minutes in total). Git does not run. Your inbox gets a card. For each finding it shows the file, line and rule, and the line with the lines around it, like a diff: the `+` line has the finding, and `^` marks the found text below it. A long line shows only the part around the found text. With many findings, the first five show their lines and the rest show their location and "N more". The found values appear only on the inbox and chat cards. The refusal reason the agent gets and the gateway log keep only the rules, locations and counts. Choose "Fix and try again", or "Proceed this time" to let that same content through once, for that session only and within 10 minutes of your answer. A work waits for your answer. Main does not wait: it is refused at once, and it hears your answer in a message. Main's card has no time limit. You can answer it after main's turn, in main's next session, and after an update or a restart. The approval then belongs to the session main has at that time. If main runs git again with changed files, a new card asks about them and the old one closes. If you stop main while it's working, the card closes, says why, and git stays blocked. When a work cannot finish the check, main gets a report too. A "check failed" card names the scan's own reason (for example `baseline_probe_failed`). When the same work later runs git in that repository again and the check passes, the guard closes its earlier cards for that commit or push by itself, so you don't need to delete them. Main's card closes this way only when the files it asks about went through and the refused content is gone. An unrelated commit leaves it open. Git that the engine runs by itself (such as its memory commits) belongs to no session: its card comes to main's inbox, and "Proceed this time" there lets only that engine git through.
- "Allow and proceed": the card shows the exact values it would keep in the allow list. This choice keeps them in the allow list (for messages and for the repository check) and lets this git run. Until you delete a value from the allow list, it passes in any file, repository and session. It works value by value: a rule that finds the value after a keyword, such as a password, allows only that value, so another value gets a card again. The choice is not offered when a home folder path or an account name is among the findings, or a value spans lines or is longer than 200 characters, or there are more than 20 values. You delete an allowed value under **Remembered exact values** in settings.
- Ways around it are refused: `--no-verify` and the short `-n` of a commit, `-c core.hooksPath=...`, changing `core.hooksPath` in the global, system or another config file, changing `GIT_CONFIG_*` variables, a commit or a push in an emptied environment (`env -i`, `exec -c`), also when a shell or another program stands in between, and changing the guard's own folder (`<home>/git-guard/`). That includes a command that deletes with an option, such as `find ... -delete`. Setting `core.hooksPath` for one repository stays allowed; the repository's own hooks still run after the guard.
- How the guard reads a command (bug 828): it reads the command line from left to right, the way the shell and git read it. An option that takes a value takes the next word as its value. `git commit -m --no-verify` passes, because `--no-verify` is the message. `nice -n 10 git push --no-verify` is refused, because `10` is the value of `-n` and git is the program. The guard also reads the command behind `env`, `nice`, `sudo`, `time`, `xargs`, a time limit, `if`, `for`, `!`, `eval`, `bash -c` and a redirection such as `2>/dev/null`. It doesn't read a commit message or the body of multi-line input (a here-document) as a command, unless a shell runs that input as its script. A guard word in a commit message, such as `GIT_CONFIG_COUNT` or the guard's folder, no longer refuses the commit. That also holds for a message from multi-line input (`git commit -F - <<EOF`, or `-m "$(cat <<EOF ...)"`). Any other multi-line input is still checked for these words, because a program or a shell may run it (`python3 - <<EOF`, `cat <<EOF | sh`).
- A commit or a push that the guard can't read is refused with the reason `git_command_unreadable`. This happens in three cases only. First, `git commit` or `git push` has an option that git doesn't have. Second, a wrapper such as `env` or `nice` has an option that the guard doesn't know, and a commit or a push follows. Third, a shell inside a shell is more than three levels deep and shows a commit or a push. The guard never gives this reason for a command without a commit or a push. If you get this refusal, write the command in a plain form.
- What the guard can't see: it reads only the text of the command. It doesn't see a command that goes into the guard's folder with `cd` and deletes there. It doesn't see the content of a script file, a git alias or an option held in a variable. It doesn't read as a command a script that another program gets as its input (for example `echo ... | sh` or `python3 - <<EOF`). It also doesn't see that a program it doesn't know empties the environment. When such text skips the hooks, the commit or push runs without the check. So write the git command itself in the command line.
- When a message or inbox answer contains a detected value that is not allowed, the gateway holds it before sending it to the agent. The same security item appears in the inbox and chat. It shows the complete values to be remembered and their types.
- **Send the original and remember the values** sends the original message and remembers the displayed exact values on this gateway. The same values do not prompt again. A different value still needs approval. Existing held messages do not send automatically.
- **Cancel this transfer** stops only this transmission. It does not stop the existing work. If the held transmission is an inbox answer, the original question remains unanswered and its answer form stays available.
- On web, a cancelled message can restore its text only in an empty input box of the same conversation. A newer draft is never replaced. Android does not restore a cancelled message to its input box. A transmission with an unconfirmed result is not automatically restored or sent again.
- Controls lock while the request is processing. HTTP replies, live events and reconnects update the same item. An unconfirmed result means the client has no proof of delivery; use the status check instead of sending again.
- Remembering happens before dispatch. If saving fails, the message is not sent. If saving succeeds but dispatch fails or cannot be confirmed, the values remain remembered and the result reports both facts.
- The allowed-value list is private to this installation and survives gateway restarts. On the web, the list is under **Remembered exact values** in the Security check settings. On Android, open the gateway settings screen that contains Manual, then open the allowed values.
- Each entry shows its full value, type, approval time and approving client. Remove one entry or clear the list to check those values again on future transmissions. Removal does not cancel a transmission already approved or erase a sent message.
- An older app's send-only approval still sends once without remembering values. To remember them, click **Send the original and remember the values** on the web or tap **Send and remember** in a newer app. Unapproved original messages are not saved in ordinary question records or history; pending originals are lost on gateway restart.
- By default a remembered value is allowed only for transmission. Each entry has a switch that reads **Also allowed in repository checks: on** or **Also allowed in repository checks: off**. Only values with the switch on pass `zigmini scan`. A value equal to this computer's home path or account name can't be switched on.
- **Security baseline** lists the terms that the repository scan always looks for. Add a term on the web with **Add**; the web and Android can remove one after a confirmation. Rows for this computer's home path and account name are automatic and read-only. The status line shows when the gateway last exported the baseline file.

#### Update

- **Current version** shows. When there's a new version, **Latest version** shows too.
- **Check now** looks for a new version right away. On failure it shows why and asks you to try again.
- **See what changed** shows when there's a new version.
- The **Update** button shows only when there's a new version and the install came from npm. A repository install doesn't get it.

The update button is held, or asks for more, in these cases.

| Condition | What you see |
| --- | --- |
| Inbox questions are waiting for you | The button is disabled. A line says N questions are waiting, with an **Open the inbox** button. Answer them, then update. |
| The permission notice changed | The new notice shows. Type the consent word 동의 in the field to go on. This works only in the web page on the computer itself; a page opened through a remote address can't answer it. |
| Shared data format change | The changes are shown and you confirm them, in the web page on the computer itself. |
| Stored data is newer than the target engine supports | The update stops before installation. The error names the stored and supported formats. Confirmation or forcing the update cannot bypass this refusal. |
| The previous update is still cleaning up | The update doesn't start, a notice says why, and nothing changes. The cleanup usually takes less than a minute. If work is still running in the old engine, it can take up to 15 minutes, or up to 6 hours with an older engine. Update again when it's done. If it never finishes, restart the computer, then update. |
| Work is running | The notice "Running turns will be cut off" may show. Click **Update anyway** to go on. If the new version can take over without cutting turns off, you aren't asked. |

An update restarts the gateway and the bridge. Connections and running chats may drop for a moment. Progress shows below. When it's done, reload the page.

On a slow internet connection the update waits, however long the download takes. If the connection goes dead while the new version is downloading, the update ends after about 4 minutes, 8 at most. The version you use keeps running, and the line below says what happened and what to do.

A newer shared data format needs a compatible engine release. Do not lower the
stored format number or reset the agent folder. If a new generation refuses to
start, the update reports that reason and keeps the old running generation when
it has not been changed. A connected agent alone does not prove that its shared
thread storage works.

#### Model accounts

zigmini answers with the model accounts you sign in to here. The same section is the first step of the "zigmini setup" page that opens after the installation (http://127.0.0.1:8700/setup). The accounts are stored in the engine's agent folder on this computer (default `~/.omo/agent`, on Windows `.omo\agent` in your user folder).

The Claude row (Anthropic Subscription) and the ChatGPT row (ChatGPT Subscription) come first. Every other provider is under **Other providers**. When a provider already has an account, you see **Add an account** instead of **Sign in**.

**Signing in with a Claude subscription**

1. Press **Sign in** in the Claude row.
2. Press **Sign in with the browser**. It says "Recommended" beside it: you approve and you're done, with no code to copy.
3. Press **Open the sign-in page**. Sign in on the Claude page that opens in a new tab and approve.
4. Come back to zigmini and wait. You don't have to press anything: the page changes to "Signed in" by itself.

If you approved and the page doesn't change, open **If it does not work**. Paste the code the Claude page shows and press **Submit**. If you pick **Sign in with a code** in step 2, you sign in by pasting the code from the start.

**Signing in with a ChatGPT subscription**

1. Press **Sign in** in the ChatGPT row.
2. Click the address that shows up. Sign in on the ChatGPT page that opens.
3. When the zigmini page moves on by itself, you're done. If it doesn't, copy the last address the browser opened, paste it into the field and press **Submit**.

On the ChatGPT Free or Go plan, a note and the button **Sign in once more** show up under the account after you signed in. On these plans, GPT answers only after you sign in once more. Press the button and sign in to the same ChatGPT account. zigmini can't show how much such an account has left, so look in the ChatGPT settings, under Usage: [chatgpt.com/settings/usage](https://chatgpt.com/settings/usage). If you move to Plus or a higher plan later, sign in anew with **Add an account** and take the earlier account away with **Remove**. Then your usage shows up.

An account you signed in with **Continue with ChatGPT** in an older version keeps working. But ChatGPT doesn't tell zigmini how much of its limit is left. When you send `/usage`, this account's line says so and gives you the address of the page where you can see the limit: [chatgpt.com/settings/usage](https://chatgpt.com/settings/usage).

On Plus or a higher plan you can see the limit in zigmini, too. Press **Sign in again** on that account and sign in to the same ChatGPT account. The new sign-in takes the old account's place. If you cancel on the way, the old account stays as it is. If you sign in to another ChatGPT account, you get one more account and the old one stays.

**Using an API key**

1. Press **Enter API key** in the provider's row. If you don't see the provider, unfold **Other providers**.
2. Paste the key and press **Verify and save**.
3. When you see "Saved." and the end of the key, you're done. A key the provider rejects isn't saved.

**Replace key** changes a saved key and **Remove key** deletes it.

**Signing in to another provider**

1. Unfold **Other providers** and find the provider.
2. Press **Sign in** or **Enter API key**. Which buttons you see depends on the provider.
3. Follow the steps on the screen.

**Checking that you're signed in**

- The first line of the section says **A model account is ready.**
- The provider's row says **Signed in**.

**Good to know**

- Only one sign-in runs at a time. **Cancel sign-in** stops it. A sign-in that takes longer than 15 minutes is stopped. After the gateway restarts, start the sign-in again.
- **Add an account** adds another account of the same provider. Claude first asks for a name for the new account. Leave it empty to take the suggested name.
- Each account has **Sign in again**, **Pin**, **↑**/**↓** to change the order, and **Remove**. ChatGPT accounts and some Claude accounts also have **Test (uses one short request)**. It sends one short request with that very account and shows whether an answer came, or why not. No other account steps in. An account set by an environment variable has no buttons.
- **Remove** asks once more. Press **Remove** to delete the account or **Keep** to go back. OMO in the terminal that uses the same folder loses the sign-in, too.
- Under the account's name you see its state, such as **Pinned**, **Blocked** or **Not used**. The reason for a block is in the brackets.
- **Terminal only (planned)** marks some providers (for example GitHub Copilot). Their sign-in shows a device code, which the gateway can't show yet. Use the computer's terminal for it: the Terminal app on a Mac, PowerShell on Windows. Click the button with this mark to see the command for this computer and a **Copy the command** button. Copy the command, paste it into that terminal and press Return (Enter on Windows). When the screen opens, type `/login` and choose the account. If it shows a code, enter that code in your browser. If the provider also takes an API key, the page says so.
- Sign-in, keys and account changes are accepted only in this web page on the computer itself (http://127.0.0.1) and, with the limits in 4.11, in the phone app. A page opened through a remote address (Tailscale Serve or your own domain) shows the account state only, with **Sign in on the Mac or in the phone app** (on Windows **Sign in on the PC or in the phone app**).

The section's first line says whether an account is ready. When an account needs a new sign-in (for example after an engine update), it says **An account needs a new sign-in. Press Sign in again on it.** and that account shows **Needs a new sign-in**. When another account of the same provider still works, the first line stays ready and only the blocked account's own row shows its state. The chat header shows no sign-in notice. Sending is never refused; a chat error that a new sign-in fixes shows **Sign in again**.

#### Device enrollment

Register a phone in this order.

1. Pick how the phone connects under **External access**.
2. Click **Create** under **Download the app**. Scan the QR with the phone camera and install the app. With **Home Wi-Fi only**, the QR opens GitHub, so the phone needs an internet connection.
3. Click **Create** under **Device enrollment**. In the zigmini app on the phone, tap **Enroll with a QR code** and scan this QR. Don't use the phone camera for this one.
4. With **Home Wi-Fi only**, allow the phone on the computer. Check that the number on the computer and the phone is the same, then click **Allow**.

This section has these items.

- There's no QR at first. Click **Create** to show the phone registration QR and the time it has left. It stays for 10 minutes and works once.
- The QR goes away after 10 minutes, or when the phone is registered. Click **Create** again for a new one.
- If you close the settings and open them again, the same QR shows for the time it has left. If you reload the page, start with **Create** again.
- If the phone can't scan the QR, click **Copy the enrollment text**. The steps are in 4.2. If the app can't use the camera, it tells you how to allow it and how to enroll without it.
- Until you pick how the phone connects, a note asks you to pick that first, and there's no **Create**. The same goes for **Download the app**.
- The **Registered devices** list shows each device's name, model and last connection.
- To remove a device, click **Revoke registration**, then click again when it reads **Select again to revoke**.

**Allowing a new phone (Home Wi-Fi only).** After the phone scans the QR, a request shows in the settings where the QR was. The same request shows as a row above the chat. It has the device name, the model, a number and the time left.

- Click **Allow** only if the phone shows the same number. Otherwise click **Deny**.
- Only the computer that runs zigmini can answer.
- After **Deny**, to register the phone after all, click **Create** and scan the new QR.
- A request ends 10 minutes after the scan, and when the gateway restarts. Then click **Create** and scan the new QR.
- Closing the settings or the page changes nothing. The request shows again when you open the page.
- **Cancel** on the phone takes the request back.

With Tailscale or your own domain, the phone connects without this step.

#### External access

Pick how the phone reaches the gateway. Do this before you register a phone. You can change it only in the web page opened on the computer itself (http://127.0.0.1).

| Choice | Meaning |
| --- | --- |
| Home Wi-Fi only | Only on the same Wi-Fi. The connection is encrypted and the phone checks that it is your computer. A new phone connects only after you allow it on this computer. |
| Tailscale | Install Tailscale on the computer and the phone, logged in to the same account. |
| Your own domain (https) | Enter your https address. |

Then click **Change**. If the app port was off, this turns it on, and the gateway restarts for a few seconds. After a change, the QRs that were showing go away. Click **Create** for a QR with the new address.

With **Home Wi-Fi only**, you set nothing extra. Keep these points in mind.

- If the app says "This is not a Zigmini device enrollment QR code.", it is an older version. Update the app first, then scan the QR again.
- If the computer cannot open the encrypted connection, no QR is made. This section shows why.
- A phone that you registered with Tailscale or your own domain, or before the connection was encrypted, can't connect with this method. Register it again. The steps are in [4.2 Device registration](#42-device-registration).

**On the Wi-Fi of a café or a hotel (Windows).** Windows treats such a network as public, so your phone can't connect there. On a Windows PC with **Home Wi-Fi only**, this section has the switch **Allow phones on public networks**. It's off at first. A Mac doesn't have it, and the phone app can't turn it on.

- Windows asks for an administrator's approval each time you turn it on or off. Nothing changes until you choose Yes. The switch shows the rule that Windows has right now.
- When it's on, devices on the same Wi-Fi can reach the port your phone uses, and that includes other people's devices. A new phone still connects only after you allow it on this computer, and the connection is encrypted. Turn it off when you're done there.
- Some of these networks keep devices from reaching each other. Your phone can't connect there, even with the switch on.
- If you change to another method and Windows allows the change, the switch is turned off.
- You can't turn it on while the Windows firewall is off, because it would change nothing.

**A port you don't use is still open (Windows).** This notice can appear after you change the method. The Windows firewall then still lets other devices in on the port that your phone used before. Zigmini doesn't use that port any more, but another program could.

- Press **Close the port** and choose Yes when Windows asks for an administrator's approval. Your phone stays connected. If you choose No, nothing changes, and the page says so.
- If your phone can't connect because its own port isn't allowed yet, press **Ask again** instead. That one approval opens the new port and closes the old one.

#### Download the app

Click **Create** to show a QR for the Android app (APK) and the app version. Scan the QR with the phone camera, get the APK and install it. The phone must allow installs from unknown sources. The QR stays for 10 minutes, and you can use it more than once in that time. When it's gone, click **Create** again.

With **Home Wi-Fi only**, the QR opens the app on GitHub. The computer and the phone need an internet connection. The computer offers the file only if it is the same as the app in this installation. If GitHub has no release of this version, the file differs or GitHub can't be reached, no QR is made and the screen says why.

#### Notifications

Choose **Inbox notifications only** (the default) or **All reply notifications** for your phone. The choice applies to every device connected to this gateway. See 4.6 for details.

#### Main conversation

While **Automatic continuation (goal)** is on (the default), Zig can set a goal and keep working without your input. While Zig's works run, the goal waits. It goes on when a work reports, stops or needs you. Turn it off, and Zig sets no new goal, a goal that is still open no longer wakes Zig, and long jobs go to works instead.

The gateway watches every work by itself, so you never have to ask Zig to set up a watch. To have a work looked at again at a set time, just say so, for example "Check this work again in 30 minutes."

While a work runs and Zig has nothing to do, the gateway may send Zig's model one very short request, about once an hour or every few minutes, depending on the model. It keeps the model's memory of your conversation ready, so Zig's next answer uses less of your allowance than starting over would. You don't see it in the chat and get no notification, but it counts as a little usage. It doesn't happen when no work runs.

#### Cleanup

The gateway shows two groups. "Work state" lists unfinished works that the gateway closed on evidence or that need a decision; these rows are read only. A row that needs a decision shows the note "Main will ask you to confirm", and a row the gateway closed shows "Closed from evidence". "Reclaim" lists things that are safe to remove: DB backups, engine version folders, leftover update files (old update logs and update packages; the newest saved package of an earlier version stays), temp folders, archived agent folders, merged worktrees, old gateway Docker images, deleted agent knowledge files, agent drafts and unused attachments. A temp folder with git work that exists nowhere else (unmerged or uncommitted) isn't listed. Tick the ones to remove and click "Clean the selected items". Files and folders go to the computer's Trash (the Recycle Bin on Windows). The gateway removes the worktree of a work that merged and finished by itself; while a rule keeps one (for example a new file or a process inside), it shows as "Worktree of a finished work" with the reason. Docker images carry the "Cannot be undone" badge. "Select all" ticks every row you can pick, or clears them all; information rows such as the Docker build cache size can't be picked. "View log" shows the last 20 cleanup records. On a Mac, old RPC daemons and orphaned test processes are stopped automatically. Details: [Housekeeping](operator.md#housekeeping).

Under the list, "Clean leftover update files automatically" moves the "Leftover update files" items to the Trash on its own, once per period: every day, every 7 days (the default), every 30 days, or a custom whole number of days from 1 to 365. It is off until you turn it on. The first run comes one period after you turn it on, and each later run one period after the last one; a gateway restart keeps the count. It never runs during an update, and the same rules keep the newest saved package of an earlier version and the files of a running update. Nothing else in the list is cleaned automatically.

#### Scheduled runs

A scheduled run starts a work on its own at a time you set. Each schedule has a name, a repeat rule and its content. The repeat rule is Once, Every day or Chosen weekdays, at a time (HH:MM) in the gateway's time zone. A Once schedule turns itself off after it runs at its set time or misses it. The content is either Fixed text, which becomes the work's instruction as it is, or a Script, which runs on the Mac and whose output becomes the instruction. A new installation has no schedules.

```zigmini-diagram
{"version":1,"title":"Scheduled run","nodes":[{"id":"time","label":"Set time arrives"},{"id":"script","label":"Script runs (or fixed text is used)"},{"id":"out","label":"Any output?"},{"id":"work","label":"Yes: one new work with that text"},{"id":"skip","label":"No: this run is skipped"}],"edges":[{"from":"time","to":"script"},{"from":"script","to":"out"},{"from":"out","to":"work"},{"from":"out","to":"skip"}]}
```

What happens at the set time:

- The script's output becomes the instruction of one new work. The work's title is "Scheduled: " followed by the schedule name.
- No output means nothing to do, so that run is skipped and no work starts.
- If the gateway was off or the computer was asleep at the set time, a run that is at most 30 minutes late still runs. Anything later is recorded as missed, and the phone gets a notice. When several runs were missed while the gateway was off, only the latest one is recorded, with one notice.
- If the work from the earlier run hasn't finished, the next run is skipped. The row then shows "Previous work not finished" with that work's title.
- The phone also gets a notice when a run fails or is interrupted, when a run is first skipped because of an earlier work, and when a work goes over its time limit.
- Main keeps answering you in chat while scripts run.

In settings, the Scheduled runs section lists every schedule with its rule and its next run.

- **Add schedule** opens the form: Name, Content type, Instruction text or Script, Repeat, Date or Weekdays, Time, an optional Work folder, Script time limit and Work time limit. Press **Save**.
- The switch on each row turns that schedule on or off. A schedule that is off shows "off" and doesn't run.
- **Edit** changes a schedule. **Delete**, then **Confirm deletion**, removes it with its run records. A work it already started keeps running.
- **Test run** runs the script once and shows its Output, or No output, without starting a work. For a fixed text it shows the text itself.
- **Run now** starts a real run right away. Its result shows up under Recent runs.
- **Recent runs** shows the last 5 records. When a run started a work, **Copy work ID** copies that work's ID.

On a Windows PC only Fixed text works for now. The form shows Script there, but you can't choose it, and a line below says why.

Limits: up to 50 schedules, a name up to 80 characters, a fixed text up to 8000 characters, a script up to 16 KiB, a script time limit from 5 to 600 seconds and a work time limit from 10 to 1440 minutes. The defaults are 60 seconds for a script and 120 minutes for a work. When a work passes its limit, the gateway asks it to stop. At most 4 scripts run at the same time. A script's output can be up to 16 KiB. A script gets four variables about its run: `ZGW_SCHEDULE_ID`, `ZGW_SCHEDULE_NAME`, `ZGW_SCHEDULE_DUE_AT` and `ZGW_SCHEDULE_LAST_STARTED_AT`. The operator notes linked below explain them.

This script asks for a work only when a file exists. Otherwise it prints nothing, and the run is skipped:

```sh
#!/bin/sh
if [ -f /tmp/report-ready ]; then
  echo "Read /tmp/report-ready and summarize it."
fi
```

| Status | Meaning |
| --- | --- |
| Work started | The output became a new work. |
| Script running | The script is still running. |
| Skipped (no output) | The script printed nothing, so no work started. |
| Skipped (previous run still going) | The earlier run hadn't finished. |
| Missed | The run was more than 30 minutes late. |
| Failed | The run didn't make a work, for example because the script failed, ran past its time limit, printed too much or printed something that looks like a secret. Other causes are a missing work folder, a gateway stop or restart while the script ran, and no work being able to start for 30 minutes. The reason follows the word. |

You can also ask main in chat, for example "Every day at 9, check example.com and tell me if it's down". Main doesn't make the schedule itself. It opens a "Make this a scheduled run?" card in the inbox. You approve it in the web inbox or in an approved phone app, and nothing changes before that. Ask the same way to change, delete, turn on or turn off a schedule.

A script runs with this Mac user's permissions and nobody watches it. Don't write secrets into a script; let it read them from a file or the keychain when it runs. Read [Scheduled run scripts](operator.md#scheduled-run-scripts) in the operator notes before you add one.

#### Voice settings

The **Voice** group of the settings has a switch for each item below. A Windows PC can't use voice yet: the switch can't be turned on there, and the line under it says why.

| Item | What it does |
| --- | --- |
| Voice | Turns the gateway's voice servers on or off. With voice off, the mic, wake word, clap detection and spoken replies are unavailable. |
| Clap detection | Two claps turn wake word listening on or off. |
| Wake word | When it hears "Hey Zig", it writes down what you say into the input box. |
| Spoken replies | Reads answers aloud. |
| Voice install | Shown only on an npm install without voice. It downloads and installs the voice servers. |

#### Heavy slots

Heavy slots keep full tests, builds and mutation runs from loading the computer all at once. They work the same on a Mac and on a Windows PC. An agent starts such a command with `zigmini heavy <kind> -- <command>`. The kinds are `test`, `build`, `mutation`, `android` and `omo-check`. The command takes a free slot or waits for one. A command in a heavy slot is stopped when it passes its time limit: 150 minutes for tests, 60 for builds, 90 for mutation runs and 30 for Android and OMO checks. Set another limit with `--limit <minutes>`.

When one command uses more than 75% of the computer's memory and the computer is short of memory at that moment, the heavy slot stops that command. One of the two alone stops nothing, and the commands beside it go on. The stopped command prints how much it used and why it was stopped, and ends with exit code 122. If a command needs more, add `--memory-limit <GiB>`. With `--memory-limit off`, memory never stops it.

Turn on Heavy slot auto-sizing in the settings to let the gateway decide how many slots there are. It's off on a new install, and on where heavy slots are already in use. With it off, `zigmini heavy` runs the command at once, without a slot.

With it on, the gateway checks the computer every 15 seconds and keeps the total between 1 and 8. The most it allows can be lower, depending on the cores and the memory. Builds, Android and OMO checks each run one at a time. The gateway adds a slot slowly: only while the CPU is under 60 % busy, memory and swap look fine and a command is waiting. It removes one at once when the CPU is over 90 % busy, memory runs low or swap grows. Low disk space drops the total to 1, and under 15 GiB free no new command starts. A lower total never stops a running command. Cards show `Heavy slots <used>/<total> · <reason>`, for example `CPU busy` or `low disk space`.

Once the computer has room again after a cut, the card says `can grow back to 4`. If there isn't enough room yet, it says why, for example `too little free memory to grow back to 4 yet`. When more commands run than the total allows, it adds `commands that already run go on to their end`. Nothing is broken then.

Waiting commands go in request order. A much shorter command (a quarter of the time or less) may go first. A long command is passed at most 4 times, though, and not at all once it has waited 60 minutes. A waiting card shows its position and `expected start HH:MM` with the basis, for example `(median of the last 5 runs)` or `(from the last 20 mutation runs)`. A running command shows `expected end HH:MM`. Without an estimate the card says `no estimate`. When the number of slots has been cut, the expected start counts on one slot coming back each minute. If that doesn't happen, the expected start moves back. While there's no room for more, it counts on the slots there are.

The gateway measures and remembers how much memory and CPU each command uses. It knows a script in a temp folder by its content, not by its name. A command starts beside others only when it fits into the free memory. Nobody knows yet how much a new command will use, so new commands start 3 minutes apart. When only one of them runs and its memory hasn't grown for 60 seconds, the next one starts sooner. A command that has waited long for memory keeps back the commands behind it for a while, so a large one doesn't wait for ever. Agents look a command up with `zigmini heavy check -- <command>`: it's `light`, `heavy` or has `no record`. Only light commands run outside a heavy slot, and sub-tasks get the same instruction. With Heavy slot auto-sizing off, commands are still measured, but none of them waits.

Want a work's heavy commands to go first? Tell main in the chat. There's no button or command for it. Main changes the order only when you ask, and the card then shows `operator priority`.

When the files of a running command change (a new commit or an edited file), its card shows `input changed`. The command keeps running. An agent stops a command whose result it will throw away with `zigmini heavy cancel`. It can stop only the commands of its own work. In a terminal, you can stop any command by its number (PID). On a Mac a stopped command gets up to 10 seconds to finish by itself. On Windows it ends at once, because Windows has no signal that asks for that.

Mutation runs only in projects whose `test/mutation/` folder holds test code. A project with only `test/`, or an empty `test/mutation/`, runs a `mutation` request as `test`. Mutation runs use at most half of the heavy slots, so tests and builds still run beside them.

Commands started from a branch older than this feature ignore the total and the order until that branch is updated.

### 2.9 Voice on the web

Voice features work only while **Voice** is on in the settings. **…** > **Voice** in the chat's header goes there.

- Mic: click the mic beside Send and speak. Click again to send.
- Spoken answers: when on, answers are read aloud.
- Wake word: when on, it waits for "Hey Zig". What you say next fills the input box and is sent after a few seconds. The send button counts down. Press Esc or edit the input to cancel the auto send. Saying "cancel" or "stop" works too. If you say only "Hey Zig", "Speak now" shows and it takes what you say next.
- "Hey hey hey": stops the running work and waits for your next words.
- "귀 닫아" (close your ears): say "Hey Zig, 귀 닫아", or type "귀 닫아" or `/closeears` in the input box and send it, to turn wake word listening off.
- Clap detection: when on, two claps turn wake word listening on or off. While voice is on, it's on from the start, so the browser may ask you to allow the microphone. While voice is off, the page doesn't ask for it. If you don't want clap detection, turn off **Clap detection** in the voice settings.

### 2.10 Viewing the manual

- Web: click **Manual** at the top of the settings. The version in the selected screen language opens first. The language button ("English" or "한국어") or the link on the first line of the document switches to the other language. Esc, the close button (×) or a click outside the dialog closes it.
- App: tap **More > Manual**. The language button ("English" or "한국어") switches to the other language. Back returns to **More**.
- When the gateway does not serve the manual, the notice "This gateway version has no manual." shows. Update the gateway to read it.
- You can also ask in the chat. Ask "What are you?" or "What can zigmini do?", and Zig introduces zigmini in a few lines and tells you where to open the manual. Ask about a feature, such as "How do scheduled runs work?", and Zig looks it up in this manual. If the manual doesn't cover it, Zig says so. The answer comes in the language you chose in Settings.

### 2.11 Agents

**Coming in an update:** agents are paused in this version. **My agents** in the menu shows "Agents return in an update." The Agents window shows "Coming in an update" and a short notice. You can't create, open, edit or message an agent. The default agent can't send collaboration requests to agents either. Agents you already made, their conversations and their files stay as they are, and you can use them again after the update. The rest of this section describes the feature as it works when it's open.

An agent is a conversation with a role, which you create on the web. Each agent has its own conversation, history, engine session and knowledge folder. It's separate from the default agent (main, Zig). The default agent stays your assistant and keeps managing work and the inbox. An agent does one job, like interview practice, and doesn't manage work or other sessions. No agents come built in.

Terms: the default agent (main, Zig) is the conversation the gateway has from the start. An agent is a role conversation that you create. A work session or a sub-task is a separate engine session that runs one job; it is not an agent.

```zigmini-diagram
{"version":1,"title":"Default agent, agents and work sessions","nodes":[{"id":"user","label":"You"},{"id":"main","label":"Default agent (main, Zig)"},{"id":"agent","label":"Agent conversation"},{"id":"work","label":"Work"},{"id":"knowledge","label":"Agent knowledge folder"}],"edges":[{"from":"user","to":"main"},{"from":"user","to":"agent"},{"from":"main","to":"work"},{"from":"agent","to":"knowledge"}]}
```

The usual flow: create the agent, upload its material, talk with it, then download what it made.

```zigmini-diagram
{"version":1,"title":"From a new agent to its outputs","nodes":[{"id":"create","label":"Create (+ Agent)"},{"id":"upload","label":"Upload to knowledge/source/"},{"id":"chat","label":"Talk in the agent conversation"},{"id":"outputs","label":"Download from knowledge/outputs/"}],"edges":[{"from":"create","to":"upload"},{"from":"upload","to":"chat"},{"from":"chat","to":"outputs"}]}
```

- **Menu.** Agents appear in their own group. The **⋯** button beside the group name (or **…** > **Agents** in the chat's header) opens the Agents screen with three views: **List**, **Shared defaults** and **Archive**. You create and edit agents only on this screen: **+ Agent** in **List** creates one, and **Edit** on a row opens its editor. The menu and the chat header have no add or edit button. Each agent has exactly one conversation.
- **Conversation.** Replies in an agent conversation carry the agent's name and icon. An agent without an icon shows the first letter of its name.
- **Editor.** **Name** and **One-line purpose** are required. Optional fields: **Icon**, **Model** (choose from the list), **Thinking level**, **Allowed skills**, **Web research (web_search, webfetch)**, **App notification when the reply ends**, the two rule switches **Shared rules** and **Override rules**, and **MEMORY.md limit (bytes)** (0 to 32768). There's no schema version field; the gateway writes it for you. **Shell (prohibited)** and **Code execution (prohibited)** show as switches that stay off, with the reason: shell and code execution bypass the knowledge folder path checks. Each field shows where its value comes from: package default, shared default or this agent. The body is the **Role instructions**. Above it, **How to write role instructions** lists four parts: **Scope**, **Tasks**, **Not to do** and **Form of address**. Write "Call the user ○○" there to change how the agent addresses you; otherwise the profile nickname rule applies.
- **Model.** Choose from one list grouped by provider. You don't type a provider or model ID: the provider is chosen automatically from the selected entry. Selecting or clearing a model updates both fields in one edit, so draft autosave and previews never receive a half-updated pair from that action. Saving keeps the exact `model.provider` and `model.modelId` together, even if two providers use the same ID. The same picker works for new agents, existing agents, **Shared defaults** and reopened drafts.
- **Model inheritance.** Choose **(clear)** in an agent's **Model** list to remove its own model setting. The editor then shows the model from **Shared defaults**, if one is set; that inherited model is still designated. Clearing the agent's setting doesn't clear the shared model. Clearing **Model** in **Shared defaults** removes that layer's setting, not an agent's own setting. The gateway's global default is used for a new session only when the merged definition has no model setting.
- **Conversation model.** The header reads this conversation's model state, not main's model. Both an agent's own model and a model from **Shared defaults** show **(designated model)** beside the locked picker. This short status stays visible even when a long model name is shortened. If the running model differs, its actual name appears separately. **Session not started** means the designation is for a session that hasn't opened; reading it doesn't start one. In an agent conversation without a designated model, the picker stays usable and a change applies only to that conversation's session: the global model, main and other conversations don't change. The choice is kept for that conversation, so a new session and a gateway restart keep it, and later global changes skip it. If you clear an agent's designated model while its session is open, the picker unlocks and the next change also applies only to that conversation. A session opened before this version with no recorded model source follows its definition: without a model it inherits the global model, and with one it's designated. **Model source unconfirmed** appears only when a conversation can't be read on this connection, and the picker stays locked. Plain conversations without an agent keep the global change. After a failed change, the header reads the actual state again; it doesn't claim that the old model was restored. Long status and error messages wrap. Changing the definition still applies only to a new session.
- **Model list unavailable.** While the list loads, or if it fails or is empty, the model selector is disabled. Saved model values stay intact, and you can still edit and save other fields. Use **Try again** after a failed or empty result. A late response from a previous editor won't replace the current editor's values, including when you reopen a draft.
- **Existing model values.** Definitions still merge model fields one by one. A saved model outside the available list stays selected as **(not in the list)**. A partial setting that can't be completed from shared defaults shows **(cannot be checked)**. These saved entries are disabled, not replaced by the first available model. Leave **Model** untouched to keep its original stored values when saving other fields, including an old partial pair. No definition migration is needed.
- **Changing a designated model.** Edit **Model** in the agent editor or **Shared defaults**, save, then apply it with **New session**. There is no temporary model change for a designated agent in the header. Editing or clearing the definition doesn't change the model of a session that stays open or reconnects. Global changes from main skip that current dedicated session until it is replaced, even if its model matches the global default.
- **Allowed skills.** Pick skills from a checklist of the skills installed in the engine. A saved skill that isn't installed stays checked with the mark **not installed**; saving keeps it, and unchecking removes it. If the list can't load, **Try again** appears and the saved values are kept.
- **What this agent can and cannot do.** A box at the top of the editor lists what the agent **Can** and **Cannot** do with the values you're editing. The gateway computes it as a preview, and it changes as you edit (for example, **Web research (web_search, webfetch)** moves between the two columns with its switch).
- **Drafts while creating.** While you fill in a new agent, the gateway saves a draft as you type and shows **Draft saved · {time}**. **Reopen a draft ({count})** in **List** brings it back, also from another device. A draft keeps picked files' names and sizes, not their contents, so pick the files again. If saving fails while the editor is closed or reopening, reopening on the same page keeps the latest local text and file list instead of loading an older saved copy. The draft status explains the failure. Check the connection and draft size, then edit to retry saving. Keep this page open without refreshing until **Draft saved · {time}** appears; another page or device can read only the last successful save. Creating the agent closes its draft. Old drafts show up later in **Cleanup** in Settings.
- **Changes apply from the next session.** After you edit an agent, its header shows the status **⚠ The definition changed** with the note "Press New session to apply the changed definition". The open session keeps the old definition. The **New session** button at the top right is highlighted and reads **Apply with new session**; press it and confirm to start a new session with the edited definition. If the gateway cannot tell which definition the open session applied, the status reads **Cannot confirm whether the definition was applied**, and the button is highlighted the same way; a new session applies the current one. Saving a real change also shows **Apply now** in the editor; after you confirm, it opens the new session at once. Saving without a change says **Nothing changed in the definition.**
- **Skills.** The "/" menu in an agent conversation lists only allowed skills that its open session has applied and can run. A skill that runs without one of its optional declared files is listed too. The **Can** column of the editor's box shows the same list as **In the / menu now ({count}): {names}**. Skills you saved after the session started show as **Saved, not in the open session yet ({count}): {names}** and apply when a new session opens. Some skills need an engine toolkit that agents aren't given (in this engine version, ulw-loop and ulw-research). Such a skill never runs for an agent: the open session leaves it out of the "/" menu and out of the agent's instructions, the **Cannot** column shows it as **Can't run for an agent ({count}): {names}**, and the chat shows "Notice: The {name} skill can't run: it needs an engine toolkit that agents aren't given." Typing the skill anyway runs nothing. The line names its state in its own words, so a touch screen needs no tooltip: with no open session it reads **In the / menu when the next session opens ({count}): {names}**, for a new agent **Saved, not applied by a session yet ({count}): {names}**, and while the open session still loads them **The open session is still loading these ({count}): {names}**. If the gateway can't confirm what the open session uses, the line reads **Can't confirm these are in the / menu ({count}): {names}** instead of guessing.
- **Models that run their own tools.** An agent can't use the Cursor CLI lane or the Cursor API lane, because those run some tools where the gateway can't check them. The **Model** list marks such a model **(unavailable for agents)**, saving refuses it, and an agent session doesn't start with it. A model saved earlier stays saved but isn't used. Main and work sessions can still use these lanes.
- **Memory.** An agent keeps its `MEMORY.md` and its memory tool. The engine's automatic background memory (fact extraction, reflection and dream) is off for agents until a separate memory worker exists. Main and work sessions keep it. Typing `/reflect` or `/dream` in an agent conversation runs nothing; the engine answers with a short error.
- **Knowledge files.** The editor groups the files by location: **Uploaded material** in `knowledge/source/`, **Outputs** in `knowledge/outputs/`, and **Notes** in `notes/, MEMORY.md` (read only). Drop files on the upload area or press **Choose files**; you can pick several files at once, and each row shows its progress. Uploads are saved at once and the agent uses them right away. No new session is needed: the agent gets the list of its files at every turn. If a file with the same name exists, the new one is saved as "name (2)". Files picked on the create screen show **Uploads after creation** and are uploaded right after the agent is created, and the editor of the new agent then shows their progress.
- **What the agent writes.** The agent reads every file in its knowledge folder but writes only to `outputs/`, `notes/` and `MEMORY.md`; it can't change `source/`. Ask it to save results to `outputs/`. Each file in **Outputs** and **Uploaded material** has **Download**. With web research on, research notes go under `notes/` with the source URL beside each fact. An agent can search only its own conversation history.
- **Daily notes.** The agent writes `notes/daily/<date>.md` on each day it works. If today's note is missing after a turn, the agent gets a reminder at its next turn. **Notes** shows **Last daily note: {date}**.
- **Deleting files.** **Delete** on a file in `source/` or `outputs/` moves it to **Deleted files ({count})**, where **Restore** brings it back for 30 days. After that, **Cleanup** in Settings lists it as a candidate, and it goes to the macOS Trash only after you confirm there. There's no replace button: delete the old file and upload the new one.
- **Duplicate.** **Duplicate** copies the definition, source files and MEMORY.md into a new agent named "<name> copy". The conversation isn't copied.
- **Delete and restore.** To delete, type the agent's exact name. The conversation is hidden, and the definition and knowledge move to **Archive** for 30 days. After that, **Cleanup** in Settings offers them for the macOS Trash. You can't delete during a running turn or an open question. **Restore** in **Archive** brings the conversation back. If an agent with the same ID already exists (the same agent was deleted twice and one copy was restored), the row explains the conflict and offers **Restore under a new ID**, which keeps both. An existing agent is never overwritten.
- **Default agent.** Zig can list agents (name, purpose, link) and can send them collaboration requests (see 2.13). Trashed agents aren't listed.
- **Android.** The app stays on the default agent (main) conversation. Agent conversations are web only for now.

#### Tool permissions

A new agent, or a duplicate, starts with no tool access. When it needs a tool during its work, it calls the tool or asks with its permission request tool. It can ask for seven tools: **Aside browser control**, **Web search**, **Web page fetch**, **Read the knowledge folder**, **Write files in the knowledge folder**, **Edit files in the knowledge folder** and **Conversation history search**. You get one **Tool access request** card in the inbox. A permission covers a whole tool, so the card names only the tool, in plain words, for example **Aside browser control**. It also shows **Agent**, **Request source** (**Direct request** or a request from a collaborating agent), **Target** and **Duration** (**Until revoked**). The agent never asks you to turn a setting on. It always asks through the inbox.

```zigmini-diagram
{"version":1,"title":"Tool access from request to result","nodes":[{"id":"need","label":"Agent calls a tool or asks for it"},{"id":"inbox","label":"One Tool access request card in the inbox"},{"id":"grant","label":"Allow this tool: kept, the call runs once"},{"id":"deny","label":"Do not allow: nothing runs"},{"id":"later","label":"Later calls of that tool run without a card"},{"id":"edit","label":"Agent editor: Revoke access or Add from search"}],"edges":[{"from":"need","to":"inbox"},{"from":"inbox","to":"grant"},{"from":"inbox","to":"deny"},{"from":"grant","to":"later"},{"from":"later","to":"edit"}]}
```

- **Persistent permission.** **Allow this tool** keeps the permission for that agent and tool until you revoke it. The permission covers everything the tool does. For **Aside browser control** that means listing open tabs, opening, reading, capturing, moving and closing work tabs, clicking and typing. After you allow it, the gateway runs the waiting call once, and the agent continues its original task with the result. Every later call of that tool runs without a card; nothing inside the tool asks again. The permission doesn't spread to another tool or another agent. **Do not allow** runs nothing ("Access was not granted. Nothing was run."), and the agent won't repeat the same request unless you ask for something new.
- **Editing and revoking.** The agent editor has a **Tool permissions** section. Allowed permissions are listed by their plain names. Each row shows the tool, target, state and the original confirmation. A permission shows **Allowed** only after every open session of the agent has applied the saved permissions. Until then it shows **Applying**. With no session open it shows **Saved** and applies when the next session opens. **Not confirmed** means the gateway can't confirm that the sessions applied it. The other states are **Revoked**, **Target needs confirmation** and **No access**. The line under the title tells the same thing for the whole list, for example "Saved as policy revision {revision}. Waiting for the open sessions to apply it." Turning a row's switch off revokes it at once. The change reaches open sessions without a new session, so the next call asks again in the inbox. **Edit scope** changes only the target scope, never what the tool may do; narrowing applies at once. Widening one sends a new request to the inbox ("Approve the added scope"), and only the current scope applies until you allow it. **Revoke access** removes one permission. If an operation is running, the gateway asks it to stop and shows "Access revoked. Stopping the running operation." until the stop is confirmed; it can't undo what already happened. **Revoke all tool access** revokes every permission of the agent and blocks new requests. Collaboration requests that wait for one of its tool cards end too. While access is blocked, the agent's new requests are refused and no card appears. To use tools again, add a tool with **Search permissions**; old permissions don't come back.
- **Adding from search.** The **Search permissions** box lists nothing while it's empty. Type a word such as browser, web or file, and the matching tools appear, one row per tool. **Add** gives the whole tool at once. It's your own action, so no inbox card appears. A tool the agent already has shows the state of its permission, for example **Allowed** or **Applying**. The search offers the seven tools above plus **Close session** and **Archive session**. No other tool can be added.
- **Session tools.** With **Close session** or **Archive session** the agent closes or archives only session threads it created itself. Its own session and every other session are refused. The engine (OMO 5.1.188) no longer has the four thread link tools (`thread_bind`, `thread_unbind`, `thread_rebind`, `thread_bindings`), so they can't be allowed.
- **Web tools.** A **Web search** or **Web page fetch** permission that names no site covers every public site. Local names (`localhost`, `.local`, `.internal`), the gateway itself and loopback, private or reserved addresses are always refused, whatever the permission says.
- **No second confirmation inside a tool.** A tool permission is the approval for what the agent does with that tool, including clicks, typing and posting in the browser. Make sure you want the agent to use the tool that way before you allow it. Revoke the permission in the agent editor to stop it. Until the update, the web editor is locked, so you can't revoke it there. For now, tap **Manage access** on the allowed card in the Android app and revoke it there.
- **Existing agents.** Agents made before tool permissions keep their own tools: knowledge folder read and write, conversation history search, and web search when their web research setting is on. They can get new permissions the same way as other agents. Each one gets a **Confirm existing permissions** card in the inbox. The card lists each existing scope with its own **Allow** and **Do not allow**. Choose one for every item, then press **Apply choices**. The agent switches to the new model at its next idle point, so a running turn finishes with its old scope. Without an answer nothing changes. Until you answer the card, **Revoke all tool access** removes the permissions the agent got later and blocks its new requests, but the agent keeps these old tools. If you delete the card from the inbox, a new one appears the next time a session of that agent opens. The **Web research (web_search, webfetch)** switch no longer grants anything by itself.
- **Aside tabs.** An agent with **Aside browser control** lists the tabs open in Aside by itself and picks the one it needs; you don't choose the tab. Tabs that show the gateway, a local or internal address, or a sign-in, password or security page are never listed, and the agent can't open or move a tab to them. The agent moves and closes only the work tabs it opened; it never moves or closes your own tabs. For its own work, it opens background tabs and closes them when it's done.
- **Code and commands.** Shell commands and code execution aren't among the tools an agent can ask for or you can add, so the editor shows them as prohibited. Where they run for an agent anyway, for example a script of an allowed skill, they run confined. They can't reach the network, browser profiles, the gateway or its settings, and they see only their own work folder. Every file or web call inside them is checked again against the agent's permissions.
- **Where you can answer.** Answer tool requests on the web screen opened directly at the gateway address. The Android app can answer them too (see 4.3). An older app shows "Review this access request on the web".
- **Requirements.** This needs the gateway release that contains it and the OMO 5.1.188 engine with zigmini's changes that release installs. An update to an engine without this support is refused before that engine is activated, and the gateway keeps the previous engine.

### 2.12 Agent rules

The gateway adds the common rules of the package and this installation's `~/.zigmini/rules.md` to every main and work session. A change to `rules.md` applies from the next new session. To apply it to main right away, click **New session**.

Replacing a common rule item: each item in the common rules file has a fixed id in a comment (for example `<!--id:f2468e-->`). The id is set once when the item is made and stays the same when its text changes. The item numbers are only a reading order, not a priority. To replace a whole common item, put `<!--replaces:<id>-->` inside an item of `rules.md`. The gateway then leaves out that common item and uses your item. An item without `replaces` is a new rule and goes after the common rules, as before; `rules.md` still wins on a conflict. If an id no longer exists in the common rules (for example after an update), the item is added as a new rule and `zigmini doctor` shows a warning.

- `zigmini rules`: lists the common items with number, id and first line.
- `zigmini rules check`: shows each `rules.md` item as "replaces common N", "new rule" or "unknown id" (exit code 1 when an unknown id exists).

### 2.13 Agent collaboration

**Coming in an update:** new collaboration requests can't be sent in this version. Requests already received are still handled to the end. The rest of this section describes the feature as it works when it's open.

Zig can hand a request to an agent, and an agent can ask another agent a question. Each request has its own record, and the reply comes back to the conversation that asked.

The collaboration tools themselves need no **Tool access request**; every other tool still needs your grant. A blocked agent gets none of them.

```zigmini-diagram
{"version":1,"title":"A collaboration request","nodes":[{"id":"asker","label":"Asking conversation (Zig or an agent)"},{"id":"gateway","label":"Gateway request record"},{"id":"agent","label":"Receiving agent"},{"id":"inbox","label":"Inbox (your answer)"},{"id":"resume","label":"Receiving agent continues once"},{"id":"reply","label":"Reply to the asking conversation"}],"edges":[{"from":"asker","to":"gateway"},{"from":"gateway","to":"agent"},{"from":"agent","to":"inbox"},{"from":"inbox","to":"resume"},{"from":"agent","to":"reply"},{"from":"resume","to":"reply"}]}
```

- **Who may ask whom.** In the agent editor, **Collaboration** > **Agents it may ask** lists the agents this agent may send requests to. The permission goes one way, and the list is empty by default. Zig may ask any agent that isn't archived. An agent may only ask questions; it can't hand out tasks.
- **Cards in the chat.** Both conversations show a card: **Collaboration request sent** in the asking one and **Collaboration request received** in the other. The card shows **From**, **To**, the kind (**Task** or **Question**), the text, the state and, when it ends, the **Result** with its **Files**. An open page updates the card as the state and result change, without a reload.
- **States.** **Queued**, **Running**, **Waiting for another agent**, **Waiting for your answer**, **Preparing the result**, **Completed**, **Failed**, **Interrupted**, **Cancel requested**, **Cancelled**, **Delivery unconfirmed** and **Definition changed**. A request counts as **Completed** only when the agent submitted an explicit result; an agent that stops without one leaves the request **Interrupted**, and nothing runs it again.
- **Your turn comes first.** A request never interrupts a turn you started. It waits and runs after your turn ends.
- **Questions to you.** When an agent asks you a question while working on a request, only that request (and requests it started) waits as **Waiting for your answer**. Other requests keep running. Answer in the inbox; the request continues once with your answer. A **Tool access request** card the agent asks for while working on a request pauses only that request (and requests it started) as **Waiting for your answer** in the same way, and the request continues once after you answer. After the other agent replies to a request you started, a tool call that needs permission in the agent's next run also shows a **Tool access request** card, marked **Request from a collaboration you started**. Allowing it runs that call once, and the agent continues once.
- **Result files.** The agent saves files to `outputs/` and lists them in its result. The gateway seals a copy, so later edits in `outputs/` don't change the result. A file the agent received this way appears in its knowledge files as **Collaboration copy**; deleting it removes only that copy.
- **File read review.** When an agent reads a shared file, the gateway runs the security check on the part it asked for. If the check flags something, the read is held. A PDF page with no text layer can't be checked automatically, so it's held too. The inbox then shows a **File read review** card with **Reading agent**, **File**, **Requested part** and **Security check**. That last row lists only the finding kinds and their counts (for example, **Token / API key: 1**). The flagged values themselves never appear. For an unchecked page, the card asks you to look at it yourself first. **Allow this read** sends that part to the agent once. **Do not allow** sends nothing. If the gateway doesn't accept this browser as the owner, or can't be reached, the card says so. Nothing is processed in the first case, and in the second you should check the latest state. If the hold changed meanwhile, the card loads the latest state; check it and answer again.
- **Cancel and recheck.** **Cancel request** stops a request and the requests it started. A running request shows **Cancel requested** until the agent has stopped, then **Cancelled**. **Delivery unconfirmed** means the gateway can't tell whether the agent received the request (for example after a restart); it is never sent again on its own. **Recheck** reads the states again. Pressing **Stop** in an agent conversation while it works on a collaboration request cancels that request and the requests it started, just like **Cancel request**.
- **Stop in an agent conversation.** **Stop** ends the running turn and everything the agent's session runs in the background, even when the agent is idle. Requests the agent was working on, or that wait for your answer on one of its cards, end too, and each requester gets its one final reply. The Stop stands until you send your next message in that conversation. Until then, new requests for the agent stay **Queued** and don't start a turn. Your next message lifts the Stop, and queued requests run after your turn.
- **Ending without a result.** When a request ends as **Cancelled**, **Interrupted** (including a missing result) or **Definition changed**, the asking conversation still gets one final reply. That reply carries the state and the reason, but no text and no files. Nothing is delivered, and nothing runs again. If the asking request is itself finished or being cancelled, it gets no reply.
- **Asking again.** Only Zig can ask again, and only from the conversation that sent the first request. Zig sends a new request with `retryOf` set to the first request's id. That works when the first request ended in any final state except **Completed**: **Failed**, **Cancelled**, **Interrupted** or **Definition changed**. The same request sent again without `retryOf` is refused. Agents can't ask again this way.
- **Owner sign-in.** **Cancel request** and **Download** work only from the web page on this Mac or from an approved device. The page proves it is yours with the same owner check as agent tool permissions. If the check fails, the card says so, and nothing is cancelled or downloaded.
- **Deleting an agent.** An agent that still has open collaboration requests can't be deleted; cancel them or let them finish first.
- **Cost and limits.** Each request runs the receiving agent's model, so it costs like a normal turn. Agents may ask the same thing twice; the gateway doesn't merge similar requests. Results are what the agent submitted, not a checked answer.
- **Android.** The app doesn't show collaboration cards. Instead, its chat shows one system line for each collaboration message, such as "Sent a collaboration request: …", "Received the collaboration result: …" or "The collaboration request ended without a result: …". These lines don't send phone notifications.

## 3. Keyboard shortcuts

| Key | Where | What it does |
| --- | --- | --- |
| Ctrl+E | Anywhere | Opens or closes the event panel. |
| Ctrl+C | Anywhere, with no text selected | Opens or closes the inbox. With text selected, it copies as usual. |
| Enter | Input box | Sends the message. Not during IME composition. |
| Shift+Enter | Input box | New line. |
| Cmd+Enter, Ctrl+Enter | Input box | Ultra send. |
| Option+Enter, Alt+Enter | Input box | Swarm send. |
| Esc | Open radial skill buttons | Closes them and sends nothing. |
| Esc | Input box | Cancels the wake word auto send. |
| ArrowUp | Input box, first line | Recalls an earlier sent message. |
| ArrowDown | Input box, last line, while recalling | Goes to a newer message or back to your draft. |
| ArrowUp / ArrowDown | Slash menu | Moves through items. |
| Tab, Enter | Slash menu | Puts the highlighted item in the input box. A key that confirms IME composition doesn't select or send; press Enter or Tab separately afterward. |
| Esc | Slash menu | Closes the menu. |
| ArrowUp / ArrowDown | @ file menu | Moves through items. |
| Enter, Tab | @ file menu | Picks the highlighted item. |
| Esc | @ file menu | Closes the menu. |
| Enter, Space | Send button | Opens the radial skill buttons. |
| Arrow keys, Tab | Open radial skill buttons | Moves between Plain, Swarm and Ultra. |
| Enter, Space | Diagram | Selects the focused item. |
| Esc | Diagram | Clears the selection. |
| Esc | Guided tour | Ends the tour. In the nickname field, it closes the field without changing the name. |
| Enter, Space | Last sent strip | Expands or collapses it. |
| Delete, Backspace | Reference tag | Removes the reference. |
| Enter, Space | Work slot in work status | Opens the work's conversation. |
| Esc | A work's conversation | Closes it and goes back to the work status drawing. |
| Esc | Work status view (phone width) | Returns to chat. |
| Esc | Inbox | Closes the inbox. |
| Tab, Shift+Tab | Inbox | Focus cycles inside the inbox. |
| Esc | Settings | Closes settings. |
| Tab, Shift+Tab | Settings | Focus cycles inside settings. |
| Esc | Manual | Closes the manual and returns to settings. |
| Tab, Shift+Tab | Manual | Focus cycles inside the manual. |
| Enter | Nickname or default agent name field | Saves. |
| Esc | Nickname or default agent name field | Closes without change. |
| Esc | Default agent icon editor | Closes without change. |

Ctrl shortcuts do nothing with Cmd, Alt or Shift held. They match by key position, so a Korean layout works too.

## 4. Android app

### 4.1 Connections

On a phone, the four menus are at the bottom of the screen. On an unfolded phone or a tablet, the same menus are on the left.

| Menu | What it opens |
| --- | --- |
| Chat | The chat with Zig. |
| Inbox | The questions that wait for you. The menu shows how many. |
| Work | The AI subscription usage and the work status screen. |
| More | Gateway, Model accounts, Language and notifications, Security and verification, Spoken replies, Low-spec mode, Preferred hand, Manual and App version. |

- The bottom menu slides down while the keyboard is open and comes back up after it. A floating keyboard takes no room, so the menu stays then.
- On a wide screen, the usage and the work status show beside the chat and the inbox. Tap the fold button at the end of the usage's title row to turn that column into a narrow strip with two numbers, so the chat gets wider. Tap a number to open the column at that part. The app remembers your choice on this device.
- The connection state is at the top right of the chat. Tap it to open **More > Gateway**. Long press it to open the app version dialog.

**More > Gateway** manages the registered gateways. The gateway version and the voice state are here too.

- Tap a gateway's name to switch to it. The one in use shows "In use".
- **Delete**, then **Confirm delete**, removes the gateway from the phone.

Choose the theme in **More > Language and notifications**: **Light**, **Dark** or **Follow the device**. Turn on **Low-spec mode** in **More** to replace the moving waves and the glass look with plain buttons. Both choices belong to this phone only, and they stay when you switch gateways. Parts that open and close glide in the app too. They change at once with low-spec mode, or when Android's animations are off.

### 4.2 Device registration

First pick **External access** in web settings (2.8).

1. Click **Create** under **Download the app** in web settings. Scan the QR with the phone camera and install the app. With **Home Wi-Fi only**, the phone downloads the app from GitHub, so it needs an internet connection.
2. Open the app. The first screen shows "Enroll this device".
3. Click **Create** under **Device enrollment** in web settings. In the app, tap **Enroll with a QR code** and scan that QR.

If the phone can't scan the QR, register with a text instead.

1. Under **Device enrollment** in web settings, click **Create**, then **Copy the enrollment text** beside the QR.
2. Send the text to your phone. Don't show it to anyone else: it can enroll a phone.
3. On the app's first screen, put the text in the **Paste the enrollment text** field and tap **Enroll**. You can leave the address empty.

Like the QR, the text works once, for 10 minutes. In an older app, the field is called **Paste the enrollment token**.

**Waiting for the computer (Home Wi-Fi only).** After the scan or the text, the app shows a number and the time left. Look at the computer. If it shows the same number, click **Allow** there. The chat then opens. **Cancel** or the Back button ends the waiting. A phone that is connected to a gateway stays connected to it. If the request is denied or ends, the app says so.

**Register again for Home Wi-Fi only.** With **Home Wi-Fi only**, the computer takes encrypted connections only. Two kinds of phones can't connect until you register them again:

- Phones that you registered with **Home Wi-Fi only** before version 3.3.0-beta.
- Phones that you registered with Tailscale or your own domain, if you change to **Home Wi-Fi only** later.

The web list marks such a phone **Enroll again**. The app on the phone says "Cannot connect to this gateway".

1. Update the app. Click **Create** under **Download the app** in web settings and scan the QR with the phone camera.
2. Open the app and tap **Enroll this device again**.
3. Click **Create** under **Device enrollment** in web settings. In the app, tap **Enroll with a QR code** and scan that QR.

The old registration stays until the new one is complete. It is removed when the phone first uses the new one. The app's settings and its other gateways stay.

The app shows this button whenever it can't reach the gateway, also when the computer is only switched off. In that case go back and tap **Try again** later. Nothing is deleted.

As long as you use Tailscale or your own domain, you do nothing.

### 4.3 Inbox

Open it from **Inbox** in the bottom menu. The top shows counts for "Need a check" and "Delivering". Required questions carry a **Required** tag. You must answer all required questions before you can send.

- Pick an answer and send it.
- **Delete** removes the item after a confirm step. For a question still waiting, the button reads **Cancel the question and delete**.
- **Show the original** jumps to the question card in chat.
- When a work waits on a required question and main sends it a new instruction, the work handles the new instruction at once. The question stays in the inbox, and the step that depends on it waits for your answer. After the instruction, the work rests until you answer, even if it has a goal (automatic continuation).
- While disconnected, the list is the last one received. Answers can be sent after reconnecting.

A message held by the security check shows at the top as a **Security check result** card. Choose **Send and remember** or **Cancel this send**.

Tool access requests from agents (see Tool permissions in 2.11) appear here as **Tool access request** cards with **Allow this tool** and **Do not allow**. Like the web card, it names the tool only. The cards use the same plain tool names as the web, for example **Aside browser control**. The **Confirm existing tool access** card lists each item with its own **Allow** and **Do not allow**. Choose one for every item, then tap **Send choices**. **Manage access** opens that permission, and **Revoke access** removes it. The app has no full agent editor; use the web for editing scopes. An app that doesn't support these cards shows "Review this access request on the web".

### 4.4 Work status screen

Open it from **Work** in the bottom menu. The AI subscription usage is at the top, and the work status screen is below it.

The usage shows a percentage, a bar and the time until the limit resets for each signed-in account. **Used** and **Left** switch what the numbers mean. The mark on a bar shows where it would stand now if you used the limit evenly. If an account has a 5-hour limit, its row stands above the weekly one. **Details** shows every limit of each account. The accounts have the same numbers as on the **Model accounts** screen. You change their order in the web settings on the computer, and the app follows at once. An older gateway doesn't send this, and then the usage isn't there.

A one-line picker shows right below the usage. It names the gateway you're using and its connection: "Connected", "Connecting…" or "Disconnected". Tap it to open the list of your gateways, then tap another one to switch to it. A long list scrolls on its own. To keep the gateway you have, tap outside the list or go back. With two or more gateways, the screen that says a gateway can't be reached has the same picker.

Below the picker you see what the computer of that gateway uses. Open the list to see the same for every gateway, so you can tell which computer is busy. A bar shows how much of the whole is in use.

- **CPU:** the use of all cores together.
- **RAM:** what is in use and what there is, for example 15.6/24GB.
- **Disk:** what is in use and what there is on the disk that holds zigmini.
- **Engine:** how much of the computer's RAM the agent engine of that gateway uses. The RAM value already includes it.

The app reads the values every 15 seconds, and only while you look at Work status. A value it couldn't read shows as "-". For example, the CPU shows "-" for the first 15 seconds after a gateway starts. If you see "Update it to see these" instead, update that gateway. If you see "Can't connect", check that the computer is on. The numbers can differ a little from Activity Monitor, Finder and Task Manager, because those count in another way.

Slot states include **In progress**, **Waiting for input**, **Waiting**, **Waiting for child tasks**, **Waiting on work**, **Stopped**, **Not responding**, **Broken**, **Done**, **Failed** and **Cancelled**. Section 2.7 says what **Waiting**, **Waiting on work**, **Stopped** and **Not responding** mean. Long press a slot to see why.

- Tap a slot to open that work's conversation, whatever state the work is in. See [Talk to a work in the app](#talk-to-a-work-in-the-app).
- To clear a **Done** or **Cancelled** slot, long press it and tap **Empty the slot**. The work's conversation and its details have the same button. A **Broken** or **Failed** slot can't be cleared. A **Failed** slot stays until the work moves on, as on the web.
- When a work breaks, the gateway opens a "Broken work" card in the inbox. It shows the work, the reason, the time and the evidence. Choose Cancel, Send a new instruction (with your text) or Keep waiting. Main gets your answer and does it.
- The gateway asks once per breakage. An unanswered card closes when the work moves again or ends. If the work breaks again after that, a new card asks.

- The work details show the state and its reason, the assigned model, when the work started, its last activity, the work ID and the newest reports. If the inbox holds a question about that work, **Handle it in the inbox** takes you to it.
- Each work slot shows the assigned model (model id and thinking level), or "No record" for a work that started before the gateway kept model records. A second line, only when there is one, shows "now" with the model the work session moved to and "sub" with the models of its running sub-tasks, as on the web.
- The heavy command tag shows on a work slot and under Zig, as on the web. Long press it to see the slots, the command, when it started, the expected end or start and the queue position. See [Heavy slots](#heavy-slots).
- Long press a slot to show the work's name and, under "Assigned model", the assigned model and the "now" and "sub" models.
- **Copy ID** in that bubble copies the work ID. The work details have a copy button too.
- An older gateway can't show a work's conversation. Then a tap opens the work details, and a tap on a **Done** or **Cancelled** slot clears it.

#### Talk to a work in the app

1. Tap a slot. On a phone the conversation fills the screen. On an unfolded phone or a tablet, the work's details stand at its right.
2. Read it. Scroll up for older messages. Tap a tool line to see all that came out.
3. Write in **Write to this work** and tap **Send**, the button with the arrow. **Picture** attaches up to four pictures.

- On a phone, the button at the top right of the conversation opens the work details. **Stop the whole work** is there, and it asks once before it stops the work.
- **Stop this answer**, **Reopen** and the questions of the work do the same as on the web. See [Talk to a work directly](#talk-to-a-work-directly).
- Back or the arrow at the top left leads to the work status screen. Another menu closes the conversation too. A message you haven't sent stays there until you close the app.
- The to-do list of a work (**Todo**) is on the web only.

### 4.5 Update and download

- New gateway version: a notice bar shows. On an npm install it has an **Update** button that asks for confirmation. If inbox questions are waiting, the button is disabled and **Open the inbox** shows. ✕ hides the bar until the next connection.
- New app version: tap **Download** in the **New app version** row to get the APK in the browser. The phone must allow installs from unknown sources. With **Home Wi-Fi only**, the app comes from GitHub, so the phone needs an internet connection.

### 4.6 Notifications

- Each registered gateway has its own notification connection.
- Open web settings to choose the app notification level. In the app, choose it in **More > Language and notifications**.
- **Inbox notifications only** is the default. Your phone tells you about every inbox card that waits for your answer: questions, security checks, permission to run a command or use a tool, new scheduled runs and broken works.
- An inbox notification shows only the card's title and a short description. For a security check that's the repository and how many values of each kind were found. You see the values and the command only in the inbox.
- Tap an inbox notification to open that card in the inbox.
- **All reply notifications** includes confirmation notifications and each completed main/work agent reply. User messages and streaming fragments do not alert.
- Both screens edit the same saved gateway value. The app edits only its active gateway. Changing the value does not replay old replies.
- If saving fails, the last confirmed choice stays selected. Retry reloads the saved value. Select the desired choice after reloading.
- Scheduled run notices and explicit notifications (`/api/notify`) are independent of this choice. The existing visible-web rule for confirmation notifications still applies.
- Reply notification taps open chat on the sending gateway. Replayed delivery of the same reply does not alert again.
- Notifications vibrate with no sound.
- Tapping a notification switches to the gateway that sent it.
- The keep connected notification lists each gateway's state. If it says "authentication refused, enroll again", register the phone again.

### 4.7 Copying messages and references

- Long press text on any screen to select it, and the selection is copied right away. This works in the chat, the memo, the inbox, the work status and **More**. Below Android 13, a "Copied" toast shows.
- In places where you type, such as the memo or the input box, the phone's own menu with Paste still opens after the copy. To paste something you copied earlier, long press a spot without letters. A long press on a word copies that word.
- The names of buttons, API key and sign-in code fields, and text you select with **Select all** aren't auto copied.
- Code blocks and quotes in an answer have a **Copy** button under them. It copies only that block.
- Swipe a message left to attach it as a reference. Up to 4 references.
- Swipe a message right to bookmark it. That works on your messages and on the agent's, and also on its short **Note** before longer work. If you've moved a table sideways, the swipe moves the table back first: swipe again once it's at its start, or swipe elsewhere on the message. There's one bookmark, the same as on the web. Swipe another message and it moves there. To remove it, swipe the marked message right again or tap its bookmark icon.
- The memo's **Copy** button copies the memo text.

### 4.8 Voice

- Tap **Tap to talk** and speak. Tap again to send. **Cancel** discards the recording.
- **Spoken replies** in **More** turns spoken answers on or off. It's hidden while the gateway's voice feature is off.
- Install voice and turn it on or off from the Mac's web screen.

### 4.9 Manual button

**More > Manual** opens this document. See 2.10, Viewing the manual.

### 4.10 Mac files

Type `@` in the input field to open **Files on this gateway Mac**, or open it from the clip button's menu. This sheet lists files on the gateway Mac, not on your phone. It's separate from the phone image picker, which works as before. Only a registered phone can open it. The formats, limits and rules are the same as on the web; see "Files on this Mac" in 2.3. **Save original** on a sent file saves the original to the phone.

If you revoke a phone's registration on the Mac, that phone immediately loses listing, selecting, status, download and send. Files already sent stay readable by their conversation until they're revoked.

### 4.11 Model accounts

Open **More > Model accounts**. It shows the same accounts as the web. **Read again** shows when the accounts couldn't be read. When no account is signed in, "Model accounts" in **More** says **Sign in to a model account** under its name; when one needs a new sign-in it says **Sign in again: <names>**. The chat header shows no sign-in notice.

On the phone you can view the accounts, sign in, sign in again, cancel your own sign-in, pin or unpin an account, test an account, and remove an account.

To sign in to Claude on the phone:

1. Tap **Sign in** in the Claude row. When there's already an account, it says **Add account**.
2. Tap **Open the sign-in page**. Sign in and approve in the browser.
3. Copy the code the page shows, paste it into the field in the app and tap **Send**.

ChatGPT works the same way, but you paste the last address the browser opened instead of a code. On the Free or Go plan, also tap **Sign in once more** when it shows up under the account. For an API key, unfold **Other providers**, tap **Enter key**, paste the key and tap **Save key**.

Pin an account to make the engine use it first:

1. Find the account's row. Accounts of other providers are under **Other providers**.
2. Tap **Pin**. The row shows **Pinned**, and the button changes to **Unpin**.
3. To let the engine choose again, tap **Unpin**.

Each provider has at most one pinned account, so pinning one account unpins the other. The pin is the same one the web and the terminal (`/claude-account pin`, `/gpt-account pin`, `/account <provider> pin`) set. An account that an environment variable defines has no pin button. If the engine refuses, the screen shows the engine's reason. For Claude and Cursor, a pinned account named in the engine settings wins over this pin.

Test an account to see whether it answers:

1. Find the account's row. The button is on the same accounts as on the web.
2. Tap **Test (uses one short request)**. The engine sends one short request with that account, and this uses a little of its allowance. While the test runs, the row says **Testing…** and you can't press the other account buttons.
3. Read the line under the buttons. "Test of <name>: ok" means that the account answered. After "failed" you see the reason, for example "failed · timeout" when no answer came within a minute. An account that says **Needs sign-in** can't be tested before you sign in again.

A test runs only when you tap the button, for one account at a time. The result goes away when you leave the screen. With a gateway that can't test from the phone yet, the button isn't there.

Remove an account you no longer use:

1. Find the account's row and tap **Remove**. A question opens under the buttons. Nothing is removed yet.
2. Read the question. The sign-in leaves the engine's agent folder, so OMO in the terminal that uses the same folder loses it, too. For the last usable account it also says that zigmini can't answer until you sign in again.
3. Tap **Remove** in the question to remove the account, or **Keep** to go back.

Then you see "<name> was removed." If the account couldn't be removed, the reason stands in its place and the app reads the list again. If you're signing in to that account again on this phone at the time, the app cancels that sign-in first. Leaving the screen closes the question. An account that an environment variable defines has no **Remove**, and with a gateway that can't remove from the phone yet, the button isn't there.

The limits are shown as help lines on the screen:

- **Change the order or remove an API key on the computer**.
- API keys are accepted from a phone over Tailscale or your own domain. With **Home Wi-Fi only**, enter the key on the computer.
- Methods that need the computer's browser show **This method works only on the computer**. Device code sign-in shows **Device code sign-in is planned**.

A gateway that's older than the app has no accounts screen; the app then hides it.

### 4.12 Chat screen

- Tap the model name at the top left to change the model. Tap the thinking level right beside it, for example **High**, to change how long it thinks. You see it only when the current model has levels to choose from. **New session** next to it starts a new session.
- **Memo** opens and closes the memo.
- The clip button opens a menu: photos from the phone, files of the computer, a reference to a message, and skills and commands. You can also type `@` or `/`. The menu also says how to bookmark a message with a swipe.
- Press the arrow button, and it turns into **Plain**, with **Swarm** and **Ultra** around it. These are the radial skill buttons. Press one of the three to send. Two quick presses on the arrow button are a plain send.
- Press anywhere else, or go back, and the buttons close without sending. Your text and the keyboard stay.
- **Stop** shows only while the agent works, and stops the running work. It works while the radial skill buttons are open, too.
- **Ultra** is Ultra send and **Swarm** is Swarm send. Long press one to see what it does. When neither can be used, the arrow button sends at once. See 2.2 for details.
- ▲ goes to your previous message and ▼ to the next one. Tap ▼ twice to go to the bottom.
- While there's a bookmark, a bookmark button shows above ▲. It takes you back to the marked message, and new messages leave you there.
- Tap a web address in the chat to open it in the phone's browser.
- A thin line with the date in the middle stands above the first message of each day, as on the web.

If you hold the phone in your left hand, pick **Left hand** at **Preferred hand** in **More**. The buttons move at once.

- The row under the input box becomes its mirror image. From the left it holds send, stop, the microphone, the clip and the memo. The clip's menu opens from the right edge of the clip.
- The radial skill buttons open up and to the right from the arrow button at the bottom left. The ▲▼ buttons stand at the bottom left.
- The text, the message bubbles and the other screens stay as they are.
- The right hand is the default. Your choice belongs to this phone only, and it stays when you switch gateways. The web page has no such setting.

## 5. Common

### 5.1 Giving work to Zig

Tell Zig the work in chat. When Zig hands work out, a slot appears in the work status screen. Click the slot, or tap it in the app, to talk to that work directly. When the work is completed or cancelled, clear its slot with **Empty the slot** in its details. In the app you can also long press the slot to find that button. A failed slot stays until the work moves on.

To start a work at set times on its own, see **Scheduled runs** under 2.8 Settings in this manual.

A work's own engine notices, like "this background command has run for 10 minutes", stay in that work's record. They don't show up as notice lines in your chat. If you want them, ask Zig about the work and Zig reads its record. Zig's own notices and the gateway's notices (for example `/version`) still show in the chat.

### 5.2 Questions and approvals

1. Zig or a work asks you a question or requests approval.
2. The question shows both as a chat card and in the inbox. The app sends a "Confirmation requests" notification.
3. You answer in either place.
4. The gateway delivers the answer to whoever asked.

The conversation may keep going while a question waits. If you can't tell whether an answer arrived, send the same answer again; it's handled only once. If the question changed, use **Check the latest content** and answer again.

### 5.3 How to update

- Web: click **Update** in settings (2.8).
- The computer's terminal (PowerShell on Windows): run `zigmini update`. For a given version, run `zigmini update <version>`.

If main is using a tool when you update, main goes on with that work on the new version. Until the answer is there, main shows as answering, and you can stop it. A message you send in the meantime waits until the tool has ended, about two minutes at most. It stays in the chat, and a gray line says why it waits. Main reads it after what it's writing. **Stop** ends only the older work, so main still answers the message that waits.

A new version can replace something that main's memories or your rule files still tell main to do. After such an update, once main has given its first answer, the gateway looks for those sentences. If it finds some, main corrects its own memories and tells you in a sentence or two. Main doesn't change a rule file (`~/.zigmini/rules.md`, `~/.omo/agent/AGENTS.md`) without asking: one inbox card shows each sentence before and after the change. If you say no, the file stays as it is and main doesn't ask again. This happens once for each replaced feature. A new installation doesn't get it.

### 5.4 Common problems

| Problem | Fix |
| --- | --- |
| The agent does not answer, or "Model accounts" shows **Needs a new sign-in**. | Sign in under "Model accounts" in settings (2.8). In the phone app, use "Model accounts" (4.11). |
| A schema notice shows in the header. | The agent engine uses a newer data format than the gateway. Follow the notice text. |
| The connection dropped. | On the computer, check with `zigmini status`. Run `zigmini doctor`, and `zigmini doctor --fix` to restart only what's broken. |
| The update button is disabled. | Inbox questions are waiting. Click **Open the inbox** and answer them first. |
| The gateway won't start and says consent is missing. | Run `zigmini consent` in the computer's terminal. |
| The app can't connect. | Check **External access** in web settings. Without a choice, the phone can't connect. If the app shows "authentication refused, enroll again", or the web list marks the phone **Enroll again**, register the phone again (4.2). |
| The app says the computer is not the one the phone was enrolled with. | If you installed zigmini anew on that computer, register the phone again. |
| The app says "This is not a Zigmini device enrollment QR code." | Update the app, then scan the QR again. |
| The app says the enrollment request was denied or has ended. | Make a new QR code on the computer, scan it and click **Allow** on the computer. |
| A Mac file shows **Mac access denied**. | macOS privacy protection is blocking the gateway from that location. Allow it yourself in System Settings > Privacy & Security, under Files and Folders or Full Disk Access. zigmini never changes System Settings. |

### 5.5 Aside browser, recommended

To hand over jobs on the web (opening sites, reading them, pressing buttons, filling in text), we recommend installing Aside on the Mac that runs zigmini. Aside is a browser that people and agents use together. You don't have to install it.

| | With Aside | Without Aside |
| --- | --- | --- |
| The browser zigmini uses | It turns to Aside first. | It uses the BrowserSkill extension. If that doesn't work either, it starts a separate Chrome that you don't see. |
| Sites you're signed in to | It can work on the sites you're signed in to in Aside. | The separate Chrome doesn't have your sign-ins. |

Either way, zigmini is told to use only the tabs it opened and to close them when it's done. It leaves your own tabs alone.

Here's how to install and use it.

1. On the Mac that runs zigmini, open [aside.com/download](https://aside.com/download). Download **Aside for macOS ARM64**.
2. Open the file and drag Aside into the Applications folder. Open Aside.
3. Create an Aside account or sign in. You start on the free plan (Free).
4. Open **Settings > Developers** in Aside and install the CLI. zigmini uses this CLI to give Aside its jobs.
5. If a site you want zigmini to use needs a sign-in, sign in to that site in Aside.
6. Ask for the job in the zigmini chat. Example: "Open example.com with Aside and tell me what it says."

Good to know:

- Aside runs on macOS 15 or later, Windows 10 (22H2 or later) and Windows 11. It doesn't run on an older macOS. There's no installer for Linux.
- The free plan has a weekly limit. See [aside.com/pricing](https://aside.com/pricing) for the plans.
- **Caution:** when you ask for something that's hard to undo (posting, sending messages, paying, deleting), add "ask me before you do it". On sites you're signed in to in Aside, zigmini works with your account.

## 6. CLI

Main commands for the computer's terminal (PowerShell on Windows):

- `zigmini setup`: installs. `zigmini setup --access <choice>` sets how the phone connects: `tailscale`, `lan` or `domain`.
- `zigmini start`: starts the gateway and the bridge.
- `zigmini stop`: stops the gateway and the bridge. Running work stops too. `zigmini stop --uninstall` also removes the automatic start registration.
- `zigmini restart [gateway|bridge]`: restarts.
- `zigmini status`: shows status.
- `zigmini doctor [--fix]`: checks everything.
- `zigmini pair [--apk]`: shows the phone registration QR or the app download QR. With **Home Wi-Fi only**, it then waits for the phone and asks you to allow it (y/N). Without a terminal to ask in, allow the phone on the web page.
- `zigmini consent`: shows the permission notice and records consent.
- `zigmini update [version]`: updates. With `--force` it updates even while an answer is running.
- `zigmini scan [<repo>]`: checks a repository with the security baseline. Exit 0 clean, 1 findings, 2 error, 3 baseline missing, empty or out of date, 4 **Output check** is off.
- `zigmini merge-check --tested <commit>`: tells whether the tree to merge differs from the tested commit. Exit 0 no new test run needed (same, documentation or version values only), 1 code changed, 2 error, 3 conflict (resolve it, then do the same as for 1), 4 documentation that a test reads changed, 5 only tests that the full test does not run changed. For 4 and 5, run only the printed commands. See "Merge turn and merge notices" in the operator guide.
- `zigmini heavy <kind> -- <command>`: runs a heavy command in turn in a heavy slot (2.8).
- `zigmini rules [check]`: lists or checks the agent rules (2.12).
- `zigmini security import-baseline [--dry-run]`: adds an old plain-text list to the security baseline while the gateway runs.
- `zigmini rotate-main [--restart]`: moves the main conversation to a new session, like **New session**. Ask the operator first. See the operator guide.
- `zigmini rotate-main --force`: the same as Change anyway on the New session card. Ask the operator first.

For more commands and options, run `zigmini --help`.
