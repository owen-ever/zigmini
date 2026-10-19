const t0 = performance.now();
setTimeout(() => { console.log("TIMER_FIRED ms=" + Math.round(performance.now() - t0)); process.exit(0); }, 500);
const until = t0 + 3000; while (performance.now() < until) {}
console.log("SPIN_END ms=" + Math.round(performance.now() - t0));
