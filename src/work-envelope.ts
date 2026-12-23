/**
 * Work 013ff0d3 (Ultra send, Swarm send): a work started with a send mode receives its start command as `/skill:<skill> ` +
 * the envelope, so the engine expands the skill itself (dist/core/skill-invocation.js: the skill blocks, then
 * `<user-request>\n<envelope>\n</user-request>`). Every reader of an envelope (src/work.ts, host/omo-bridge/task-control.ts,
 * host/omo-bridge/git-guard.ts) reads it here, plain and in both skill shapes. The payload names the mode, never the skill:
 * the engine plugin arms its ultra directive on the words of a skill name.
 */
export type WorkMode = "ultra" | "swarm";

const SKILLS: Readonly<Record<WorkMode, string>> = { ultra: "ultrawork", swarm: "mass-ulw" };
export const WORK_COMMAND_PREFIX = "ZGW_WORK_COMMAND ";
const USER_REQUEST = "\n<user-request>\n";

function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }

export function workMode(value: unknown): WorkMode | null {
	return value === "ultra" || value === "swarm" ? value : null;
}

/** The mode of the start command of a work with one; null for every other command. */
function startMode(kind: unknown, payload: unknown): WorkMode | null {
	return kind === "start" && record(payload) ? workMode(payload.mode) : null;
}

/**
 * The envelope of a command. In the start of a work with a mode an inner quote is written \u0022, the same JSON: the plugin looks for
 * its words outside double quotes and knows no \", so words the operator quoted would turn a swarm work into an ultra one.
 */
export function workEnvelope(command: Readonly<Record<string, unknown>>): string {
	const json = JSON.stringify(command);
	if (startMode(command.kind, command.payload) === null) return WORK_COMMAND_PREFIX + json;
	return WORK_COMMAND_PREFIX + json.replace(/\\(["\\])/g, (pair, char) => char === '"' ? "\\u0022" : pair);
}

/** The prompt of a command: its envelope, after the skill command when it is the start of a work with a mode. */
export function workPrompt(envelope: string, kind: string, payload: unknown): string {
	const mode = startMode(kind, payload);
	return mode === null ? envelope : `/skill:${SKILLS[mode]} ${envelope}`;
}

/**
 * The envelope a user message carries, or null. The envelope is one JSON line; the engine can append its own blocks after it
 * (an active plan), inside the user request or after it. A skill shape counts only for the start of a work whose mode names
 * that skill, and the expanded one only when the last user request of the message begins with the envelope: a text a user or
 * a skill body wrote around an envelope never passes.
 */
export function parseWorkEnvelope(text: unknown): Record<string, unknown> | null {
	if (typeof text !== "string") return null;
	let line = text.startsWith(WORK_COMMAND_PREFIX) ? text.slice(WORK_COMMAND_PREFIX.length) : null;
	let skill: string | null = null;
	for (const name of Object.values(SKILLS)) {
		if (line !== null) break;
		const raw = `/skill:${name} ${WORK_COMMAND_PREFIX}`;
		if (text.startsWith(raw)) line = text.slice(raw.length);
		else if (text.startsWith(`The user explicitly invoked the "${name}" skill.`)) {
			const request = text.slice(text.lastIndexOf(USER_REQUEST) + USER_REQUEST.length);
			if (text.includes(USER_REQUEST) && request.startsWith(WORK_COMMAND_PREFIX)) line = request.slice(WORK_COMMAND_PREFIX.length);
		}
		if (line !== null) skill = name;
	}
	if (line === null) return null;
	let parsed: unknown;
	try { parsed = JSON.parse(line.split("\n", 1)[0] as string); } catch { return null; }
	if (!record(parsed) || parsed.version !== 1) return null;
	if (skill === null) return parsed;
	const mode = startMode(parsed.kind, parsed.payload);
	return mode !== null && SKILLS[mode] === skill ? parsed : null;
}
