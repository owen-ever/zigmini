export type ConfiguredQ03Mode = "blocked" | "sdk-isolated";

function base(args: readonly string[]): boolean {
	return (args[0] === "--scenario" && args[1] === "Q03" && args[2] === "--provider" && args[3] === "configured") ||
		(args[0] === "--provider" && args[1] === "configured" && args[2] === "--scenario" && args[3] === "Q03");
}

export function configuredQ03Mode(args: readonly string[]): ConfiguredQ03Mode | undefined {
	if (args.length === 4 && base(args)) return "blocked";
	if (args.length === 6 && base(args) && args[4] === "--transport" && args[5] === "sdk-isolated") return "sdk-isolated";
	return undefined;
}

export function configuredQ03Arguments(args: readonly string[]): boolean {
	return configuredQ03Mode(args) !== undefined;
}
