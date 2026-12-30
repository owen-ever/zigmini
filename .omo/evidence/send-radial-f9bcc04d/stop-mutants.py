#!/usr/bin/env python3
"""Source mutants of the lines that SendModeScreenTest.onePressStopsAnAnswerWhileTheMenuIsOpen watches (improvement 924).

  stop-mutants.py pick <seed> <count>        the ids of a run, one a line; the same seed picks the same ones
  stop-mutants.py apply <id> <android dir>   changes that copy of the app; an anchor that is not there exactly once is an error
"""
import random, sys
UI = "app/src/main/kotlin/dev/zigmini/app/ui/"
TELL = "SideEffect { radial.tell(modes, state.hand, if (state.chat.running) actions.interrupt else null, send) }"
PLACE = "            if (radial.stopAt != Rect.Zero) stopping?.place(radial.stopAt.left.roundToInt(), radial.stopAt.top.roundToInt(), zIndex = 1f)\n"
MUTANTS = {
    "tells-no-stop": ("ChatScreen.kt", TELL, TELL.replace("if (state.chat.running) actions.interrupt else null", "null")),
    "tells-stop-when-idle": ("ChatScreen.kt", TELL, TELL.replace("if (state", "if (!state")),
    "tells-only-once": ("ChatScreen.kt", TELL, TELL.replace("SideEffect {", "remember(radial) {")),
    "forgets-stop": ("RadialSkills.kt", "        this.stop = stop\n", ""),
    "dead-stop": ("RadialSkills.kt", "iconSize = 14.dp, onClick = stop,", "iconSize = 14.dp, onClick = {},"),
    "stop-closes-the-menu": ("RadialSkills.kt", "iconSize = 14.dp, onClick = stop,", "iconSize = 14.dp, onClick = { radial.close(); stop() },"),
    "stop-is-not-placed": ("RadialSkills.kt", PLACE, ""),
    "stop-tells-no-place": ("RadialSkills.kt", "fun stopButton(): Modifier = Modifier.onGloballyPositioned { stopAt = it.onScreen() }", "fun stopButton(): Modifier = Modifier"),
    "menu-is-not-handed-over": ("RadialSkills.kt", "        over.radial = radial\n", ""),
}
if sys.argv[1] == "pick":
    print("\n".join(random.Random(int(sys.argv[2])).sample(sorted(MUTANTS), int(sys.argv[3]))))
else:
    name, old, new = MUTANTS[sys.argv[2]]
    path = sys.argv[3] + "/" + UI + name
    text = open(path, encoding="utf8").read()
    if text.count(old) != 1: sys.exit(f"{sys.argv[2]}: the anchor is there {text.count(old)} times")
    open(path, "w", encoding="utf8").write(text.replace(old, new))
    print(f"{sys.argv[2]} {name}: {old.strip()[:150]} -> {new.strip()[:150] or '(removed)'}")
