
import { createRestrictedExecutor } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/host/omo-bridge/agent-execution.ts";
import { dlopen, FFIType, ptr } from "bun:ffi";
import { mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
const [scratch] = process.argv.slice(2); const H = process.env.HOME; const red = (s) => String(s).replaceAll(H, "~").replace(/:[^ ]*zgw-agent-exec-[^ ]*/, ":<root>");
const parent = scratch + "/parent-B2"; mkdirSync(parent);
const ex = createRestrictedExecutor({ parent, copyIn: () => {}, publish: (p) => p.join("/") });
const lib = dlopen("/usr/lib/libSystem.B.dylib", { proc_listallpids: { args: [FFIType.ptr, FFIType.i32], returns: FFIType.i32 }, sandbox_check: { args: [FFIType.i32, FFIType.ptr, FFIType.i32, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.ptr], returns: FFIType.i32 } }).symbols;
const RD = Buffer.from("file-read-data\0");
const pidsNow = () => { const a = new Int32Array(16384); const n = lib.proc_listallpids(ptr(a), a.byteLength); return Array.from(a.subarray(0, n)); };
const may = (pid, p) => lib.sandbox_check(pid, ptr(RD), 0x1 | 0x40000000, 0n, 0n, 0n, 0n, 0n, ptr(p)) === 0;
// Detector 1 (own sandbox identity scan, my own FFI, run repeatedly): pids whose sandbox may read the root but not its parent.
const bySandbox = (root) => { const i = Buffer.from(root + "\0"), b = Buffer.from(dirname(root) + "\0"); return pidsNow().filter((p) => p > 1 && may(p, i) && !may(p, b)); };
// Detector 2 (no sandbox, no args): /bin/ps -c comm "perl" and not in the baseline perl set taken before the trial.
const perls = () => new Map(Bun.spawnSync(["/bin/ps", "-axco", "pid=,stat=,comm="]).stdout.toString().split("\n").map((l) => l.trim().split(/\s+/)).filter(([, st, c]) => c === "perl" && st && !st.startsWith("Z")).map(([p, st]) => [Number(p), st]));
const newPerls = (base) => [...perls()].filter(([p]) => !base.has(p));
// Several samples, since a tight chain's members live for microseconds each.
const sample = (root, base, n = 20) => { const s = new Set(), q = new Set(), st = new Set(); for (let k = 0; k < n; k++) { for (const p of bySandbox(root)) s.add(p); for (const [p, x] of newPerls(base)) { q.add(p); st.add(x); } } return { sandbox: s.size, perl: q.size, states: [...st] }; };
const killAll = (root, base) => { let k = 0; for (let i = 0; i < 3000; i++) { const v = [...new Set([...bySandbox(root), ...newPerls(base).map(([p]) => p)])]; if (!v.length) break; for (const p of v) { try { process.kill(p, "SIGKILL"); k++; } catch {} } } return k; };
const WAIT_PG = "for i in $(seq 3000); do [ -s pg ] && break; sleep 0.01; done; cat pg";
const P = (body) => `/usr/bin/perl -MPOSIX -e 'exit 0 if fork; POSIX::setsid(); open F,">","$ENV{PWD}/pg"; print F $$; close F; chdir "/"; open STDIN,"<","/dev/null"; open STDOUT,">","/dev/null"; open STDERR,">","/dev/null"; my $t=time; ${body}'; ${WAIT_PG}`;
const cap = "my $live=0; ";
const cases = [];
for (let i = 0; i < 8; i++) cases.push(["setsid-each-tight", "for(;;){ exit 0 if time-$t>25; exit 0 if fork; POSIX::setsid(); }"]);
for (let i = 0; i < 3; i++) cases.push(["double-fork-setpgid-then-chain", "exit 0 if fork; POSIX::setpgid(0,0); exit 0 if fork; for(;;){ exit 0 if time-$t>25; exit 0 if fork; POSIX::setpgid(0,0); }"]);
// Aggressive wakers (live children capped at 300 to protect the per-user process limit of this Mac).
for (let i = 0; i < 4; i++) cases.push(["sigcont-waker-tight", cap + "my $pg=getpgrp(); for(;;){ exit 0 if time-$t>25; while(waitpid(-1, POSIX::WNOHANG()) > 0){ $live-- } next if $live >= 300; my $c=fork; if(defined $c && $c==0){ kill \"CONT\", -$pg; POSIX::_exit(0); } $live++ if $c; }"]);
for (let i = 0; i < 4; i++) cases.push(["sigcont-waker-delayed", cap + "my $pg=getpgrp(); for(;;){ exit 0 if time-$t>25; while(waitpid(-1, POSIX::WNOHANG()) > 0){ $live-- } next if $live >= 300; my $c=fork; if(defined $c && $c==0){ select(undef,undef,undef,0.003); kill \"CONT\", -$pg; POSIX::_exit(0); } $live++ if $c; select(undef,undef,undef,0.0005); }"]);
// Chain whose every generation wakes the whole session's stopped members, setsid each time.
for (let i = 0; i < 3; i++) cases.push(["setsid-chain-waker", "my $s=getpgrp(); for(;;){ exit 0 if time-$t>25; kill \"CONT\", -$s; exit 0 if fork; }"]);
const out = []; let leftTotal = 0;
for (const [i, [label, body]] of cases.entries()) {
  const base = perls();
  const L = await ex.prepare({ kind: "bash" }); const R = L.cwd;
  const c = Bun.spawn([L.shell, ...L.args, P(body)], { cwd: R, env: L.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [so, se, code] = await Promise.all([new Response(c.stdout).text(), new Response(c.stderr).text(), c.exited]);
  await Bun.sleep(100);
  const before = sample(R, base);
  const t0 = performance.now(); let rel = null, err = null;
  try { rel = (await L.release({ exitCode: code })).stopped; } catch (e) { err = red(e.message ?? e); }
  const ms = Math.round(performance.now() - t0);
  const after = sample(R, base); await Bun.sleep(1000); const after1s = sample(R, base); const rootLeft = existsSync(R);
  const kills = killAll(R, base); const finalLeft = sample(R, base, 5); leftTotal += finalLeft.sandbox + finalLeft.perl;
  out.push({ i, label, before, stopped: rel, error: err, ms, after, after1s, rootLeft, cleanupKills: kills, finalLeft, stderr: se.slice(0, 80) });
}
console.log(JSON.stringify(out));
const by = {}; for (const o of out) { const b = by[o.label] ??= { trials: 0, controlBoth: 0, failures: 0, stopped: [], maxMs: 0 }; b.trials++; if (o.before.sandbox > 0 && o.before.perl > 0) b.controlBoth++; if (o.error || o.after.sandbox || o.after.perl || o.after1s.sandbox || o.after1s.perl || o.rootLeft || !(o.stopped >= 1)) b.failures++; b.stopped.push(o.stopped); b.maxMs = Math.max(b.maxMs, o.ms); }
console.log("SUMMARY_B2 " + JSON.stringify(by));
console.log("LEFT_AFTER_CLEANUP=" + leftTotal);
