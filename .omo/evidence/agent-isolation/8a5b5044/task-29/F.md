# task-29 F (failure / misleading-claim review)

- Malformed fence: the 2.13 opener carried prose after `zigmini-diagram`, so the block showed as source; prose moved above the fence (EN/KO). Diagram cycles and >48 code point labels are rejected by parseDiagram (web/diagram.js); both fixed, checked with the real parser (H.md).
- Older clients: manual keeps "An older app shows 'Review this access request on the web'" (unchanged, still true). Android now names Close session / Archive session (bug 550).
- Unavailable capability is not described as runnable: computer, omo_browser_bridge, omo_desktop_toolkit are documented as in neither list (operator) and bug 549 records the catalog flag for todo 30. Shell and code execution are described as not requestable/addable, not as grantable.
- No permission is claimed from prompt wording: every statement cites code (H.md table). The design doc's broken sentence ("- 허가는 확인함의 " ending mid-sentence before 4.3) was completed.
- Corrections to the brief: devin-agent is not blocked (src/agent/model-lanes.ts, guards :40, ledger 813), so the docs say so instead of "devin blocked".
- Engine statement: docs say "the patched OMO 5.1.79 engine that release installs" and do not name a zgw revision; the deploy manifest still lacks the t02 capability (bug 522, todo 30 release gate).
- Pre-existing broken anchors seen during the link check (not changed): patch-notes table links for 290, 293, 294.
