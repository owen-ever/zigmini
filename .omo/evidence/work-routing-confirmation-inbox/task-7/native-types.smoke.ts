import type { AgentSession, AgentSessionEvent, QueuedInput } from "../../../runtime/omo-5.0.1-task7/node_modules/@code-yeongyu/senpi/dist/core/agent-session.js";
import type { ExtensionUIDialogOptions } from "../../../runtime/omo-5.0.1-task7/node_modules/@code-yeongyu/senpi/dist/core/extensions/types.js";
import type { RpcResponse, RpcSessionState } from "../../../runtime/omo-5.0.1-task7/node_modules/@code-yeongyu/senpi/dist/modes/rpc/rpc-types.js";
import type { Agent } from "../../../runtime/omo-5.0.1-task7/node_modules/@code-yeongyu/senpi/node_modules/@earendil-works/pi-agent-core/dist/agent.js";
import type { UserMessage } from "../../../runtime/omo-5.0.1-task7/node_modules/@code-yeongyu/senpi/node_modules/@earendil-works/pi-ai/dist/types.js";

declare const session: AgentSession;
declare const agent: Agent;
declare const state: RpcSessionState;
const input: QueuedInput = { text: "input", mode: "steer", enqueueOrder: 1, clientInputId: "input-id" };
const user: UserMessage = { role: "user", content: "input", timestamp: 0, clientInputId: "input-id" };
const event: AgentSessionEvent = { type: "queued_input_resume", clientInputId: "input-id", disposition: "resumed" };
const queued: AgentSessionEvent = { type: "queue_update", steering: ["input"], followUp: [], ordered: [input] };
const response: RpcResponse = { type: "response", command: "resume_queued_input", success: true, data: { disposition: "scheduled" } };
const options: ExtensionUIDialogOptions = {
	nativePermission: { sessionID: "session", requestID: "permission", correlationId: "nonce" },
	required: false,
};
const inputId: string | undefined = state.ordered[0]?.clientInputId;
const identity: boolean = state.clientInputIdentity;
const atomic: boolean = state.atomicQueuedResume;
const scheduled = session.resumeQueuedInput("input-id", state.queueEpoch);
const resumed: Promise<"busy" | "not_head" | "resumed"> = agent.continueQueuedInput("input-id", { onStart() {} });
export { input, user, event, queued, response, options, inputId, identity, atomic, scheduled, resumed };
