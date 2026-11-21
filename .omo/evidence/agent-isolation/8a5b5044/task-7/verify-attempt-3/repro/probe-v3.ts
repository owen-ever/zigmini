
import { createRestrictedExecutor } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/host/omo-bridge/agent-execution.ts";
import { mkdirSync, existsSync, readFileSync } from "node:fs";
const [scratch, which] = process.argv.slice(2); const H = process.env.HOME; const red = (s) => String(s).replaceAll(H, "~").replace(/:[^ ]*zgw-agent-exec-[^ ]*/, ":<root>");
const parent = scratch + "/parent-" + which; mkdirSync(parent);
const ex = createRestrictedExecutor({ parent, copyIn: () => {}, publish: (p) => p.join("/") });
const gAlive = (pg) => { try { process.kill(-pg, 0); return true; } catch { return false; } };
// Independent detector: argv marker set by perl $0 (inherited by every fork), read with /bin/ps (not the executor's sandbox probe).
const members = (nonce) => Bun.spawnSync(["/bin/ps", "-axww", "-o", "pid=,stat=,command="]).stdout.toString().split("\n").map((l) => l.trim()).filter((l) => l.includes(nonce)).map((l) => l.split(/\s+/)).filter(([, st]) => st && !st.startsWith("Z")).map(([pid, st]) => ({ pid: Number(pid), st }));
const killNonce = (nonce) => { let k = 0; for (let i = 0; i < 5000; i++) { const m = members(nonce); if (!m.length) break; for (const { pid } of m) { try { process.kill(pid, "SIGKILL"); k++; } catch {} } } return k; };
const seenPids = new Set();
async function launch(cmd) {
  const L = await ex.prepare({ kind: "bash" }); const R = L.cwd;
  const c = Bun.spawn([L.shell, ...L.args, cmd], { cwd: R, env: L.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [so, se, code] = await Promise.all([new Response(c.stdout).text(), new Response(c.stderr).text(), c.exited]);
  return { L, R, so, se, code };
}
async function release(L, code) {
  const t0 = performance.now(); let rel = null, err = null;
  try { rel = (await L.release({ exitCode: code })).stopped; } catch (e) { err = red(e.message ?? e); }
  return { rel, err, ms: Math.round(performance.now() - t0) };
}
const out = [];
const WAIT_PG = "for i in $(seq 3000); do [ -s pg ] && break; sleep 0.01; done; cat pg";
if (which === "A") {
  // Attempt-2 verifier repro (probe-runaway.ts), chain command unchanged, 3 rounds x 4 trials.
  for (let round = 0; round < 3; round++) for (const [label, pause] of [["tight", 0], ["tight-2", 0], ["pause-1ms", 0.001], ["pause-10ms", 0.01]]) {
    const chain = `/usr/bin/perl -MPOSIX -e 'exit 0 if fork; POSIX::setsid(); open F,">","$ENV{PWD}/pg"; print F $$; close F; chdir "/"; open STDIN,"<","/dev/null"; open STDOUT,">","/dev/null"; open STDERR,">","/dev/null"; my $t=time; my $n=0; for(;;){ exit 0 if time-$t>20; my $p=fork; exit 0 if $p; select(undef,undef,undef,${pause}) if ${pause}; if(++$n % 200 == 0){ open G,">>","${"$"}ENV{R}/gen.txt"; print G "$n\\n"; close G } }'; ${WAIT_PG}`;
    const { L, R, so, se, code } = await launch(`R=${"$"}PWD\nexport R\n` + chain);
    const pg = Number(so.trim()); seenPids.add(pg);
    const aliveBefore = gAlive(pg);
    const r = await release(L, code);
    const aliveAfter = gAlive(pg); await Bun.sleep(500); const alive500 = gAlive(pg); const rootLeft = existsSync(R);
    let kills = 0; for (let i = 0; i < 100000 && gAlive(pg); i++) { try { process.kill(-pg, "SIGKILL"); kills++; } catch {} }
    out.push({ round, label, aliveBefore, stopped: r.rel, error: r.err, ms: r.ms, groupAliveAfterRelease: aliveAfter, groupAlive500ms: alive500, rootLeft, cleanupKills: kills, aliveAfterCleanup: gAlive(pg), stderr: se.slice(0, 100) });
  }
  const bad = out.filter((o) => o.error || o.groupAliveAfterRelease || o.groupAlive500ms || o.rootLeft || !(o.stopped >= 1));
  console.log(JSON.stringify(out, null, 1));
  console.log("SUMMARY_A trials=" + out.length + " failures=" + bad.length + " stopped=" + JSON.stringify(out.map((o) => o.stopped)) + " maxMs=" + Math.max(...out.map((o) => o.ms)));
} else {
  const P = (nonce, body) => `/usr/bin/perl -MPOSIX -e '$0="${nonce}"; exit 0 if fork; POSIX::setsid(); open F,">","$ENV{PWD}/pg"; print F $$; close F; chdir "/"; open STDIN,"<","/dev/null"; open STDOUT,">","/dev/null"; open STDERR,">","/dev/null"; my $t=time; ${body}'; ${WAIT_PG}`;
  const cases = [];
  for (let i = 0; i < 6; i++) cases.push(["setsid-each-tight", "for(;;){ exit 0 if time-$t>25; exit 0 if fork; POSIX::setsid(); }"]);
  for (let i = 0; i < 2; i++) cases.push(["setsid-each-pause-1ms", "for(;;){ exit 0 if time-$t>25; exit 0 if fork; POSIX::setsid(); select(undef,undef,undef,0.001); }"]);
  for (let i = 0; i < 3; i++) cases.push(["double-fork-setpgid-daemon", "exit 0 if fork; POSIX::setpgid(0,0); exit 0 if fork; POSIX::setpgid(0,0); for(;;){ exit 0 if time-$t>25; select(undef,undef,undef,0.05); }"]);
  for (let i = 0; i < 2; i++) cases.push(["double-fork-setpgid-then-chain", "exit 0 if fork; POSIX::setpgid(0,0); exit 0 if fork; for(;;){ exit 0 if time-$t>25; exit 0 if fork; POSIX::setpgid(0,0); }"]);
  // Adversarial: children wake their stopped parent (and frozen siblings) with SIGCONT to the process group, then exit at once.
  for (let i = 0; i < 4; i++) cases.push(["sigcont-waker", "my $pg=getpgrp(); for(;;){ exit 0 if time-$t>25; my $c=fork; if(defined $c && $c==0){ kill \"CONT\", -$pg; POSIX::_exit(0); } 1 while waitpid(-1, POSIX::WNOHANG()) > 0; select(undef,undef,undef,0.0002); }"]);
  for (const [i, [label, body]] of cases.entries()) {
    const nonce = "zgwv3x" + process.pid + "x" + i + "x" + Math.floor(Math.random() * 1e9);
    const { L, R, so, se, code } = await launch(P(nonce, body));
    await Bun.sleep(100);
    const before = members(nonce); for (const m of before) seenPids.add(m.pid);
    const r = await release(L, code);
    const after = members(nonce); await Bun.sleep(1000); const after1s = members(nonce); const rootLeft = existsSync(R);
    for (const m of [...after, ...after1s]) seenPids.add(m.pid);
    const kills = killNonce(nonce);
    out.push({ i, label, membersBefore: before.length, stopped: r.rel, error: r.err, ms: r.ms, membersAfterRelease: after.length, statesAfter: [...new Set(after.map((m) => m.st))], membersAfter1s: after1s.length, statesAfter1s: [...new Set(after1s.map((m) => m.st))], rootLeft, cleanupKills: kills, membersAfterCleanup: members(nonce).length, stderr: se.slice(0, 100) });
  }
  console.log(JSON.stringify(out, null, 1));
  const byLabel = {}; for (const o of out) { const b = byLabel[o.label] ??= { trials: 0, controlSeen: 0, failures: 0 }; b.trials++; if (o.membersBefore > 0) b.controlSeen++; if (o.error || o.membersAfterRelease || o.membersAfter1s || o.rootLeft || !(o.stopped >= 1)) b.failures++; }
  console.log("SUMMARY_B " + JSON.stringify(byLabel));
}
console.log("OWN_PIDS_SEEN=" + seenPids.size + " LEFT_AFTER_CLEANUP=" + [...seenPids].filter((p) => { try { process.kill(p, 0); return true; } catch { return false; } }).length);
