import { isolateQ03Credential } from "./live-q03-auth.ts";
import { Q03BoundaryError } from "./live-q03-policy.ts";
import { restrictQ03McpServer, restrictQ03Sdk, type Q03SdkInput, type Q03SdkShape } from "./live-q03-sdk.ts";

interface MemoryStore {
	getStoragePath(): string | undefined;
}

interface AuthFactory<T extends MemoryStore> {
	create(): T;
	inMemory(data: unknown): T;
}

interface AuthLane<T extends MemoryStore> {
	overrideAuthLaneBoundary(value: { createStore: () => T; refresher: () => Promise<never> }): void;
	resetAuthLaneBoundary(): void;
}

interface SdkBoundary {
	getSdkBoundary(): { query(input: Q03SdkInput): unknown; createSdkMcpServer(options: unknown): unknown };
	overrideSdkBoundary(value: { query(input: Q03SdkInput): unknown; createSdkMcpServer(options: unknown): unknown }): void;
	resetSdkBoundary(): void;
}

export function installQ03Bindings<T extends MemoryStore>(
	auth: AuthFactory<T>, lane: AuthLane<T>, sdk: SdkBoundary, credential: unknown, origin: string, now: number,
	sandboxSpawn: (options: unknown) => unknown,
	observe?: (shape: Q03SdkShape) => void,
) {
	const isolated = isolateQ03Credential(credential, now);
	const original = sdk.getSdkBoundary();
	const restricted = restrictQ03Sdk((input) => original.query(input), origin, sandboxSpawn, observe);
	const memory = auth.inMemory({ "anthropic-subscription": isolated });
	if (memory.getStoragePath() !== undefined) throw new Q03BoundaryError("invalid_request");
	const originalCreate = auth.create;
	const restore = () => {
		auth.create = originalCreate;
		lane.resetAuthLaneBoundary();
		sdk.resetSdkBoundary();
	};
	try {
		auth.create = () => memory;
		lane.overrideAuthLaneBoundary({
			createStore: () => memory,
			refresher: async () => { throw new Q03BoundaryError("credential_unavailable"); },
		});
		sdk.overrideSdkBoundary({
			query: restricted, createSdkMcpServer: (options) => restrictQ03McpServer(original.createSdkMcpServer, options),
		});
	} catch (error) {
		restore();
		throw error;
	}
	return { restore };
}
