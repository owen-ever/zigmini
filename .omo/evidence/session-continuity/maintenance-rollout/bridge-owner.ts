export const BRIDGE_SERVICE = "gui/501/com.zigmini.omo-bridge";
export const BRIDGE_LABEL = "com.zigmini.omo-bridge";

export class BridgeOwnerError extends Error {
	override readonly name = "BridgeOwnerError";
}

export function bridgeOwner(report: string, pid: number, root: string) {
	function field(name: string): string {
		const value = new RegExp(`^\\t${name} = (.+)$`, "m").exec(report)?.[1];
		if (!value) throw new BridgeOwnerError(`bridge_owner_missing:${name}`);
		return value;
	}
	function section(name: string): readonly string[] {
		const value = new RegExp(`^\\t${name} = \\{\\n([\\s\\S]*?)^\\t\\}`, "m").exec(report)?.[1];
		if (!value) throw new BridgeOwnerError(`bridge_owner_missing:${name}`);
		return value.trim().split("\n").map(line => line.trim());
	}
	if (!report.startsWith(`${BRIDGE_SERVICE} = {\n`) || field("type") !== "Submitted" ||
		field("state") !== "running" || field("pid") !== String(pid)) {
		throw new BridgeOwnerError("bridge_owner_identity");
	}
	const args = section("arguments");
	const properties = field("properties").split(" | ").sort();
	if (field("program") !== "/usr/bin/env" || args.length !== 5 ||
		args[0] !== "/usr/bin/env" || !args[1]?.startsWith("PATH=") ||
		args[2] !== "HOME=/Users/janos" || args[3] !== "/opt/homebrew/bin/bun" ||
		args[4] !== `${root}/host/omo-bridge/bridge.ts` ||
		!properties.includes("keepalive")) {
		throw new BridgeOwnerError("bridge_owner_configuration");
	}
	return {
		service: BRIDGE_SERVICE, label: BRIDGE_LABEL, pid, program: field("program"),
		args, properties, environment: section("environment"),
		inheritedEnvironment: section("inherited environment"),
		defaultEnvironment: section("default environment"),
		stdout: field("stdout path"), stderr: field("stderr path"),
		exitTimeout: field("exit timeout"), minimumRuntime: field("minimum runtime"),
	};
}
