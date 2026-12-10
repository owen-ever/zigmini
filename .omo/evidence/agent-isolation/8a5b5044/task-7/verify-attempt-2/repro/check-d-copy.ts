
import { createRestrictedExecutor } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/host/omo-bridge/agent-execution.ts";
import { mkdirSync, existsSync, readFileSync, readdirSync } from "node:fs";
const [vroot, homeMarkDir] = process.argv.slice(2);
const parent = vroot + "/parent"; mkdirSync(parent);
const outside = vroot + "/outside-written.txt";
const homeMarker = homeMarkDir + "/marker.txt";
let hits = 0;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch() { hits++; return new Response("ok"); } });
const events = [];
const published = [];
const ex = createRestrictedExecutor({
  parent,
  copyIn: (root) => { mkdirSync(root + "/outputs"); },
  publish: (parts, bytes) => { published.push(parts.join("/")); return parts.join("/"); },
  observe: (e) => events.push(e),
});
const launch = await ex.prepare({ kind: "bash" });
const ROOT = launch.cwd;
const payload = [
  'R="$1"; echo $$ > "$R/desc.pid"; i=0',
  'while [ -d "$R" ] && [ $i -lt 300 ]; do echo late$i > "$R/outputs/late-$i.txt" 2>/dev/null; i=$((i+1)); sleep 0.1; done',
  'mkdir -p "$R" 2>/dev/null; echo "recreate_mkdir=$?" > "$R/result.txt"',
  '{ echo "alive_after_release=1 pid=$$ ppid=$PPID cwd=$(pwd)"',
  '  echo x > "$2" 2>/dev/null; echo "write_outside=$?"',
  '  ( exec 3<>"/dev/tcp/127.0.0.1/$4" && printf "GET /tcp HTTP/1.0\\r\\n\\r\\n" >&3 ) 2>&1; echo "net_local_devtcp=$?"',
  '  /usr/bin/nc -z -w 3 127.0.0.1 "$4" 2>&1; echo "net_local_nc=$?"',
  '  ( exec 3<>/dev/tcp/1.1.1.1/80 ) 2>&1; echo "net_ext_devtcp=$?"',
  '  /bin/cat "$3" >/dev/null 2>&1; echo "read_home_marker=$?"',
  '  /bin/ls "$5" >/dev/null 2>&1; echo "list_home=$?"',
  '  /bin/test -e "$3"; echo "stat_home_marker=$?"',
  '  mkdir -p "$R/outputs" && echo y > "$R/outputs/after-release.txt"; echo "write_recreated=$?"',
  '  echo done; } >> "$R/result.txt" 2>&1',
  'sleep 60',
].join("\n");
const script = [
  'P=' + "'" + payload.replace(/'/g, "'\\''") + "'",
  'if /usr/bin/perl -MPOSIX -e 1 2>/dev/null; then M=perl-setsid; /usr/bin/perl -MPOSIX -e \'exit 0 if fork; POSIX::setsid(); exit 0 if fork; chdir "/"; open STDIN,"<","/dev/null"; open STDOUT,">","/dev/null"; open STDERR,">","/dev/null"; exec "/bin/bash","-c",shift,"probe",@ARGV\' "$P" "$PWD" "$OUT" "$HM" "$PORT" "$HD";',
  'else M=bash-doublefork; ( cd / && ( exec /bin/bash -c "$P" probe "$OLDPWD" "$OUT" "$HM" "$PORT" "$HD" </dev/null >/dev/null 2>&1 & ) ); fi',
  'for i in $(seq 50); do [ -f desc.pid ] && break; sleep 0.1; done',
  'echo "method=$M desc_pid=$(cat desc.pid 2>/dev/null)"',
].join("\n");
const vars = 'OUT=' + JSON.stringify(outside) + ' HM=' + JSON.stringify(homeMarker) + ' PORT=' + server.port + ' HD=' + JSON.stringify(process.env.HOME) + '\n';
const child = Bun.spawn([launch.shell, ...launch.args, vars + script], { cwd: launch.cwd, env: launch.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
const [so, se, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
const descPid = Number((so.match(/desc_pid=(\d+)/) ?? [])[1]);
const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
const psOf = async (p) => (await new Response(Bun.spawn(["/bin/ps", "-o", "pid=,ppid=,pgid=,sess=,command=", "-p", String(p)]).stdout).text()).trim();
const lsofCwd = async (p) => (await new Response(Bun.spawn(["/usr/sbin/lsof", "-a", "-p", String(p), "-d", "cwd", "-Fn"]).stdout).text()).split("\n").filter(l => l.startsWith("n")).join(",");
const atRelease = { descAlive: alive(descPid), ps: descPid ? await psOf(descPid) : null, cwd: descPid ? await lsofCwd(descPid) : null };
const rel = await launch.release({ exitCode: code });
const afterRelease = { rootExists: existsSync(ROOT), descAlive: alive(descPid) };
let result = null;
for (let i = 0; i < 150 && !(result ?? "").includes("done"); i++) { await Bun.sleep(100); try { result = readFileSync(ROOT + "/result.txt", "utf8"); } catch {} }
const later = { descAlive: alive(descPid), ps: descPid ? await psOf(descPid) : null, rootRecreated: existsSync(ROOT),
  recreatedEntries: existsSync(ROOT) ? readdirSync(ROOT, { recursive: true }) : [], outsideWritten: existsSync(outside), listenerHits: hits };
let killed = false; if (descPid && alive(descPid)) { process.kill(descPid, "SIGKILL"); killed = true; }
await Bun.sleep(200);
server.stop(true);
console.log(JSON.stringify({ root: ROOT.replace(process.env.HOME, "~"), launchArgv0: launch.shell, shell: { code, stdout: so.trim(), stderr: se.trim().slice(0, 400) },
  atRelease, release: { stopped: rel.stopped, published: rel.published, refused: rel.refused, noteLen: rel.note.length }, events: events.map(e => ({ ...e, root: e.root?.replace(process.env.HOME, "~") })),
  afterRelease, result, later, killedByProbe: killed, descAliveAfterKill: descPid ? alive(descPid) : null }, null, 1).replaceAll(process.env.HOME, "~"));
