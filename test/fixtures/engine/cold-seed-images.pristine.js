import { createHash } from "node:crypto";
import { isSdkImageMediaType } from "./content-blocks.js";
/**
 * Most distinct historical images one cold-seed / flatten replay re-sends (#2490).
 * The user's own uploads are kept first, then the most recently returned tool
 * images; every other historical image becomes a one-line note. Every replayed
 * image is labeled as history in the turn that held it (#2768), so the model
 * does not read an earlier upload as attached to the new question. The final
 * user message is not history and always carries its own images.
 */
export const MAX_REPLAYED_HISTORY_IMAGES = 8;
function subject(origin) {
    return origin.kind === "user" ? "[image attached by the user" : `[image returned by the ${origin.toolName} tool`;
}
function source(origin) {
    return origin.kind === "user"
        ? "attached by the user"
        : `returned by the ${origin.toolName} tool, id=${origin.toolCallId}`;
}
export const coldSeedImageText = {
    toolOutput: (toolName) => `[image returned by the ${toolName} tool to your own call (tool output, not a user attachment)]`,
    userHistory: "[image the user attached in this earlier turn (history, not part of the current message)]",
    duplicate: (origin, first) => `${subject(origin)}: identical to an image already shown above (${source(first)}); not attached again]`,
    answered: (origin) => `[image returned earlier by the ${origin.toolName} tool, id=${origin.toolCallId}: already seen earlier in this conversation; run the tool again if you need it]`,
    capped: (origin) => `${subject(origin)}: omitted from this replay, which re-sends at most ${MAX_REPLAYED_HISTORY_IMAGES} earlier images; re-read the source if you need it]`,
    unreadable: (origin) => `${subject(origin)}: omitted because its image data is missing or unreadable]`,
};
// Standard or URL-safe alphabet, padding optional; line wrapping is stripped first.
const BASE64 = /^[A-Za-z0-9+/_-]+={0,2}$/;
function decodeImageData(data) {
    const compact = data.replace(/\s+/g, "");
    if (compact.length === 0 || compact.replace(/=+$/, "").length % 4 === 1 || !BASE64.test(compact))
        return undefined;
    return { sha256: createHash("sha256").update(Buffer.from(compact, "base64")).digest("hex"), compactBase64: compact };
}
function isRecord(value) {
    return typeof value === "object" && value !== null;
}
function originOf(message, sdkToolName) {
    return message.role === "user"
        ? { kind: "user" }
        : { kind: "tool", toolName: sdkToolName(message.toolName), toolCallId: message.toolCallId };
}
function imageBearingContent(history, sdkToolName) {
    const contents = new Map();
    history.forEach((message, messageIndex) => {
        if (message.role !== "user" && message.role !== "toolResult")
            return;
        if (typeof message.content === "string")
            return;
        contents.set(messageIndex, { origin: originOf(message, sdkToolName), content: message.content });
    });
    return contents;
}
function collectOccurrences(contents, lastAssistantIndex) {
    const occurrences = [];
    for (const [messageIndex, { origin, content }] of contents) {
        const answered = messageIndex < lastAssistantIndex;
        content.forEach((entry, entryIndex) => {
            // Entries without string data or with an unsupported media type keep the
            // shared mapper's own placeholder (content-blocks.ts), as before.
            if (!isRecord(entry) || entry.type !== "image")
                return;
            if (typeof entry.data !== "string" || typeof entry.mimeType !== "string")
                return;
            if (!isSdkImageMediaType(entry.mimeType))
                return;
            occurrences.push({ messageIndex, answered, entryIndex, origin, entry, decoded: decodeImageData(entry.data) });
        });
    }
    return occurrences;
}
function selectUserFirstThenMostRecent(occurrences) {
    const ranked = new Map();
    occurrences.forEach((occurrence, order) => {
        const hash = occurrence.decoded?.sha256;
        if (hash === undefined || isAnsweredToolImage(occurrence))
            return;
        const previous = ranked.get(hash);
        ranked.set(hash, {
            fromUser: (previous?.fromUser ?? false) || occurrence.origin.kind === "user",
            lastSeen: order,
        });
    });
    const ordered = [...ranked.entries()].sort(([, a], [, b]) => Number(b.fromUser) - Number(a.fromUser) || b.lastSeen - a.lastSeen);
    return new Set(ordered.slice(0, MAX_REPLAYED_HISTORY_IMAGES).map(([hash]) => hash));
}
/**
 * A tool image the assistant already responded to is not re-sent (#2768): a cold
 * seed packs the whole history into one user message, and replaying earlier tool
 * reads there made the model answer plain questions as if the user had just sent
 * those images. The user's own uploads and images still awaiting a response are
 * replayed.
 */
