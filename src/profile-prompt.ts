import { NICKNAME_DEFAULT, type Profile } from "./profile.ts";
import { isTextOf } from "./server-text.ts";
import { readFileSync } from "node:fs";
import { runtimePaths } from "./runtime/paths.ts";

export type PromptProfile = {
	readonly nickname: string | undefined;
	readonly agentName: string;
};
export const PROFILE_TIMEOUT_MS = 1_000;

/** Read once per turn; a failed request keeps this session's last known profile. */
export async function readPromptProfile(fallback: PromptProfile): Promise<PromptProfile> {
	try {
		const base = process.env.ZGW_WORK_URL ?? `http://127.0.0.1:${process.env.ZGW_PORT ?? "8700"}`;
		const response = await fetch(new URL("/api/profile", base), { signal: AbortSignal.timeout(PROFILE_TIMEOUT_MS) });
		if (!response.ok) throw new Error("profile_http");
		const data: unknown = await response.json();
		const profile = parseProfile(data);
		if (!profile) throw new Error("profile_invalid");
		return profile;
	} catch { // This HTTP boundary deliberately handles unavailable or invalid gateway responses.
		console.warn("gateway profile: keeping last known values");
		return fallback;
	}
}

function parseProfile(data: unknown): Profile | undefined {
	if (typeof data !== "object" || data === null || !("nickname" in data) || !("agentName" in data)) return undefined;
	if (typeof data.nickname !== "string" || typeof data.agentName !== "string") return undefined;
	const agentName = data.agentName.replace(/\s+/g, " ").trim();
	if (!agentName) return undefined;
	return { nickname: data.nickname, agentName };
}

/** Profile data is quoted and kept on one line, independently of rule-file toggles. */
export function nicknamePrompt(nickname: string | undefined): string {
	return profileNicknamePrompt(nickname, "Address the user by it as the rules say.");
}

/**
 * The agent-session variant (agent-ux todo 9): the role instructions come earlier in the prompt and may set another form
 * of address, which then wins. Without a usable nickname the sentences are the same as main's.
 */
export function agentNicknamePrompt(nickname: string | undefined): string {
	return profileNicknamePrompt(nickname, "Address the user by it unless your role instructions above set another form of address.");
}

function profileNicknamePrompt(nickname: string | undefined, rule: string): string {
	if (nickname === undefined) return "The user's gateway profile nickname is unavailable.";
	const name = promptName(nickname);
	if (!name || isTextOf(name, NICKNAME_DEFAULT)) return "The user has not set a gateway profile nickname. Do not use the built-in default as their name.";
	return `The user's gateway profile nickname is ${JSON.stringify(name)}. ${rule}`;
}

function promptName(name: string): string {
	return name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim();
}

/** Only the name refreshes; the agent's definition, tools and memory keep their session snapshots. */
export async function readAgentPromptName(id: string, fallback: string): Promise<string> {
	try {
		const token = readFileSync(runtimePaths().omoTokenFile, "utf8").trim();
		const base = process.env.ZGW_WORK_URL ?? `http://127.0.0.1:${process.env.ZGW_PORT ?? "8700"}`;
		const response = await fetch(new URL(`/internal/agent/${encodeURIComponent(id)}`, base), {
			headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(5_000),
		});
		if (!response.ok) throw new Error("agent_profile_http");
		const data: unknown = await response.json();
		if (typeof data !== "object" || data === null || !("fields" in data) ||
			typeof data.fields !== "object" || data.fields === null || !("name" in data.fields) ||
			typeof data.fields.name !== "string") throw new Error("agent_profile_invalid");
		const name = promptName(data.fields.name);
		if (!name) throw new Error("agent_profile_name_missing");
		return name;
	} catch { // This HTTP boundary retains the validated session-start name on refresh failure.
		console.warn("agent profile: keeping last known name");
		return fallback;
	}
}

export function agentNamePrompt(name: string): string {
	const quoted = JSON.stringify(promptName(name));
	return `Your name is ${quoted}. The user calls you ${quoted}.`;
}
