/**
 * Bug 702: the key that records of these types are looked up by: the message, input, turn, card or request they belong to.
 * The index events_ref holds this expression for all of them, so such a lookup reads the few records of its key, not every
 * record of the type. SQLite uses the index only for this exact text, so every lookup takes it from here.
 */
const PATHS: Readonly<Record<string, string>> = {
	"main.user.pending": "$.message_seq", "main.user.dispatched": "$.message_seq",
	"main.input": "$.input_id", "main.input.ack": "$.input_seq", "main.input.consumed": "$.input_seq", "notice": "$.input_seq",
	"message.stats": "$.turnId", "message.final": "$.engineTurn.id",
	"action.request": "$.actionId", "action.resolved": "$.actionId",
	"decision.command.receipt": "$.submissionId", "decision.replacement": "$.reportId", "decision.answer_consumed": "$.reportId",
	"decision.native.asked": "$.nativePermission.correlationId", "decision.native.replied": "$.nativePermission.correlationId",
	"message.collaboration": "$.requestId", "agent.collaboration.status": "$.requestId",
	"agent.collaboration.call": "$.logicalCallId", "agent.collaboration.result_intent": "$.activationId",
	"agent.collaboration.reader": "$.readId", "agent.collaboration.reader.settled": "$.readId",
	"agent.collaboration.release": "$.readOperationId", "agent.collaboration.read.settled": "$.holdId",
	"agent.collaboration.input": "$.continuationId", "agent.collaboration.stage.rejected": "$.continuationId",
};

const ref = (row: string) => `json_extract(${row}data, CASE ${row}type ${Object.entries(PATHS).map(([type, path]) => `WHEN '${type}' THEN '${path}'`).join(" ")} END)`;
export const EVENT_REF = ref("");
/** The same key for a query that joins events as `e` with another table that also has a data column. */
export const E_REF = ref("e.");
