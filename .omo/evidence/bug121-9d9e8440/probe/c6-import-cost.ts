const src = process.argv[2];
const t0 = performance.now();
await import(src + "/runtime/slots.ts"); await import(src + "/runtime/generations.ts"); await import(src + "/omo/generations.ts");
console.log("IMPORT_MS " + Math.round(performance.now() - t0));
