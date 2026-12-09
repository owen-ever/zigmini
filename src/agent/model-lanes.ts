import { say } from "../server-text.ts";
export const AGENT_MODEL_LANE_UNSUPPORTED = "agent_model_lane_unsupported";

/**
 * Lanes whose tools run where no gateway check sees them: the Cursor CLI runs its own tools, and Cursor's API server resolves some tool
 * calls itself (connect_scm, update_todos, read_todos). Matched by provider and by API, so an alias provider on the same API counts.
 * Shared by gateway definition saves, model selection and session startup.
 */
export function agentModelLaneError(model: unknown): typeof AGENT_MODEL_LANE_UNSUPPORTED | null {
	if (typeof model !== "object" || model === null) return null;
	const provider = "provider" in model ? model.provider : undefined;
	const api = "api" in model ? model.api : undefined;
	return provider === "cursor-cli-oauth" || provider === "cursor" || api === "cursor-cli-oauth" || api === "cursor-agent"
		? AGENT_MODEL_LANE_UNSUPPORTED : null;
}

/** A model as the engine's registry lists it (get_available_models): `api` is its connection kind. */
export interface RegisteredModel { readonly provider: string; readonly id: string; readonly api?: string }

/**
 * The gateway's one decision for a registered agent's model (D-1, D1-1). Saves, the model list the editor and header show, session start
 * and every model switch use it. The connection kind is the model's own api when it carries one (an engine model record), else the api
 * the engine registry lists for the pair, else for any model of its provider (the api belongs to the provider, so a user provider on
 * api cursor-agent is the Cursor API lane under another id); agentModelLaneError then classifies it. A pair the registry does not list
 * is judged by its ids.
 */
export function agentModelLaneIn(model: unknown, registry: readonly RegisteredModel[]): typeof AGENT_MODEL_LANE_UNSUPPORTED | null {
	if (typeof model !== "object" || model === null || !("provider" in model) || ("api" in model && typeof model.api === "string")) return agentModelLaneError(model);
	const id = "modelId" in model ? model.modelId : "id" in model ? model.id : undefined;
	const listed = registry.find((entry) => entry.provider === model.provider && entry.id === id) ?? registry.find((entry) => entry.provider === model.provider);
	return agentModelLaneError(listed === undefined ? model : { provider: model.provider, api: listed.api });
}

export class AgentModelLaneError extends Error {
	readonly code = AGENT_MODEL_LANE_UNSUPPORTED;
	constructor() { super(AGENT_MODEL_LANE_UNSUPPORTED); }
}

export function agentModelLaneMessage(): string {
	return say({
		en: "This model runs its own tools outside the gateway's permission checks. Choose another model for this agent. The saved model has not been changed.",
		ko: "이 모델은 게이트웨이의 권한 검사를 거치지 않고 자체 도구를 실행합니다. 이 에이전트에 다른 모델을 선택해 주세요. 저장된 모델은 변경하지 않았습니다.",
	});
}
