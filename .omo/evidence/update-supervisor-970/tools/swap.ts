// Runs the bug 970 guards on the src/ given as an argument: the old code first, then the fixed one.
const { GUARDS } = await import(process.argv[2] + "/test/unit/update-package-swap.guards.ts");
for (const guard of GUARDS) {
	const started = performance.now();
	try { await guard.run({ src: process.argv[3] }); console.log("PASS", guard.name, Math.round(performance.now() - started) + " ms"); }
	catch (error) { console.log("FAIL", guard.name, Math.round(performance.now() - started) + " ms\n" + String(error instanceof Error ? error.message : error).slice(0, 2500)); }
}
