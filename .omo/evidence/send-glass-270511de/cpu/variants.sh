#!/usr/bin/env bash
# Work 270511de: does the invisible fourth wave cost anything, and do the two still CSS blurs? Each candidate is laid over the shipped stylesheet.
here="$(cd "$(dirname "$0")" && pwd)"; web="$(git -C "$here" rev-parse --show-toplevel)/web"; export ONLY_SHOWN=1
surge='.send-mode:not(:hover, :focus-visible, :active) .surge { display: none; }'; blur='.send-mode :is(.core, .dense) { filter: none !important; }'
for order in "now surge blur both" "both blur surge now"; do for name in $order; do
	case "$name" in now) css="";; surge) css="$surge";; blur) css="$blur";; both) css="$surge $blur";; esac
	n="$name-$([ "$order" = "now surge blur both" ] && echo a || echo b)"
	EXTRA_CSS="$css" bun "$here/measure.ts" "$web" "$n" "$here/variants" gpu 1 | grep -E '^CPU|LEFT'
done; done
