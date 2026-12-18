# Web QA: diagram version 2 and interaction (work 893de5cc)

## Setup

- Isolated test gateway: `test/fixtures/diagram-server.ts` (isolated homes, contract engine, fake model; HOME real),
  started through `bun run heavy test --clean-env`. Production gateway, DB and engine untouched.
- Answers came from the fake model through the real engine and gateway (`DIAGRAM <fixture>` sent on the web socket,
  model released through the test control port). Fixtures: `flow` (v1), `groups` (v2 groups, labels, changed,
  both ways), `loop` (v2 loops with labels), `v1-label` (bug 370 shape: v1 with an edge label).
- Browser: Aside CLI `aside repl` (priority 1), own tabs only, each closed in `finally`. Desktop is the Aside
  window viewport (1440x900). Phone width is a 390x844 iframe inside a same-origin page of the test gateway (a
  cross-origin about:blank host page did not load the chat). Element and clip screenshots in Aside ignore the
  element offset, so every capture is the full viewport with the figure scrolled to the top.
- "Before" captures use a separate worktree at origin/dev `2441827fb` with only `test/fixtures/diagram-data.ts`
  copied in, so the same fixture texts reach the old renderer.

## Checks (after)

| Check | Result |
| --- | --- |
| v1 flow draws as before | `web-desktop-after-1-v1-flow.png` |
| v2 groups: group boxes with names, edge labels, changed node (orange border and left bar), both-way arrows | `web-desktop-after-2-v2-groups.png`, `web-phone-after-2-v2-groups.png` |
| Node click: API selected, Browser/Cache/Database related, Audit log dimmed, edges 0-2 active | `...-3-v2-groups-node-api.png`; live region "Selected: API (changed), group Gateway. Goes to: Cache, Database (miss). Comes from: Browser (request)." |
| Edge label click (miss) and keyboard Enter on the both-way edge | `...-4-v2-groups-edge-miss.png`; live "Selected: Database → Cache (both ways). Ends: Database, Cache." |
| Highlight keeps layout and scroll | stage-relative boxes of all nodes and label cells equal before/after; viewport scroll [0,40] kept |
| Escape and empty-space click clear | live "Selection cleared.", no `.is-selected`/`.is-active` left |
| v2 loop: back edges dashed along the right gutter, flow top to bottom | `...-6-v2-loop.png`, `...-7-v2-loop-node-question.png`, `web-phone-after-6-v2-loop-node-fix.png` |
| Invalid complete block shows notice with reason and keeps the exact source | `...-8-invalid-notice-source-open.png`: "Can't draw this diagram / edges[0].label is not part of this format." |
| No active elements inside figures | 0 `script`, `img`, `iframe`, `a` in all figures |
| Phone width | figure 192 px wide, horizontal scroll 470 px; labels readable after scrolling |

## Fixed during QA

- A group name sat inside the group box, which is drawn below the lines, so a line entering the first member crossed
  the name ("Gateway"). The name is now its own grid item above the lines with a card background
  (`web/diagram.js` group tag, `web/style.css` `.diagram-group-label`).
- Found by the unit guard before QA: a returning line that starts in the last row had no space below that row; a
  bottom reserve was added.

## Not reproduced

- In one early run the loop node click left the live region empty. Four later runs (desktop and phone, mouse and
  `element.click()`) announced and highlighted correctly; the early run's cause was not found.

## Before (origin/dev 2441827fb, same fixture texts)

- `web-desktop-before-1..4.png`, `web-phone-before-1..4.png`: the v1 flow draws; the v2 groups block, the v2 loop
  block and the v1 block with an edge label all show as raw one-line JSON code blocks with no reason.
- The before worktree was removed after the captures; both QA servers printed `DIAGRAM_QA_CLEANED`.

Screenshots are local evidence (`.omo/**/*.png` is not committed); a copy is kept for the report under
`~/Documents/zigmini-output/diagram-v2-893de5cc/`.

## Final captures after the port change (commit 0212fb1c3)

- `web-desktop-final-*.png`, `web-phone-final-*.png`: under API the line to the "miss" label now leaves left of the
  gutter line to Cache, so the two no longer cross under the node. Highlight and announcements unchanged
  ("Selected: API (changed), group Gateway. Goes to: Cache, Database (miss). Comes from: Browser (request).").
