import { existsSync, readFileSync } from "node:fs";
import { ActualFixtureError } from "./actual_process.ts";
import { record } from "../../../src/maintenance.ts";

export const CONTINUATION_EFFECT_ID = "actual_todo_continuation";

export function continuationCounts(entries: readonly unknown[], marker: string) {
	let userInputs = 0;
	let replies = 0;
	let effectResults = 0;
	let successfulEffects = 0;
	for (const entry of entries) {
		if (!record(entry) || entry.type !== "message" || !record(entry.message)) continue;
		const message = entry.message;
		const text = Array.isArray(message.content)
			? message.content.flatMap((part: unknown) =>
				record(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []).join("\n")
			: message.content;
		if (message.role === "user" && text === `ACTUAL_CONTINUATION ${marker}`) userInputs++;
		if (message.role === "assistant" && text === `ACTUAL_CONTINUATION_DONE ${marker}`) replies++;
		if (message.role === "toolResult" && message.toolName === "todo" &&
			message.toolCallId === CONTINUATION_EFFECT_ID) {
			effectResults++;
			if (message.isError === false) successfulEffects++;
		}
	}
	return { userInputs, replies, effectResults, successfulEffects };
}

export function token(paths: { readonly tokenFile: string }): string {
	if (!existsSync(paths.tokenFile)) throw new ActualFixtureError("fixture token file absent");
	return readFileSync(paths.tokenFile, "utf8").trim();
}
