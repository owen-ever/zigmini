# Decisions: porting chatgpt-terra (patch 8 of 13) to OMO 5.1.79

## Summary

This patch's only purpose was to add a `chat:gpt-6.1-terra` model entry to the
ChatGPT subscription provider, in three files (one provider JSON and two
embedded bundle-chunk catalog mirrors). OMO 5.1.79 ships this exact model
entry natively in every live location the old patch touched, so the whole
patch is absorbed by upstream and no new 5.1.79 patch file is written. See
`ABSORBED.md` for the full per-hunk evidence. This file records the
conflict-resolution reasoning that led to that conclusion for each of the
three touched files (there were no files that needed a textual merge kept;
all three resolved to "nothing to port").

## File 1: `@earendil-works/pi-ai/dist/providers/data/chatgpt-subscription.json`

- Merge status from `port.ts prepare`: CONFLICT (1 hunk) — expected, because
  this is a single-line minified JSON file, so any change on either side of
  the three-way merge collides as one "line".
- What upstream (5.1.51 -> 5.1.79) changed: added many new models to the
  `openai-codex-responses` object (gpt-6-astra family, gpt-6-luna family,
  gpt-6.1-sol family, gpt-6.2 family, and others), including
  `chat:gpt-6.1-terra` itself, with upstream's own OpenAI-catalog pricing,
  context window and compat flags.
- What the gateway patch (5.1.51 base -> other) changed: inserted
  `chat:gpt-6.1-terra` as the very first key, with values hand-copied from a
  pristine OpenAI catalog snapshot at the time (cost input 1 / output 5 /
  cacheRead 0.05 / cacheWrite 1.25, contextWindow 922000, no pricing tiers,
  `thinkingLevelMap.off:null`, and an added `supportsConfigurationUpdate:true`
  compat flag).
- Resolution: keep upstream's `chat:gpt-6.1-terra` entry as-is; do not
  reintroduce the gateway's hand-copied numbers. Reasoning: both entries
  target the same model id, under the same provider
  (`chatgpt-subscription`), same api (`openai-codex-responses`), same
  baseUrl (`https://chatgpt.com/backend-api`). The gateway patch's own stated
  intent (per `README.md`) was to expose Terra on the subscription route
  using metadata "from its pristine OpenAI catalog entry" — upstream's entry
  *is* that pristine catalog data, now maintained by the vendor itself and
  therefore more current/authoritative than the value the gateway patch
  pinned by hand. Overriding it with the old patch's stale numbers would
  regress pricing/context-window accuracy for no behavioral gain, since the
  model is already reachable. `resolved/` for this file is therefore just
  the unmodified 5.1.79 `current/` content.
- Meaning check: `chat:gpt-6.1-terra` key, `id`, `name`, `provider`, `api`,
  `baseUrl` fields all exist with the same meaning as before; the gateway's
  only requirement (Terra selectable on `chatgpt-subscription`) holds.

## File 2: `@code-yeongyu/senpi/dist/bundle/chunks/chunk-ZAS4NBVK.js`

- Merge status: `missing_in_5.1.79` (the file does not exist under this
  content-hashed chunk name in the new bundle; confirmed by the "67 files
  changed / 1 gone" fact in `context.md`).
- What upstream changed: the bundler reorganized/renamed chunks between
  5.1.51 and 5.1.79, so this specific chunk file disappeared; its bundled
  code (including the embedded model-catalog mirror the gateway patch
  touched) now lives inside a differently-named chunk.
- What the gateway patch changed: the same `chat:gpt-6.1-terra` JSON
  insertion as file 1, mirrored into this chunk's embedded catalog literal.
- Resolution: located the successor chunk that now carries the ChatGPT
  subscription catalog mirror — it is `session-worker.js` (file 3 below),
  which already contains the target entry. Since `port.ts` cannot create new
  files and the original target file no longer exists, and its successor
  already has the needed content, no file is added to `resolved/` for this
  hunk.
- Meaning check: the catalog data this chunk used to embed is reachable
  through `session-worker.js` instead; no identifier or structure specific to
  `chunk-ZAS4NBVK.js` is referenced elsewhere by name (it is an opaque bundler
  chunk id), so nothing else needs updating for the rename.

## File 3: `@code-yeongyu/senpi/dist/bundle/chunks/session-worker.js`

- Merge status: CONFLICT (1 hunk) — again a very large/minified bundle file
  where the 5.1.51->5.1.79 upstream diff and the gateway's one-entry
  insertion collide at the line level.
- What upstream changed: regenerated the whole bundle for the new senpi
  version, including adding `chat:gpt-6.1-terra` across every provider this
  bundle embeds a catalog for (amazon-bedrock, azure-openai-responses,
  chatgpt-subscription, cloudflare-ai-gateway, github-copilot, openai,
  opengateway, openrouter, vercel-ai-gateway).
- What the gateway patch changed: inserted the same single
  `chat:gpt-6.1-terra` entry under `provider:"chatgpt-subscription"` into
  this bundle's embedded catalog mirror (same shape as file 1's insertion).
- Resolution: verified by direct string search that the current 5.1.79
  `session-worker.js` already contains exactly one
  `"chat:gpt-6.1-terra":{id:"gpt-6.1-terra",name:"GPT-6.1 Terra",api:"openai-codex-responses",provider:"chatgpt-subscription",baseUrl:"https://chatgpt.com/backend-api",...}`
  occurrence. That is precisely what the gateway hunk intended to add. Kept
  upstream's content unchanged; `resolved/` for this file is the unmodified
  5.1.79 `current/` content.
- Meaning check: the other `gpt-6.1-terra` entries found in this file (for
  amazon-bedrock, azure-openai-responses, cloudflare-ai-gateway,
  github-copilot, openai, opengateway, openrouter, vercel-ai-gateway) are
  unrelated providers the gateway patch never touched; their presence does
  not change the resolution for the `chatgpt-subscription` entry.

## Absorbed hunks

All three hunks of this patch are absorbed by upstream 5.1.79 — see
`ABSORBED.md` for the itemized evidence. No `omo-5.1.79-chatgpt-terra.patch`
file is produced.

## Moved code

- `chunk-ZAS4NBVK.js` (5.1.51) has no direct successor by name in 5.1.79; the
  embedded ChatGPT-subscription catalog data it used to mirror is now carried
  by `session-worker.js`, which already has the gateway's intended entry.
