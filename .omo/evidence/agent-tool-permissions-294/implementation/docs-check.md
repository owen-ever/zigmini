# 294 item 12 docs check

Tree: ~/Developer/zigmini-gateway-wt/exec-agent-tools-83f99d33 (uncommitted, based on e2325f71). Checker: the item 12 executor, using a one-time read-only script in the eval kernel. No test pins prose.

## Changed files (git diff --stat, 100 insertions)

CHANGELOG.md, README.md, README.ko.md, android/README.md, android/README.ko.md, assets/agent/gateway-rules.md, docs/agent-sessions-design.md, docs/manual.md, docs/manual.ko.md, docs/operator.md, docs/operator.ko.md, docs/patch-notes-next.md.
assets/agent/gateway-request-rules.md: unchanged. The request rule (ASD-STE100 and diagrams) has nothing about tools, so it needs no change.

## Acceptance coverage (manual 2.11 "Tool permissions" / "도구 권한", operator "Agent tool permissions" / "에이전트 도구 권한")

| Topic | Covered |
| --- | --- |
| Persistent grants | yes |
| Edit scope (narrow at once, widen through the inbox) | yes |
| Revoke access and Revoke all tool access | yes |
| A separate one-time confirmation for external actions | yes |
| Legacy migration by consent, switched at the next idle point | yes |
| Aside access only to a tab the user picks | yes |
| Confined code and command execution | yes |
| Engine requirement: manifest revision 6, 5.1.51-zgw.6, refused before activation (engine_capability_missing) | yes (manual, operator, README) |
| Android inbox card (manual 4.3, android README) | yes |

## Common rule change

- Name: shared rule item 9 (id `8f15d4`, browser order). File: `assets/agent/gateway-rules.md`. The item keeps its id, and one sub-bullet was added.
- Target: main and work sessions. The sub-bullet says that registered agents use only `zgw_aside`, and only on the tab the user picked and allowed. The exception doesn't apply to main or work.
- When: sessions started after the gateway update that ships it. This is stated in CHANGELOG.
- The rule tests (test/unit/agent-rules*.ts) don't reference `8f15d4` or Aside text (grep result was empty).

## Checks

- Diagram schema: both blocks (manual.md and manual.ko.md) are version 1 with 8 nodes and 8 edges. IDs match the pattern, labels are 48 code points or fewer, the title is 80 or fewer, there are no extra keys, no duplicate edges, no self links and no cycles. Result: pass.
- Links: 7 new links were resolved to existing files and heading anchors (manual.md#tool-permissions, manual.ko.md#도구-권한, patch-notes #294 anchor). Result: all pass.
- Dictionary labels: every bold or quoted UI label in the added lines was found in web/i18n/*.js (agents.tool.*, decisions.tool.*, toolGrant.*, agents.field.tools.web.label) or in ScreensStrings.kt (screens.tool.*). The only items not in a dictionary were diagram labels, patch-note field headings, quotes of the user, the engine's own "Allow always" / "항상 허용" wording, and design-doc prose. None of these is a UI label. English docs use English labels and Korean docs use Korean labels. I corrected the Korean switch label to "웹 리서치 (web_search, webfetch)" from the dictionary.
- Home paths and dashes: added lines contain no `/Users/` and no em or en dash. Home paths are written with `~`. No personal names.
- Bug number: origin/dev patch notes end at 310. Other refs already use 311 (docs/cross-model-close) and 312 (feat/agent-collaboration-292-5b22e7fc). Bug 313 is not used anywhere in local or remote refs, so the new bug is 313.
- Item 294 had no entry in the patch notes. I added a table row and a section with status "수정 중", version "미정(버전 미배정)" and owner work 83f99d33.

## Not done

- No commit, no push, no test run. This work changes documents only.
