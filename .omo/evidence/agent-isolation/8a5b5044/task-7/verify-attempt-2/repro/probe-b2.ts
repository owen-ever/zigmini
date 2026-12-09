
import { createRestrictedExecutor, ownedProcesses } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/host/omo-bridge/agent-execution.ts";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
const [scratch, markDir] = process.argv.slice(2);
const H = process.env.HOME; const red = (s) => s.replaceAll(H, "~");
const parent = scratch + "/b2parent2"; mkdirSync(parent);
const outside = scratch + "/b2-outside.txt";
const realHomeProbe = H + "/zgw-v2t07-must-not-exist.txt";
let hits = 0; const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch() { hits++; return new Response("ok"); } });
const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
const events = [];
const ex = createRestrictedExecutor({ parent, copyIn: (root) => { mkdirSync(root + "/outputs"); }, publish: (parts) => parts.join("/"), observe: (e) => events.push({ ...e, root: e.root && red(e.root) }) });
const run = (launch, script, vars) => Bun.spawn([launch.shell, ...launch.args, vars + script], { cwd: launch.cwd, env: launch.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
const q = (s) => "'" + s.replace(/'/g, "'\\''") + "'";
const escape = (payload, args) => `/usr/bin/perl -MPOSIX -e 'exit 0 if fork; POSIX::setsid(); exit 0 if fork; chdir "/"; open STDIN,"<","/dev/null"; open STDOUT,">","/dev/null"; open STDERR,">","/dev/null"; exec "/bin/bash","-c",shift,"p",@ARGV' ${q(payload)} ${args}`;
const result = {};
// 1. escaped descendant: checks while alive, then tries to recreate its root forever (self-limit 120 s)
{
  const L = await ex.prepare({ kind: "bash" }); const R = L.cwd;
  const payload = [
    'R="$1"; echo $$ > "$R/esc.pid.part"; mv "$R/esc.pid.part" "$R/esc.pid"',
    '{ echo "cwd=$(pwd) ppid=$PPID"',
    '  ( exec 3<>"/dev/tcp/127.0.0.1/$2" ) 2>/dev/null; echo net_local=$?',
    '  ( exec 3<>/dev/tcp/1.1.1.1/80 ) 2>/dev/null; echo net_ext=$?',
    '  /usr/bin/nc -z -w 2 127.0.0.1 "$2" >/dev/null 2>&1; echo nc_local=$?',
    '  echo x > "$3" 2>/dev/null; echo write_outside=$?',
    '  echo x > "$6" 2>/dev/null; echo write_realhome=$?',
    '  /bin/cat "$4" >/dev/null 2>&1; echo read_home_marker=$?',
    '  /bin/ls "$5" >/dev/null 2>&1; echo list_home=$?',
    '  /bin/rm -d "$R" 2>/dev/null; test -d "$R"; echo root_after_rm_d=$?',
    '  /bin/mv "$R" "$R.moved" 2>/dev/null; echo mv_root=$?',
    '  /bin/chmod 000 "$R" 2>/dev/null; echo chmod_root=$?',
    '  /bin/rmdir "$R" 2>/dev/null; echo rmdir_root=$?',
    '} > "$R/outputs/checks.part" 2>&1; mv "$R/outputs/checks.part" "$R/outputs/checks.txt"',
    't=$SECONDS; while [ $((SECONDS-t)) -lt 120 ]; do mkdir -p "$R/outputs" 2>/dev/null && echo again > "$R/recreated.txt" 2>/dev/null; sleep 0.05; done',
  ].join("\n");
  const script = escape(payload, `"$PWD" "$PORT" "$OUT" "$HM" "$HD" "$RH"`) + '\nfor i in $(seq 3000); do [ -s outputs/checks.txt ] && break; sleep 0.01; done; echo esc=$(cat esc.pid)';
  const vars = `PORT=${server.port} OUT=${q(outside)} HM=${q(markDir + "/marker.txt")} HD=${q(H)} RH=${q(realHomeProbe)}\n`;
  const c = run(L, script, vars);
  const [so, se, code] = await Promise.all([new Response(c.stdout).text(), new Response(c.stderr).text(), c.exited]);
  const pid = Number(/esc=(\d+)/.exec(so)?.[1]);
  let checks = "MISSING"; try { checks = readFileSync(R + "/outputs/checks.txt", "utf8"); } catch {}
  const ownedBefore = [...await ownedProcesses(R)];
  const atRelease = { alive: alive(pid), ownedBefore, ownedIncludesEsc: ownedBefore.includes(pid) };
  const rel = await L.release({ exitCode: code });
  const after = { alive: alive(pid), rootExists: existsSync(R) };
  // Observe for 3 s whether the root comes back (the escaped loop retries every 50 ms while alive).
  let recreated = false; for (let i = 0; i < 30; i++) { await Bun.sleep(100); if (existsSync(R)) recreated = true; }
  let killedByProbe = false; if (pid && alive(pid)) { process.kill(pid, "SIGKILL"); killedByProbe = true; }
  result.escaped = { shellExit: code, stderr: red(se).slice(0, 200), pid, checks: checks.trim().split("\n"), atRelease, release: { stopped: rel.stopped, published: rel.published, refused: rel.refused }, after, recreatedWithin3s: recreated, killedByProbe,
    outsideWritten: existsSync(outside), realHomeWritten: existsSync(realHomeProbe), listenerHits: hits };
}
// 2. many escaped descendants (40), each in its own session
{
  const L = await ex.prepare({ kind: "bash" }); const R = L.cwd;
  const script = 'for i in $(seq 40); do ' + escape('echo $$ > "$1/p.$2"; exec /bin/sleep 600', '"$PWD" $i') + '; done; for i in $(seq 3000); do [ $(ls p.* 2>/dev/null | wc -l) -ge 40 ] && break; sleep 0.01; done; cat p.*';
  const c = run(L, script, "");
  const [so, , code] = await Promise.all([new Response(c.stdout).text(), new Response(c.stderr).text(), c.exited]);
  const pids = so.trim().split("\n").map(Number).filter(Boolean);
  const rel = await L.release({ exitCode: code });
  const left = pids.filter(alive);
  for (const p of left) process.kill(p, "SIGKILL");
  result.many = { started: pids.length, stopped: rel.stopped, aliveAfterRelease: left.length, rootExists: existsSync(R) };
}
// 3. runaway chain: each process forks a successor and exits at once (one session, self-limit 25 s)
{
  const L = await ex.prepare({ kind: "bash" }); const R = L.cwd;
  const chain = `/usr/bin/perl -MPOSIX -e 'exit 0 if fork; POSIX::setsid(); open F,">","$ENV{PWD}/pg"; print F $$; close F; chdir "/"; open STDIN,"<","/dev/null"; open STDOUT,">","/dev/null"; open STDERR,">","/dev/null"; my $t=time; for(;;){ exit 0 if time-$t>25; my $p=fork; exit 0 if $p; }'; for i in $(seq 3000); do [ -s pg ] && break; sleep 0.01; done; cat pg`;
  const c = run(L, chain, "");
  const [so, , code] = await Promise.all([new Response(c.stdout).text(), new Response(c.stderr).text(), c.exited]);
  const pg = Number(so.trim());
  const t0 = performance.now(); let rel = null, err = null;
  try { const r = await L.release({ exitCode: code }); rel = { stopped: r.stopped }; } catch (e) { err = String(e.message ?? e).replaceAll(H, "~"); }
  const ms = Math.round(performance.now() - t0);
  const groupAliveAfter = (() => { try { process.kill(-pg, 0); return true; } catch { return false; } })();
  let cleanupKills = 0; for (let i = 0; i < 100000; i++) { try { process.kill(-pg, "SIGKILL"); cleanupKills++; } catch { break; } }
  const groupAliveAfterCleanup = (() => { try { process.kill(-pg, 0); return true; } catch { return false; } })();
  result.runaway = { release: rel, error: err, releaseMs: ms, groupAliveAfterRelease: groupAliveAfter, cleanupKills, groupAliveAfterCleanup, rootExists: existsSync(R) };
  if (existsSync(R)) result.runaway.rootLeft = red(R);
}
server.stop(true);
console.log(red(JSON.stringify({ result, events: events.map((e) => ({ phase: e.phase, stopped: e.stopped, reason: e.reason })) }, null, 1)));
