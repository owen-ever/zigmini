#!/usr/bin/env python3
import sys
p = sys.argv[1] + "/src/hub.ts"
t = open(p).read()
a = """		if (this.maintenanceId || this.deletingAgents.has(convId) || rt.rotating || this.closeUncertain(convId) ||
			this.hasUnfinishedTurn(convId) || this.rotationBlocked(convId) ||
			this.openQuestionCards(convId, this.conversationScope(convId)).size > 0) throw new Error("agent_busy");"""
assert t.count(a) == 1
b = """		const why342 = { maintenance: Boolean(this.maintenanceId), deleting: this.deletingAgents.has(convId), rotating: rt.rotating, closeUncertain: this.closeUncertain(convId),
			unfinishedTurn: this.hasUnfinishedTurn(convId), questionCards: this.openQuestionCards(convId, this.conversationScope(convId)).size, blockers: this.rotationBlockers(convId),
			parts: { running: rt.running, opening: Boolean(rt.opening), admitting: rt.admitting, admissionsOfAll: this.admissions, waking: Boolean(rt.waking), wake: Boolean(rt.wake) }, omo: this.omoStatus, sessionId: rt.sessionId !== null };
		require("node:fs").appendFileSync("/tmp/zgw-7de3eb5e-run/why.jsonl", JSON.stringify({ at: Date.now(), delete: why342 }) + "\\n");
""" + a
t = t.replace(a, b)
o = "\t\trt.opening = opening;\n"
assert t.count(o) == 1
t = t.replace(o, o + """\t\t{ const s342 = Date.now(), who = (new Error().stack ?? "").split("\\n").slice(1, 7).map((l) => l.trim().replace(/\\(.*\\/src\\//, "(src/")); const put = (e: string) => require("node:fs").appendFileSync("/tmp/zgw-7de3eb5e-run/why.jsonl", JSON.stringify({ at: Date.now(), [e]: conv.id, ms: Date.now() - s342, who: e === "openStart" ? who : undefined }) + "\\n"); put("openStart"); void Promise.resolve(opening).then(() => put("openEnd"), () => put("openFail")); }
""")
r = "\t\tthis.admissions++;\n\t\treturn () => { this.admissions--; };\n"
assert t.count(r) == 1
t = t.replace(r, """\t\tthis.admissions++;
\t\tconst h342 = Date.now(), w342 = (new Error().stack ?? "").split("\\n").slice(2, 6).map((l) => l.trim().replace(/\\(.*\\/src\\//, "(src/")), p342 = (o: object) => require("node:fs").appendFileSync("/tmp/zgw-7de3eb5e-run/why.jsonl", JSON.stringify({ at: Date.now(), ...o }) + "\\n");
\t\tp342({ holdStart: w342, omo: this.omoStatus });
\t\treturn () => { this.admissions--; p342({ holdEnd: w342[1] ?? "", ms: Date.now() - h342, left: this.admissions }); };
""")
n = "\t\tthis.admissions += 1;\n\t\ttry {\n\t\t\treturn await operation();\n\t\t} finally {\n\t\t\tthis.admissions -= 1;\n"
assert t.count(n) == 1
t = t.replace(n, """\t\tthis.admissions += 1;
\t\tconst h342 = Date.now(), w342 = (new Error().stack ?? "").split("\\n").slice(1, 6).map((l) => l.trim().replace(/\\(.*\\/src\\//, "(src/")), p342 = (o: object) => require("node:fs").appendFileSync("/tmp/zgw-7de3eb5e-run/why.jsonl", JSON.stringify({ at: Date.now(), ...o }) + "\\n");
\t\tp342({ holdStart: w342, nativeStart: 1 });
\t\ttry {
\t\t\treturn await operation();
\t\t} finally {
\t\t\tthis.admissions -= 1;
\t\t\tp342({ holdEnd: w342[1] ?? "", ms: Date.now() - h342, left: this.admissions });
""")
open(p, "w").write(t)
