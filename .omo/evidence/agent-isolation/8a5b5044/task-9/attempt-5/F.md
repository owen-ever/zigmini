# Todo 9 attempt 5: fix (V9-3-N1, Claude SDK tool-list name forms)

## Root cause (confirmed by code reading and the real-lane runs in H.md)

The Claude Agent SDK sends each tool list as one argv value: `--tools=${tools.join(",")}` and `--allowedTools=${allowedTools.join(",")}`
(`@anthropic-ai/claude-agent-sdk` sdk.mjs, the argv builder; `allowedTools` is read with a default of `[]` and only its `length` is checked).
`join` calls each entry's `toString`, and Claude Code splits the joined value again (inferred; Claude Code was not run). On attempt 4 the
governed check read the lists differently:

- `nativeRequestTool` (patch lines 63-65 then) took any **string** starting with `mcp__custom-tools__` as a host tool, commas and
  whitespace included, so `"mcp__custom-tools__x,WebSearch,WebFetch,Task"` passed as one custom tool.
- On the claude-sdk-oauth lane every **non-string** entry fell through to the record branch and returned null (a client declaration),
  so `new String("WebSearch")`, `["WebSearch"]` and `{ toString: () => "WebSearch" }` passed.
- The list itself was not checked: an array with an own `join`, or an `allowedTools` that is not an array at all (array-like with
  `length` and `join`, or a plain string), passed too.

## Change (host/omo-check/patches/omo-5.1.79-agent-isolation-t09.patch, dispatch.js hunk; header now `@@ -270,8 +273,252 @@`)

- `nativeRequestTool`: on the claude-sdk-oauth lane an entry that is not a primitive string, or that contains a comma or whitespace,
  is `{ capability: "native" }` (no logical tool), so the check refuses it as `agent_provider_authority_denied:native:none`. Plain single
  names keep the old mapping (host names and `mcp__custom-tools__<name>` are host tools; WebSearch/WebFetch need their grants).
- New `claudeSdkToolList(list)`: an array whose own enumerable keys are exactly its indices (no hole, no own `join` or other key).
  `providerNativeUses` adds a native use when `tools` is not such a list (absent included, as before) or when `allowedTools` is
  present and is not such a list.
- One check serves both lane paths: the one-shot (stream.js) and the resident session (session-stream.js) sends both reach
  `assertAgentProviderRequest` through the payload hook (proven on both in H.md). A refusal carries the turn-retry suppression prefix as
  before: no retry, no fallback. Ungoverned sessions (main, work, CLI) return before the check and are unchanged (H.md, ungoverned rows).
- `disallowedTools` is not checked: it only narrows (unchanged from attempt 4).

## Manifest

test/fixtures/agent-isolation-candidate.manifest.json: only dispatch.js patchedSha256 6d6f7c3f0d33... -> 763c70c25cb4f646315f6325ffb7af5848e2afca8c20dd17d6c2a81c0f7fc4cc.
Re-derived with src/engine/apply-patch.ts in order t02,t03,t05,t07,t08,t09 on the owned clone: touched 5,2,5,8,7,22 = 40 files, 0 mismatches,
0 unlisted. src/engine/compat.json, host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json and the baseline manifest: no diff against HEAD.
Shared-file edit: dispatch.js is also patched by earlier candidate patches; only its final patchedSha256 changed.

Hashes: t09 patch 899937e5a2932edcc9dcc8941d2fb6914e9bf390793714230f16022b240f9ec7; candidate manifest 1687d3a4d67db6c697ce18ba00b64d7a1eab937bfe0740635572a4753c59928c. Attempt-4 patch kept as attempt-4-t09.patch (34fb0a87bc8f...).
