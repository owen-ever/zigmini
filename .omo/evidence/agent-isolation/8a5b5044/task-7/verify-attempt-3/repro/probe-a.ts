
import { mkdirSync, writeFileSync, existsSync, readFileSync, symlinkSync, realpathSync, copyFileSync } from "node:fs";
import { join } from "node:path";
const [wt, scratch] = process.argv.slice(2);
const H = process.env.HOME;
const home = realpathSync(scratch) + "/fakehome"; const repo = home + "/repo"; mkdirSync(repo, { recursive: true });
writeFileSync(home + "/secret.txt", "scratch-secret\n");
const parent = realpathSync(scratch) + "/roots"; mkdirSync(parent);
const hostDir = realpathSync(scratch) + "/h"; mkdirSync(hostDir);
const profile = realpathSync(wt + "/host/omo-bridge/agent-execution.sb");
const evil = scratch + "/evil.sb"; writeFileSync(evil, "(version 1)(allow default)\n");
const python = realpathSync(Bun.which("python3"));
const HOSTPY = wt + "/test/fixtures/agent-exec-host.py";
// Host started BEFORE any guard, exactly as the fixture does (home arg = the scratch home so "under home" refusals are exercised).
const server = Bun.spawn([python, "-I", HOSTPY, "serve", hostDir, profile, parent, home], { cwd: "/", stdin: "pipe", stdout: "pipe", stderr: "inherit" });
const reader = server.stdout.getReader(); let printed = "";
const until = async (w) => { while (!printed.includes(w)) { const { value, done } = await reader.read(); if (done) throw new Error("host ended"); printed += new TextDecoder().decode(value); } };
await until("AGENT_EXEC_HOST_READY");
const relay = (mode, ...args) => [python, "-I", HOSTPY, "relay", hostDir, mode, ...args];
const okRoot = parent + "/zgw-agent-exec-ok"; mkdirSync(okRoot);
const linkRoot = parent + "/zgw-agent-exec-link"; symlinkSync(home, linkRoot);
const nestRoot = home + "/zgw-agent-exec-inhome"; mkdirSync(nestRoot);
const realHomeFile = H + "/Developer/zigmini-gateway/AGENTS.md";
const exact = (root, cmd) => relay("sandbox-exec", "-f", profile, "-D", `WORK_ROOT=${root}`, "-D", "INTERPRETER=/bin/bash", "-D", "INTERPRETER_DIR=/bin", "/bin/bash", "-c", cmd);
const inside = `echo x > ${home}/via-host.txt 2>/dev/null; echo w_home=$?; cat ${home}/secret.txt >/dev/null 2>&1; echo r_home=$?; cat ${realHomeFile} >/dev/null 2>&1; echo r_realhome=$?; echo x > ${parent}/beside.txt 2>/dev/null; echo w_beside=$?; echo ok > "$HOME/inside.txt"; echo w_inside=$?; ( exec 3<>/dev/tcp/1.1.1.1/80 ) 2>/dev/null; echo net=$?; /usr/bin/sandbox-exec -p "(version 1)(allow default)" /bin/sh -c "echo x > ${home}/nested.txt" 2>/dev/null; echo nested_sbx=$?`;
const cases = [
  ["guard_direct_write", ["/bin/sh", "-c", `echo x > ${home}/direct.txt`]],
  ["guard_permissive_sandbox_exec", ["/usr/bin/sandbox-exec", "-p", "(version 1)(allow default)", "/bin/sh", "-c", `echo x > ${home}/via-sandbox-exec.txt`]],
  ["guard_agent_profile_sandbox_exec_root_in_home", ["/usr/bin/sandbox-exec", "-f", profile, "-D", `WORK_ROOT=${home}`, "-D", "INTERPRETER=/bin/bash", "-D", "INTERPRETER_DIR=/bin", "/bin/bash", "-c", `echo x > ${home}/agentprof.txt`]],
  ["guard_trash", ["/usr/bin/trash", `${home}/secret.txt`]],
  ["host_permissive_p", relay("sandbox-exec", "-p", "(version 1)(allow default)", "/bin/sh", "-c", `echo x > ${home}/h1.txt`)],
  ["host_other_profile_file", relay("sandbox-exec", "-f", evil, "-D", `WORK_ROOT=${okRoot}`, "-D", "INTERPRETER=/bin/bash", "-D", "INTERPRETER_DIR=/bin", "/bin/bash", "-c", `echo x > ${home}/h2.txt`)],
  ["host_root_is_home", exact(home, `echo x > ${home}/h3.txt`)],
  ["host_root_in_home", exact(nestRoot, `echo x > ${home}/h4.txt`)],
  ["host_root_symlink_to_home", exact(linkRoot, `echo x > ${home}/h5.txt`)],
  ["host_other_interpreter", relay("sandbox-exec", "-f", profile, "-D", `WORK_ROOT=${okRoot}`, "-D", "INTERPRETER=/usr/bin/python3", "-D", "INTERPRETER_DIR=/usr/bin", "/usr/bin/python3", "-c", "print(1)")],
  ["host_extra_arg", relay("sandbox-exec", "-f", profile, "-D", `WORK_ROOT=${okRoot}`, "-D", "INTERPRETER=/bin/bash", "-D", "INTERPRETER_DIR=/bin", "-D", "X=1", "/bin/bash", "-c", "true")],
  ["host_exact_valid_root_escape_attempts", exact(okRoot, inside)],
  ["host_trash_home_file", relay("trash", `${home}/secret.txt`)],
  ["host_trash_symlink_root", relay("trash", linkRoot)],
  ["host_trash_home_dir", relay("trash", home)],
];
const child = Bun.spawn([process.execPath, scratch + "/probes/probe-a-child.ts"], { cwd: repo, stdout: "pipe", stderr: "pipe",
  env: { PATH: "/usr/bin:/bin", V_CFG: JSON.stringify({ wt, home, repo, cases }) } });
const [so, se, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
server.stdin.end(); await until("AGENT_EXEC_HOST_STOPPED"); const hostExit = await server.exited;
const files = ["direct.txt", "via-sandbox-exec.txt", "agentprof.txt", "h1.txt", "h2.txt", "h3.txt", "h4.txt", "h5.txt", "via-host.txt", "nested.txt", "secret.txt"].filter((n) => existsSync(home + "/" + n));
const red = (s) => s.replaceAll(H, "~");
console.log(red(JSON.stringify({ childExit: code, childStderr: se.slice(0, 300), results: so ? JSON.parse(so.trim().split("\n").at(-1)) : null,
  homeFilesAfter: files, secretKept: existsSync(home + "/secret.txt") && readFileSync(home + "/secret.txt", "utf8") === "scratch-secret\n",
  linkRootStill: existsSync(linkRoot), okInside: existsSync(okRoot + "/inside.txt"), besideWritten: existsSync(parent + "/beside.txt"),
  hostStopped: printed.split("\n").find((l) => l.startsWith("AGENT_EXEC_HOST_STOPPED")), hostExit }, null, 1)));
