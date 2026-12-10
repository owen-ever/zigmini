const [W, home, candidate] = process.argv.slice(2);
const { smokeEngine } = await import(`${W}/src/engine/install.ts`);
const compat = await Bun.file(`${W}/src/engine/compat.json`).json();
try { await smokeEngine(home, candidate, { capabilities: compat.capabilities }); console.log("SMOKE_OK", candidate.replace(process.env.HOME!, "~"), JSON.stringify(compat.capabilities)); }
catch (e) { console.log("SMOKE_FAIL", candidate.replace(process.env.HOME!, "~"), String((e as Error).message)); process.exitCode = 1; }
