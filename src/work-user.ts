/**
 * Work 5417268e: the user writes to a work in that work's own conversation, or stops it there. A message is an ordinary
 * instruct command, so its order, its receipt, a retry and a restart follow the rules every command has. Its payload says who
 * wrote it (`author`), and only the gateway writes that field: main's requests are rebuilt from their known fields.
 *
 * Main is not woken by any of this. Each thing the user did is a note main has not read yet. The notes go along with main's
 * next input, and until main read them it can not instruct, close or cancel that work.
 *
 * This module imports nothing, like src/merge/notice.ts, so the store, the router and the watcher can all use it.
 */
export type UserNoteKind = "message" | "reopen" | "stop_answer" | "stop_work";

export interface UserNote {
	readonly id: number;
	readonly workId: string;
	readonly title: string;
	readonly kind: UserNoteKind;
	readonly at: string;
	/** The command that carries it; null for a stopped answer, which is no command. */
	readonly commandSeq: number | null;
	readonly payload: unknown;
}

/** A note as main reads it. */
export interface UserNoteView {
	readonly note: number;
	readonly work_id: string;
	readonly title: string;
	readonly kind: UserNoteKind;
	readonly at: string;
	readonly command_seq?: number;
	readonly text?: string;
	readonly text_cut?: true;
	readonly pictures?: number;
}

/** Notes one input of main carries; the later ones go with its next input. */
export const USER_NOTES_PAGE = 20;
/** Characters of a message main gets with a note. The whole message is in the work's commands (zgw_work_get). */
export const USER_NOTE_TEXT = 2000;

function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }

export function byUser(payload: unknown): boolean {
	return record(payload) && payload.author === "user";
}

/**
 * A message to a work that has ended, or the gateway's request to finish the answer an update cut off. The work answers it and stays
 * ended, so nothing else about the work changes.
 */
export function answersOnly(payload: unknown): boolean {
	return record(payload) && typeof payload.ended === "string";
}

/** The names of the pictures the user sent with a message (media folder). */
export function userPictures(payload: unknown): readonly string[] {
	return byUser(payload) && Array.isArray((payload as Record<string, unknown>).images) ? (payload as { images: string[] }).images : [];
}

export interface UserMessage {
	readonly text: string;
	readonly images: readonly string[];
	/** The state the work ended in; null while it is open, and when the user reopens it. */
	readonly ended: string | null;
	readonly reopen: boolean;
}

/** The request key of the command of a message: the page sends the same `id` again when it does not know what became of the first try. */
export function userMessageKey(workId: string, id: string): string {
	return JSON.stringify(["user-message", workId, id]);
}

/** The `id` the page gave the message of this key. */
export function userMessageId(requestKey: string): string {
	return JSON.parse(requestKey)[2];
}

/** A reopened work gets a new instruction, so it reports on it. Every other message asks for no report of its own. */
export function userMessagePayload({ text, images, ended, reopen }: UserMessage): Record<string, unknown> {
	return { instructions: text, author: "user", ...(images.length > 0 ? { images: [...images] } : {}),
		...(reopen ? {} : { report: "none" }), ...(ended === null ? {} : { ended }) };
}

const WRITTEN_BY_USER = "The user wrote this message to you directly, in this work's own conversation. It is not from main. " +
	"Where it differs from main's instructions, earlier or later ones, the user's words come first until the user changes them. " +
	"Answer in your normal reply here: the user reads it in this conversation. ";
const TELL_CHANGES = "Main is not woken by this message and reads it on its next turn. " +
	"When the message changes this work's goal, its scope, the time it ends, or something another work depends on, call zgw_work_report with kind progress " +
	"on this command_seq right away, before you go on, and say what changed. That report wakes main. Then go on, and report the outcome of the work on this command_seq as usual. " +
	"A question, a remark or a small correction that changes none of these gets your answer and no report, and then you go on with the work you were doing.";
const STAYS_ENDED = "This work has ended and stays ended. Answer the message and stop: start no new work, change no file and send no report. " +
	"When the user asks for new work, say that the Reopen button (다시 열기) of this conversation gives it to you.";

/** The report rule of the envelope of a command. `usual` is the one every other command has. */
export function reportRuleOf(payload: unknown, usual: string): string {
	if (answersOnly(payload)) return (byUser(payload) ? WRITTEN_BY_USER : "") + STAYS_ENDED;
	if (!byUser(payload)) return usual;
	return (payload as Record<string, unknown>).report === "none" ? WRITTEN_BY_USER + TELL_CHANGES : WRITTEN_BY_USER + usual;
}

export function userNoteView({ id, workId, title, kind, at, commandSeq, payload }: UserNote): UserNoteView {
	const text = record(payload) && typeof payload.instructions === "string" ? payload.instructions : null;
	const pictures = userPictures(payload).length;
	return { note: id, work_id: workId, title, kind, at, ...(commandSeq === null ? {} : { command_seq: commandSeq }),
		...(text === null ? {} : { text: text.slice(0, USER_NOTE_TEXT) }), ...(text !== null && text.length > USER_NOTE_TEXT ? { text_cut: true } : {}),
		...(pictures > 0 ? { pictures } : {}) };
}

const FOR_MAIN = "The user did this in the works' own conversations since your last turn. It is information, not a request to you: the works got the messages already, so do not send them again " +
	"and do not answer them here unless the user asks. The user's words come before your instructions to that work. kind message: the user wrote to the work. reopen: the user gave an ended work a new task. " +
	"stop_answer: the user stopped the answer, and the work waits for the next message or instruction. stop_work: the user stopped the whole work. " +
	"A text with text_cut goes on in the work's commands (zgw_work_get).";

/** What main's next input says about the notes. */
export function userNotesForMain(notes: readonly UserNote[]): { notes: UserNoteView[]; instruction: string } {
	return { notes: notes.map(userNoteView), instruction: FOR_MAIN };
}

/** The refusal of an instruction, a close or a cancel of main for a work with notes main has not read. */
export function unreadNotesRefusal(notes: readonly UserNote[]): { notes: UserNoteView[]; detail: string } {
	const shown = notes.slice(0, USER_NOTES_PAGE);
	return { notes: shown.map(userNoteView), detail: "Nothing was done. The user acted in this work's own conversation and you had not read it. Read the notes now: the user's words come before yours. " +
		`Then decide again. If your call is still right, make it again with read_user_note ${shown.at(-1)?.id}.` };
}
