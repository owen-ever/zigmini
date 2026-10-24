# Chat diagrams: local implementation contract

## Baseline and scope

- Work: 78cbbf36, command 1. Owned tree: `~/Developer/zigmini-diagrams-78cbbf36`.
- Origin dev: `55fd077a29e5084f84123f5c6cd498918d93a984`.
- Published beta.7 tree: `3537547580041a4fe275d344af5392b8df9ba712`.
- Target release: `0.9.0-beta.1`; no version assignment, publication, dev integration or installed update in this local task.
- Engine `5.1.35-zgw.8` remains immutable. No new dependency or engine change is needed.
- Existing message text already travels through native response, gateway events, storage, history and clients.
  Web currently sanitizes Markdown code blocks. Android currently renders text and tables.
  A diagram fence can use this existing authenticated text boundary without a new asset endpoint.
- The four uncommitted beta.7 publication-record files remain in `~/Developer/zigmini-release-prep-52ea26a7`.
  This change must later combine only its Unreleased and item 180 edits with those records.
  Do not copy their whole files or mark shipped features as unshipped.

## Authoring and rendering contract

Use a complete, unindented triple-backtick fence with exact language `zigmini-diagram`.
Its body is JSON:

```json
{"version":1,"title":"Request flow","nodes":[{"id":"request","label":"Request"},{"id":"reply","label":"Reply"}],"edges":[{"from":"request","to":"reply"}]}
```

- Required root keys: `version`, `nodes`, `edges`. Optional: `title`. No other keys.
- `version` is the number 1. `title` is a nonblank string of at most 80 Unicode code points.
- 1 through 16 nodes. Each has exactly `id` and `label`.
- IDs match `[A-Za-z][A-Za-z0-9_-]{0,31}` and are unique.
- Labels are nonblank strings of at most 48 Unicode code points.
- 0 through 24 edges. Each has exactly `from` and `to`. Both name existing nodes.
- Duplicate edges, self edges and cycles are unsupported. A structure is a directed acyclic graph.
- At most 16,384 UTF-16 code units in the JSON body. Reject before parsing.
- Titles and labels are plain text, not Markdown/HTML/URLs. Reject control characters
  U+0000 through U+001F and U+007F. No diagram field requests network or local-file access.
- Render only complete fences. Streaming with an unfinished fence remains readable source.
  Completed valid fences can render during streaming; final/history use the same renderer.
- Invalid/unknown/oversized input remains its existing code/source display. Never hide it.
- Source is available beside/below valid diagrams, selectable and copyable. Message references
  retain the original message text; diagrams never replace stored text.
- Render edges as inert graphics and node labels as native selectable text. Do not inject
  user SVG, HTML, scripts, URLs, CSS or external fonts. No remote rendering.
- Layout is top-to-bottom. Kahn traversal assigns each node the maximum parent depth plus one.
  Nodes within a level retain input order. Disconnected roots start at level zero.
- Use scrollable intrinsic-width content rather than shrinking labels on phones.
  Keep diagram content inside a bounded viewport, with keyboard/accessibility description,
  and preserve ordinary chat scrolling and controls. Use existing UI tokens and native text sizing.
- Source foldout is local UI state, not a new setting. No new editor, dashboard or export feature.

## Work ownership

- Web lane: `web/diagram.js`, its declaration if needed, `web/app.js`, `web/style.css`,
  `web/DESIGN.md`, `test/unit/diagram-web*`, `test/mutation/diagram-web.test.ts`.
- Android lane: diagram parser/UI, narrow integration in Markdown/Screens, Android design contract,
  nearby Android diagram tests and mutation tests. No build version changes.
- Delivery lane: `test/fixtures/diagram-*`, `test/contract/diagram*.test.ts`.
  Real gateway and isolated native fixture model, never a real paid provider.
- Parent: paired documentation, request-rule sentence, item 180/Unreleased, integration and real QA.
- Independent final reviewer reads the integrated implementation and actual evidence once parent QA ends.

## Verification matrix fixed before implementation

All checks use the above baseline plus these uncommitted feature changes.
Runtime is the repository's Bun toolchain and existing Android SDK/build harness.
Heavy commands use `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy KIND -- COMMAND`;
shared caps are total 2, test 2, Android 1, mutation 1.

| Check | Input and required result | Owner / command or surface |
| --- | --- | --- |
| Type/unit/contract | All required existing assertions pass, no weakened checks | Parent: `bun run test:all`, test slot, explicit immutable `.8` candidate |
| Android | Core/app tests and assemble succeed | Android lane/parent: `./android/build.sh test`, Android slot |
| Parser/renderer | Flow and branching structure; exact size boundaries; malformed, unfinished, unknown, cyclic and hostile plain labels | Each implementation lane: nearby tests |
| Mutation | At least 20% of new cases execute against actual changed-source mutants; fresh seed, bounded count/time; no survivors | Lanes then parent: `bun run test:mutation diagram-web` and Android diagram mutation command |
| Transport | Synthetic fixture response traverses real native adapter, bridge and gateway into web/app events, not seeded success only | Delivery lane: diagram contract test |
| Persistence | Same complete source after history, reconnect and gateway restart; reference keeps original text | Delivery test and parent real clients |
| Authorization | Unregistered app denied; registered app admitted; unrelated conversation reference denied; separate gateway has no diagram state | Delivery contract and Android existing isolation path |
| Request rules | Exact loaded file is delivered once through existing hook; no prompt prose snapshot | Existing request-rule contract in `test:all` |
| Web view | Desktop 1440 and phone 390/320, existing light/dark, normal and enlarged text; no diagram overlap or clipped labels | Parent: Aside first, real gateway UI; screenshot and DOM evidence |
| Android view | Owned emulator, light/dark, normal and 1.5 font scale; actual chat rendering, source and horizontal navigation | Parent: existing allowed capture harness; no phone install |
| Compatibility | Ordinary text, code, image, table, selection/copy and references remain usable | Existing tests plus mixed real-client fixture |
| Security | All authored source/evidence and built APK checked by fixed repository scanner; no scanner/allowlist change | Parent: documented security commands and `test:all` |
| Final review | No unresolved in-scope finding; pre-existing limitations explicitly separated | One independent reviewer |
| Cleanup | Owned gateways, native children, browser tabs, emulator, watchers and transient runtime directories removed | Parent, with process/resource evidence |

Before/after heavy work inspect disk, fseventsd and large Bun/Node memory.
Observe exact events before triggers, with bounded timeouts; no fixed sleep or timing-luck loop.
Keep first failures and repair evidence. Do not add a second full verification cycle after clean criteria.
