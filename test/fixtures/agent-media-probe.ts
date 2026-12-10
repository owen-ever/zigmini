import { describeTool, registrationOf, type EngineToolInfo } from "../../src/agent/tool-catalog.ts";

/**
 * Test-only probe for test/contract/agent-media-tools.contract.test.ts: reports the registry's tool keys on request (t12.registry), each
 * getAllTools row's key as agent-control derives it (registrationOf with the engine's published dispatch identity, describeTool), so a test
 * grants the real registration digest the owner's card would carry.
 */
export default function probe(pi: {
	readonly rpc: { handle(name: string, handler: () => unknown): void };
	getAllTools(): readonly EngineToolInfo[];
}) {
	const identity = (parameters: unknown) => [...(globalThis as unknown as Record<symbol, ReadonlySet<(parameters: unknown, input: object) => EngineToolInfo["identity"] | undefined> | undefined>)[
		Symbol.for("zgw.toolDispatchIdentity")] ?? []].map((lookup) => lookup(parameters, {})).find((found) => found !== undefined);
	pi.rpc.handle("t12.registry", () => ({ tools: pi.getAllTools().map((tool) => {
		const found = identity(tool.parameters);
		const meta = registrationOf({ name: tool.name, parameters: tool.parameters ?? null, sourceInfo: tool.sourceInfo ?? null, ...(found ? { identity: found } : {}) });
		return { name: tool.name, key: describeTool(meta).key };
	}) }));
}
