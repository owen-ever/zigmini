
import { dlopen, FFIType, ptr } from "bun:ffi";
const { i32, u64, ptr: P } = FFIType;
const lib = dlopen("/usr/lib/libSystem.B.dylib", { proc_listallpids: { args: [P, i32], returns: i32 }, sandbox_check: { args: [i32, P, i32, u64, u64, u64, u64, u64, P], returns: i32 } }).symbols;
const pids = new Int32Array(8192);
let t=performance.now(); let n=0; for(let k=0;k<100;k++) n=lib.proc_listallpids(ptr(pids), pids.byteLength); const tl=(performance.now()-t)/100;
const op=Buffer.from("file-read-data\0"), path=Buffer.from("/private/tmp\0");
t=performance.now(); for(let k=0;k<5;k++) for(let i=0;i<n;i++) lib.sandbox_check(pids[i], ptr(op), 0x40000001, 0n,0n,0n,0n,0n, ptr(path)); const tc=(performance.now()-t)/5;
console.log(JSON.stringify({pids:n, listMs:tl, checkAllMs:tc, perCheckUs: tc*1000/n}));
