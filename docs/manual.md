English | [한국어](manual.ko.md)

# zigmini user manual

## 1. Introduction

zigmini is a personal AI agent gateway that runs on your Mac. You talk with the agent, give it work, and get notifications. The default agent is called "Zig". You can change that name in the profile. The name stays the same when you change the screen language.

zigmini has two surfaces.

| Surface | Description |
| --- | --- |
| Web screen | Open it in a browser on the Mac. It has chat, the inbox (확인함), work status and settings. |
| Android app | Use it on your phone. It has chat, the inbox, work status and notifications. Register the phone with the gateway first. |

## 2. Web screen

### 2.1 Layout

The web screen has three parts.

- Left sidebar: the default agent (main) conversation, the agent group with one conversation per agent, the work status area, your profile and the default agent profile. While an agent conversation is open, the profile shows that agent's name and icon instead. The "Engine" badge at the top shows the engine connection.
- Center chat: the header, the message list and the input box.
- Right panels: the inbox, settings and the event panel open here.

The header has these items. Labels are shown in Korean on screen.

Engine `5.1.51-zgw.4` adds **GPT-6.1 Terra** (`chatgpt-subscription/gpt-6.1-terra`)
to the model picker for a logged-in ChatGPT subscription. Terra Fast is not
available through that subscription. This addition does not change your selected
model or saved model profiles; an installed gateway needs an update to receive it.

| Item | What it does |
| --- | --- |
| Zig face button | Shows work status. At phone width it switches to the work status view. |
| Model picker | Shows this conversation's model. A dedicated model has "(designated model)" beside the locked picker, so the designation stays visible even when a long name is shortened. In main, a change sets the global model. In an agent conversation without a designated model, a change applies to that conversation only, and **Follow global model** drops that conversation's own choice so it follows the global model again. A pending switch is shown separately and applies after compaction on the next message. |
| New session | Starts a fresh agent session for this conversation. A confirmation comes first. The history on screen stays, and part of the recent conversation is handed to the new session. In an agent conversation whose definition changed, the button is highlighted and reads "Apply with new session". In main, when something holds the change, a "New session is held" card shows instead. It lists why it is held (for example "A turn is running" or "Subtasks are running"), when the change happens, what moves to the new session (part of the recent conversation, open works and decisions, an unfinished goal, unfinished todo items, subtasks that keep running) and what stops when the old session closes. Click Change anyway or Cancel. Change anyway schedules a forced change: a running turn finishes first, open confirmations or questions must close first, and the gateway waits up to 5 minutes for background work before it closes the old session. |
| 음성 켜짐 / 음성 꺼짐 (voice on/off) | Turns the gateway's voice servers on or off. With voice off, the mic, wake word, clap detection and spoken answers are unavailable. |
| 음성 설치 (install voice) | Shown only on an npm install without voice. It downloads and installs the voice servers. |
| 박수 감지 (clap detection) | Two claps turn wake word listening on or off. |
| 호출어 (wake word) | When it hears "Hey Zig", it writes down what you say into the input box. |
| 음성 답변 (spoken answers) | Reads answers aloud. |
| 확인함 (inbox) | Opens questions and approval requests waiting for you. The badge shows how many need you. |
| 이벤트 (events) | Opens the event panel. Its 지우기 button clears the events shown. |
| 설정 (settings) | Opens settings. |

Notice lines can also show up in the header.

- Schema notice: the agent engine's data format is newer than the gateway's.
- New version notice: click it to open the update area in settings.
- "세션 교체 중": a session switch is running. You can't send messages meanwhile.
- "Forced change scheduled": a forced change waits for the running turn to end.
- "Forced change: waiting for background work (until {time})": the forced change waits for background work. At that time the gateway closes the old session anyway.

The ▲ button beside the message list jumps to your previous message. The ▼ button jumps to your next one. Double-click ▼ to jump to the bottom.

### 2.2 Chat

1. Type a message in the input box.
2. Press Enter or click 전송 (send).

Shift+Enter starts a new line. Enter pressed during Korean IME composition doesn't send.

#### Seeing whether a message arrived

A message you send shows **Sending** until the gateway has stored it, which usually takes no time. If the connection breaks in between, the message stays and goes out when the connection is back: once each, in the order you wrote them. It also stays on that device when you reload the page or close the app.

| Label | Meaning | What to do |
| --- | --- | --- |
| Sending | The gateway hasn't stored it yet. | Wait. |
| Not delivered | The gateway didn't take it. | Use **Send again** or **Remove**. It never goes out by itself. |
| Delivery unknown | The gateway you're connected to now is an older version and can't confirm it. | Check whether the message is in the chat, then decide. |

Messages you send one after another reach the agent in that order. A message you send while the conversation is being summarized goes to the agent when the summary ends.

#### Ultra send and Swarm send

Once you type text, two more buttons show above the send button:

- **Ultra send** starts a new work that sets pass criteria and works until they are checked (skill `ultrawork`). Shortcut: Cmd+Enter or Ctrl+Enter.
- **Swarm send** starts a new work that splits the job and runs the parts at the same time (skill `mass-ulw`). Shortcut: Option+Enter or Alt+Enter.

A button doesn't make main run the skill. Main starts a new work with your text, and that work runs in the chosen way. Typing the skill command into the chat is different: main runs it itself. After the start, main tells you which work it started. That work's reports come like those of any other work. Both buttons use more tokens than a plain send. Your message shows the tag "Ultra" or "Swarm" with the button's icon, followed by the text you typed.

Esc hides the two buttons until the input box is empty again. The two shortcuts still work while they are hidden. They also don't show when the text starts with "/", while the slash menu or the @ file menu is open, while the session is being replaced, when the chat doesn't offer the skill, or in a registered agent's conversation. On a narrow web page they also stay away while the memo is open. If you press a shortcut and the chat doesn't offer the skill, nothing is sent and the chat says why. Voice auto send is always a plain send. No setting turns them on or off.

The Android app has the same two buttons, without shortcuts. With an older gateway, the app shows no buttons. An older app shows such a message without a tag.

While the agent works, the 중단 (stop) button shows. Click it to stop the running work.

#### Conversation summaries

Compaction summarizes older conversation content so the same session can continue. When a summary blocks your work, chat shows one start notice and one completion, cancellation or failure notice for that request. Background preparation alone does not add chat notices. Applying a prepared summary while the session is idle doesn't ask you to wait either, so it adds no chat notice. A manual summary keeps its start and terminal notices. Reconnecting replays the stored notices, not a new summary request.

