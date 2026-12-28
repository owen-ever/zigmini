import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { replaceFile } from "./runtime/replace-file.ts";

// Improvement 71: one on/off setting for the three voice servers, kept in a one-line file that the host scripts
// (voice.sh, watch.sh, start.sh, doctor.sh) also read while the gateway is down. Contract:
// .omo/evidence/improvement-71/design.md, "Storage".

export const VOICE_POLL_MS = 2000;

/** Only the content "off" means off; a missing or unreadable file or any other content keeps the current behavior (on). */
export function readVoiceSetting(file: string): boolean {
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return true;
	}
	return text.trim() !== "off";
}

/** Writes a temp file in the same folder and renames it over the setting, so readers never see a partial line. */
export function writeVoiceSetting(file: string, enabled: boolean): void {
	const dir = dirname(file);
	mkdirSync(dir, { recursive: true });
	const temp = join(dir, `.${basename(file)}.${process.pid}.${crypto.randomUUID()}.tmp`);
	try {
		writeFileSync(temp, enabled ? "on\n" : "off\n");
		replaceFile(temp, file);
	} catch (error) {
		rmSync(temp, { force: true });
		throw error;
	}
}

export class VoiceSetting {
	private published: boolean;
	private timer: ReturnType<typeof setInterval> | null = null;

	/**
	 * `isInstalled` is set on an npm install (Todo 26): voice counts as on only while the setting is on and the voice
	 * install is complete (`voiceInstalled`, bug 679). A checkout or Docker run passes null and keeps the setting-only rule.
	 */
	constructor(readonly file: string, private readonly isInstalled: (() => boolean) | null = null) {
		this.published = this.enabled();
	}

	installed(): boolean {
		return this.isInstalled === null || this.isInstalled();
	}

	/** Reads the files on every call: no cache, so a change applies without a gateway restart. */
	enabled(): boolean {
		return readVoiceSetting(this.file) && this.installed();
	}

	/** Writes the setting; the written value counts as published, so the poller does not announce it a second time. */
	set(enabled: boolean): boolean {
		writeVoiceSetting(this.file, enabled);
		this.published = enabled;
		return enabled;
	}

	/** One poll: calls onChange when the file differs from the last published value (a host-side change). */
	poll(onChange: (enabled: boolean) => void): void {
		const enabled = this.enabled();
		if (enabled === this.published) return;
		this.published = enabled;
		onChange(enabled);
	}

	start(onChange: (enabled: boolean) => void, intervalMs = VOICE_POLL_MS): void {
		this.stop();
		this.timer = setInterval(() => this.poll(onChange), intervalMs);
	}

	stop(): void {
		if (this.timer !== null) clearInterval(this.timer);
		this.timer = null;
	}
}
