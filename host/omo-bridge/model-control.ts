import continuityControl, {
	type ContinuityContext,
	type ContinuityExtensionApi,
} from "./continuity-control.ts";

// Only the SDK surface this extension uses; omo supplies it at runtime.
// Keeping the type local avoids installing a second senpi alongside the pinned executable.
type Model = { readonly provider: string; readonly id: string };
type SessionContext = ContinuityContext & {
	readonly model: Model | undefined;
	readonly modelRegistry: { getAvailable(): Promise<Model[]> };
	getModelSwitchState?(): { readonly current?: Model; readonly pending?: Model };
};
interface ExtensionApi extends ContinuityExtensionApi<SessionContext> {
	readonly rpc: { handle(name: string, handler: (data: unknown) => Promise<unknown>): void };
	setSessionModel(model: Model): Promise<boolean>;
}

export default function modelControl(pi: ExtensionApi): void {
	continuityControl(pi);
	let context: SessionContext | undefined;
	pi.on("session_start", (_event, ctx) => {
		context = ctx;
	});
	pi.rpc.handle("zgw.set_model", async (data) => {
		if (typeof data !== "object" || data === null || !("provider" in data) || !("modelId" in data) ||
			typeof data.provider !== "string" || typeof data.modelId !== "string") {
			throw new Error("invalid_model_request");
		}
		if (!context) throw new Error("session_not_ready");
		const model = (await context.modelRegistry.getAvailable()).find((m) => m.provider === data.provider && m.id === data.modelId);
		if (!model) throw new Error(`unknown_model:${data.provider}/${data.modelId}`);
		const state = () => {
			const actual = context?.getModelSwitchState?.() ?? { current: context?.model };
			const current = actual.current ? { provider: actual.current.provider, modelId: actual.current.id } : null;
			const pending = actual.pending ? { provider: actual.pending.provider, modelId: actual.pending.id } : null;
			return {
				...(current ?? {}),
				current, pending,
				applied: current?.provider === model.provider && current.modelId === model.id && pending === null,
			};
		};
		// Reattach reapplies the saved model. A native switch, even to the same model,
		// restores its remembered thinking preference over explicit session thinking.
		if (context.model?.provider === model.provider && context.model.id === model.id &&
			!context.getModelSwitchState?.().pending) {
			return state();
		}
		// Persist in this session's history, never in the shared CLI defaults.
		if (!(await pi.setSessionModel(model))) throw new Error(`model_auth_unavailable:${model.provider}/${model.id}`);
		return state();
	});
}
