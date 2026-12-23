# Improvement 683 contract: automatic cleanup of leftover update files (work 4a569401)

Base: branch `improve/auto-clean-update-files-4a569401`, made from `improve/update-tgz-680` at `ffa8be7a5` (improvement 680).

## Behavior

- One switch and one period in Settings > Cleanup (web only; the Android app has no Cleanup screen).
- Off by default. Period default 7 days. Choices 1, 7, 30 days, or a custom whole number of days from 1 to 365.
- When on, the gateway runs `housekeeping.clean({ collectors: ["update-file"] }, "auto")` once per period. Only the
  "Leftover update files" collector (improvement 680 rules: the newest `prev-*.tgz` stays, a running update's packages stay).
  Removal goes to the Trash, as in Cleanup. Audit lines: `actor: "auto"`, `trigger: null`.
- The first run is one period after the switch was turned on. Later runs are one period after the last run.
  next = max(since, lastRunAt) + days * 1 day. The saved file keeps `since` and `lastRunAt`, so a restart keeps the period.
- Never runs while an update runs (`updateRunning(readState(home), now)`); it runs on the first check after the update ends.
- The gateway checks once a minute (the existing reminder tick) and once at start.

## Saved file

`<data>/auto-clean.json` (`runtimePaths().autoCleanFile`, test override `ZGW_AUTO_CLEAN_FILE`):

```json
{ "enabled": false, "days": 7, "since": null, "lastRunAt": null }
```

`since` and `lastRunAt` are ISO strings or null. A missing or unreadable file reads as the default (off, 7 days).

## HTTP API (web port only, same place as the other /api/housekeeping routes)

`GET /api/housekeeping/auto-clean` -> 200

```json
{ "enabled": false, "days": 7, "choices": [1, 7, 30], "min": 1, "max": 365, "lastRunAt": null, "nextRunAt": null }
```

`nextRunAt` is an ISO string when enabled, else null. `lastRunAt` is an ISO string or null.

`PUT /api/housekeeping/auto-clean` with body `{ "enabled"?: boolean, "days"?: number }` (at least one field):

- 200 with the same body as GET after saving.
- Turning on from off sets `since` to now. Turning off sets `since` to null (keeps `lastRunAt`). Changing `days` keeps `since` and `lastRunAt`.
- Every 400 body carries `min: 1, max: 365` too.
- 400 `{ "error": "setting_required" }`: body is not an object or has neither field.
- 400 `{ "error": "enabled_not_boolean" }`: `enabled` is present and not a boolean.
- 400 `{ "error": "days_not_integer", "min": 1, "max": 365 }`: `days` is present and not an integer number (null, string, 2.5).
- 400 `{ "error": "days_out_of_range", "min": 1, "max": 365 }`: `days` is an integer outside 1..365.
- Nothing is saved on any 400.

## Web (web/gc.js, web/app.js, web/index.html, web/i18n/main.js, web/style.css)

- Shown inside `<section id="gc">`, below the audit list.
- The switch PUTs `{ enabled: !enabled }`. Choosing 1, 7 or 30 PUTs `{ days }`. Choosing custom shows a number input
  (min 1, max 365, step 1) and a Save button; Save PUTs `{ days: Number(text) }` (a text that is not a number sends null).
- After 200 the controls show the answer. After 400 the error line shows the translated reason with min and max, and
  the saved values stay as they were.
- A status line shows "Next run: <time>" when on, and "Last run: <time>" when there was one.

## Why 1..365

1 is the smallest unit of the period. Over a year the switch does nothing useful in practice, and the bound keeps
`days * 1 day` far inside safe integer range.
