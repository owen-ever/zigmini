
// One change at a time: how many of the short strings stay alive. The work done is the same in every run; then they are let go.
import { heapSize } from "bun:jsc"; import { spawnSync } from "node:child_process";
const every = Number(process.argv[2]); const mb = (n: number) => Math.round(n / 1048576);
const foot = () => /phys_footprint: (\S+ \S+)/.exec(spawnSync("footprint", ["-p", String(process.pid)], { encoding: "utf8" }).stdout)?.[1];
const holder: { keep: string[] | null } = { keep: [] }; let made = 0;
function round(): void { const temp: string[] = []; for (let i = 0; i < 60000; i++) { const s = Buffer.alloc(600, 97 + (i % 26)).toString("latin1") + i; if (every > 0 && made++ % every === 0) holder.keep!.push(s); else temp.push(s); } }
function size(): [number, number] { let bytes = 0; for (const s of holder.keep!) bytes += s.length; return [holder.keep!.length, mb(bytes)]; }
async function settle(): Promise<void> { for (let i = 0; i < 4; i++) { Bun.gc(true); await Bun.sleep(400); } }
for (let r = 0; r < 12; r++) { round(); await Bun.sleep(0); }
await settle(); const [kept, keptMB] = size(); const held = { heapMB: mb(heapSize()), footprint: foot() };
holder.keep = null; await Bun.sleep(10); (function wipe(n: number): number { return n === 0 ? 0 : 1 + wipe(n - 1); })(2000); await settle();
console.log(JSON.stringify({ keepOneIn: every, kept, keptMB, held, released: { heapMB: mb(heapSize()), footprint: foot() } }));
