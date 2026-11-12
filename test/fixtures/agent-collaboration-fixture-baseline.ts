export const REQUIRED_CAPABILITIES = [
	"agent.files.list", "agent.files.download", "agent.turn.files", "agent.definition.applied", "agent.documentation.extension",
] as const;
export const VERIFIED_UX_SHA = "1bffaf35f943a911d27ce7fc2e18887b58bd4f55";

export type Baseline = {
	readonly sha: string;
	readonly capabilities: readonly string[];
	readonly knownGaps: readonly number[];
};
export class DependencyNotReady extends Error {
	readonly code = "dependency_not_ready";
	constructor() { super("dependency_not_ready"); }
}
function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function strings(value: unknown): value is string[] {
	return Array.isArray(value) && value.every(item => typeof item === "string");
}
function numbers(value: unknown): value is number[] {
	return Array.isArray(value) && value.every(item => Number.isInteger(item));
}

/** Only consumed capabilities and the exact implementation are admission criteria. */
export function requireBaseline(input: unknown, actualSha: string, consumed: readonly string[] = REQUIRED_CAPABILITIES): Baseline {
	if (!record(input)) throw new DependencyNotReady();
	if (typeof input.sha !== "string" || !/^[a-f0-9]{40}$/.test(input.sha)) throw new DependencyNotReady();
	if (input.sha !== actualSha) throw new DependencyNotReady();
	if (!strings(input.capabilities) || !numbers(input.knownGaps)) throw new DependencyNotReady();
	const capabilities = input.capabilities;
	if (!REQUIRED_CAPABILITIES.every(capability => capabilities.includes(capability))) throw new DependencyNotReady();
	if (!consumed.every(capability => capabilities.includes(capability))) throw new DependencyNotReady();
	return { sha: input.sha, capabilities: [...capabilities], knownGaps: [...input.knownGaps] };
}
