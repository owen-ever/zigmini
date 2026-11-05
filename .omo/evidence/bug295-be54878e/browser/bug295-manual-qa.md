# Bug295 manualQa

실행 판정: FAIL. http_failed:desktop-seed:0:400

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
        "cleanup.json"
      ],
      "blocker": "http_failed:desktop-seed:0:400"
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
      "blocker": "http_failed:desktop-seed:0:400"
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
        "cleanup.json"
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
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser/aside-guide.txt"
    },
    {
      "id": "ownership.json",
      "kind": "ownership",
      "description": "Only this isolated fixture's resources",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser/ownership.json"
    },
    {
      "id": "language.http.txt",
      "kind": "http-transcript",
      "description": "PUT /api/settings/language",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser/language.http.txt"
    },
    {
      "id": "desktop-seed.http.txt",
      "kind": "http-transcript",
      "description": "PUT /api/agents/drafts/draft295desk1",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser/desktop-seed.http.txt"
    },
    {
      "id": "gateway.log",
      "kind": "server-log",
      "description": "Isolated gateway and harness log",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser/gateway.log"
    },
    {
      "id": "native-commands.json",
      "kind": "protocol",
      "description": "Actual native commands; no model prompt expected",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser/native-commands.json"
    },
    {
      "id": "cleanup.json",
      "kind": "cleanup",
      "description": "Owned process/root teardown receipts",
      "path": "~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser/cleanup.json"
    }
  ]
}
```
