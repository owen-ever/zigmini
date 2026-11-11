export function configuredQ03Arguments(args: readonly string[]): boolean {
	return args.length === 4 && (
		(args[0] === "--scenario" && args[1] === "Q03" && args[2] === "--provider" && args[3] === "configured") ||
		(args[0] === "--provider" && args[1] === "configured" && args[2] === "--scenario" && args[3] === "Q03")
	);
}