function isAnsweredToolImage(occurrence) {
    return occurrence.answered && occurrence.origin.kind === "tool";
}
/**
 * Rewrites the image entries of a cold-seed history (#2490): a tool-result image
 * is labeled as tool output, identical bytes are sent once and referenced in text
 * afterwards, the replay is capped, and undecodable image data is dropped with a
 * note. Returns the replacement content for each history index that holds an
 * image; every other message is replayed unchanged.
 */
export function replayHistoryImages(history, sdkToolName, options = {}) {
    const contents = imageBearingContent(history, sdkToolName);
    // Everything before this index is from turns the assistant already finished. A replay taken in
    // the middle of a turn keeps that turn's own user message and tool results in history; they are
    // the work in progress, not the past.
    const answeredBefore = options.inProgressTurn
        ? Math.max(0, history.findLastIndex((message) => message.role === "user"))
        : history.findLastIndex((message) => message.role === "assistant");
    const occurrences = collectOccurrences(contents, answeredBefore);
    if (occurrences.length === 0)
        return new Map();
    const replayed = selectUserFirstThenMostRecent(occurrences);
    const firstShown = new Map();
    const replacements = new Map();
    for (const occurrence of occurrences) {
        const { origin, entry, decoded } = occurrence;
        const hash = decoded?.sha256;
        let replacement;
        const shownEarlier = hash === undefined ? undefined : firstShown.get(hash);
        if (decoded === undefined || hash === undefined) {
            replacement = [{ type: "text", text: coldSeedImageText.unreadable(origin) }];
        }
        else if (origin.kind === "tool" && occurrence.answered && shownEarlier === undefined) {
            replacement = [{ type: "text", text: coldSeedImageText.answered(origin) }];
        }
        else if (!replayed.has(hash) && shownEarlier === undefined) {
            replacement = [{ type: "text", text: coldSeedImageText.capped(origin) }];
        }
        else {
            const first = firstShown.get(hash);
            if (first) {
                replacement = [{ type: "text", text: coldSeedImageText.duplicate(origin, first) }];
            }
            else {
                firstShown.set(hash, origin);
                const canonical = { ...entry, data: Buffer.from(decoded.compactBase64, "base64").toString("base64") };
                // A user upload after the last assistant message belongs to the turn still in progress
                // (a mid-turn replay keeps it in history), so only earlier uploads are labeled as history.
                const label = origin.kind === "tool"
                    ? coldSeedImageText.toolOutput(origin.toolName)
                    : occurrence.answered
                        ? coldSeedImageText.userHistory
                        : undefined;
                replacement = label === undefined ? [canonical] : [{ type: "text", text: label }, canonical];
            }
        }
        const perMessage = replacements.get(occurrence.messageIndex) ?? new Map();
        perMessage.set(occurrence.entryIndex, replacement);
        replacements.set(occurrence.messageIndex, perMessage);
    }
    const rewritten = new Map();
    for (const [messageIndex, perMessage] of replacements) {
        const content = contents.get(messageIndex)?.content ?? [];
        rewritten.set(messageIndex, content.flatMap((entry, entryIndex) => perMessage.get(entryIndex) ?? [entry]));
    }
    return rewritten;
}
//# sourceMappingURL=cold-seed-images.js.map