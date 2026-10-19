const t0 = performance.now();
const child = Bun.spawn(["bun", import.meta.dir + "/spin-child.ts"], { timeout: 2000, killSignal: "SIGKILL", stdout: "ignore", stderr: "ignore" });
await child.exited;
console.log("CHILD signal=" + child.signalCode + " ms=" + Math.round(performance.now() - t0));
