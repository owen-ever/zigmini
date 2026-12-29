# Fonts: the contract between the gateway, the web and the app (work 2818469f)

Two changes ship together:

1. Pretendard 1.3.9 (SIL OFL 1.1, official files, unmodified) is the default font of the web, the first setup page and the app.
2. The user uploads a font file and picks it. The pick is gateway-wide, like the UI language: the web and every app follow it.

Out of scope: font size, font download sites, a font per conversation, fonts for code blocks, the drawing of the work status.

## Files the gateway accepts

- TrueType (`.ttf`) and OpenType (`.otf`), one font per file. Android cannot open WOFF or WOFF2, and browsers cannot open a
  collection (`.ttc`), so a font of those types would show on one side only. They are refused with `font_type`.
- At most 20 MB (`20 * 1024 * 1024` bytes) per file and at most 10 fonts.
- The type comes from the content, never from the file name or the content type: the sfnt tag, a table directory whose tables all
  lie inside the file, the tables `cmap head hhea hmtx maxp name`, outlines (`glyf`+`loca`, `CFF ` or `CFF2`), and the magic
  number of `head`.
- The client's file name is never used. The id is the first 32 hex digits of the SHA-256 of the content. The shown name comes from
  the font's own `name` table (full name, or the family name of a font with many weights; English first), without control
  characters, at most 80 characters.

## Storage

`<data dir>/fonts/<id>.ttf|otf` and `<data dir>/fonts/selected` (the id, or no file for the default). Written through a temporary
file and `replaceFile`. The list is read from the folder, so there is no index file that could disagree with it. The data folder is
kept by updates, and no cleanup collector lists it. A selected font whose file is gone or unreadable reads as the default (`null`).

## HTTP (`FONTS_PATH = "/api/settings/fonts"`)

State:

```json
{ "selected": "<id>|null", "fonts": [{ "id": "<32 hex>", "name": "Nanum Gothic", "format": "ttf|otf", "size": 123, "weights": [100, 900] }],
  "limits": { "maxBytes": 20971520, "maxFonts": 10 } }
```

`weights` is the `wght` axis of a variable font, rounded to whole numbers, or `null` for a font with one weight.
`fonts` is sorted by name, then id.

| Request | Ports | Answer |
|---|---|---|
| `GET /api/settings/fonts` | web and app | 200 state, `cache-control: no-store` |
| `PUT /api/settings/fonts` `{"selected": "<id>"\|null}` | web and app | 200 state; 400 `bad_selection`; 404 `font_not_found` |
| `POST /api/settings/fonts`, raw file, `content-type: application/octet-stream` | web only | 201 state plus `"added": "<id>"`; the same content again: 200 with the same `added`; 400 `font_empty`; 403 `forbidden`; 409 `font_limit`; 413 `font_too_large`; 415 `font_content_type` or `font_type` |
| `GET /api/settings/fonts/<id>` | web and app | 200 the bytes, `font/ttf` or `font/otf`, `x-content-type-options: nosniff`, `content-security-policy: default-src 'none'; sandbox`, `cache-control: private, max-age=31536000, immutable`; 404 `font_not_found` |
| `DELETE /api/settings/fonts/<id>` | web only | 200 state (deleting the selected font selects the default); 403 `forbidden`; 404 `font_not_found` |

Other methods: 405 `method_not_allowed`. The content type of the upload is required because it forces a CORS preflight, so another
web site open in the same browser cannot upload. The app port is behind the existing device gate. An upload does not select the font.

Every change that alters the state publishes the event `fonts.updated` (conv `*`) with the state as `data`.
An older gateway answers 404 or something that is not a state: the app then hides the font setting and shows the default.

## One place for the font

- Web: `web/font.css` defines `--font-default` (Pretendard, then the system fonts) and `--font-ui` (starts as `--font-default`). Every
  normal text uses `var(--font-ui)`. Only `web/fonts.js` changes `--font-ui`, to `"<user font>", var(--font-default)`, so a letter the
  user's font lacks falls back to Pretendard and then to the system fonts. Monospace rules stay as they are.
- App: `ui/Fonts.kt` builds the font family; only `ZigTheme` reads it. Monospace spans stay as they are.
- Text is never invisible while a font loads: it shows in the font before it (`font-display: swap` on the web).

## Screens

The same steps on the web and in the app: choose a font in the list, see a sample in that font, press "Use this font". The web also
uploads and deletes. The app has no upload: a font file is normally on the computer, and the phone would need a file permission flow
that nothing else in the app's settings has.
