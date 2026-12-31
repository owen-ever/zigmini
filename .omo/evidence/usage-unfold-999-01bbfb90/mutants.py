#!/usr/bin/env python3
"""Puts the code mutants of the screen lines that improvement 999 changed into a copy of the android folder, all at once, and prints their names in the
random order of a seed. Each one sleeps until ZGW_SCREEN_MUTANT has its name, so one build serves them all, and without a name the code does what the
real one does. The rule keptScroll has its own mutants in MotionMutationTest.

    mutants.py <copy of the android folder> <seed>
"""
import pathlib
import random
import re
import sys

UI = "app/src/main/kotlin/dev/zigmini/app/ui/"
IMPORT = "import androidx.compose.ui.Modifier\n"
SWITCH = """package dev.zigmini.app.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

private val awake = System.getenv("ZGW_SCREEN_MUTANT").orEmpty()

internal fun mutant(name: String) = awake == name

@Composable
internal fun UnfoldingOr(atOnce: Boolean, open: Boolean, gap: Dp = 0.dp, content: @Composable () -> Unit) {
    if (!atOnce) Unfolding(open, gap, content) else if (open) Box(Modifier.padding(top = gap)) { content() }
}
"""
EDITS = [
    ("Motion.kt", IMPORT, IMPORT + "import androidx.compose.ui.draw.drawWithContent\nimport androidx.compose.ui.graphics.drawscope.clipRect\n"),
    ("Motion.kt", "Modifier = graphicsLayer { clip = glides() }",
     'Modifier = if (mutant("hidden-buttons-take-a-press")) drawWithContent { if (glides()) clipRect { this@drawWithContent.drawContent() } else drawContent() } '
     "else graphicsLayer { clip = glides() }"),
    ("Motion.kt", "if (before >= 0) scroll", 'if (before >= 0 || mutant("the-first-measure-counts-as-a-change")) scroll'),
    ("Motion.kt", "seen[0]) - scroll.value).toFloat()", 'seen[0]) - (if (mutant("a-page-sent-back-to-its-end-goes-twice")) at else scroll.value)).toFloat()'),
    ("Frame.kt", ".keepsPlace(scroll) { usageHeight[0] }", '.let { if (mutant("the-page-keeps-no-place")) it else it.keepsPlace(scroll) { usageHeight[0] } }'),
    ("SideColumn.kt", ".keepsPlace(scroll) { workTop ?: 0 }", '.let { if (mutant("the-side-column-keeps-no-place")) it else it.keepsPlace(scroll) { workTop ?: 0 } }'),
    ("SideColumn.kt", "Modifier.zIndex(1f).align(", 'Modifier.zIndex(if (mutant("the-panel-that-leaves-covers-the-button")) 0f else 1f).align('),
    ("SideColumn.kt", "Unfolding(shown, gap = STRIP_GAP) {", 'UnfoldingOr(mutant("the-number-of-the-strip-is-there-at-once"), shown, gap = STRIP_GAP) {'),
    ("Usage.kt", "(view.usage != null || view.failure != null)",
     '(view.usage != null || (view.failure != null && !mutant("a-failed-read-shows-nothing")) || (view.loading && mutant("the-first-read-shows-its-words")))'),
    ("Usage.kt", "    Unfolding(shown) {\n", '    UnfoldingOr(mutant("the-panel-is-there-at-once"), shown) {\n'),
    ("Usage.kt", "Unfolding(usage != null, gap) {", 'UnfoldingOr(mutant("the-values-are-there-at-once"), usage != null, gap) {'),
    ("Usage.kt", "Unfolding(notice != null, gap) {", 'UnfoldingOr(mutant("the-words-go-at-once"), notice != null, gap) {'),
    ("Usage.kt", "{ if (!shown) picked = null }", '{ if (!shown && !mutant("the-next-gateway-begins-with-the-accounts")) picked = null }'),
    ("Usage.kt", "val seen = lastWhile(shown, view)", 'val seen = if (mutant("what-folds-away-loses-its-values")) view else lastWhile(shown, view)'),
    ("Usage.kt", ".heightIn(min = TOUCH_MIN).testTag(\"usage-notice\")", '.heightIn(min = if (mutant("a-new-try-makes-the-line-lower")) 0.dp else TOUCH_MIN).testTag("usage-notice")'),
]


def main() -> None:
    root = pathlib.Path(sys.argv[1]) / UI
    for file, old, new in EDITS:
        text = (root / file).read_text()
        if text.count(old) != 1:
            sys.exit(f"{text.count(old)} places in {file} for: {old}")
        (root / file).write_text(text.replace(old, new))
    (root / "ScreenMutants.kt").write_text(SWITCH)
    names = sorted({name for _, _, new in EDITS for name in re.findall(r'mutant\("([^"]+)"\)', new)})
    random.Random(int(sys.argv[2])).shuffle(names)
    print("\n".join(names))


main()
