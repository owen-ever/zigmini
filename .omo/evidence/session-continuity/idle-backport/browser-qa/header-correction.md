# True-mobile header correction

Fresh independent QA reproduced live controls clipped at 390 CSS pixels:
the header content measured 516 pixels during transition and 445 when settled.
Original failed captures and assertions remain in this directory.

The parent applied the already verified existing-theme header rules from the
clients tree, without importing its inbox feature: flexible header height,
wrapping action controls with a shrinkable/truncated topic, and the corrected
two-column tablet grid when the rail is hidden.

The existing owned-browser driver now accepts a separate evidence destination
so reruns cannot overwrite the original failure. Monitor
`mon_JJHJJDVG4Q98T0AA` ran it against the modified source and exited 0.
Evidence: `after-header-fix/raw-dom-assertions.json` and its six fresh PNGs.

At 390x844, DOM measurements confirm a 390-pixel header and document, all
visible action controls within x=374, no horizontal overflow and no status/
action overlap. Transition, unrelated conversation, settled, deferred and
reconnect cases passed. Draft retention and actual disabled properties passed.
Owned fixture and browser/profile cleanup completed.

Parent opened and inspected the actual 390-pixel transition and settled PNGs
and the 1440x900 transition PNG. All header controls and the transition label
are readable; mobile uses two rows. The settled screenshot was also opened
individually to rule out an attachment-rendering ambiguity in the batched view.
No clipped control remains in the actual PNG. The microphone permission notice
is the controlled browser fixture's pre-existing permission behavior.

This is parent QA evidence, not final independent maintenance approval.
