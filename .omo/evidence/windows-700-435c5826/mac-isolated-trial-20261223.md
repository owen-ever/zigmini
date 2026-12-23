# Isolated trial runs on the Mac (2026-12-23, 14:54-15:05 KST)

Improvement 700, work 435c5826. The trial tool started the gateway, the bridge (slot a, from its own copy), the supervisor and the
patched engine 5.1.79-zgw.23 in a throwaway folder with a fake model. Each step ran alone in a heavy test slot. The production
gateway and bridge had the same pid and start time before and after every step. A fake launchctl stood first on PATH and took 0 calls.

This does not prove anything about Windows: nothing ran there yet.

```text
== gateway
USES HOME=<trial>/state/user
USES USERPROFILE=<trial>/state/user
USES ZIGMINI_HOME=<trial>/state/home
USES ZGW_HOME=<trial>/state/home
USES ZGW_OMO_AGENT_DIR=<trial>/state/agent
USES BUN_INSTALL=<trial>/state/bun
USES TMPDIR=<trial>/state/tmp
USES SENPI_GIT_BASH_PATH=(not set)
USES ZIGMINI_LAUNCHD_PREFIX=test.zigmini.trial
USES socket=<trial>/state/home/run/omo-rpc.sock
USES ports {"web":28700,"bridge":28790,"model":28799}
PASS gateway.health  {"ok":true,"omo":"disconnected","security":{"baselineRevision":0,"baselineId":"66e72246-7131-4441-a99c-96bc7d617caa","exportError":null},"stt":"openai-compatible","tts":"openai-compatible","busy":false,"maintenanceHeld":false,"rotation":{}
PASS gateway.page /  200 text/html;charset=utf-8
PASS gateway.page /app.js  200 text/javascript;charset=utf-8
PASS gateway.page /style.css  200 text/css;charset=utf-8
PASS gateway.websocket
PASS stop.gateway
PASS no-process-left
NOTE launchctl calls that the fake one took: 0

== patch
USES HOME=<trial>/state/user
USES USERPROFILE=<trial>/state/user
USES ZIGMINI_HOME=<trial>/state/home
USES ZGW_HOME=<trial>/state/home
USES ZGW_OMO_AGENT_DIR=<trial>/state/agent
USES BUN_INSTALL=<trial>/state/bun
USES TMPDIR=<trial>/state/tmp
USES SENPI_GIT_BASH_PATH=(not set)
USES ZIGMINI_LAUNCHD_PREFIX=test.zigmini.trial
USES socket=<trial>/state/home/run/omo-rpc.sock
USES ports {"web":28700,"bridge":28790,"model":28799}
PASS patch.download  {"omo":"5.1.79","senpi":"2026.11.18-3"} 5s
PASS patch.applied  5.1.79-zgw.23 (every patched file has the hash of the manifest)
PASS no-process-left
NOTE launchctl calls that the fake one took: 0

== engine --accept-license --accept-notice
USES HOME=<trial>/state/user
USES USERPROFILE=<trial>/state/user
USES ZIGMINI_HOME=<trial>/state/home
USES ZGW_HOME=<trial>/state/home
USES ZGW_OMO_AGENT_DIR=<trial>/state/agent
USES BUN_INSTALL=<trial>/state/bun
USES TMPDIR=<trial>/state/tmp
USES SENPI_GIT_BASH_PATH=(not set)
USES ZIGMINI_LAUNCHD_PREFIX=test.zigmini.trial
USES socket=<trial>/state/home/run/omo-rpc.sock
USES ports {"web":28700,"bridge":28790,"smoke":28798,"model":28799}
NOTE engine download
NOTE engine license
NOTE engine check
NOTE engine ready
PASS engine.setup  5.1.79-zgw.23 3s
PASS engine.current
PASS no-process-left
NOTE launchctl calls that the fake one took: 0

== talk --supervised
USES HOME=<trial>/state/user
USES USERPROFILE=<trial>/state/user
USES ZIGMINI_HOME=<trial>/state/home
USES ZGW_HOME=<trial>/state/home
USES ZGW_OMO_AGENT_DIR=<trial>/state/agent
USES BUN_INSTALL=<trial>/state/bun
USES TMPDIR=<trial>/state/tmp
USES SENPI_GIT_BASH_PATH=(not set)
USES ZIGMINI_LAUNCHD_PREFIX=test.zigmini.trial
USES socket=<trial>/state/home/run/omo-rpc.sock
USES ports {"web":28700,"bridge":28790,"fixture":28797,"smoke":28798,"model":28799}
PASS talk.gateway
PASS talk.engine-connected
PASS talk.answer  Hello from the fake model. Done.
PASS talk.tool-writes-a-file
PASS talk.command-runs-in-the-shell  Shell said: {
PASS talk.restart-changes-only-the-gateway  {"before":{"bridge":64283,"gateway":64285},"after":{"bridge":64283,"gateway":64417}}
PASS talk.history-stays-after-a-restart
PASS stop.services  [{"name":"bridge","pid":null,"state":"stopped","oneShot":false,"lastExit":{"code":0,"signal":null}},{"name":"gateway","pid":null,"state":"stopped","oneShot":false,"lastExit":{"code":0,"signal":null}}]
PASS stop.supervisor
PASS stop.fake-model
NOTE 4 engine helper processes were still running after the services ended
PASS no-process-left
NOTE launchctl calls that the fake one took: 0

== talk --question
USES HOME=<trial>/state/user
USES USERPROFILE=<trial>/state/user
USES ZIGMINI_HOME=<trial>/state/home
USES ZGW_HOME=<trial>/state/home
USES ZGW_OMO_AGENT_DIR=<trial>/state/agent
USES BUN_INSTALL=<trial>/state/bun
USES TMPDIR=<trial>/state/tmp
USES SENPI_GIT_BASH_PATH=(not set)
USES ZIGMINI_LAUNCHD_PREFIX=test.zigmini.trial
USES socket=<trial>/state/home/run/omo-rpc.sock
USES ports {"web":28700,"bridge":28790,"model":28799}
PASS talk.gateway
PASS talk.engine-connected
PASS talk.answer  Hello from the fake model. Done.
PASS talk.question-card  {"decisions":[{"id":"73feb603-4953-4856-97ad-7dfcdbd23905","revision":1,"ownerConv":"main","scope":"conv:main","workId":null,"sourceSessionPath":"<trial>/state/home/sessions/zgw-main.jsonl","sourceRequestId":"0c32f750-59e7-422e-aa5d-f5
PASS stop.gateway
PASS stop.bridge
PASS stop.fake-model
NOTE 3 engine helper processes were still running after the services ended
PASS no-process-left
NOTE launchctl calls that the fake one took: 0
```
