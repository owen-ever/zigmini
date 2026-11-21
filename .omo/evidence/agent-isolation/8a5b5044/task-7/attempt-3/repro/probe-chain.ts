
import { createRestrictedExecutor } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/host/omo-bridge/agent-execution.ts";
import { mkdirSync, existsSync, mkdtempSync, realpathSync } from "node:fs";
const parent = realpathSync(mkdtempSync(process.env.TMPDIR + "/zgw-t07a3-probe-"));
const ex = createRestrictedExecutor({ parent, copyIn: () => {}, publish: (p) => p.join("/") });
const alive = (marker, pg) => Bun.spawnSync(["/bin/ps", "-axco", "pid=,ppid=,pgid=,stat=,command="]).stdout.toString().split("\n").map((l) => l.trim().split(/\s+/)).filter(([pid, ppid, g, st, comm]) => st && !st.startsWith("Z") && (Number(g) === pg || (comm?.startsWith("perl") && ppid === "1" && st.includes("s")))).map(([pid]) => Number(pid));
const out = [];
const trials = [...Array(20).fill("tight"), ...Array(10).fill("setsid-each")];
for (const [i, mode] of trials.entries()) {
  const marker = "zgwchain" + i + "x" + process.pid;
  const L = await ex.prepare({ kind: "bash" }); const R = L.cwd;
  const step = mode === "tight" ? "exit 0 if fork;" : "exit 0 if fork; POSIX::setsid();";
  const cmd = "/usr/bin/perl -MPOSIX -e '$" + marker + "=1; exit 0 if fork; POSIX::setsid(); open F,\">\",\"pg\"; print F $$; close F; chdir \"/\"; open STDIN,\"</dev/null\"; open STDOUT,\">/dev/null\"; open STDERR,\">/dev/null\"; my $t=time; for(;;){ exit 0 if time-$t>30; " + step + " }'; while [ ! -s pg ]; do :; done; echo ok";
  const c = Bun.spawn([L.shell, ...L.args, cmd], { cwd: R, env: L.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  await new Response(c.stdout).text(); const code = await c.exited; const pg = Number(require("node:fs").readFileSync(R + "/pg", "utf8"));
  const runningBefore = alive(marker, pg).length;
  const t0 = performance.now(); let rel = null, err = null;
  try { rel = (await L.release({ exitCode: code })).stopped; } catch (e) { err = String(e.message).replace(/:.*/, ":<root>"); }
  const ms = Math.round(performance.now() - t0);
  const left = alive(marker, pg);
  let kills = 0; for (let k = 0; k < 100000 && alive(marker, pg).length; k++) for (const p of alive(marker, pg)) { try { process.kill(p, "SIGKILL"); kills++; } catch {} }
  out.push({ i, mode, runningBefore, stopped: rel, error: err, ms, leftAfterRelease: left.length, rootLeft: existsSync(R), cleanupKills: kills });
}
console.log(JSON.stringify(out));
const bad = out.filter((o) => o.error || o.leftAfterRelease || o.rootLeft || !(o.stopped >= 1));
console.log("SUMMARY trials=" + out.length + " failures=" + bad.length + " maxMs=" + Math.max(...out.map((o) => o.ms)) + " stopped=" + JSON.stringify(out.map((o) => o.stopped)));
