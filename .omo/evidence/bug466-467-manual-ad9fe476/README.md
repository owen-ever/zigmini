# Web manual: bugs 466 and 467

Baseline: `61a89523`; release comparison: `v1.4.0-beta` (`fcfbd014`). The release and baseline manual HTML, CSS, JavaScript, endpoint, documents and npm file list are identical. The release conclusion is from Git, not a production browser test. Production requests were read-only: `GET /api/health` and the staged security scanner's baseline revision check.

## Reproduction

Layout: one centered manual overlay above Settings; the manual body owns vertical scrolling, and wide tables and code blocks scroll within their own bounds.

The fixed Settings and Manual overlays are siblings, not a side-by-side layout. Before the fix, Markdown intrinsic width made the Manual overlay's implicit auto column 4971px (English) or 3025px (Korean) on desktop. The 760px card was centered in that track, not the window. The layouts at the two DPRs matched. The physical extended display was not tested.

| CSS viewport | English before, card x range | Korean before, card x range | Both after |
| --- | ---: | ---: | ---: |
| 2048×1237 | 2130–2890 | 1157–1917 (offset, not clipped) | 644–1404 |
| 1440×900 | 2130–2890 | 1157–1917 | 340–1100 |
| 900×900 | 2130–2890 | 1157–1917 | 70–830 |
| 390×844 | 0–4969 | 0–3023 | 0–390 |

Coordinates are rounded; see `before/geometry.json` and `after/geometry.json` for exact values. Both languages returned HTTP 200 and rendered even before the change. The English card was entirely off-screen at the three desktop widths. At 390px the mobile full-width rule filled the intrinsic track, so both cards were clipped. The fix bounds the grid column to the overlay's available width without a viewport-specific offset.

## Browser and cleanup

Aside CLI `openTab` activated the task tab despite a requested background option, so it was closed and not used for captures. BrowserSkill in its own unfocused Agent Window reproduced the English offset once, but twice failed the matrix with `cooperation_sync_required` (including after the cooperation wait). Each session stopped in `finally`. Captures use OmOWright-controlled headless Chrome over a pipe with a fresh temporary profile, muted audio and fake media devices, on an isolated gateway and fake engine. Each stage has 16 PNGs: `before/` and `after/`, with filenames `<en|ko>-<width>x<height>-<1|2>x.png`. The final run matched the fresh un-emulated reference `[756,469,1]` after clearing CDP emulation and before closing Chrome. The earlier baseline run also cleared emulation but compared against OmOWright's injected initial desktop viewport, so that cleanup assertion exited nonzero after saving all 16 captures. No QA process or home remained.

The inherited shared Node compile cache gained entries during the early runs. It was not deleted or otherwise cleaned because unrelated processes share it. Later commands removed the inherited cache setting. The production `data` subtree was excluded from all file enumeration and was not opened.

## Test results

- `unit-before.log`: 0 passed / 1 failed (implicit grid track).
- `unit-after.log`: 33 passed / 0 failed.
- `contract-after.log`: 1 passed / 0 failed (exact Markdown body on both ports, app auth rejection).
- `typecheck.log`: `tsc --noEmit` passed.
- `mutation.log`: seed `464284954`; omitted track and auto-minimum track both killed. JSON in `../mutation/2026-11-27T040125.790Z-manual-layout-seed464284954.json`.

## Manual copy candidates (no edits)

- Both manuals `:28–31`: old Terra rollout. Current upstream pin is OMO 5.1.79 / senpi 2026.11.18-3 (`src/engine/compat.json:2–4`); the gateway build is `5.1.79-zgw.6` (`host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json:8`). GPT-6.2 Sol and Astra are available through the ChatGPT subscription; Sol is the default for a new ChatGPT session without a model (`CHANGELOG.md:90,94`).
- Both manuals `:395`: web switch is to the other language, not always English. The English manual offers Korean in the header and first link (`web/app.js:5532,5575–5581`, `docs/manual.md:1`).
- Both manuals `:397`: the web missing-file notice is for 404. Transport and other HTTP failures use separate messages (`web/manual.js:30–35`).
- Both manuals `:455`: managed-agent tool prerequisite names historical `5.1.51-zgw.6`; distinguish minimum historical support from the currently shipped `5.1.79-zgw.6` build.
- Both manuals around `:611`: the work-status explanation omits current model and thinking-level labels, recent model history, and the no-record state (`web/workstatus.js:72–85,404–417,594–606`).
