export const AGENT_MODEL_LANE_UNSUPPORTED = "agent_model_lane_unsupported";

/** The same lanes as src/agent/model-lanes.ts: the Cursor CLI runs its own tools, and Cursor's API server resolves some tool calls itself. */
export function agentModelLaneError(model) {
	if (typeof model !== "object" || model === null) return null;
	const { provider, api } = model;
	return provider === "cursor-cli-oauth" || provider === "cursor" || api === "cursor-cli-oauth" || api === "cursor-agent"
		? AGENT_MODEL_LANE_UNSUPPORTED : null;
}
