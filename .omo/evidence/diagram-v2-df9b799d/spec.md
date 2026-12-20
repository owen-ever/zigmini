# zigmini-diagram version 2 and diagram interaction: shared contract (work df9b799d)

Web (`web/diagram.js`) and Android (`DiagramParser.kt`, `DiagramLayout.kt`, `Diagrams.kt`) implement this
contract independently. `test/fixtures/diagram-conformance.json` holds cases that both test suites must pass
(validation reason + path, logical layout). Scope is stage 1 only: no gateway-side diagram state, no diff tool.

## Sources used for the decisions

- Review report `~/Documents/zigmini-output/viewterview-review-20261218/viewterview-review.md` 4.5 (groups as one
  level, edge label of about 24 characters, loops, bidirectional edges; no edge styles, no nested groups) and
  4.3/2.2 (highlighting never re-runs layout; Understand-Anything `GraphView.tsx:1063-1064`).
- Bug 370 evidence (`.omo/evidence/bug370-diagram-render-7ea9f7de/README.md`): all 3 failed blocks used an edge
  `label`; one also had a loop. The 10 edge labels in those blocks are 2 to 17 code points long, so 24 covers them.
- Archify (tt-a1i/archify, Apache-2.0; README "Explore and share the output", `archify/references/viewer-runtime.md`):
  focusing a node shows its authored upstream/downstream relations, reuses only authored nodes and edges
  ("truthful interaction"), closes on outside activation and Escape, viewer state never changes the canonical
  drawing, and shared endpoints spread deterministically instead of piling arrows on one midpoint. No Archify code
  is copied.
- Graphviz `dot` / Sugiyama layering: break cycles by treating back edges as reversed for ranking, so the main
  flow stays top-to-bottom; edge labels become their own rank cell so they never overlap nodes.

## Version 1 (unchanged)

Version 1 acceptance, limits, layout and drawing stay exactly as on origin/dev `2441827fb`. Only two things are
added for version 1: the interaction below, and the invalid-block notice instead of a plain code block.

## Version 2 format

```
{"version":2,"title":"…","groups":[{"id":"gw","label":"Gateway"}],
 "nodes":[{"id":"a","label":"A","group":"gw","changed":true}],
 "edges":[{"from":"a","to":"b","label":"yes","bidirectional":true}]}
```

| Field | Rule |
| --- | --- |
| root | required `version`, `nodes`, `edges`; optional `title`, `groups`; no other key |
| `version` | JSON number 2 (1 selects version 1 rules) |
| `title` | plain text, 1-80 code points |
| `groups` | array, 0-8 items; each exactly `id` + `label`; id unique among groups; label plain text 1-32 |
| `nodes` | array, 1-16 items; required `id`, `label`; optional `group`, `changed` |
| node `id` | `[A-Za-z][A-Za-z0-9_-]{0,31}`, unique among nodes (groups use a separate namespace) |
| node `label` | plain text 1-48 |
| node `group` | string naming a defined group |
| node `changed` | boolean; `true` marks the node as changed |
| `edges` | array, 0-24 items; required `from`, `to`; optional `label`, `bidirectional` |
| edge `from`/`to` | existing node ids, not equal |
| edge `label` | plain text 1-24 |
| edge `bidirectional` | boolean; `true` draws arrowheads at both ends |
| duplicates | same ordered pair twice is rejected; a reversed pair is rejected when either edge is bidirectional |
| loops | allowed (a plain reversed pair without `bidirectional` is a two-node loop) |

Plain text = JSON string, not blank after trim, at most N Unicode code points, no U+0000-U+001F or U+007F.
Body limit 16,384 UTF-16 code units. Bracket nesting deeper than 8 is invalid (`json`).

## Validation order and reasons

The first failing check wins. Checks run in this exact order; both platforms must report the same reason and path.

1. Body longer than 16,384 -> `size`, path ``.
2. Nesting deeper than 8 (count `{`/`[` outside strings) -> `json`, path ``.
3. Not JSON, or the root is not an object -> `json`, path ``.
4. `version` missing or not the number 1 or 2 -> `version`, path `version`.
5. Root required keys in order `version, nodes, edges`: missing -> `missing`, path `<key>`.
6. Root unknown keys (v1 allows `title`; v2 allows `title`, `groups`): the first unknown key in UTF-16 code-unit
   sort order -> `key`, path `<shown key>`.
