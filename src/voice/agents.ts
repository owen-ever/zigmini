import { dirname, join } from "node:path";
import { type AgentSpec, agentLabel, agentState, bootstrap, type LaunchdContext, type LaunchdDeps, ownership, plistPath, plistXml } from "../cli/launchd.ts";
import { say, type Text } from "../server-text.ts";
import { uvEnvironment, VOICE_MODELS, type VoiceLayout } from "./install.ts";

/**
 * The STT and TTS launchd agents of an npm install (plan Todo 26): `<prefix>.stt` and `<prefix>.tts` run the copied
 * server files with the installed uv. They exist only while voice is on: turning voice off boots them out and removes
 * their plists, so they do not come back at the next login.
 */

export const VOICE_SERVICES = ["stt", "tts"] as const;
export type VoiceService = (typeof VOICE_SERVICES)[number];

const AGENT_FOREIGN: Text = { en: "{label}: this is not a plist of this package, so it is left untouched: {path}", ko: "{label}: 이 패키지의 plist가 아니라 건드리지 않습니다: {path}" };
const AGENT_STOP_FAILED: Text = { en: "{label} could not be stopped: {error}", ko: "{label} 중지 실패: {error}" };
const AGENT_REGISTER_FAILED: Text = { en: "{label} could not be registered: {error}", ko: "{label} 등록 실패: {error}" };

export function voiceAgentSpec(ctx: LaunchdContext, layout: VoiceLayout, name: VoiceService): AgentSpec {
	const server = name === "stt" ? layout.sttServer : layout.ttsServer;
	const env: Record<string, string> = name === "stt"
		? { STT_PORT: String(ctx.paths.ports.stt), STT_MODEL: join(layout.models, VOICE_MODELS.stt) }
		: { TTS_PORT: String(ctx.paths.ports.tts), ZGW_TTS_MODEL_DIR: layout.models };
	return {
		label: agentLabel(ctx.paths.launchdPrefix, name),
		args: [layout.uv, "run", "--script", server],
		workingDirectory: dirname(server),
		env: { ...uvEnvironment(layout), ...env },
		log: join(ctx.paths.logs, `${name}.log`),
	};
}

/** Brings both agents to `enabled`. Resolves to one line per failure; an agent that is not ours is never touched. */
export async function applyVoiceAgents(deps: LaunchdDeps, ctx: LaunchdContext, layout: VoiceLayout, enabled: boolean): Promise<string[]> {
	const errors: string[] = [];
	for (const name of VOICE_SERVICES) {
		const spec = voiceAgentSpec(ctx, layout, name);
		const path = plistPath(ctx.userHome, spec.label);
		if (ownership(deps.readAgent(path), ctx, name) === "foreign") {
			errors.push(say(AGENT_FOREIGN, { label: spec.label, path }));
			continue;
		}
		const state = agentState(deps, ctx, spec.label);
		if (!enabled) {
			if (state.loaded) {
				const out = deps.launchctl(["bootout", `gui/${ctx.uid}/${spec.label}`]);
				if (out.code !== 0) errors.push(say(AGENT_STOP_FAILED, { label: spec.label, error: out.stderr.trim() }));
			}
			if (deps.readText(path) !== null) deps.remove(path);
			continue;
		}
		const text = plistXml(spec);
		const changed = deps.readText(path) !== text;
		if (state.loaded && !changed) continue;
		if (state.loaded) deps.launchctl(["bootout", `gui/${ctx.uid}/${spec.label}`]);
		if (changed) {
			deps.mkdir(dirname(path));
			deps.writeText(path, text);
		}
		deps.mkdir(ctx.paths.logs);
		const booted = await bootstrap(deps, ctx, path);
		if (booted.code !== 0) errors.push(say(AGENT_REGISTER_FAILED, { label: spec.label, error: booted.stderr.trim() }));
	}
	return errors;
}
