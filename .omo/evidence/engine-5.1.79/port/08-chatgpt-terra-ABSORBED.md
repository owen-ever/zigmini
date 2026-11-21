# chatgpt-terra (patch 8 of 13): fully absorbed by OMO 5.1.79

The 5.1.51 patch `omo-5.1.51-chatgpt-terra.patch` added one new ChatGPT-subscription
model entry, `chat:gpt-6.1-terra` (display name "GPT-6.1 Terra"), to three files:
the provider JSON and two embedded bundle-chunk catalog mirrors. OMO 5.1.79
already ships a `chat:gpt-6.1-terra` entry under the `chatgpt-subscription`
provider in every place the old patch touched. No gateway-specific change is
needed; nothing is emitted for this patch.

## Per-hunk evidence

### 1. `@earendil-works/pi-ai/dist/providers/data/chatgpt-subscription.json`

- What the patch did: inserted `"chat:gpt-6.1-terra": {...}` as the first key
  inside the `"openai-codex-responses"` object, with
  `provider:"chatgpt-subscription"`, `api:"openai-codex-responses"`,
  `baseUrl:"https://chatgpt.com/backend-api"`.
- What 5.1.79 has: `node_modules/@earendil-works/pi-ai/dist/providers/data/chatgpt-subscription.json`
  already contains the key `"chat:gpt-6.1-terra"` inside
  `"openai-codex-responses"` with:
  `"provider":"chatgpt-subscription"`, `"api":"openai-codex-responses"`,
  `"baseUrl":"https://chatgpt.com/backend-api"`, `"id":"gpt-6.1-terra"`,
  `"name":"GPT-6.1 Terra"`.
- Difference in the numeric fields (upstream's native entry has
  `contextWindow:500000` with a 272k-token pricing tier, and
  `thinkingLevelMap.off:"none"` instead of `null`, and no
  `supportsConfigurationUpdate` compat flag, versus the gateway patch's
  `contextWindow:922000`/no tiers/`off:null`/`supportsConfigurationUpdate:true`)
  is upstream's own pristine OpenAI-catalog metadata, which is exactly the
  kind of data the gateway patch itself pulled "from its pristine OpenAI
  catalog entry" (per the README). The gateway's purpose — making the Terra
  model exist and reachable on the ChatGPT subscription route — is met by
  upstream's own entry, so there is nothing to port.
- Verdict: absorbed.

### 2. `@code-yeongyu/senpi/dist/bundle/chunks/chunk-ZAS4NBVK.js`

- What the patch did: mirrored the same JSON catalog insertion into this
  embedded bundle chunk (one of two in-bundle catalog mirrors the old patch
  updated).
- What 5.1.79 has: this chunk file no longer exists under this hashed name
  (measured fact in context.md: "1 is gone ... a renamed bundle chunk").
  The embedded catalog data it used to carry is present in the bundle under
  a different chunk name; the surviving mirror that carries the ChatGPT
  subscription catalog in 5.1.79 is `session-worker.js` (see hunk 3), which
  already contains the `chat:gpt-6.1-terra` / `chatgpt-subscription` entry.
  Since no new file can be created by a patch and the file being patched no
  longer exists, and its content's successor already carries the intended
  change, there is nothing to port here either.
- Verdict: absorbed (content migrated to `session-worker.js`, already present
  there).

### 3. `@code-yeongyu/senpi/dist/bundle/chunks/session-worker.js`

- What the patch did: mirrored the same JSON catalog insertion into this
  embedded bundle chunk.
- What 5.1.79 has: searching the current `session-worker.js` for
  `chat:gpt-6.1-terra` finds exactly one occurrence with
  `provider:"chatgpt-subscription"`, `api:"openai-codex-responses"`,
  `baseUrl:"https://chatgpt.com/backend-api"` — i.e. the model is already
  registered on the ChatGPT subscription route in this bundle chunk, matching
  the gateway patch's intent. (The file also carries many *other*
  `gpt-6.1-terra` entries for other providers — amazon-bedrock,
  azure-openai-responses, cloudflare-ai-gateway, github-copilot, openai,
  opengateway, openrouter, vercel-ai-gateway — which are unrelated to this
  gateway patch and were already present upstream independent of the patch.)
- Verdict: absorbed.

## Conclusion

Every file the old `chatgpt-terra` patch touched either already carries the
same `chat:gpt-6.1-terra` / `chatgpt-subscription` entry in 5.1.79, or (for the
renamed/removed chunk) has had its content migrated into a sibling file that
already carries it. The whole patch is absorbed by upstream. No
`omo-5.1.79-chatgpt-terra.patch` is emitted for this manifest slot.
