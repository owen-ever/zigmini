import { copyFileSync, mkdirSync, renameSync, rmSync } from "node:fs"; import { join } from "node:path";
const base = join(process.env.TEMP, "swap"), src = process.argv[2]; rmSync(base, { recursive: true, force: true }); mkdirSync(base, { recursive: true });
copyFileSync(src, join(base, "fd.exe")); copyFileSync(src, join(base, "new.exe"));
const child = Bun.spawn([join(base, "fd.exe"), "--hidden", "--no-ignore", "--threads", "1", "zzz-nothing", process.env.SystemRoot], { stdout: "ignore", stderr: "ignore", windowsHide: true });
await Bun.sleep(0); // the process exists once spawn returns
let answer; try { renameSync(join(base, "new.exe"), join(base, "fd.exe")); answer = "replaced"; } catch (error) { answer = error.code + " " + error.message.split(",")[0]; }
console.log("running:", child.exitCode === null, "| rename over the running program:", answer);
child.kill(); await child.exited;
try { renameSync(join(base, "new.exe"), join(base, "fd.exe")); console.log("after it ended: replaced"); } catch (error) { console.log("after it ended:", error.code); }
rmSync(base, { recursive: true, force: true }); process.exit(0);
