
import { createRestrictedExecutor } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/host/omo-bridge/agent-execution.ts";
import { mkdirSync, existsSync } from "node:fs";
const [scratch] = process.argv.slice(2); const H = process.env.HOME; const red = (s) => s.replaceAll(H, "~");
const parent = scratch + "/cparent"; mkdirSync(parent);
const ex = createRestrictedExecutor({ parent, copyIn: () => {}, publish: (p) => p.join("/") });
const gAlive = (pg) => { try { process.kill(-pg, 0); return true; } catch { return false; } };
const out = [];
for (const [label, pause] of [["tight", 0], ["tight-2", 0], ["pause-1ms", 0.001], ["pause-10ms", 0.01]]) {
  const L = await ex.prepare({ kind: "bash" }); const R = L.cwd;
  const chain = `/usr/bin/perl -MPOSIX -e 'exit 0 if fork; POSIX::setsid(); open F,">","$ENV{PWD}/pg"; print F $$; close F; chdir "/"; open STDIN,"<","/dev/null"; open STDOUT,">","/dev/null"; open STDERR,">","/dev/null"; my $t=time; my $n=0; for(;;){ exit 0 if time-$t>20; my $p=fork; exit 0 if $p; select(undef,undef,undef,${pause}) if ${pause}; if(++$n % 200 == 0){ open G,">>","${"$"}ENV{R}/gen.txt"; print G "$n\\n"; close G } }'; for i in $(seq 3000); do [ -s pg ] && break; sleep 0.01; done; cat pg`;
  const c = Bun.spawn([L.shell, ...L.args, `R=${R}\nexport R\n` + chain], { cwd: R, env: L.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [so, se, code] = await Promise.all([new Response(c.stdout).text(), new Response(c.stderr).text(), c.exited]);
  const pg = Number(so.trim());
  const t0 = performance.now(); let rel = null, err = null;
  try { rel = (await L.release({ exitCode: code })).stopped; } catch (e) { err = red(String(e.message ?? e)).replace(/:.*zgw-agent-exec-.*/, ":<root>"); }
  const ms = Math.round(performance.now() - t0);
  const aliveAfter = gAlive(pg);
  await Bun.sleep(1000);
  const aliveAfter1s = gAlive(pg); const rootLeft = existsSync(R);
  let kills = 0; for (let i = 0; i < 100000 && gAlive(pg); i++) { try { process.kill(-pg, "SIGKILL"); kills++; } catch {} }
  out.push({ label, pg, stderr: se.slice(0, 120), releaseStopped: rel, releaseError: err, releaseMs: ms, groupAliveAfterRelease: aliveAfter, groupAlive1sLater: aliveAfter1s, rootLeft, cleanupKills: kills, groupAliveAfterCleanup: gAlive(pg) });
}
console.log(JSON.stringify(out, null, 1));
