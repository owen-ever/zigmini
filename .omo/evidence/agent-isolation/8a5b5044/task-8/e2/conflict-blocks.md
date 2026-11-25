# Todo 8 on E2: hand-resolved blocks of the t08 port

Method (as e2-port/port-notes.md and task-7/e2/port-notes.md): for each t08 target, `git merge-file -p -L E2 -L E1base -L E1patched <E2 stage> <E1 stage k-1> <E1 stage k>`.
- E1 stage k-1 = E1 (~/.zigmini/omo/5.1.51-zgw.8, read only) + omo-5.1.51-agent-isolation-t02, t03, t05 (from 6f449242); E1 stage k = + omo-5.1.51-agent-isolation-t08 (15615539). Every target of the E1 stage k equals the E1 candidate manifest patchedSha256 of 15615539 (7/7), every E1 source file its baseline/candidate original hash (7/7).
- E2 stage = E2 source + omo-5.1.79-agent-isolation-t02, t03, t05, t07 (the patch order of the candidate manifest; t08 is applied last).
- New patch = unified diff E2 stage -> resolved file, per target in the E1 patch's file order. Replay of t02, t03, t05, t07 + the new t08 through src/engine/apply-patch.ts on the E2 source gives exactly the resolved texts (7/7).

| Target (dist/core/extensions/builtin/...) | E1 base == E2 stage | Merge | Resolution |
|---|---|---|---|
| permission-system/dispatch.js | no (authority port + t02 + t07 above) | clean | meaning check below |
| webfetch/webfetch/fetcher.js | yes | clean | E1 hunks verbatim |
| webfetch/webfetch/tool.js | no (5.1.79 browser routes) | 2 blocks | resolutions 1-2 |
| websearch/websearch/search.js | no (5.1.79 pagination, public engine) | 2 blocks | resolutions 3-4 |
| websearch/websearch/tool.js | no (5.1.79 max_results, prompt fields) | clean | meaning check below |
| mcp/resources.js | yes | clean | E1 hunks verbatim |
| mcp/index.js | no (5.1.79 per-scope MCP extension) | clean | meaning check below |

E1 hunks 25, E2 hunks 29 (webfetch/tool.js has 4 more: the two browser-route switches and their constants).

## Resolutions

1. webfetch/tool.js imports. 5.1.79 imports looksLikeAppShell and stripScripts from content.lazy.js; t08 adds the dispatch.js import (agentToolGuard). Resolution: both imports (5.1.79's content line, t08's dispatch line).
2. webfetch/tool.js execute. 5.1.79 rewrote the tool as createWebfetchTool(options) and added two reads in the user's browser through BrowserSkill (createBrowserSkillRenderer): a signed-in read of a host listed in the settings (the user's own browser session), and an incognito render of an HTML app shell. Both send requests the fence cannot check (the browser follows redirects itself and loads subresources), so for a governed session they would bypass BC3's send-time checks (first URL, every hop, DNS bound to the connection, auto-redirect off), and the signed-in read would also use the user's credentials.
   Resolution (by meaning, E1 behaviour preserved): 5.1.79's structure, t08's agentToolGuard(_ctx, "webfetch", _toolCallId) taken before the routes are chosen, and `browserOff` = AGENT_BROWSER_SKIP for a governed session (reason "agent_network_fence"), else the existing `${BROWSER_ENV}=0` skip or undefined. Both browser routes run only when browserOff is undefined; a governed session reads through fetchUrl with `agent` (t08's fenced requestAgentUrl, agentRelease of the final URL), exactly the only route E1 had. Ungoverned sessions (CLI, main, work) keep both routes unchanged (BROWSER_DISABLED_SKIP is 5.1.79's own skip object). Rejected alternatives: refusing the whole call (the fenced fetch is allowed by the grant, so a listed host would become unreadable for no reason), or letting the browser read (breaks BC3).
   New guard: "QA-T08-F webfetch governed on E2: a signed-in host and an app shell are never read through a browser, only over the fenced fetch; ungoverned reads keep both browser routes" (test/unit/agent-isolation-t08.guards.ts ENGINE_GUARDS, fixture renderer, /shell fixture page) and 3 engine mutation regions (the browserOff line and both `if (browserOff === undefined)`).
3. websearch/search.js before performProviderSearch. 5.1.79 added the "public" provider, which fans out to keyless engines by calling performProviderSearch again (providers/public.js, no network of its own); t08 adds `const send = searchSend.getStore() ?? fetch`. Resolution: the public branch first, then t08's send. Each inner engine call reads the same AsyncLocalStorage store, so every engine of a governed public search sends through agentFetch.
4. websearch/search.js provider request. 5.1.79 replaced the single request with a pagination loop (nextSearchPageRequest). Resolution: 5.1.79's loop with its `fetch(built.url, ...)` replaced by `send(built.url, ...)`, so every page goes through the fence; the handshake call (merged cleanly) uses send as on E1. After the port the file has no bare `fetch(` call. git grep of the E2 websearch and webfetch folders: the only network calls are these, undici's request in fetcher.js (requestUrl, ungoverned only) and the BrowserSkill renderer (resolution 2). native.js is byte-identical to E1; hosted-routes.js has no imports.

## Meaning checks of the clean merges

