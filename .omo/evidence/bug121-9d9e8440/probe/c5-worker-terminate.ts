const t0 = performance.now();
const w = new Worker(import.meta.dir + "/spin-child.ts");
await Bun.sleep(300);
w.addEventListener("close", () => { console.log("WORKER_CLOSED ms=" + Math.round(performance.now() - t0)); process.exit(0); });
setTimeout(() => { w.terminate(); console.log("TERMINATE_CALLED ms=" + Math.round(performance.now() - t0)); }, 1700);
setTimeout(() => { console.log("WORKER_NOT_CLOSED_AFTER_8000"); process.exit(3); }, 8000);
