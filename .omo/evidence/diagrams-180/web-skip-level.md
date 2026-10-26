# Skip-level web QA fixture

This is the concrete graph from the parent routing finding and the unit guard.
Paste the following complete fence as ordinary message text:

```zigmini-diagram
{"version":1,"title":"Skip-level edge","nodes":[{"id":"A","label":"A"},{"id":"B","label":"B"},{"id":"C","label":"C"}],"edges":[{"from":"A","to":"C"},{"from":"A","to":"B"},{"from":"B","to":"C"}]}
```

Expected: A, B and C occupy three successive levels. A-to-C leaves below A,
travels right of every node box, descends in the 24px gutter, and enters C
from the row gap above it. The long vertical segment never crosses B.
A-to-B and B-to-C use their normal row-gap paths.

The unit guard executes actual `createDiagram` and `diagramLevels` source.
It supplies deterministic native-box measurements and publishes the subscribed
ResizeObserver signal at normal and 1.5 text sizes. It checks line-segment
intersection against all three boxes, gutter bounds, three edge paths and
observer disposal. This is algorithm/renderer evidence, not browser geometry.

The parent still owns actual desktop/phone rendering, source selection/copy
and references. The diagram module exports/declarations, `renderMarkdown`
call boundary, `dataset.raw` and reference behavior are unchanged by this repair.