No new setting is required. With `compaction.model` absent or set to `"auto"`, the engine selects an eligible summary model from the current session's provider. The selected model must fit the input. Existing explicit `provider/model` settings stay in effect. An explicit model from another provider sends the conversation being summarized to that provider. The engine does not silently replace an invalid or unavailable explicit model. Existing global, trusted-project and runtime setting precedence stays in effect.

Your requests are kept word for word. The gateway marks each message you send (and each instruction main sends to a work) as an original, and the engine puts those originals in a fixed block before every summary. The summary model only summarizes the rest; it never rewrites your requests, and a later instruction is added after the earlier ones instead of replacing them. Conversations started before this change begin with an empty block, and their earlier summary text stays as it was.

If the summary model fails (empty answer, abnormal stop, timeout, cut stream or too much input), the engine applies a plain shortened checkpoint instead: it keeps your original requests and the newest messages and drops older detail. It does not send the same large summary request again for the same failure. If the cause is a login, usage limit, permission or refusal problem, the engine keeps the previous working context and stops. The notice tells you what to do: check the model setting, log in to the summary provider again, wait for the usage limit to recover, or check account and organization permissions. Then explicitly continue or retry. The gateway does not resend the previous input or start a new session. A cancellation is separate from a failure. A successful summary is not a guarantee that every detail survives; check critical requirements when you continue.

To summarize on demand, send `/compact` in a gateway chat (main or another web or app chat). The gateway asks the engine to summarize that chat's session right away, and the text never goes to the model as a prompt. Add text after the command to give extra instructions for the summary, for example `/compact 결정 사항 위주로`. The gateway refuses `/compact` while an answer is running, a summary is already running, the engine is retrying a model request, the session is being replaced, or the engine is disconnected. A one-line warning says why and what to do. A refused `/compact` isn't queued, so send it again later. You get the usual start notice and one completed, cancelled or failed notice. If the engine refuses before a summary starts, for example with no model selected, chat shows one error that keeps the previous content. A very short or already summarized session shows the usual failure notice. A failed `/compact` doesn't count toward the rule that two failed summaries in a row open a fresh session. It works even with automatic compaction off. Work sessions don't get `/compact`. With a quoted message or an image attached, `/compact` is ordinary input.

The gateway opens main and work sessions in the engine's existing app mode, so replies are shaped for the chat screen rather than a terminal. You don't need to change any setting. App mode doesn't guarantee that every model answer follows a requested format such as valid JSON, and it doesn't change the summary recovery above.

The sidebar lists only the main conversation and one conversation per agent. For another role conversation, create an agent (see Agents). Conversations made with the "+" button of earlier versions no longer appear anywhere; the gateway keeps their data.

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
| `/기기` | Lists registered devices. Mac only. |
| `/기기 삭제 <number>` | Deletes the registered device with that number. Mac only. |

With voice off, the voice commands leave the menu. Typed by hand, they get the reply "음성 기능이 꺼져 있습니다" (voice is off).

The Commands section of the setup guide (`docs/setup.md`) says that sending `/usage` in chat makes the gateway reply with the model account's usage.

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

- Click 이미지 (image) to pick images.
- Paste images into the input box.
- Drop image files on the message list or the input area.

You can send up to 4 images at once: PNG, JPEG, GIF or WebP. Images upload when you send.

#### Files on this Mac

Type `@` at the start of the input box or after a space. There's no separate button for files. The **Files on this Mac** picker lists files on the Mac that runs the gateway. It never lists files on your browser's computer or on your phone. There's no extra folder or device to set up. An `@` inside a word, such as an email address, stays plain text, and so do `\@` and `@@`.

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

Right-click a message to attach it as a reference tag above the input box. The message's 참조 (reference) button does the same. You can add up to 4 references. Images from referenced messages plus new attachments can't go over 4 in one send. To drop a tag, click its button, or focus it and press Delete or Backspace.

#### Memo

The 쪽지 (memo) button opens and closes the memo. Keep frequent prompts or notes there. It saves on its own. 이미지 보관 keeps up to 2 images in it. In the phone app the open memo takes the whole chat area and hides the chat input and the "새 앱 버전" row; close it with its 닫기 button or Back.

#### Auto copy

Select text in the message list with the mouse and it's copied right away. A short "복사했습니다" (copied) notice appears. Text selected inside the input box isn't auto copied.

### 2.4 Last sent strip

A line under the header shows the last message you sent in this conversation. Image and reference counts show too. Click the line to expand the full text. Click again to collapse it.

### 2.5 Recalling sent messages

In the input box, ArrowUp brings back earlier messages you sent. ArrowDown walks forward again. Past the newest one, your unsent draft comes back.

It only works under these rules.

- ArrowUp works only with the caret on the first line.
- ArrowDown works only while recalling, with the caret on the last line.
- With Ctrl, Cmd, Alt or Shift held, it does nothing.
- With text selected, or during IME composition, it does nothing.
- While the slash menu is open, the arrows move in the menu.

### 2.6 Inbox (확인함)

The inbox collects the questions and approval requests the agent sends you. Open it with the header's 확인함 button or Ctrl+C. The badge counts items that need you.

Each item shows some of these buttons, depending on its state.

| Button | What it does |
| --- | --- |
| Primary button (e.g. 답변 보내기, send answer) | Sends the answer you picked. |
| 다시 보내기 (send again) | Resends the same answer when delivery is uncertain. |
| 현재 상황 확인 (check current status) | Rechecks where the asking work stands now. |
| 최신 내용 확인 (review latest) | When the question changed, review the latest version so you can answer again. |
| 삭제 (delete) | Removes the item from the inbox. A second confirm step follows. 그대로 두기 keeps it. |
| 원문 보기 (view original) | Jumps to the original question card in chat. |

Expand 대화 맥락 (conversation context) to see the related chat. Deleting a question that's still waiting sends a cancel to the work that asked it. With a long list, click 더 보기 (more).

You can also answer from the question card in chat. Both places show the same state.

A question card shows its text like a chat message, on the web and in the Android app. The question, the detail and each choice's description use Markdown: lists, bold, inline code and tables. A wide table scrolls sideways inside the card. The card title, the [header] tag and the choice names stay plain text. A permission request shows its command as plain text, exactly as written.

Each question on a card takes one of two answers: a picked choice or an answer you type. When you pick a choice, that question's typed-answer box turns off. When you type an answer, that question's choices turn off. Undo the pick or clear the text, and the other way turns back on. A short line under the question tells you why. The note box at the bottom of the card stays on in both cases, so you can always add a note. A question without choices only has the typed-answer box. This works the same on the web and in the Android app.

### 2.7 Work status view

The work status area sits in the sidebar. Zig is in the middle, and each work you gave out shows as a slot. A slot shows the work title, state, the assigned model (the model id and thinking level the work session got when you gave the work out) and time. Changing main's model later doesn't change it. An empty slot reads "빈 칸". A work that started before the gateway kept model records shows "No record" instead of a model.

