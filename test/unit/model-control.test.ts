import { expect, test } from "bun:test";
import modelControl from "../../host/omo-bridge/model-control.ts";

for (const outcome of ["applied", "pending", "unchanged"] as const) {
	test(`model control reports actual session identity when ${outcome}`, async () => {
		// Given: the setter's true result means authenticated admission, not application.
		const old = { provider: "fake", id: "old" }, requested = { provider: "fake", id: "requested" };
		let current = outcome === "unchanged" ? requested : old;
		let pending: typeof requested | undefined;
		let calls = 0;
		const handlers = new Map<string, (data: unknown) => unknown>();
		let start: ((event: unknown, context: object) => void) | undefined;
		const api: Parameters<typeof modelControl>[0] = {
			sessionKind: "interactive", sessionContext: {},
			events: { on: () => () => {} },
			on(_name, handler) { start = (event, context) => Reflect.apply(handler, undefined, [event, context]); },
			rpc: { handle(name, handler) { handlers.set(name, handler); } },
			async setSessionModel(model) {
				calls++;
				if (outcome === "pending") pending = model;
				else current = model;
				return true;
			},
		};
		modelControl(api);
		start?.({}, {
			get model() { return current; }, modelRegistry: { getAvailable: async () => [old, requested] },
			getModelSwitchState: () => ({ current, pending }),
			isIdle: () => true, hasPendingMessages: () => false,
			sessionManager: { getSessionId: () => "public", getSessionFile: () => undefined,
				getEntries: () => [], getBranch: () => [] },
		});
		// When: the bridge receives the real extension request.
		const result = await handlers.get("zgw.set_model")?.({ provider: requested.provider, modelId: requested.id });
		// Then: the requested identity never masquerades as the current identity.
		expect(result).toEqual({
			provider: "fake", modelId: outcome === "pending" ? "old" : "requested",
			current: { provider: "fake", modelId: outcome === "pending" ? "old" : "requested" },
			pending: outcome === "pending" ? { provider: "fake", modelId: "requested" } : null,
			applied: outcome !== "pending",
		});
		expect(calls).toBe(outcome === "unchanged" ? 0 : 1);
	});
}
