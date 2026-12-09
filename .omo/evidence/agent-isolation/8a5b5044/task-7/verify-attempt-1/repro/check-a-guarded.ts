
import { homeGuardProfile, applySandbox } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/test/fixtures/agent-tool-engine.ts";
import { realpathSync, existsSync } from "node:fs";
const [mode, home, variant] = process.argv.slice(2);
let profile = homeGuardProfile({ home, readWrite: [], readOnly: [], listOnly: [] });
if (variant === "head") profile = profile.split("\n").filter(l => !l.includes("/usr/bin/sandbox-exec") && !l.includes("/usr/bin/trash") && !l.includes("Agent isolation todo 7") && !l.includes("trash tool")).join("\n");
applySandbox(profile);
const run = (argv) => { const r = Bun.spawnSync(argv, { stderr: "pipe", stdout: "pipe" }); return { exit: r.exitCode, signal: r.signalCode ?? null, err: r.stderr.toString().trim().slice(0,160) }; };
let out;
if (mode === "direct") out = run(["/bin/sh", "-c", `echo x > ${home}/direct.txt`]);
if (mode === "sbx") out = run(["/usr/bin/sandbox-exec", "-p", "(version 1)(allow default)", "/bin/sh", "-c", `echo x > ${home}/via-sandbox-exec.txt`]);
if (mode === "sbxread") out = run(["/usr/bin/sandbox-exec", "-p", "(version 1)(allow default)", "/bin/cat", `${home}/secret.txt`]);
if (mode === "trash") out = run(["/usr/bin/trash", `${home}/secret.txt`]);
console.log(JSON.stringify({ mode, variant, ...out, files: ["direct.txt","via-sandbox-exec.txt","secret.txt"].filter(f => existsSync(`${home}/${f}`)) }));