7. `title`: not a string -> `type`; else rule fails -> `text` (max 80); path `title`.
8. v2 `groups` if present: not an array -> `type` `groups`; more than 8 -> `count` `groups` (min 0, max 8).
   Each group `i` (path prefix `groups[i]`): not an object -> `type` `groups[i]`; missing `id`, then `label` ->
   `missing` `groups[i].id`; unknown key -> `key` `groups[i].<shown key>`; id not a string -> `type`
   `groups[i].id`; id pattern fails or duplicate -> `id` `groups[i].id`; label -> `type`/`text` `groups[i].label`
   (max 32).
9. `nodes`: not an array -> `type` `nodes`; count outside 1-16 -> `count` `nodes`. Each node `i`: not an object ->
   `type`; missing `id`, `label` -> `missing`; unknown key -> `key`; id not a string -> `type`; pattern/duplicate ->
   `id`; label -> `type`/`text` (max 48); v2 `group`: not a string -> `type`, undefined group -> `ref`; v2
   `changed`: not a boolean -> `type`. (v1 allows only `id`, `label`.)
10. `edges`: not an array -> `type` `edges`; more than 24 -> `count` `edges` (min 0, max 24). Each edge `i`: not an
    object -> `type` `edges[i]`; missing `from`, then `to` -> `missing`; unknown key -> `key`; `from` not a string
    -> `type` `edges[i].from`; `to` not a string -> `type` `edges[i].to`; unknown `from` -> `ref` `edges[i].from`;
    unknown `to` -> `ref` `edges[i].to`; from = to -> `self` `edges[i]`; v2 `label` -> `type`/`text` (max 24);
    v2 `bidirectional` not a boolean -> `type`; duplicate (rule above) -> `duplicate` `edges[i]`. (v1 allows only
    `from`, `to`.)
11. v1 only: a loop -> `cycle`, path `edges`.

Shown key: the key itself when it matches `^[A-Za-z0-9_-]{1,32}$`, otherwise `?`. Paths only ever contain the
fixed field names, numbers and shown keys, never other author text.

Notice text keys (web `web/i18n/diagram.js`, Android `DiagramsStrings`), English / Korean:

| key | en | ko |
| --- | --- | --- |
| `diagram.invalid.title` | Can't draw this diagram | 그릴 수 없는 도식입니다 |
| `diagram.invalid.size` | The diagram source is longer than 16,384 characters. | 도식 원문이 16,384자를 넘습니다. |
| `diagram.invalid.json` | The source is not a JSON object. | 원문이 JSON 객체가 아닙니다. |
| `diagram.invalid.version` | version must be 1 or 2. | version은 1 또는 2여야 합니다. |
| `diagram.invalid.missing` | {path} is missing. | {path} 칸이 없습니다. |
| `diagram.invalid.key` | {path} is not part of this format. | {path} 칸은 이 형식에 없습니다. |
| `diagram.invalid.type` | {path} has the wrong kind of value. | {path} 칸의 값 종류가 틀립니다. |
| `diagram.invalid.text` | {path} must be 1 to {max} characters of plain text. | {path}는 1~{max}자의 글이어야 합니다(제어 문자 불가). |
| `diagram.invalid.count` | {path} must have {min} to {max} items. | {path} 개수는 {min}~{max}개여야 합니다. |
| `diagram.invalid.id` | {path} must be a unique id: a letter, then up to 31 letters, digits, _ or -. | {path}는 겹치지 않는 id여야 합니다(영문자로 시작, 영문자·숫자·_·- 최대 32자). |
| `diagram.invalid.ref` | {path} names something that does not exist. | {path}가 가리키는 대상이 없습니다. |
| `diagram.invalid.self` | {path} connects a node to itself. | {path}는 노드를 자기 자신에 잇습니다. |
| `diagram.invalid.duplicate` | {path} repeats another edge. | {path}는 다른 선과 겹칩니다. |
| `diagram.invalid.cycle` | Version 1 cannot draw a loop. Use version 2. | version 1은 되돌아가는 흐름을 그릴 수 없습니다. version 2를 쓰세요. |