- permission-system/dispatch.js: t08's additions sit after settleExternalToolStart (5.1.79 authority port + t02 + t07 above them). Identifiers used exist in the E2 stage: externalAuthorities (the same global registry, Symbol.for("senpi.externalPermissionAuthority")), sha256 (t02 helper, line 76), checkExternalToolStart. 5.1.79's externalDispatchCall still sets path "mcp" and identity {owner, operation}; mcp/invocation.js still builds operation = JSON.stringify([entry.server, entry.tool]) and calls authorizeToolDispatch(ctx.sessionManager, ...), the key agentToolGuard uses. t07's restrictedExecutor/prepareRestrictedLaunch are untouched; policyGrantMatches gains the MCP branch and argsCovered for every grant, createPolicyPermissionAuthority gains resource validation and checkResource.
- websearch/tool.js: t08's guard, agentRelease before and after, and searchSend.run(agentFetch(agent), search) wrap 5.1.79's performSearch call unchanged (max_results only changes the request object).
- mcp/index.js: 5.1.79's per-scope extension still calls expandMcpResourceMentions(event.text, () => service.getMcpResourceServers(pi)) in the input handler with ctx in scope; t08 passes ctx as before.
- No literal address in the patch (grep of dotted quads: 0); IPV4_PROTECTED stays numeric octets (fetcher.js identical to E1's patched text).

## Raw conflict blocks

#### webfetch/webfetch/tool.js, block 1 (merged-file lines 5-10)

```
<<<<<<< E2
import { htmlToMarkdown, htmlToText, looksLikeAppShell, stripScripts } from "./content.lazy.js";
=======
import { agentToolGuard } from "../../permission-system/dispatch.js";
import { htmlToMarkdown, htmlToText } from "./content.lazy.js";
>>>>>>> E1patched
```

#### webfetch/webfetch/tool.js, block 2 (merged-file lines 75-120)

```
<<<<<<< E2
            const settings = signedInSettings();
            let signedInSkipped;
            let signedInPage;
            let signedInBrowser;
            if (isSignedInHost(params.url, settings.hosts)) {
                if (isBrowserEnabled()) {
                    emitProgress({ phase: "rendering", url: params.url, format, timeoutSeconds, progress });
                    // The call's timeout covers BOTH routes: a signed-in read that skips leaves the rest of the
                    // budget for the anonymous fetch, so one call never spends twice the time the caller asked for.
                    const browserBudgetMs = Math.max(1, Math.floor(timeoutSeconds * 1000 * SIGNED_IN_BUDGET_SHARE));
                    const outcome = await readSignedIn(renderer, params.url, settings, browserBudgetMs, signal);
                    signedInPage = outcome.page;
                    signedInBrowser = outcome.browser;
                    signedInSkipped = outcome.skipped;
                }
                else {
                    signedInSkipped = { reason: "disabled", message: `${BROWSER_ENV}=0 turns browser reads off` };
                }
            }
            const leftSeconds = Math.max(1, Math.ceil((startedAt + timeoutSeconds * 1000 - Date.now()) / 1000));
            const fetched = signedInPage
                ? pageAsFetchResult(signedInPage, await stripScripts(signedInPage.html, signedInPage.url))
                : await fetchUrl({
=======
        };
        emitProgress({
            phase: "fetching",
            url: params.url,
            format,
            timeoutSeconds,
            progress,
        });
        // A governed session (a registered agent) sends through the network fence; every other session keeps the plain fetch.
        const agent = agentToolGuard(_ctx, "webfetch", _toolCallId);
        const fetched = await fetchUrl({
            url: params.url,
            format,
            timeoutSeconds,
            ...(signal === undefined ? {} : { signal }),
            ...(agent === undefined ? {} : { agent }),
            onProgress: (bytesRead, totalBytes) => {
                downloadedTotalBytes = totalBytes;
                emitProgress({
                    phase: "downloading",
>>>>>>> E1patched
```

#### websearch/websearch/search.js, block 1 (merged-file lines 202-207)

```
<<<<<<< E2
    if (config.provider === "public")
        return searchPublicWeb(config, request, signal, performProviderSearch);
=======
    const send = searchSend.getStore() ?? fetch;
>>>>>>> E1patched
```

#### websearch/websearch/search.js, block 2 (merged-file lines 239-287)

```
<<<<<<< E2
        let built = prepared;
        for (let pageIndex = 0;; pageIndex += 1) {
            const response = await fetch(built.url, requestInit(built, abort.signal));
            const page = {
                status: response.status,
                url: response.url || built.url,
                body: await response.text(),
            };
            const challenge = detectSearchChallenge(config.provider, page);
            if (challenge)
                return challengeFailure(challenge);
            payload = responsePayload(config.provider, page);
            if (!response.ok) {
                const extra = {};
                const blocked = blockForStatus(response.status);
                const retryAfter = retryAfterSeconds(response);
                if (blocked)
                    extra.blocked = blocked;
                if (retryAfter !== undefined)
                    extra.retryAfterSeconds = retryAfter;
                return failure(httpErrorMessage(response.status, payload, page.body), extra);
            }
            const serviceError = searchResponseError(config.provider, payload);
            if (serviceError)
                return failure(serviceError);
            const normalized = await normalizeSearchResponse(config.provider, payload);
            if (paginates) {
                for (const item of normalized) {
                    if (seenUrls.has(item.url))
                        continue;
                    seenUrls.add(item.url);
                    results.push(item);
                }
            }
            else {
                results.push(...normalized);
            }
            if (results.length >= max)
                break;
            const next = nextSearchPageRequest(config, request, page, payload, pageIndex);
            if (!next)
                break;
            built = next;
        }
=======
        response = await send(prepared.url, requestInit(prepared, abort.signal));
        page = { status: response.status, url: response.url || prepared.url, body: await response.text() };
>>>>>>> E1patched
```
