# Characters an agent writes: version 1 vs version 2 (work 893de5cc)

Compact JSON (JSON.stringify), UTF-16 code units.

| Picture | v1 | v2 |
| --- | --- | --- |
| same 3-node flow | 223 | 223 |
| one labeled step (v1: extra label node + edge; v2: label key) | 177 | 141 |
| groups, edge labels, changed node, both-way edge (shared case "v2 groups labels and both ways") | not drawable | 537 |

Per-request rule line: 177 -> 495 characters (see rule-line-before-after.md).