Only a complete exact fence gets the notice. Unfinished (streaming) fences stay ordinary Markdown as today. The
notice keeps the source foldout ("Diagram source" / "Show source") with the exact original fence.

## Logical layout (both versions, shared by both platforms)

Output per diagram: `nodes{id:[row,col]}`, `labels{edgeIndex:[row,col]}`, `groups{id:[rowStart,rowEnd,colStart,colEnd]}`,
`back[edgeIndex…]` (all 0-based, ranges inclusive).

1. Back edges (v2 only; v1 never has loops). Iterative DFS. Start order: nodes with in-degree 0 (all edges counted
   `from -> to`) in input order, then all nodes in input order. From node `u`, follow its edges in edge input order;
   edge `u -> v` is a back edge when `v` is on the current DFS stack; an unvisited `v` is entered.
2. Levels: longest path over the edges that are not back edges (same Kahn traversal as v1).
3. Rows: for level `L` = 0…max, one node row; then, only if a labeled edge has its source at level `L`, one label row.
   v1 and v2 without labels: row = level.
4. Lanes: lane key = node `group` or "" (no group). Lane order = first appearance in node input order.
5. Cells: in each (lane,row) the nodes of that level in input order, or the label cells of the labeled edges whose
   source is in that lane, in edge input order. Lane width = max(1, largest cell count in any row). Lanes take
   consecutive columns. `col = laneStart + index`. With no groups this is exactly the v1 column order.
6. Group box: its lane's column range; rows from the first to the last row that holds a member node.

## Drawing (version 2; version 1 keeps its exact current drawing)

- Each edge is drawn as segments: source -> label cell -> target when labeled, else source -> target. A segment
  leaves the bottom of its start item and enters the top of its end item.
- Ports: for a node with n leaving segments, sort them by (end column, edge index) and place exits at
  `left + width*(k+1)/(n+1)`. Entries at the top are spread the same way (sorted by start column, edge index).
  Label cells use their centre.
- Gap band: horizontal segment pieces in the gap below row r use only the band `[rowBottom+12, rowBottom+36]` when
  the row gap is 48 (no groups) or `[rowBottom+8, rowBottom+32]` when the gap is 72 (diagram has groups; the lower
  part of the gap holds group labels). All pieces that use one gap (adjacent segments leaving row r, gutter
  segments leaving row r, gutter segments entering row r+1) are sorted by (edge index, segment order) and get
  evenly spaced y values in the band.
- Adjacent segment (end row = start row + 1): down to its band y, across, down into the end.
- Gutter segment (any other case, including back edges): down to its band y below the start row, right to the gutter
  `x = contentRight + 12 + 8*k` (k = gutter segment order), up or down to its band y in the gap above the end row,
  left to the entry x, down into the end. When a gutter segment enters row 0, reserve one gap of space above row 0.
  Reserve 32 px above row 0 when a group starts at row 0 (label strip).
- Arrowhead at the target. Bidirectional: also at the source. Back edges: dashed line.
- Group box: a tinted rectangle 8 px outside its cells, label inside a strip above the first member row, behind
  edges and nodes, not interactive, never dimmed.
- Changed node: warning-colour border plus a 3 px inner bar on the left (a shape cue, not colour only), and
  "(changed)"/"(바뀜)" in the text alternative.

## Interaction (both versions)

- Selection: none, one node, or one edge.
- Node selected: the node is "selected"; every node joined to it by an edge in either direction is "related"; those
  edges and their label cells are "active"; all other nodes, edges and label cells are "dimmed". Groups stay as is.
- Edge selected: that edge and its label cell are "active", both ends are "related", the rest is dimmed.
- Activate the same item again, press Escape, or activate empty diagram space: the selection clears. Activating
  another item moves the selection.
- Activation: click/tap; keyboard Enter or Space on a focused node or edge. Web: nodes are `role=button`
  `tabindex=0` `aria-pressed`; each edge has one keyboard stop (the SVG hit path); label cells are clickable but not
  extra tab stops. Android: nodes are focusable/clickable with selected state; each edge has a focusable handle at
  its arrowhead; taps within 12 dp of an edge line select it.
