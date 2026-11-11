import { Q03BoundaryError, validQ03Answer } from "./live-q03-policy.ts";

interface Evidence {
	readonly events: readonly unknown[];
	readonly native: readonly unknown[];
	readonly ids: readonly string[];
	readonly sessionId: string;
	readonly submissionId: string;
	readonly requests: number;
	readonly observedModels: readonly string[];
}

function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function refuse(): never {
	throw new Q03BoundaryError("invalid_request");
}

export function evaluateQ03Evidence(input: Evidence) {
	if (input.ids.length !== 3 || new Set(input.ids).size !== 3 || input.ids.some((id) => !id) ||
		!input.sessionId || !input.submissionId || !Number.isInteger(input.requests) || input.requests < 1 || input.requests > 3) refuse();
	if (input.observedModels.length === 0 || input.observedModels.length > input.requests ||
		input.observedModels.some((model) => !/^claude-opus-5-5(?:-[a-zA-Z0-9.]+)?$/.test(model))) refuse();
	const events = input.events.filter(record);
	const accepted = events.findIndex((event) => event.type === "message.user" && event.conv === "main" &&
		record(event.data) && event.data.submissionId === input.submissionId);
	if (accepted < 0) refuse();
	const acceptedData = events[accepted]?.data;
	if (!record(acceptedData) || !Array.isArray(acceptedData.attachments)) refuse();
	const attached = acceptedData.attachments.filter(record).map((attachment) => attachment.id);
	if (attached.length !== input.ids.length || input.ids.some((id) => !attached.includes(id))) refuse();
	const completed = events.findIndex((event, index) => index > accepted && event.type === "turn.completed" &&
		event.conv === "main" && record(event.data) && event.data.status === "completed");
	if (completed < 0) refuse();
	const turn = events.slice(accepted + 1, completed);
	if (turn.some((event) => event.type === "error" && event.conv === "main")) refuse();
	const final = turn.filter((event) => event.type === "message.final" && event.conv === "main").at(-1);
	if (!final || !record(final.data) || typeof final.data.text !== "string") refuse();
	const finalText = final.data.text;
	let answer: unknown;
	try { answer = JSON.parse(finalText); }
	catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
		refuse();
	}
	if (!validQ03Answer(answer)) refuse();
	const native = input.native.filter(record).filter((event) => event.sessionId === input.sessionId);
	let lastReadEnd = -1;
	for (const id of input.ids) {
		const starts = native.map((event, index) => ({ event, index })).filter(({ event }) => event.type === "tool_execution_start" &&
			event.toolName === "zgw_attachment_read" && record(event.args) && event.args.attachmentId === id &&
			typeof event.toolCallId === "string");
		const ends = starts.map((start) => native.findIndex((event, index) => index > start.index &&
			event.type === "tool_execution_end" && event.toolCallId === start.event.toolCallId &&
			event.toolName === "zgw_attachment_read" && event.isError === false)).filter((index) => index >= 0);
		if (ends.length === 0) refuse();
		lastReadEnd = Math.max(lastReadEnd, Math.min(...ends));
	}
	const ended = native.some((event, index) => {
		if (index <= lastReadEnd || event.type !== "message_end" || !record(event.message)) return false;
		const message = event.message;
		if (message.role !== "assistant" || message.provider !== "anthropic-subscription" ||
			message.model !== "claude-opus-5-5" || message.stopReason !== "stop" ||
			(message.responseModel !== undefined && (typeof message.responseModel !== "string" ||
				!/^claude-opus-5-5(?:-[a-zA-Z0-9.]+)?$/.test(message.responseModel))) ||
			!Array.isArray(message.content)) return false;
		const text = message.content.filter(record).filter((part) => part.type === "text")
			.map((part) => typeof part.text === "string" ? part.text : "").join("");
		return text === finalText;
	});
	if (!ended) refuse();
	return { reads: input.ids.length, requests: input.requests };
}
