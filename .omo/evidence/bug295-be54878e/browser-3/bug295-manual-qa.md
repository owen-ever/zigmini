# Bug295 manualQa

실행 판정: FAIL. viewport_failed:desktop

```json
{
  "surfaceEvidence": [
    {
      "scenarioId": "desktop",
      "criterionReference": "T18-B7 / F4-B1 / IS-6 / IS-26",
      "surface": "Aside actual browser desktop; isolated real API",
      "exactInvocation": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-draft295-qa.ts .omo/evidence/bug295-be54878e/browser",
      "verdict": "FAIL",
      "artifactRefs": [
        "desktop-seed.http.txt",
        "desktop-seed-readback.http.txt",
        "desktop.repl.js",
        "desktop-01-old.png",
        "desktop-failure.png",
        "desktop.txt",
        "desktop-persisted.http.txt"
      ],
      "blocker": "Aside exit=0; inspect desktop.txt and desktop-persisted.http.txt"
    },
    {
      "scenarioId": "mobile",
      "criterionReference": "T18-B7 / F4-B1 / IS-6 / IS-26",
      "surface": "Aside actual browser mobile; isolated real API",
      "exactInvocation": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-draft295-qa.ts .omo/evidence/bug295-be54878e/browser",
      "verdict": "FAIL",
      "artifactRefs": [
        "cleanup.json"
      ],
      "blocker": "viewport_failed:desktop"
    }
  ],
  "adversarialCases": [
    {
      "scenarioId": "desktop-rejected-save",
      "criterionReference": "T18-B7 / F4-B1 / IS-6 / IS-26",
      "adversarialClass": "stale state / pending network rejection / close and reopen",
      "expectedBehavior": "Latest body and new.txt size 8 survive; draft status warning becomes success; appended NEXT EDIT persists alongside recovered body through real API",
      "verdict": "FAIL",
      "artifactRefs": [
        "desktop-seed.http.txt",
        "desktop-seed-readback.http.txt",
        "desktop.repl.js",
        "desktop-01-old.png",
        "desktop-failure.png",
        "desktop.txt",
        "desktop-persisted.http.txt"
      ]
    },
    {
      "scenarioId": "mobile-rejected-save",
      "criterionReference": "T18-B7 / F4-B1 / IS-6 / IS-26",
      "adversarialClass": "stale state / pending network rejection / close and reopen",
      "expectedBehavior": "Latest body and new.txt size 8 survive; draft status warning becomes success; appended NEXT EDIT persists alongside recovered body through real API",
      "verdict": "FAIL",
      "artifactRefs": [
        "cleanup.json"
      ]
    }
  ],
  "artifactRefs": [
    {
      "id": "aside-guide.txt",
      "kind": "cli-guide",
      "description": "Installed Aside REPL API before browser execution",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/aside-guide.txt"
    },
    {
      "id": "ownership.json",
      "kind": "ownership",
      "description": "Only this isolated fixture's resources",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/ownership.json"
    },
    {
      "id": "language.http.txt",
      "kind": "http-transcript",
      "description": "PUT /api/settings/language",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/language.http.txt"
    },
    {
      "id": "desktop-seed.http.txt",
      "kind": "http-transcript",
      "description": "PUT /api/agents/drafts/draft295desk",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/desktop-seed.http.txt"
    },
    {
      "id": "desktop-seed-readback.http.txt",
      "kind": "http-transcript",
      "description": "GET /api/agents/drafts/draft295desk",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/desktop-seed-readback.http.txt"
    },
    {
      "id": "desktop.repl.js",
      "kind": "browser-invocation",
      "description": "Exact aside repl program for desktop",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/desktop.repl.js"
    },
    {
      "id": "desktop-01-old.png",
      "kind": "screenshot",
      "description": "desktop desktop-01-old; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/desktop-01-old.png"
    },
    {
      "id": "desktop-failure.png",
      "kind": "screenshot",
      "description": "desktop desktop-failure; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/desktop-failure.png"
    },
    {
      "id": "desktop.txt",
      "kind": "browser-actions",
      "description": "Aside action/snapshot/check/wire/cleanup transcript",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/desktop.txt"
    },
    {
      "id": "desktop-persisted.http.txt",
      "kind": "http-transcript",
      "description": "GET /api/agents/drafts/draft295desk",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/desktop-persisted.http.txt"
    },
    {
      "id": "gateway.log",
      "kind": "server-log",
      "description": "Isolated gateway and harness log",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/gateway.log"
    },
    {
      "id": "native-commands.json",
      "kind": "protocol",
      "description": "Actual native commands; no model prompt expected",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/native-commands.json"
    },
    {
      "id": "cleanup.json",
      "kind": "cleanup",
      "description": "Owned process/root teardown receipts",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-3/cleanup.json"
    }
  ]
}
```