- Highlighting only changes colours, opacity and stroke width. It never changes any item size, never re-runs layout,
  and keeps the scroll position. Text inside nodes stays selectable (a click that ends a text selection does not
  toggle).
- Screen readers: a polite live region states the selection, e.g. "Selected: Gateway. Goes to: Store, Reply. Comes
  from: Request." / "선택함: 게이트웨이. 나가는 흐름: 저장소, 답. 들어오는 흐름: 요청."; for an edge "Selected: A → B
  (label). Ends: A, B."; on clear "Selection cleared." / "선택을 풀었습니다.". The relation list also names edge
  labels, "(both ways)"/"(양방향)", "(goes back)"/"(되돌아감)", changed nodes and group members.
- Web streaming re-render keeps the selection of the same diagram (by position), as it already keeps the source
  foldout state. Android keeps it through `key(block.source)`.

## Old Android apps

An app built before this change returns null for `version: 2` (`DiagramParser.kt` checks `version == 1`), so the
block stays an ordinary code block. This is the current, accepted behaviour.

## Decisions added by work 893de5cc (supersede earlier text where they differ)

- Format source: `docs/zigmini-diagram.schema.json` (JSON Schema 2020-12, v1 and v2 in `oneOf`). Limits, keys and
  types live there. `test/unit/diagram-format.test.ts` checks that the web limits, the per-request rule line, the
  manual (EN/KO) and every shared case agree with it (a small in-test schema walker, no new dependency).
- Shared cases moved to `android/core/src/test/resources/diagram-conformance.json`: the Android Docker build mounts
  only `android/` (`android/build.sh` `-v "$HERE":/work`); same precedent as `compaction-envelopes.json`, which
  `test/unit/hub.test.ts` reads. Android app tests read it as `../core/src/test/resources/diagram-conformance.json`.
- Case fields: `padTo` pads the compact body with trailing spaces to that many UTF-16 units. `text` cases carry
  `max`; `count` cases carry `min` and `max` (the notice placeholders). `layout` and `selection` are optional.
- Unknown keys at every level (root, group, node, edge) report the first unknown key in UTF-16 sort order.
- API. Web: `validateDiagram(body)` returns `{ diagram }` or `{ error: { reason, path, min?, max? } }`;
  `parseDiagram(body)` stays (diagram or null); `diagramLayout(diagram)` returns the logical layout;
  `diagramSelection(diagram, selection)` returns `{ related: id[], edges: index[] }`. Android mirrors these
  (`validateChatDiagram`, `parseChatDiagram`, `diagramLogicalLayout`, `diagramSelection`).
- Selection results: `related` lists the joined nodes in node input order (never the selected node itself);
  `edges` lists active edge indexes ascending.
- Announcement: "Selected: <label>[ (changed)][, group <group label>]. Goes to: <to label>[ (<edge label>)][ (both
  ways)][ (goes back)], .... Comes from: <from label>[...], ...." Parts with no items are left out. Goes to = edges
  whose `from` is the node; Comes from = edges whose `to` is the node, each in edge input order.
- Token cost: version 2 only adds optional keys. The same picture in version 2 differs from version 1 only by the
  digit in `"version":2` (same length). An edge label costs `,"label":"<text>"` instead of an extra label node and
  a second edge, which version 1 authors used before.
- Draft changes left by work df9b799d: the manual's diagram section and the rule line are kept (rule line shortened
  and generated from the schema); the rewrite of the collaboration diagram in the manual was reverted (it changed
  what the picture says and is not needed; version 1 still renders).
- Bottom reserve: when a back edge's line starts in the last row (its source row, or its label row when labeled),
  reserve one row gap (48, or 72 with groups) below the last row so its band stays inside the scroll area.
- Every non-adjacent segment has its own gutter x; no two lines end on the same point.
- Ports: at an exit and at an entry, adjacent segments come first (sorted by the other end's column, then edge index)
  and gutter segments last, so a line that turns right to the gutter never crosses another line under the item.
- An empty fence (closing line right after the opening line) is not an exact fence on either platform: it stays an
  ordinary code block, no notice (the web expression needs one body line).
