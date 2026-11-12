# Bug295 manualQa

실행 판정: PASS (화면 육안 검토 별도). 

```json
{
  "surfaceEvidence": [
    {
      "scenarioId": "desktop",
      "criterionReference": "T18-B7 / F4-B1 / IS-6 / IS-26",
      "surface": "Aside actual browser desktop; isolated real API",
      "exactInvocation": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-draft295-qa.ts .omo/evidence/bug295-be54878e/browser",
      "verdict": "PASS",
      "artifactRefs": [
        "desktop-seed.http.txt",
        "desktop-seed-readback.http.txt",
        "desktop.repl.js",
        "desktop-01-old.png",
        "desktop-02-warning.png",
        "desktop-03-recovered-body.png",
        "desktop-04-recovered-file.png",
        "desktop-05-action.png",
        "desktop-06-next-edit.png",
        "desktop-07-saved.png",
        "desktop.txt",
        "desktop-persisted.http.txt"
      ],
      "blocker": null
    },
    {
      "scenarioId": "mobile",
      "criterionReference": "T18-B7 / F4-B1 / IS-6 / IS-26",
      "surface": "Aside actual browser mobile; isolated real API",
      "exactInvocation": "env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-draft295-qa.ts .omo/evidence/bug295-be54878e/browser",
      "verdict": "PASS",
      "artifactRefs": [
        "mobile-seed.http.txt",
        "mobile-seed-readback.http.txt",
        "mobile.repl.js",
        "mobile-01-old.png",
        "mobile-02-warning.png",
        "mobile-03-recovered-body.png",
        "mobile-04-recovered-file.png",
        "mobile-05-action.png",
        "mobile-06-next-edit.png",
        "mobile-07-saved.png",
        "mobile.txt",
        "mobile-persisted.http.txt"
      ],
      "blocker": null
    }
  ],
  "adversarialCases": [
    {
      "scenarioId": "desktop-rejected-save",
      "criterionReference": "T18-B7 / F4-B1 / IS-6 / IS-26",
      "adversarialClass": "stale state / pending network rejection / close and reopen",
      "expectedBehavior": "Latest body and new.txt size 8 survive; draft status warning becomes success; appended NEXT EDIT persists alongside recovered body through real API",
      "verdict": "PASS",
      "artifactRefs": [
        "desktop-seed.http.txt",
        "desktop-seed-readback.http.txt",
        "desktop.repl.js",
        "desktop-01-old.png",
        "desktop-02-warning.png",
        "desktop-03-recovered-body.png",
        "desktop-04-recovered-file.png",
        "desktop-05-action.png",
        "desktop-06-next-edit.png",
        "desktop-07-saved.png",
        "desktop.txt",
        "desktop-persisted.http.txt"
      ]
    },
    {
      "scenarioId": "mobile-rejected-save",
      "criterionReference": "T18-B7 / F4-B1 / IS-6 / IS-26",
      "adversarialClass": "stale state / pending network rejection / close and reopen",
      "expectedBehavior": "Latest body and new.txt size 8 survive; draft status warning becomes success; appended NEXT EDIT persists alongside recovered body through real API",
      "verdict": "PASS",
      "artifactRefs": [
        "mobile-seed.http.txt",
        "mobile-seed-readback.http.txt",
        "mobile.repl.js",
        "mobile-01-old.png",
        "mobile-02-warning.png",
        "mobile-03-recovered-body.png",
        "mobile-04-recovered-file.png",
        "mobile-05-action.png",
        "mobile-06-next-edit.png",
        "mobile-07-saved.png",
        "mobile.txt",
        "mobile-persisted.http.txt"
      ]
    }
  ],
  "artifactRefs": [
    {
      "id": "aside-guide.txt",
      "kind": "cli-guide",
      "description": "Installed Aside REPL API before browser execution",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/aside-guide.txt"
    },
    {
      "id": "ownership.json",
      "kind": "ownership",
      "description": "Only this isolated fixture's resources",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/ownership.json"
    },
    {
      "id": "language.http.txt",
      "kind": "http-transcript",
      "description": "PUT /api/settings/language",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/language.http.txt"
    },
    {
      "id": "desktop-seed.http.txt",
      "kind": "http-transcript",
      "description": "PUT /api/agents/drafts/draft295desk",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-seed.http.txt"
    },
    {
      "id": "desktop-seed-readback.http.txt",
      "kind": "http-transcript",
      "description": "GET /api/agents/drafts/draft295desk",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-seed-readback.http.txt"
    },
    {
      "id": "desktop-tab-ownership.json",
      "kind": "ownership",
      "description": "Durable tab selectors recorded before opening",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-tab-ownership.json"
    },
    {
      "id": "desktop.repl.js",
      "kind": "browser-invocation",
      "description": "Exact aside repl program for desktop",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop.repl.js"
    },
    {
      "id": "desktop-outer-cleanup.txt",
      "kind": "cleanup",
      "description": "Independent cleanup after the scenario REPL exits",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-outer-cleanup.txt"
    },
    {
      "id": "desktop-01-old.png",
      "kind": "screenshot",
      "description": "desktop desktop-01-old; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-01-old.png"
    },
    {
      "id": "desktop-02-warning.png",
      "kind": "screenshot",
      "description": "desktop desktop-02-warning; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-02-warning.png"
    },
    {
      "id": "desktop-03-recovered-body.png",
      "kind": "screenshot",
      "description": "desktop desktop-03-recovered-body; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-03-recovered-body.png"
    },
    {
      "id": "desktop-04-recovered-file.png",
      "kind": "screenshot",
      "description": "desktop desktop-04-recovered-file; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-04-recovered-file.png"
    },
    {
      "id": "desktop-05-action.png",
      "kind": "screenshot",
      "description": "desktop desktop-05-action; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-05-action.png"
    },
    {
      "id": "desktop-06-next-edit.png",
      "kind": "screenshot",
      "description": "desktop desktop-06-next-edit; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-06-next-edit.png"
    },
    {
      "id": "desktop-07-saved.png",
      "kind": "screenshot",
      "description": "desktop desktop-07-saved; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-07-saved.png"
    },
    {
      "id": "desktop.txt",
      "kind": "browser-actions",
      "description": "Aside action/snapshot/check/wire/cleanup transcript",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop.txt"
    },
    {
      "id": "desktop-persisted.http.txt",
      "kind": "http-transcript",
      "description": "GET /api/agents/drafts/draft295desk",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/desktop-persisted.http.txt"
    },
    {
      "id": "mobile-seed.http.txt",
      "kind": "http-transcript",
      "description": "PUT /api/agents/drafts/draft295mob0",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-seed.http.txt"
    },
    {
      "id": "mobile-seed-readback.http.txt",
      "kind": "http-transcript",
      "description": "GET /api/agents/drafts/draft295mob0",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-seed-readback.http.txt"
    },
    {
      "id": "mobile-tab-ownership.json",
      "kind": "ownership",
      "description": "Durable tab selectors recorded before opening",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-tab-ownership.json"
    },
    {
      "id": "mobile.repl.js",
      "kind": "browser-invocation",
      "description": "Exact aside repl program for mobile",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile.repl.js"
    },
    {
      "id": "mobile-outer-cleanup.txt",
      "kind": "cleanup",
      "description": "Independent cleanup after the scenario REPL exits",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-outer-cleanup.txt"
    },
    {
      "id": "mobile-01-old.png",
      "kind": "screenshot",
      "description": "mobile mobile-01-old; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-01-old.png"
    },
    {
      "id": "mobile-02-warning.png",
      "kind": "screenshot",
      "description": "mobile mobile-02-warning; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-02-warning.png"
    },
    {
      "id": "mobile-03-recovered-body.png",
      "kind": "screenshot",
      "description": "mobile mobile-03-recovered-body; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-03-recovered-body.png"
    },
    {
      "id": "mobile-04-recovered-file.png",
      "kind": "screenshot",
      "description": "mobile mobile-04-recovered-file; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-04-recovered-file.png"
    },
    {
      "id": "mobile-05-action.png",
      "kind": "screenshot",
      "description": "mobile mobile-05-action; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-05-action.png"
    },
    {
      "id": "mobile-06-next-edit.png",
      "kind": "screenshot",
      "description": "mobile mobile-06-next-edit; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-06-next-edit.png"
    },
    {
      "id": "mobile-07-saved.png",
      "kind": "screenshot",
      "description": "mobile mobile-07-saved; original device pixels",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-07-saved.png"
    },
    {
      "id": "mobile.txt",
      "kind": "browser-actions",
      "description": "Aside action/snapshot/check/wire/cleanup transcript",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile.txt"
    },
    {
      "id": "mobile-persisted.http.txt",
      "kind": "http-transcript",
      "description": "GET /api/agents/drafts/draft295mob0",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/mobile-persisted.http.txt"
    },
    {
      "id": "gateway.log",
      "kind": "server-log",
      "description": "Isolated gateway and harness log",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/gateway.log"
    },
    {
      "id": "native-commands.json",
      "kind": "protocol",
      "description": "Actual native commands; no model prompt expected",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/native-commands.json"
    },
    {
      "id": "cleanup.json",
      "kind": "cleanup",
      "description": "Owned process/root teardown receipts",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser-final/cleanup.json"
    }
  ]
}
```