A second model line shows up only when there is more to tell:

- "now" and a model: the work session moved to another model or thinking level after it started, for example after a fallback.
- "sub" and models: the work's sub-tasks that are running now, and the model each one runs on. "×2" means two of them run on that model. A sub-task's model leaves the line when the sub-task ends.

For example, `claude-opus-5-5 · high` and under it `now claude-sonnet-5 · sub gpt-6.2-astra ×2`.

- Point at a slot, or focus it with the keyboard, to see the work's full name and its whole model line, for example "Assigned model: claude-opus-5-5 · high · sub gpt-6.2-astra".
- A quiet work has one of three states. Point at the slot to see why.
  - "Waiting": the work waits for something else. For example, it finished its part and waits for the work it is bundled with to go in. The slot says what it waits for.
  - "Stopped": the work stopped without saying that it was done, and nothing of it runs now. The slot says when it stopped and what it last reported. The gateway tells main.
  - "Unresponsive": the work runs, but it hasn't left a record for a while. The slot says for how many minutes. If that goes on, the slot turns to "Broken".
- Heavy command tag: agents run heavy commands (full tests, builds, mutation runs) in heavy slots through `zigmini heavy`, or `bun run heavy` in the gateway's own repository. When a work runs one, its slot shows a small tag with the kind, for example `test`. When main runs one, the tag shows under Zig. A filled tag means the command holds a slot. A dotted tag means it waits for one. Point at the tag's slot to see the slots, the command, when it started, the expected end or start and the queue position. See [Heavy slots](#heavy-slots). An install that doesn't use heavy slots never shows the tag.
- Click a completed or cancelled work's slot to clear it. With the keyboard, focus the slot and press Enter or Space. A broken slot stays until the work moves on; answer its "Broken work" card in the inbox instead.
- A failed slot stays too, so a failure can't vanish before someone deals with it. Ask Zig to cancel the work or to send it a new instruction. The slot then shows the work again, and you can clear it once it reads cancelled or completed.
- The fold button hides and shows the work status area.
- The gateway keeps the slots, so the web and the app show the same board.

At phone width the sidebar is hidden. Click the Zig face in the header to switch to a view with only work status. The top left button, the browser's Back, or Esc returns to chat.

### 2.8 Settings

Open it with the header's 설정 button. Close it with Esc, the × button, or a click outside the card.

#### Language

The Language selector picks the screen language for the whole gateway: English or 한국어 (Korean). The default is English. The choice changes the web screen text, its tooltips and the app screen text, and the web and the app switch together. The manual opens in the selected language. Fixed messages from the gateway (chat notices and errors, update messages, `/version` and `/usage` replies, notification titles) also use it from the next message on; messages already in the chat keep their language. Agent replies and your own content aren't translated.

#### Profile

The profile sits at the bottom of the sidebar.

| Target | How | Rules |
| --- | --- | --- |
| Your nickname | Double-click your profile. | Up to 20 characters. Blank shows the default of the screen language: "Me" in English, "나" in Korean. |
| Default agent name | Double-click the default agent profile. | Up to 10 Korean or 20 Latin characters. Too long and it isn't changed. Blank shows the default of the screen language: "Zig" in English, "지그" in Korean. A name you set stays as you wrote it in both languages. |
| Default agent icon | Double-click the default agent icon. | PNG, JPEG or WebP, 1 MB at most. The center is cropped to a square. You can go back to the default icon. |

In a name field, Enter saves and Esc cancels. Leaving the field also saves. Names are stored on the gateway. If that fails, only this browser shows the new name.

The gateway tells main, work and agent sessions your nickname at each turn, so every session calls you by it from the next turn. Main also learns the default agent name, and each agent learns the name you gave it in the Agents screen.

#### Security check (보안검사)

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
- What it scans: a commit checks the files it records. A push checks the files that each pushed commit changes, with the content of that commit, so a value added in one commit and removed in the next is still caught. Older history is not scanned. The same content is scanned only once.
- When it refuses: on a finding, or when the check cannot finish (scan error, no security baseline, no progress for 60 seconds, or 15 minutes in total). Git does not run. Your inbox gets a card. For each finding it shows the file, line and rule, and the line with the lines around it, like a diff: the `+` line has the finding, and `^` marks the found text below it. A long line shows only the part around the found text. With many findings, the first five show their lines and the rest show their location and "N more". The found values appear only on the inbox and chat cards. The refusal reason the agent gets and the gateway log keep only the rules, locations and counts. Choose "Fix and try again", or "Proceed this time" to let that same content through once, for the same session and within 10 minutes. A work waits for your answer. Main does not wait: it is refused at once and gets a note when you answer. When a work cannot finish the check, main gets a report too. A "check failed" card names the scan's own reason (for example `baseline_probe_failed`). When the same session later runs git in that repository again and the check passes, the guard closes its earlier cards for that commit or push by itself, so you don't need to delete them. Git that the engine runs by itself (such as its memory commits) belongs to no session: its card comes to main's inbox, and "Proceed this time" there lets only that engine git through.
- "Allow and proceed": the card shows the exact values it would keep in the allow list. This choice keeps them in the allow list (for messages and for the repository check) and lets this git run. Until you delete a value from the allow list, it passes in any file, repository and session. It works value by value: a rule that finds the value after a keyword, such as a password, allows only that value, so another value gets a card again. The choice is not offered when a home folder path or an account name is among the findings, or a value spans lines or is longer than 200 characters, or there are more than 20 values. You delete an allowed value in the allow list in settings.
- Ways around it are refused: `--no-verify`, `-c core.hooksPath=...`, changing `core.hooksPath` in the global, system or another config file, changing `GIT_CONFIG_*` variables, and changing the guard's own folder (`<home>/git-guard/`). Setting `core.hooksPath` for one repository stays allowed; the repository's own hooks still run after the guard.
- It applies after the next deployment, when the bridge starts again.
- The "Formal verification" group (TLA+) is hidden for now (bug 377). No TLA+ model exists yet and nothing runs its check on its own, so the switch promised checks that didn't happen. Your saved choices and installed tools stay. The group comes back with the concurrency test work (improvement 375).
- When a message or inbox answer contains a detected value that is not allowed, the gateway holds it before sending it to the agent. The same security item appears in the inbox and chat. It shows the complete values to be remembered and their types.
- Approving sends the original message and remembers the displayed exact values on this gateway. The same values do not prompt again. A different value still needs approval. Existing held messages do not send automatically.
- Cancel stops only this transmission. It does not stop the existing work. If the held transmission is an inbox answer, the original question remains unanswered and its answer form stays available.
- On web, a cancelled message can restore its text only in an empty input box of the same conversation. A newer draft is never replaced. Android does not restore a cancelled message to its input box. A transmission with an unconfirmed result is not automatically restored or sent again.
- Controls lock while the request is processing. HTTP replies, live events and reconnects update the same item. An unconfirmed result means the client has no proof of delivery; use the status check instead of sending again.
- Remembering happens before dispatch. If saving fails, the message is not sent. If saving succeeds but dispatch fails or cannot be confirmed, the values remain remembered and the result reports both facts.
- The allowed-value list is private to this installation and survives gateway restarts. Web settings show the list under Security check. On Android, open the gateway settings screen that contains Manual, then open the allowed values.
- Each entry shows its full value, type, approval time and approving client. Remove one entry or clear the list to check those values again on future transmissions. Removal does not cancel a transmission already approved or erase a sent message.
- An older app's send-only approval still sends once without remembering values. Remembering requires the new send-and-remember choice. Unapproved original messages are not saved in ordinary question records or history; pending originals are lost on gateway restart.
- By default a remembered value is allowed only for transmission. Each entry has a "저장소 검사에도 허용" (also allow in repository scan) switch. Only values with the switch on pass `zigmini scan`. A value equal to this Mac's home path or account name can't be switched on.
- "보안 기준" (security baseline) lists the terms that the repository scan always looks for. Add a term on the web; the web and Android can remove one after a confirmation. Rows for this Mac's home path and account name are automatic and read-only. The status line shows when the gateway last exported the baseline file.

#### Update (업데이트)

- The current and new versions are shown.
- 지금 확인 (check now) looks for a new version right away. On failure it shows why and asks you to try again.
- 변경 내용 보기 (view changes) shows when there's a new version.
- The 업데이트 (update) button shows only when there's a new version and the install came from npm. A repository install doesn't get it.

The update button is held, or asks for more, in these cases.

| Condition | What you see |
| --- | --- |
| Inbox questions are waiting for you | The button is disabled. A line says N questions are waiting, with a 확인함 열기 (open inbox) button. Answer them, then update. |
| The permission notice changed | The new notice shows. Type the consent word (동의) in the field to go on. This works only in the web page on the Mac itself; a page opened through a remote address can't answer it. |
| Shared data format change | The changes are shown and you confirm them, in the web page on the Mac itself. |
| Stored data is newer than the target engine supports | The update stops before installation. The error names the stored and supported formats. Confirmation or forcing the update cannot bypass this refusal. |
| Work is running | A notice says the gateway is busy. |

An update restarts the gateway and the bridge. Connections and running chats may drop for a moment. Progress shows below. When it's done, reload the page.

A newer shared data format needs a compatible engine release. Do not lower the
stored format number or reset the agent folder. If a new generation refuses to
start, the update reports that reason and keeps the old running generation when
it has not been changed. A connected agent alone does not prove that its shared
thread storage works.

#### Model accounts

zigmini answers with the model accounts you sign in to here. The accounts are stored in the engine's agent folder on this Mac (default `~/.omo/agent`). The same section is the first step of the setup page (http://127.0.0.1:8700/setup).

- Claude and ChatGPT come first. Every other provider the engine knows is under **Other providers**.
- **Sign in** starts a sign-in. Open the address the section shows and sign in on the provider's page; the section follows along. When it asks for a code or an address, paste it and press **Submit**. For Claude, **Browser login (default)** is done once you approve at the address; its code field stays folded under **Spare field, only if the approval does not finish**. With **Copy code login (headless)**, paste the code the Claude page shows. **Cancel sign-in** stops it. A sign-in that takes longer than 15 minutes is stopped.
- API keys: **Enter API key**, then **Verify and save**. A rejected key isn't saved. A saved key shows only its last four characters.
- Each account has **Sign in again**, **Pin**, **Move up**/**Move down** and **Remove**. Claude accounts also have **Test (uses one short request)**. **Remove** warns that OMO in the terminal that uses the same folder loses the sign-in too.
- A method marked **Terminal only (planned)** shows a device code, which the gateway can't show yet. Use the terminal for it: start the pinned engine as the Install section of the setup guide (`docs/setup.md`) shows, type `/login` and pick that method. When no account is signed in at all, `zigmini doctor` prints the exact command.
- Sign-in, keys and account changes are accepted only in this web page on the Mac itself (http://127.0.0.1) and, with the limits in 4.11, in the phone app. A page opened through a remote address (Tailscale Serve or your own domain) shows the account state only, with **Sign in on the Mac or in the phone app**.

The section's first line says whether an account is ready. When an account needs a new sign-in (for example after an engine update), it says **An account needs a new sign-in. Press Sign in again on it.** and that account shows **Needs a new sign-in**. When another account of the same provider still works, the first line stays ready and only the blocked account's own row shows its state. The chat header shows no sign-in notice. Sending is never refused; a chat error that a new sign-in fixes shows **Sign in again**.

#### Device registration (기기 등록)

- A phone registration QR shows. Each QR works once, for 10 minutes.
- When it expires, click 새로 만들기 (make new).
- The 등록된 기기 (registered devices) list shows each device's name, model and last connection.
- To remove a device, click 등록 취소, then click again when it reads 다시 누르면 취소.

When a phone asks to register, a request line appears above the chat with the device name and a check number. Make sure it matches the number on the phone, then click 승인 (approve). Without approval in 30 seconds it's denied. After repeated denials or expiries, registration locks. Click 잠금 해제 (unlock) then.

#### External access (외부 접속)

Pick how the phone reaches the gateway.

| Choice | Meaning |
| --- | --- |
| 집 Wi-Fi만 (home Wi-Fi only) | Only on the same Wi-Fi. |
| Tailscale | Install Tailscale on the Mac and the phone, logged in to the same account. |
| 자기 도메인 (your own https domain) | Enter your https address. |

Then click 바꾸기 (change).

#### App download (앱 내려받기)

A QR for the Android app (APK) shows. Scan it with the phone camera, get the APK and install it. The phone must allow installs from unknown sources. When the QR expires, click 새로 만들기.

#### Cleanup (정리)

The gateway shows two groups. "Work state" lists unfinished works that the gateway closed on evidence or that need a decision; these rows are read only. A row that needs a decision shows the note "Main will ask you to confirm", and a row the gateway closed shows "Closed from evidence". "Reclaim" lists things that are safe to remove: DB backups, engine version folders, leftover update files (old update logs and update packages; the newest saved package of an earlier version stays), temp folders, archived agent folders, merged worktrees and old gateway Docker images. Tick the ones to remove and click "Clean the selected items". Files and folders go to the macOS Trash. The gateway removes the worktree of a work that merged and finished by itself; while a rule keeps one (for example a new file or a process inside), it shows as "Worktree of a finished work" with the reason. Docker images carry the "Cannot be undone" badge. "Select all" ticks every row you can pick, or clears them all; information rows such as the Docker build cache size can't be picked. "View log" shows the last 20 cleanup records. Old RPC daemons and orphaned test processes are stopped automatically. Details: [Housekeeping](operator.md#housekeeping).

Under the list, "Clean leftover update files automatically" moves the "Leftover update files" items to the Trash on its own, once per period: every day, every 7 days (the default), every 30 days, or a custom whole number of days from 1 to 365. It is off until you turn it on. The first run comes one period after you turn it on, and each later run one period after the last one; a gateway restart keeps the count. It never runs during an update, and the same rules keep the newest saved package of an earlier version and the files of a running update. Nothing else in the list is cleaned automatically.

#### Scheduled runs

A scheduled run starts a work on its own at a time you set. Each schedule has a name, a repeat rule and its content. The repeat rule is Once, Every day or Chosen weekdays, at a time (HH:MM) in the gateway's time zone. The content is either Fixed text, which becomes the work's instruction as it is, or a Script, which runs on the Mac and whose output becomes the instruction. A new installation has no schedules.

```zigmini-diagram
{"version":1,"title":"Scheduled run","nodes":[{"id":"time","label":"Set time arrives"},{"id":"script","label":"Script runs (or fixed text is used)"},{"id":"out","label":"Any output?"},{"id":"work","label":"Yes: one new work with that text"},{"id":"skip","label":"No: this run is skipped"}],"edges":[{"from":"time","to":"script"},{"from":"script","to":"out"},{"from":"out","to":"work"},{"from":"out","to":"skip"}]}
```

What happens at the set time:

- The script's output becomes the instruction of one new work. The work's title is "Scheduled: " followed by the schedule name.
- No output means nothing to do, so that run is skipped and no work starts.
- If the gateway was off or asleep at the set time, a run that is at most 30 minutes late still runs. Anything later is recorded as missed, and the phone gets a notice. When several runs were missed while the gateway was off, only the latest one is recorded, with one notice.
- If the work from the earlier run hasn't finished, the next run is skipped. The row then shows "Previous work not finished" with that work's title.
- Main keeps answering you in chat while scripts run.

In settings, the Scheduled runs section lists every schedule with its rule and its next run.

- **Add schedule** opens the form: Name, Content type, Instruction text or Script, Repeat, Date or Weekdays, Time, an optional Work folder, Script time limit and Work time limit. Press **Save**.
- The switch on each row turns that schedule on or off. A schedule that is off shows "off" and doesn't run.
- **Edit** changes a schedule. **Delete**, then **Confirm deletion**, removes it with its run records. A work it already started keeps running.
- **Test run** runs the script once and shows its Output, or No output, without starting a work. For a fixed text it shows the text itself.
- **Run now** starts a real run right away. Its result shows up under Recent runs.
- **Recent runs** shows the last 5 records. When a run started a work, **Copy work ID** copies that work's ID.

Limits: up to 50 schedules, a name up to 80 characters, a fixed text up to 8000 characters, a script up to 16 KiB, a script time limit from 5 to 600 seconds and a work time limit from 10 to 1440 minutes. At most 4 scripts run at the same time. A script's output can be up to 16 KiB. A script gets four variables about its run: `ZGW_SCHEDULE_ID`, `ZGW_SCHEDULE_NAME`, `ZGW_SCHEDULE_DUE_AT` and `ZGW_SCHEDULE_LAST_STARTED_AT`. The operator notes linked below explain them.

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

You can also ask main in chat, for example "Every day at 9, check example.com and tell me if it's down". Main doesn't make the schedule itself. It opens a "Make this a scheduled run?" card in the inbox. You approve it in the web inbox or in an approved phone app, and nothing changes before that.

A script runs with this Mac user's permissions and nobody watches it. Don't write secrets into a script; let it read them from a file or the keychain when it runs. Read [Scheduled run scripts](operator.md#scheduled-run-scripts) in the operator notes before you add one.

#### Voice settings

Voice settings live in the header buttons, not in the settings card. See the table in 2.1 and section 2.9.

#### Heavy slots

Heavy slots keep full tests, builds and mutation runs from loading the Mac all at once. An agent starts such a command with `zigmini heavy <kind> -- <command>`. The kinds are `test`, `build`, `mutation`, `android` and `omo-check`. The command takes a free slot or waits for one.

Turn on Heavy slot auto-sizing in the settings to let the gateway decide how many slots there are. It's off on a new install, and on where heavy slots are already in use. With it off, `zigmini heavy` runs the command at once, without a slot.

With it on, the gateway checks this Mac every 15 seconds and keeps the total between 1 and 8. It adds a slot slowly: only while the CPU is under 60 % busy, memory and swap look fine and a command is waiting. It removes one at once when the CPU is over 90 % busy, memory runs low or swap grows. Low disk space drops the total to 1, and under 15 GiB free no new command starts. A lower total never stops a running command. Cards show `Heavy slots <used>/<total> · <reason>`, for example `CPU busy` or `low disk space`.

Waiting commands go in request order. A much shorter command (a quarter of the time or less) may go first. A long command is passed at most 4 times, though, and not at all once it has waited 60 minutes. A waiting card shows its position and `expected start HH:MM` with the basis, for example `(median of the last 5 runs)` or `(from 12 changed files)`. A running command shows `expected end HH:MM`. Without an estimate the card says `no estimate`.

The gateway measures and remembers how much memory and CPU each command uses. A command starts beside others only when it fits into the free memory. Nobody knows yet how much a new command will use, so two new commands never start within 3 minutes of each other while the first one still runs. Agents look a command up with `zigmini heavy check -- <command>`: it's `light`, `heavy` or has `no record`. Only light commands run outside a heavy slot, and sub-tasks get the same instruction. With Heavy slot auto-sizing off, commands are still measured, but none of them waits.

Want a work's heavy commands to go first? Tell main in the chat. There's no button or command for it. Main changes the order only when you ask, and the card then shows `operator priority`.

When the files of a running command change (a new commit or an edited file), its card shows `input changed`. The command keeps running. An agent stops a command whose result it will throw away with `zigmini heavy cancel`. It can stop only the commands of its own work. In a terminal, you can stop any command by its number (PID).

Mutation runs only in projects whose `test/mutation/` folder holds test code. A project with only `test/`, or an empty `test/mutation/`, runs a `mutation` request as `test`. Mutation runs use at most half of the heavy slots, so tests and builds still run beside them.

Commands started from a branch older than this feature ignore the total and the order until that branch is updated.

### 2.9 Voice on the web

Voice features work only while voice is on (음성 켜짐).

- Mic: click 마이크 and speak. Click again to send.
- Spoken answers: when on, answers are read aloud.
- Wake word: when on, it waits for "Hey Zig". What you say next fills the input box and is sent after a few seconds. The send button counts down. Press Esc or edit the input to cancel the auto send.
- "Hey hey hey": stops the running work and waits for your next words.
- "귀 닫아" (close your ears): turns wake word listening off.
- Clap detection: when on, two claps turn wake word listening on or off.

### 2.10 Viewing the manual

- Web: click the 매뉴얼 (manual) button at the top of the settings dialog. The version in the selected screen language opens first. The "English" button or the link on the first line of the document switches to the English version. Esc, the close button (×) or a click outside the dialog closes it.
- App: short press the header status tag (for example "작업 상태 확인 중") to open the gateway connection screen, then tap its 매뉴얼 button. The "English" button switches to the English version. 닫기 (close) or Back returns to the connection screen.
- When the gateway does not serve the manual, the notice "이 게이트웨이 버전에는 매뉴얼이 없습니다" (this gateway version has no manual) shows. Update the gateway to read it.

### 2.11 Agents

**Coming in an update:** agents are paused in this version. The sidebar agent group and the Agents dialog show "Coming in an update", and you can't create, open, edit or message an agent. The default agent can't send collaboration requests to agents either. Agents you already made, their conversations and their files stay as they are, and you can use them again after the update. The rest of this section describes the feature as it works when it's open.

An agent is a conversation with a role, which you create on the web. Each agent has its own conversation, history, engine session and knowledge folder. It's separate from the default agent (main, Zig). The default agent stays your assistant and keeps managing work and the inbox. An agent does one job, like interview practice, and doesn't manage work or other sessions. No agents come built in.

Terms: the default agent (main, Zig) is the conversation the gateway has from the start. An agent is a role conversation that you create. A work session or a sub-task is a separate engine session that runs one job; it is not an agent.

```zigmini-diagram
{"version":1,"title":"Default agent, agents and work sessions","nodes":[{"id":"user","label":"You"},{"id":"main","label":"Default agent (main, Zig)"},{"id":"agent","label":"Agent conversation"},{"id":"work","label":"Work"},{"id":"knowledge","label":"Agent knowledge folder"}],"edges":[{"from":"user","to":"main"},{"from":"user","to":"agent"},{"from":"main","to":"work"},{"from":"agent","to":"knowledge"}]}
```

The usual flow: create the agent, upload its material, talk with it, then download what it made.

```zigmini-diagram
{"version":1,"title":"From a new agent to its outputs","nodes":[{"id":"create","label":"Create (+ Agent)"},{"id":"upload","label":"Upload to knowledge/source/"},{"id":"chat","label":"Talk in the agent conversation"},{"id":"outputs","label":"Download from knowledge/outputs/"}],"edges":[{"from":"create","to":"upload"},{"from":"upload","to":"chat"},{"from":"chat","to":"outputs"}]}
```

- **Sidebar.** Agents appear in their own group. The **⋯** button beside the group name (or **Agents** at the top of the chat) opens the Agents screen with three views: **List**, **Shared defaults** and **Archive**. You create and edit agents only on this screen: **+ Agent** in **List** creates one, and **Edit** on a row opens its editor. The sidebar and the chat header have no add or edit button. Each agent has exactly one conversation.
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
- **Tour.** On first use, a short tour walks through the input box, the sidebar, your name (profile), **New session**, the inbox, **Agents**, **+ Agent**, Settings, and two sections in it: **Heavy slots** and **Scheduled runs**. Most steps move on when you use the highlighted part: type one character in the input box (nothing is sent) or click the highlighted control. The input box and sidebar steps also show **Next**, so you can go on without typing or picking a conversation. The profile step frames your name at the bottom of the sidebar: double-click it to set your nickname (Enter saves, Esc keeps the old name), then press **Next**. On a phone the tour shows the sidebar for this step. The **New session** step uses the **Next** button instead, because a real click would start a new engine session; a step whose control is missing or disabled also shows **Next**, and a step whose target isn't on the screen is skipped. **Skip** or Esc ends the whole tour. The tour starts once per browser. **Show the tour again** under **Guided tour** in Settings replays it.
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
- **Session tools.** With **Close session** or **Archive session** the agent closes or archives only session threads it created itself. Its own session and every other session are refused. The engine (OMO 5.1.79) no longer has the four thread link tools (`thread_bind`, `thread_unbind`, `thread_rebind`, `thread_bindings`), so they can't be allowed.
- **Web tools.** A **Web search** or **Web page fetch** permission that names no site covers every public site. Local names (`localhost`, `.local`, `.internal`), the gateway itself and loopback, private or reserved addresses are always refused, whatever the permission says.
- **No second confirmation inside a tool.** A tool permission is the approval for what the agent does with that tool, including clicks, typing and posting in the browser. Make sure you want the agent to use the tool that way before you allow it. Revoke the permission in the agent editor to stop it.
- **Existing agents.** Agents made before tool permissions keep their own tools: knowledge folder read and write, conversation history search, and web search when their web research setting is on. They can get new permissions the same way as other agents. Each one gets a **Confirm existing permissions** card in the inbox. The card lists each existing scope with its own **Allow** and **Do not allow**. Choose one for every item, then press **Apply choices**. The agent switches to the new model at its next idle point, so a running turn finishes with its old scope. Without an answer nothing changes. Until you answer the card, **Revoke all tool access** removes the permissions the agent got later and blocks its new requests, but the agent keeps these old tools. If you delete the card from the inbox, a new one appears the next time a session of that agent opens. The **Web research (web_search, webfetch)** switch no longer grants anything by itself.
- **Aside tabs.** An agent with **Aside browser control** lists the tabs open in Aside by itself and picks the one it needs; you don't choose the tab. Tabs that show the gateway, a local or internal address, or a sign-in, password or security page are never listed, and the agent can't open or move a tab to them. The agent moves and closes only the work tabs it opened; it never moves or closes your own tabs. For its own work, it opens background tabs and closes them when it's done.
- **Code and commands.** Shell commands and code execution aren't among the tools an agent can ask for or you can add, so the editor shows them as prohibited. Where they run for an agent anyway, for example a script of an allowed skill, they run confined. They can't reach the network, browser profiles, the gateway or its settings, and they see only their own work folder. Every file or web call inside them is checked again against the agent's permissions.
- **Where you can answer.** Answer tool requests on the web screen opened directly at the gateway address. The Android app can answer them too (see 4.3). An older app shows "Review this access request on the web".
- **Requirements.** This needs the gateway release that contains it and the patched OMO 5.1.79 engine that release installs. An update to an engine without this support is refused before that engine is activated, and the gateway keeps the previous engine.

### 2.12 Agent rules

The gateway adds the common rules of the package and this installation's `~/.zigmini/rules.md` to every main and work session.

Replacing a common rule item: each item in the common rules file has a fixed id in a comment (for example `<!--id:f2468e-->`). The id is set once when the item is made and stays the same when its text changes. The item numbers are only a reading order, not a priority. To replace a whole common item, put `<!--replaces:<id>-->` inside an item of `rules.md`. The gateway then leaves out that common item and uses your item. An item without `replaces` is a new rule and goes after the common rules, as before; `rules.md` still wins on a conflict. If an id no longer exists in the common rules (for example after an update), the item is added as a new rule and `zigmini doctor` shows a warning.

- `zigmini rules`: lists the common items with number, id and first line.
- `zigmini rules check`: shows each `rules.md` item as "replaces common N", "new rule" or "unknown id" (exit code 1 when an unknown id exists).

### 2.13 Agent collaboration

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
| Esc | Input box with text | Hides Ultra send and Swarm send until the input box is empty. |
| Esc | Input box | Cancels the wake word auto send. |
| ArrowUp | Input box, first line | Recalls an earlier sent message. |
| ArrowDown | Input box, last line, while recalling | Goes to a newer message or back to your draft. |
| ArrowUp / ArrowDown | Slash menu | Moves through items. |
| Tab, Enter | Slash menu | Puts the highlighted item in the input box. A key that confirms IME composition doesn't select or send; press Enter or Tab separately afterward. |
| Esc | Slash menu | Closes the menu. |
| Enter, Space | Last sent strip | Expands or collapses it. |
| Delete, Backspace | Reference tag | Removes the reference. |
| Enter, Space | Completed or cancelled work slot in work status | Clears the slot. |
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

The app header shows the Zig face and a status tag on the left. The tag reads one of "게이트웨이 재연결 중" (reconnecting), "엔진 끊김" (engine disconnected), "엔진 연결됨" (engine connected) or "작업 상태 확인 중" (checking work status).

| Action | What it does |
| --- | --- |
| Tap the Zig face | Switches between chat and the work status screen. |
| Short press the status tag | Opens the gateway connection screen. It shows the app version, the gateway version and the 매뉴얼 (manual) button. |
| Long press the status tag | Opens the app version dialog. |

The connection screen manages registered gateways.

- 선택 (select) switches to that gateway. The one in use shows "사용 중".
- 삭제 (delete), then 삭제 확인 (confirm), removes the gateway from the phone.

### 4.2 Device registration

There are two ways to register.

1. Tap QR로 등록 (register by QR) and scan the registration QR from web settings.
2. Or paste the gateway address and the registration token, then tap 등록 (register).

Then approve the request on the Mac's web screen within 30 seconds. Check that the numbers match.

### 4.3 Inbox (확인함)

Open it from the inbox icon in the header. The top shows counts for "확인 필요" (needs you) and "전달 중" (delivering). Required questions carry a 필수 tag. You must answer all required questions before you can send.

- Pick an answer and send it.
- 삭제 removes the item after a confirm step. For a question still waiting, the button reads 질문 취소하고 삭제 (cancel question and delete).
- 원문 보기 jumps to the question card in chat.
- When a work waits on a required question and main sends it a new instruction, the work handles the new instruction at once. The question stays in the inbox, and the step that depends on it waits for your answer.
- While disconnected, the list is the last one received. Answers can be sent after reconnecting.

Tool access requests from agents (see Tool permissions in 2.11) appear here as **Tool access request** cards with **Allow this tool** and **Do not allow**. Like the web card, it names the tool only. The cards use the same plain tool names as the web, for example **Aside browser control**. The **Confirm existing tool access** card lists each item with its own **Allow** and **Do not allow**. **Manage access** opens that permission, and **Revoke access** removes it. The app has no full agent editor; use the web for editing scopes. An app that doesn't support these cards shows "Review this access request on the web".

### 4.4 Work status screen

Tap the Zig face to open it. Slot states include running, waiting for input, waiting, waiting for subtasks, stopped, not responding, broken, completed, failed and cancelled. Section 2.7 says what waiting, stopped and not responding mean (the web calls the last one "Unresponsive"). Long press a slot to see why.

- Tap a completed or cancelled slot to clear it. A broken or failed slot can't be cleared. A failed slot stays until the work moves on, as on the web.
- When a work breaks, the gateway opens a "Broken work" card in the inbox. It shows the work, the reason, the time and the evidence. Choose Cancel, Send a new instruction (with your text) or Keep waiting. Main gets your answer and does it.
- The gateway asks once per breakage. An unanswered card closes when the work moves again or ends. If the work breaks again after that, a new card asks.

- Each work slot shows the assigned model (model id and thinking level), or "No record" for a work that started before the gateway kept model records. A second line, only when there is one, shows "now" with the model the work session moved to and "sub" with the models of its running sub-tasks, as on the web.
- The heavy command tag shows on a work slot and under Zig, as on the web. Long press it to see the slots, the command, when it started, the expected end or start and the queue position. See [Heavy slots](#heavy-slots).
- Tap a completed or cancelled slot to clear it.
- Long press a slot to show the work's name and, under "Assigned model", the assigned model and the "now" and "sub" models.
- ID 복사 copies the work ID.

### 4.5 Update and download

- New gateway version: a notice bar shows. On an npm install it has an 업데이트 button that asks for confirmation. If inbox questions are waiting, the button is disabled and 확인함 열기 shows. ✕ hides the bar until the next connection.
- New app version: tap 내려받기 (download) in the "새 앱 버전" row to get the APK in the browser. The phone must allow installs from unknown sources.

### 4.6 Notifications

- Each registered gateway has its own notification connection.
- Open web settings to choose the app notification level. In the app, short press the header status tag to open the existing settings screen. Both choices are above Manual, not in work status.
- "확인함 알림만" (Inbox notifications only) is the default. It keeps the existing confirmation notifications.
- "모든 답장 알림" (All reply notifications) includes confirmation notifications and each completed main/work agent reply. User messages and streaming fragments do not alert.
- Both screens edit the same saved gateway value. The app edits only its active gateway. Changing the value does not replay old replies.
- If saving fails, the last confirmed choice stays selected. Retry reloads the saved value. Select the desired choice after reloading.
- Scheduled run notices and explicit notifications (`/api/notify`) are independent of this choice. The existing visible-web rule for confirmation notifications still applies.
- Reply notification taps open chat on the sending gateway. Replayed delivery of the same reply does not alert again.
- Notifications vibrate with no sound.
- Tapping a notification switches to the gateway that sent it.
- The keep connected notification lists each gateway's state. If it says "인증 거부, 다시 등록하세요" (auth refused), register the phone again.

### 4.7 Copying messages and references

- Long press message text to select it, and the selection is copied right away. Below Android 13, a "복사했습니다" toast shows.
- Swipe a message left to attach it as a reference. Up to 4 references.
- The memo's 복사 button copies the memo text.

### 4.8 Voice

- Tap the mic button and speak. Tap again to send. 취소 discards the recording.
- The speaker icon in the header turns spoken answers on or off. It's hidden while the gateway's voice feature is off.
- Install voice and turn it on or off from the Mac's web screen.

### 4.9 Manual button

The 매뉴얼 button on the gateway connection screen opens this document. See 2.10, Viewing the manual.

### 4.10 Mac files

Type `@` in the input field to open **Files on this gateway Mac**. There's no separate button for files. This sheet lists files on the gateway Mac, not on your phone. It's separate from the phone image picker, which works as before. Only a registered phone can open it. The formats, limits and rules are the same as on the web; see "Files on this Mac" in 2.3. **Save original** on a sent file saves the original to the phone.

If you revoke a phone's registration on the Mac, that phone immediately loses listing, selecting, status, download and send. Files already sent stay readable by their conversation until they're revoked.

### 4.11 Model accounts

Open "Model accounts" on the connection screen. It shows the same accounts as the web, with **Read again** and **Close**. When no account is signed in, the "Model accounts" button says **Sign in to a model account** under its name; when one needs a new sign-in it says **Sign in again: <names>**. The chat header shows no sign-in notice.

On the phone you can view the accounts, sign in, sign in again, cancel your own sign-in, and pin or unpin an account. Claude signs in by copy code: open the sign-in page, then paste the code it shows. ChatGPT signs in by pasting the address the browser ends on.

Pin an account to make the engine use it first:

1. Find the account's row. Accounts of other providers are under **Other providers**.
2. Tap **Pin**. The row shows **Pinned**, and the button changes to **Unpin**.
3. To let the engine choose again, tap **Unpin**.

Each provider has at most one pinned account, so pinning one account unpins the other. The pin is the same one the web and the terminal (`/claude-account pin`, `/gpt-account pin`, `/account <provider> pin`) set. An account that an environment variable defines has no pin button. If the engine refuses, the screen shows the engine's reason. For Claude and Cursor, a pinned account named in the engine settings wins over this pin.

The limits are shown as help lines on the screen:

- **Remove and order are on the Mac**.
- API keys are accepted only when the phone connects through Tailscale or an https address. On a home Wi-Fi link, enter the key on the Mac.
- Methods that need the Mac's browser show **This method needs the Mac**. Device code sign-in shows **Device code sign-in is planned**.

A gateway that's older than the app has no accounts screen; the app then hides it.

## 5. Common

### 5.1 Giving work to Zig

Tell Zig the work in chat. When Zig hands work out, a slot appears in the work status screen. When the work is completed, tap or click the slot to clear it. A failed slot stays until the work moves on.

To start a work at set times on its own, see **Scheduled runs** under 2.8 Settings in this manual.

A work's own engine notices, like "this background command has run for 10 minutes", stay in that work's record. They don't show up as notice lines in your chat. If you want them, ask Zig about the work and Zig reads its record. Zig's own notices and the gateway's notices (for example `/version`) still show in the chat.

### 5.2 Questions and approvals

1. Zig or a work asks you a question or requests approval.
2. The question shows both as a chat card and in the inbox. The app sends a "확인 요청" notification.
3. You answer in either place.
4. The gateway delivers the answer to whoever asked.

The conversation may keep going while a question waits. If you can't tell whether an answer arrived, send the same answer again; it's handled only once. If the question changed, use 최신 내용 확인 and answer again.

### 5.3 How to update

- Web: click 업데이트 in settings (2.8).
- Mac terminal: run `zigmini update`. For a given version, run `zigmini update <version>`.

### 5.4 Common problems

| Problem | Fix |
| --- | --- |
| The agent does not answer, or "Model accounts" shows **Needs a new sign-in**. | Sign in under "Model accounts" in settings (2.8). In the phone app, use "Model accounts" (4.11). |
| A schema notice shows in the header. | The agent engine uses a newer data format than the gateway. Follow the notice text. |
| The connection dropped. | On the Mac, check with `zigmini status`. Run `zigmini doctor`, and `zigmini doctor --fix` to restart only what's broken. |
| The update button is disabled. | Inbox questions are waiting. Click 확인함 열기 and answer them first. |
| The gateway won't start and says consent is missing. | Run `zigmini consent` in the Mac terminal. |
| The app can't connect. | Check 외부 접속 in web settings. Without a choice, the phone can't connect. If the app shows auth refused, register the phone again. |
| Phone registration is locked. | Click 잠금 해제 on the request line in the web screen. |
| A Mac file shows **Mac access denied**. | macOS privacy protection is blocking the gateway from that location. Allow it yourself in System Settings > Privacy & Security, under Files and Folders or Full Disk Access. zigmini never changes System Settings. |

## 6. CLI

Main commands for the Mac terminal:

- `zigmini setup`: installs.
- `zigmini start`: starts the gateway and the bridge.
- `zigmini stop`: stops the gateway and the bridge. Running work stops too.
- `zigmini restart [gateway|bridge]`: restarts.
- `zigmini status`: shows status.
- `zigmini doctor [--fix]`: checks everything.
- `zigmini pair [--apk]`: shows the phone registration QR or the app download QR.
- `zigmini consent`: shows the permission notice and records consent.
- `zigmini update [version]`: updates.
- `zigmini scan [<repo>]`: checks a repository with the security baseline. Exit 0 clean, 1 findings, 2 error, 3 baseline missing, empty or out of date.
- `zigmini merge-check --tested <commit>`: tells whether the tree to merge differs from the tested commit. Exit 0 no new test run needed (same, documentation or version values only), 1 code changed, 2 error, 3 conflict. See "Merge turn and merge notices" in the operator guide.
- `zigmini security import-baseline [--dry-run]`: adds an old plain-text list to the security baseline while the gateway runs.
- `zigmini rotate-main [--restart]`: moves the main conversation to a new session, like "새 세션" (new session). Ask the operator first. See the operator guide.
- `zigmini rotate-main --force`: the same as Change anyway on the New session card. Ask the operator first.

For the full list, see the Commands section of the setup guide (`docs/setup.md`).
