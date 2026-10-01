import { ActualFixtureError } from "./actual_process.ts";
import { runEaddrinuse } from "./actual_failure.ts";
import { runReplacement } from "./actual_replacement.ts";
import { runRetirement } from "./actual_retirement.ts";

async function main(): Promise<void> {
	const mode = process.argv[2];
	const runners = {
		retirement: runRetirement,
		eaddrinuse: runEaddrinuse,
		replacement: runReplacement,
	} as const;
	if (mode === "all") {
		const values: Readonly<Record<string, unknown>>[] = [];
		for (const runner of Object.values(runners)) values.push(await runner());
		console.log(JSON.stringify(values, null, 2));
		return;
	}
	if (mode !== "retirement" && mode !== "eaddrinuse" && mode !== "replacement") {
		throw new ActualFixtureError(
			"usage: bun actual_runtime.ts <retirement|eaddrinuse|replacement|all>",
		);
	}
	console.log(JSON.stringify(await runners[mode](), null, 2));
}

await main();
