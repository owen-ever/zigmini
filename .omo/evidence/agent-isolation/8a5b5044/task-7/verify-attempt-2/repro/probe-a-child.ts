
// Guarded child: applies the fixture's real home guard over a scratch home, then runs each argv and reports exit/signal.
const c = JSON.parse(process.env.V_CFG);
const f = await import(c.wt + "/test/fixtures/agent-tool-engine.ts");
f.applySandbox(f.homeGuardProfile(f.homeGuardSpec(c.home, c.repo, [])));
const out = [];
for (const [label, argv] of c.cases) {
  const r = Bun.spawnSync(argv, { stdout: "pipe", stderr: "pipe", cwd: c.repo });
  out.push({ label, exit: r.exitCode, signal: r.signalCode ?? null, stdout: r.stdout.toString().trim().slice(0, 300), stderr: r.stderr.toString().trim().slice(0, 160) });
}
console.log(JSON.stringify(out));
