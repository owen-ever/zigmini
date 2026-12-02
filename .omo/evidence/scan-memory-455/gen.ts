// Bug 455 test repository: bun gen.ts <new repo dir> <MiB per binary> [commits]. Run it under env -i (as the tests do): a
// git commit in an agent session goes through the Git security check, which refuses the planted synthetic findings.
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { deflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
const [repo, mibArg] = process.argv.slice(2);
if (!repo || existsSync(repo)) throw new Error("repo missing or exists");
// Synthetic finding values are built at run time so this file itself holds none.
const HOME_A = ["", "Users", "sample455"].join("/"), HOME_B = ["", "home", "probe455"].join("/");
const PHONE = ["SM", "G991N"].join("-"), MAC = ["02", "00", "5e", "10", "00", "01"].join(":"), NAS = ["", "volume1", "share"].join("/");
const MIB = 2 ** 20, BIN = Number(mibArg ?? 48) * MIB;
let seed = 0x455455;
const rand = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed; };
const random = (n: number) => { const b = new Uint8Array(n); const v = new Uint32Array(b.buffer, 0, n >> 2); for (let i = 0; i < v.length; i++) v[i] = rand(); return b; };
const u16 = (s: string) => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) b[i * 2] = s.charCodeAt(i); return b; };
const u8 = (s: string) => new TextEncoder().encode(s);
// Pad with NUL around a planted string so it is its own printable run; place it across [at].
const plant = (buf: Uint8Array, at: number, bytes: Uint8Array) => { const s = at - (bytes.length >> 1); buf.fill(0, s - 8, s); buf.set(bytes, s); buf.fill(0, s + bytes.length, s + bytes.length + 8); };
const words = Array.from({ length: 6000 }, () => Array.from({ length: 3 + rand() % 8 }, () => String.fromCharCode(97 + rand() % 26)).join(""));
const text = (mib: number, extra: string[]) => { const lines: string[] = []; let size = 0; let n = 0;
  while (size < mib * MIB) { let l = ""; while (l.length < 90) l += words[rand() % words.length] + " "; if (n % 50000 === 7 && extra.length) l += extra.shift(); lines.push(l); size += l.length + 1; n++; }
  return lines.join("\n") + "\n"; };
function zip(entries: { name: string; data: Uint8Array }[]) {
  const parts: Uint8Array[] = [], central: Uint8Array[] = []; let off = 0;
  for (const e of entries) { const name = u8(e.name); const comp = deflateRawSync(e.data); const crc = Bun.hash.crc32(e.data) >>> 0;
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 8, true); h.setUint32(14, crc, true); h.setUint32(18, comp.length, true); h.setUint32(22, e.data.length, true); h.setUint16(26, name.length, true);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(10, 8, true); c.setUint32(16, crc, true); c.setUint32(20, comp.length, true); c.setUint32(24, e.data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), name, comp); central.push(new Uint8Array(c.buffer), name); off += 30 + name.length + comp.length; }
  const cdSize = central.reduce((s, b) => s + b.length, 0);
  const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  return Buffer.concat([...parts, ...central, new Uint8Array(end.buffer)]); }
const git = (...a: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t455", "-c", "user.email=t455@example.com", ...a], { stdio: ["ignore", "pipe", "pipe"] }).toString();
mkdirSync(repo + "/scripts", { recursive: true }); git("init", "-q", "-b", "main");
const hashed = createHash("sha256").update("zigmini-private-strings-v1:zp455hashed").digest("hex");
writeFileSync(repo + "/scripts/private-strings.hashes.json", JSON.stringify({ salt: "zigmini-private-strings-v1:", hashes: [hashed] }));
const COMMITS = Number(process.argv[4] ?? 6);
for (let c = 0; c < COMMITS; c++) {
  const head = c === COMMITS - 1;
  const big = random(BIN);
  if (head) { for (const at of [1, 4, 16].map((m) => m * MIB)) plant(big, at, u16("zq455probe")); plant(big, 8 * MIB, u8(`see ${HOME_B}/data`)); plant(big, 12 * MIB, u8("token zp455hashed here")); }
  if (c === 1) plant(big, 2 * MIB, u16("zr455history"));
  writeFileSync(repo + "/big.bin", big);
  const a = random(BIN >> 1), b = random(BIN >> 1);
  if (head) { plant(b, 2 * MIB, u16("zq455probe")); plant(a, 3 * MIB, u8("x zp455hashed y")); }
  writeFileSync(repo + "/bundle.zip", zip([{ name: "a.bin", data: a }, { name: "b.bin", data: b }, { name: "readme.txt", data: u8(head ? `see ${HOME_A}/x\nplain\n` : "plain\n") }]));
  writeFileSync(repo + "/notes.txt", text(16, head ? ["zq455probe", PHONE, MAC, `${HOME_A}/notes`, "zp455hashed", NAS] : c === 2 ? ["zr455history"] : []));
  git("add", "-A"); git("commit", "-q", "-m", "c" + c);
}
git("branch", "dev"); git("tag", "v1");
console.log("objects", git("count-objects", "-vH").replace(/\n/g, "; "));
